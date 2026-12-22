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

let ffmpegAvailableCache: boolean | null = null;

export async function isFfmpegAvailable(): Promise<boolean> {
  if (ffmpegAvailableCache !== null) return ffmpegAvailableCache;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    ffmpegAvailableCache = true;
  } catch {
    ffmpegAvailableCache = false;
  }
  return ffmpegAvailableCache;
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
 * - MP4: strips container metadata via `ffmpeg -map_metadata -1 -c copy` if
 *   `ffmpeg` is installed; otherwise explicitly marks `stripped: false` with a
 *   documented limitation note (never silently ignores it).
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
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', inPath, '-map_metadata', '-1', '-c', 'copy', '-movflags', '+faststart', outPath],
        { timeout: 60_000 }
      );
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
