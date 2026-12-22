import { logger } from '../utils/logger';
/**
 * media-sanitizer.service.ts
 *
 * Strips embedded GPS/location and identifying container metadata from uploaded
 * media BEFORE storing objects in S3, so exact coordinates of sensitive species
 * live exclusively in Postgres behind RBAC + HMAC redaction.
 */

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import exifr from 'exifr';
import sharp from 'sharp';
import { APIError } from '../middleware/error.middleware';

const execFileAsync = promisify(execFile);

export interface SanitizedMediaResult {
  buffer: Buffer;
  stripped: boolean;
  verified: boolean;
  method: 'sharp-rotate-reencode' | 'ffmpeg-map-metadata';
}

const LOCATION_TAG_PATTERN =
  /^(latitude|longitude|gps|location|sublocation|city|state|province|country|geosettings|geodata)/i;
const MP4_LOCATION_TAG_PATTERN = /(location|gps|xyz|iso6709|geo)/i;

export interface MediaToolRunner {
  execFile: (
    file: string,
    args: string[],
    options: { timeout: number }
  ) => Promise<{ stdout: string; stderr: string }>;
}

const defaultToolRunner: MediaToolRunner = {
  execFile: async (file, args, options) => {
    const res = await execFileAsync(file, args, options);
    return { stdout: String(res.stdout ?? ''), stderr: String(res.stderr ?? '') };
  },
};

let activeToolRunner: MediaToolRunner = defaultToolRunner;

export function setMediaToolRunnerForTests(runner: MediaToolRunner | null): void {
  activeToolRunner = runner ?? defaultToolRunner;
}

let ffmpegAvailableCache: boolean | null = null;

export async function isFfmpegAvailable(): Promise<boolean> {
  if (ffmpegAvailableCache !== null) return ffmpegAvailableCache;
  try {
    await activeToolRunner.execFile('ffmpeg', ['-version'], { timeout: 3000 });
    ffmpegAvailableCache = true;
  } catch {
    ffmpegAvailableCache = false;
  }
  return ffmpegAvailableCache;
}

/**
 * Extracts any format or stream tag names from `ffprobe -of json` output that
 * match location/gps/xyz/ISO6709/geo (case-insensitive).
 */
export function findMp4LocationTagsFromFfprobeJson(stdout: string): string[] {
  const parsed = JSON.parse(stdout) as {
    format?: { tags?: Record<string, unknown> };
    streams?: Array<{ tags?: Record<string, unknown> }>;
  };

  const found: string[] = [];
  const collectTags = (tags: Record<string, unknown> | undefined) => {
    if (!tags || typeof tags !== 'object') return;
    for (const key of Object.keys(tags)) {
      if (MP4_LOCATION_TAG_PATTERN.test(key)) {
        found.push(key);
      }
    }
  };

  collectTags(parsed?.format?.tags);
  if (Array.isArray(parsed?.streams)) {
    for (const stream of parsed.streams) {
      collectTags(stream?.tags);
    }
  }
  return found;
}

export function resetFfmpegAvailabilityCache(): void {
  ffmpegAvailableCache = null;
}

/**
 * Inspects a media buffer with exifr and returns any remaining GPS or location tag names.
 */
export async function findLocationExifTags(buffer: Buffer): Promise<string[]> {
  try {
    const parsed = await exifr.parse(buffer, {
      tiff: true,
      exif: true,
      gps: true,
      xmp: true,
      iptc: true,
      icc: false,
      jfif: true,
      reviveValues: false,
    });
    if (!parsed || typeof parsed !== 'object') return [];

    const found: string[] = [];
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      if (LOCATION_TAG_PATTERN.test(key)) {
        found.push(key);
      }
    }
    return found;
  } catch {
    return [];
  }
}

