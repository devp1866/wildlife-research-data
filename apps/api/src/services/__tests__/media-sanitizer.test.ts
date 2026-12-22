import fs from 'node:fs/promises';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import sharp from 'sharp';
import { parseMediaExif } from '../../utils/exif';
import {
  findLocationExifTags,
  findMp4LocationTagsFromFfprobeJson,
  isFfmpegAvailable,
  resetFfmpegAvailabilityCache,
  sanitizeMediaBuffer,
  setMediaToolRunnerForTests,
} from '../media-sanitizer.service';

/**
 * Builds a minimal valid JPEG containing real TIFF/EXIF GPS IFD tags
 * (22°20'11.04"N, 77°15'54.36"E ≈ 22.3364, 77.2651) with zero external fixtures.
 */
async function buildJpegWithGpsExif(): Promise<Buffer> {
  const baseJpeg = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 34, g: 139, b: 34 } },
  })
    .jpeg({ quality: 90 })
    .toBuffer();

  // Construct little-endian TIFF header + IFD0 (pointing to GPS IFD) + GPS IFD
  const tiff = Buffer.alloc(160);
  let pos = 0;
  // TIFF header: "II", 42, offset to IFD0 = 8
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);

  // IFD0 at offset 8: 1 entry -> GPSInfoIFDPointer (0x8825)
  pos = 8;
  tiff.writeUInt16LE(1, pos);
  pos += 2;
  tiff.writeUInt16LE(0x8825, pos); // tag
  tiff.writeUInt16LE(4, pos + 2); // LONG
  tiff.writeUInt32LE(1, pos + 4); // count
  tiff.writeUInt32LE(26, pos + 8); // offset to GPS IFD
  tiff.writeUInt32LE(0, pos + 12); // next IFD = 0

  // GPS IFD at offset 26: 4 entries (LatRef, Lat, LngRef, Lng)
  const gpsIfdOffset = 26;
  const valuesOffset = gpsIfdOffset + 2 + 4 * 12 + 4; // 80
  tiff.writeUInt16LE(4, gpsIfdOffset);

  let e = gpsIfdOffset + 2;
  // Entry 1: GPSLatitudeRef (0x0001) = "N\0"
  tiff.writeUInt16LE(0x0001, e);
  tiff.writeUInt16LE(2, e + 2); // ASCII
  tiff.writeUInt32LE(2, e + 4);
  tiff.write('N\0', e + 8, 'ascii');
  e += 12;

  // Entry 2: GPSLatitude (0x0002) = 3 RATIONALs at valuesOffset
  tiff.writeUInt16LE(0x0002, e);
  tiff.writeUInt16LE(5, e + 2); // RATIONAL
  tiff.writeUInt32LE(3, e + 4);
  tiff.writeUInt32LE(valuesOffset, e + 8);
  e += 12;

  // Entry 3: GPSLongitudeRef (0x0003) = "E\0"
  tiff.writeUInt16LE(0x0003, e);
  tiff.writeUInt16LE(2, e + 2); // ASCII
  tiff.writeUInt32LE(2, e + 4);
  tiff.write('E\0', e + 8, 'ascii');
  e += 12;

  // Entry 4: GPSLongitude (0x0004) = 3 RATIONALs at valuesOffset + 24
  tiff.writeUInt16LE(0x0004, e);
  tiff.writeUInt16LE(5, e + 2); // RATIONAL
  tiff.writeUInt32LE(3, e + 4);
  tiff.writeUInt32LE(valuesOffset + 24, e + 8);
  e += 12;

  // next IFD = 0
  tiff.writeUInt32LE(0, e);

  // Write rational values for 22°20'11.04" and 77°15'54.36"
  const writeRat = (offset: number, num: number, den: number) => {
    tiff.writeUInt32LE(num, offset);
    tiff.writeUInt32LE(den, offset + 4);
  };
  writeRat(valuesOffset, 22, 1);
  writeRat(valuesOffset + 8, 20, 1);
  writeRat(valuesOffset + 16, 1104, 100);
  writeRat(valuesOffset + 24, 77, 1);
  writeRat(valuesOffset + 32, 15, 1);
  writeRat(valuesOffset + 40, 5436, 100);

  const exifPayload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
  const app1Header = Buffer.alloc(4);
  app1Header.writeUInt16BE(0xffe1, 0); // APP1 marker
  app1Header.writeUInt16BE(exifPayload.length + 2, 2);

  // Insert APP1 segment right after SOI (0xFFD8)
  return Buffer.concat([baseJpeg.subarray(0, 2), app1Header, exifPayload, baseJpeg.subarray(2)]);
}

const uploadedObjects = new Map<string, { buffer: Buffer; mimeType: string }>();
let insertedRow: Record<string, any> | null = null;

vi.mock('../storage.service', () => ({
  uploadObject: vi.fn(async (key: string, buffer: Buffer, mimeType: string) => {
    uploadedObjects.set(key, { buffer, mimeType });
    return key;
  }),
  generateThumbnailBuffer: vi.fn(async (buffer: Buffer) =>
    sharp(buffer).resize(10, 10).webp().toBuffer()
  ),
  getBatchPresignedUrls: vi.fn().mockResolvedValue({}),
  getPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid'),
  getCachedPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid'),
  uploadStream: vi.fn().mockResolvedValue('key'),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  testS3Connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../queue.service', () => ({
  enqueueDetectJob: vi.fn().mockResolvedValue(undefined),
  enqueueIngestJob: vi.fn().mockResolvedValue(undefined),
  redisClient: { get: vi.fn(), set: vi.fn(), mget: vi.fn().mockResolvedValue([]), del: vi.fn(), publish: vi.fn().mockResolvedValue(1) },
  testQueueConnection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../sequence.service', () => ({
  assignRealtimeSequence: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'sightings') {
        return {
          select: () => ({
            eq: () => ({
              not: () => ({
                limit: async () => ({ data: [], error: null }),
              }),
            }),
          }),
          insert: (payload: Record<string, any>) => {
            insertedRow = { id: '99999999-9999-4999-8999-999999999999', ...payload };
            return {
              select: () => ({
                single: async () => ({ data: insertedRow, error: null }),
              }),
            };
          },
        };
      }
      if (table === 'project_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({ data: { role: 'researcher' }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'permission_overrides') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { sensitive_species_overrides: { include_species_ids: [], exclude_species_ids: [] } },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  },
}));

import { requestSightingUploadUrl, uploadMedia } from '../../controllers/sightings.controller';