/**
 * Sanitizes an image or MP4 buffer by stripping metadata.
 * - Images (JPEG/PNG/WebP): auto-orients via `sharp.rotate()` and re-encodes
 *   without `.withMetadata()`, dropping EXIF/GPS/XMP/IPTC. Verifies via `exifr`
 *   that zero GPS/location tags remain (throws fail-closed otherwise).
 * - MP4: strips container and video/audio stream metadata via `ffmpeg` and
 *   post-verifies via `ffprobe -show_entries format_tags:stream_tags -of json`;
 *   rejects with HTTP 415 (`VIDEO_SANITIZATION_UNAVAILABLE`) if `ffmpeg`/`ffprobe`
 *   is unavailable or any location/gps/xyz/ISO6709/geo tag remains.
 */
export async function sanitizeMediaBuffer(
  buffer: Buffer,
  mimeType: string
): Promise<SanitizedMediaResult> {
  if (mimeType === 'image/jpeg' || mimeType === 'image/png' || mimeType === 'image/webp') {
    const pipeline = sharp(buffer).rotate();
    let sanitized: Buffer;

    if (mimeType === 'image/jpeg') {
      sanitized = await pipeline.jpeg({ quality: 95 }).toBuffer();
    } else if (mimeType === 'image/png') {
      sanitized = await pipeline.png({ compressionLevel: 6 }).toBuffer();
    } else {
      sanitized = await pipeline.webp({ quality: 95 }).toBuffer();
    }

    const remainingLocationTags = await findLocationExifTags(sanitized);
    if (remainingLocationTags.length > 0) {
      throw new Error(
        `Media sanitization verification failed: location tags remain (${remainingLocationTags.join(', ')})`
      );
    }

    return {
      buffer: sanitized,
      stripped: true,
      verified: true,
      method: 'sharp-rotate-reencode',
    };
  }

  if (mimeType === 'video/mp4') {
    const hasFfmpeg = await isFfmpegAvailable();
    if (!hasFfmpeg) {
      logger.warn(
        '[MediaSanitizer] ffmpeg not available; rejecting MP4 upload instead of storing unsanitized video.'
      );
      throw new APIError(
        'MP4 uploads are rejected because ffmpeg is unavailable to strip embedded GPS/container metadata.',
        'VIDEO_SANITIZATION_UNAVAILABLE',
        415
      );
    }

    const id = crypto.randomUUID();
    const inPath = path.join(os.tmpdir(), `wrd-in-${id}.mp4`);
    const outPath = path.join(os.tmpdir(), `wrd-out-${id}.mp4`);
    try {
      await fs.writeFile(inPath, buffer);
      await activeToolRunner.execFile(
        'ffmpeg',
        [
          '-y',
          '-i',
          inPath,
          '-map_metadata',
          '-1',
          '-map_metadata:s:v',
          '-1',
          '-map_metadata:s:a',
          '-1',
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          outPath,
        ],
        { timeout: 60_000 }
      );

      let remainingTags: string[];
      try {
        const probe = await activeToolRunner.execFile(
          'ffprobe',
          ['-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', outPath],
          { timeout: 15_000 }
        );
        remainingTags = findMp4LocationTagsFromFfprobeJson(probe.stdout);
      } catch (probeErr) {
        logger.warn(
          { err: probeErr instanceof Error ? probeErr.message : String(probeErr) },
          '[MediaSanitizer] ffprobe verification failed; rejecting MP4 upload.'
        );
        throw new APIError(
          'MP4 upload rejected because metadata removal could not be verified with ffprobe.',
          'VIDEO_SANITIZATION_UNAVAILABLE',
          415
        );
      }

      if (remainingTags.length > 0) {
        logger.warn(
          { remainingTags },
          '[MediaSanitizer] MP4 still contains location metadata tags after ffmpeg strip; rejecting.'
        );
        throw new APIError(
          `MP4 upload rejected: location metadata tags remain after stripping (${remainingTags.join(', ')}).`,
          'VIDEO_SANITIZATION_UNAVAILABLE',
          415
        );
      }

      const cleaned = await fs.readFile(outPath);
      return {
        buffer: cleaned,
        stripped: true,
        verified: true,
        method: 'ffmpeg-map-metadata',
      };
    } finally {
      await Promise.allSettled([fs.unlink(inPath), fs.unlink(outPath)]);
    }
  }

  throw new Error(`Unsupported MIME type for media sanitization: ${mimeType}`);
}