describe('media-sanitizer.service & uploadMedia GPS stripping', () => {
  beforeEach(() => {
    uploadedObjects.clear();
    insertedRow = null;
  });

  it('extracts GPS into DB while stripping all GPS/location EXIF tags from stored S3 object', async () => {
    const gpsJpeg = await buildJpegWithGpsExif();

    // Sanity check fixture truly contains GPS EXIF
    const rawExif = await parseMediaExif(gpsJpeg);
    expect(rawExif.latitude).toBeCloseTo(22.3364, 3);
    expect(rawExif.longitude).toBeCloseTo(77.2651, 3);
    expect((await findLocationExifTags(gpsJpeg)).length).toBeGreaterThan(0);

    const req: any = {
      params: { projectId: '10000000-0000-4000-8000-000000000001' },
      body: { empty_frame_policy: 'keep' },
      user: { id: 'user-1', email: 'researcher@example.com' },
      userRole: 'researcher',
      file: {
        buffer: gpsJpeg,
        mimetype: 'image/jpeg',
        originalname: 'tiger-trap.jpg',
        size: gpsJpeg.length,
      },
    };
    const res: any = {
      statusCode: 200,
      body: null,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.body = payload;
        return this;
      },
    };
    const next = vi.fn();

    await uploadMedia(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);

    // 1. DB location IS populated from EXIF
    expect(insertedRow).not.toBeNull();
    expect(insertedRow?.location).toMatch(/^POINT\(77\.265\d*\s+22\.336\d*\)$/);
    expect(insertedRow?.location_source).toBe('camera');
    expect(insertedRow?.metadata?.media_sanitization?.stripped).toBe(true);
    expect(insertedRow?.metadata?.media_sanitization?.verified).toBe(true);
    expect(insertedRow?.metadata?.media_sha256).toMatch(/^[0-9a-f]{64}$/);

    // 2. Stored S3 original JPEG has ZERO GPS/location tags and remains valid
    const origKey = insertedRow?.s3_object_key as string;
    const storedOrig = uploadedObjects.get(origKey);
    expect(storedOrig).toBeDefined();
    expect(await findLocationExifTags(storedOrig!.buffer)).toEqual([]);
    const parsedAfter = await parseMediaExif(storedOrig!.buffer);
    expect(parsedAfter.latitude).toBeUndefined();
    expect(parsedAfter.longitude).toBeUndefined();
    const meta = await sharp(storedOrig!.buffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(16);
    expect(meta.height).toBe(16);

    // 3. Stored thumbnail also has zero GPS tags
    const thumbKey = insertedRow?.metadata?.thumbnail_key as string;
    const storedThumb = uploadedObjects.get(thumbKey);
    expect(storedThumb).toBeDefined();
    expect(await findLocationExifTags(storedThumb!.buffer)).toEqual([]);
  });

  it('sanitizes PNG and WebP buffers cleanly as well as JPEG', async () => {
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer();
    const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } } }).webp().toBuffer();
    expect((await sanitizeMediaBuffer(png, 'image/png')).stripped).toBe(true);
    expect((await sanitizeMediaBuffer(webp, 'image/webp')).stripped).toBe(true);
    await expect(sanitizeMediaBuffer(png, 'image/gif')).rejects.toThrow(/Unsupported MIME/);
  });

  it('rejects MP4 uploads with HTTP 415 when ffmpeg is unavailable instead of storing unsanitized video', async () => {
    const fakeMp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    const hasFfmpeg = await isFfmpegAvailable();
    if (!hasFfmpeg) {
      await expect(sanitizeMediaBuffer(fakeMp4, 'video/mp4')).rejects.toMatchObject({
        statusCode: 415,
        code: 'VIDEO_SANITIZATION_UNAVAILABLE',
      });

      const req: any = {
        params: { projectId: '10000000-0000-4000-8000-000000000001' },
        body: { filename: 'trap.mp4', mime_type: 'video/mp4', file_size: 1024 },
      };
      const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(payload: any) {
          this.body = payload;
          return this;
        },
      };
      const next = vi.fn();
      await requestSightingUploadUrl(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(415);
      expect(res.body?.error?.code).toBe('VIDEO_SANITIZATION_UNAVAILABLE');
    }
  });

  it('passes stream metadata strip flags to ffmpeg and rejects MP4 with 415 if ffprobe finds location tags', async () => {
    const fakeMp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
    const calls: Array<{ file: string; args: string[] }> = [];
    let probeOutput = JSON.stringify({
      format: { tags: { 'com.apple.quicktime.location.ISO6709': '+22.3364+077.2651/' } },
      streams: [],
    });

    resetFfmpegAvailabilityCache();
    setMediaToolRunnerForTests({
      execFile: async (file, args) => {
        calls.push({ file, args });
        if (file === 'ffmpeg' && args[0] === '-version') {
          return { stdout: 'ffmpeg version mock', stderr: '' };
        }
        if (file === 'ffmpeg') {
          const outPath = args[args.length - 1];
          await fs.writeFile(outPath, fakeMp4);
          return { stdout: '', stderr: '' };
        }
        if (file === 'ffprobe') {
          return { stdout: probeOutput, stderr: '' };
        }
        throw new Error(`Unexpected binary: ${file}`);
      },
    });

    try {
      // 1. Format-level ISO6709 / location tag must reject with 415
      await expect(sanitizeMediaBuffer(fakeMp4, 'video/mp4')).rejects.toMatchObject({
        statusCode: 415,
        code: 'VIDEO_SANITIZATION_UNAVAILABLE',
      });

      const ffmpegStripCall = calls.find((c) => c.file === 'ffmpeg' && c.args.includes('-map_metadata'));
      expect(ffmpegStripCall?.args).toEqual(
        expect.arrayContaining(['-map_metadata', '-1', '-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1'])
      );
      const ffprobeCall = calls.find((c) => c.file === 'ffprobe');
      expect(ffprobeCall?.args).toEqual(
        expect.arrayContaining(['-show_entries', 'format_tags:stream_tags', '-of', 'json'])
      );

      // 2. Stream-level GPS/xyz tag must also reject with 415
      probeOutput = JSON.stringify({
        format: { tags: { major_brand: 'isom' } },
        streams: [{ tags: { '©xyz': '+22.3364+077.2651/' } }],
      });
      await expect(sanitizeMediaBuffer(fakeMp4, 'video/mp4')).rejects.toMatchObject({
        statusCode: 415,
        code: 'VIDEO_SANITIZATION_UNAVAILABLE',
      });

      // 3. Clean ffprobe output passes verification
      probeOutput = JSON.stringify({
        format: { tags: { major_brand: 'isom' } },
        streams: [{ tags: { language: 'und' } }],
      });
      const ok = await sanitizeMediaBuffer(fakeMp4, 'video/mp4');
      expect(ok.stripped).toBe(true);
      expect(ok.verified).toBe(true);
      expect(ok.method).toBe('ffmpeg-map-metadata');

      // Direct tag matcher covers gps/location/xyz/ISO6709/geo
      expect(
        findMp4LocationTagsFromFfprobeJson(
          JSON.stringify({ format: { tags: { gps_coords: '1,2', geo_tag: 'x', clean_tag: 'y' } } })
        )
      ).toEqual(['gps_coords', 'geo_tag']);
    } finally {
      setMediaToolRunnerForTests(null);
      resetFfmpegAvailabilityCache();
    }
  });
});
