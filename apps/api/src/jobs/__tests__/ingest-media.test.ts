import { describe, it, expect, vi, beforeEach } from 'vitest';
import sharp from 'sharp';
import { findLocationExifTags } from '../../services/media-sanitizer.service';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const OTHER_PROJECT_ID = '90000000-0000-4000-8000-000000000099';
const SIGHTING_ID = '30000000-0000-4000-8000-000000000003';

const s3Store = new Map<string, Buffer>();
const deletedKeys: string[] = [];
const updatedSightings: any[] = [];
const enqueuedDetect: any[] = [];
const enqueuedIngest: any[] = [];
let mockSightingExists = true;

vi.mock('../../services/storage.service', () => ({
  MAX_UPLOAD_BYTES: 50 * 1024 * 1024,
  ALLOWED_MEDIA_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'],
  createMediaPresignedPost: vi.fn(async (key: string, mimeType: string) => ({
    url: 'https://s3.example.invalid/bucket',
    fields: { key, 'Content-Type': mimeType },
  })),
  getObjectBuffer: vi.fn(async (key: string) => {
    const b = s3Store.get(key);
    if (!b) throw new Error(`Missing ${key}`);
    return b;
  }),
  uploadObject: vi.fn(async (key: string, buf: Buffer) => {
    s3Store.set(key, buf);
    return key;
  }),
  deleteObject: vi.fn(async (key: string) => {
    deletedKeys.push(key);
    s3Store.delete(key);
  }),
  generateThumbnailBuffer: vi.fn(async (buf: Buffer) =>
    sharp(buf).resize(10, 10).webp().toBuffer()
  ),
  getPresignedDownloadUrl: vi.fn(),
  getCachedPresignedDownloadUrl: vi.fn(),
  getBatchPresignedUrls: vi.fn(),
  uploadStream: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock('../../services/queue.service', () => ({
  INGEST_QUEUE_NAME: 'ingest-media',
  enqueueDetectJob: vi.fn(async (data: any) => enqueuedDetect.push(data)),
  enqueueIngestJob: vi.fn(async (data: any) => enqueuedIngest.push(data)),
}));

vi.mock('../../services/sequence.service', () => ({
  assignRealtimeSequence: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../services/events.service', () => ({
  publishProjectEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'sightings') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: mockSightingExists ? { id: SIGHTING_ID } : null,
                  error: null,
                }),
              }),
              not: () => ({
                neq: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
          insert: (row: any) => ({
            select: () => ({
              single: async () => ({ data: { id: SIGHTING_ID, ...row }, error: null }),
            }),
          }),
          update: (payload: any) => {
            updatedSightings.push(payload);
            const chain: any = {
              eq: () => chain,
              then: (resolve: any) => resolve({ data: null, error: null }),
            };
            return chain;
          },
        };
      }
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { timezone: 'UTC' }, error: null }),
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

import { processIngestJob } from '../ingest-media.worker';
import {
  confirmSightingUpload,
  requestSightingUploadUrl,
} from '../../controllers/sightings.controller';
import { orphanedJobsTotal } from '../../services/observability.service';
import { logger } from '../../utils/logger';

function mockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(b: any) {
      this.body = b;
      return this;
    },
  };
  return res;
}

describe('direct-to-S3 presigned upload & ingest worker', () => {
  beforeEach(() => {
    s3Store.clear();
    deletedKeys.length = 0;
    updatedSightings.length = 0;
    enqueuedDetect.length = 0;
    enqueuedIngest.length = 0;
    mockSightingExists = true;
  });

  it('rejects disallowed MIME types and issues scoped staging presigned POST for valid types', async () => {
    const badRes = mockRes();
    await requestSightingUploadUrl(
      { params: { projectId: PROJECT_ID }, body: { filename: 'evil.html', mime_type: 'text/html' } } as any,
      badRes,
      vi.fn()
    );
    expect(badRes.statusCode).toBe(400);

    const okRes = mockRes();
    await requestSightingUploadUrl(
      { params: { projectId: PROJECT_ID }, body: { filename: 'cam.jpg', mime_type: 'image/jpeg', file_size: 1024 } } as any,
      okRes,
      vi.fn()
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.data.key).toMatch(new RegExp(`^projects/${PROJECT_ID}/staging/.+\\.jpg$`));
    expect(okRes.body.data.fields['Content-Type']).toBe('image/jpeg');
  });

  it('blocks cross-project key injection in /sightings/confirm', async () => {
    const res = mockRes();
    await confirmSightingUpload(
      {
        params: { projectId: PROJECT_ID },
        body: {
          key: `projects/${OTHER_PROJECT_ID}/staging/stolen.jpg`,
          mime_type: 'image/jpeg',
        },
      } as any,
      res,
      vi.fn()
    );
    expect(res.statusCode).toBe(400);
    expect(enqueuedIngest).toHaveLength(0);
  });

  it('rejects spoofed magic bytes in ingest worker and deletes staged object', async () => {
    const stagingKey = `projects/${PROJECT_ID}/staging/fake.jpg`;
    s3Store.set(stagingKey, Buffer.from('<html><script>alert(1)</script></html>'));

    await processIngestJob({
      data: {
        sightingId: SIGHTING_ID,
        stagingObjectKey: stagingKey,
        projectId: PROJECT_ID,
        mimeType: 'image/jpeg',
        originalFilename: 'fake.jpg',
        emptyFramePolicy: 'keep',
      },
    } as any);

    expect(deletedKeys).toContain(stagingKey);
    expect(updatedSightings[0].status).toBe('ml_failed');
    expect(enqueuedDetect).toHaveLength(0);
  });

  it('sanitizes staged valid JPEG, deletes staging object, computes media_sha256, and enqueues ML', async () => {
    const stagingKey = `projects/${PROJECT_ID}/staging/valid.jpg`;
    const validJpeg = await sharp({
      create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 120, b: 40 } },
    })
      .jpeg()
      .toBuffer();
    s3Store.set(stagingKey, validJpeg);

    await processIngestJob({
      data: {
        sightingId: SIGHTING_ID,
        stagingObjectKey: stagingKey,
        projectId: PROJECT_ID,
        mimeType: 'image/jpeg',
        originalFilename: 'valid.jpg',
        emptyFramePolicy: 'keep',
      },
    } as any);

    expect(deletedKeys).toContain(stagingKey);
    expect(enqueuedDetect).toHaveLength(1);
    const finalKey = enqueuedDetect[0].s3ObjectKey as string;
    expect(finalKey).toMatch(new RegExp(`^projects/${PROJECT_ID}/[^/]+\\.jpg$`));
    expect(s3Store.has(finalKey)).toBe(true);
    expect(await findLocationExifTags(s3Store.get(finalKey)!)).toEqual([]);
    expect(updatedSightings[0].media_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('completes orphaned ingest jobs cleanly without throwing, warns once, deletes staging object, and increments metric', async () => {
    mockSightingExists = false;
    const stagingKey = `projects/${PROJECT_ID}/staging/orphan.jpg`;
    s3Store.set(stagingKey, Buffer.from('orphan'));
    const warnSpy = vi.spyOn(logger, 'warn');
    const before = await orphanedJobsTotal.get();
    const beforeVal = before.values.find((v) => v.labels.queue === 'ingest-media')?.value ?? 0;

    await expect(
      processIngestJob({
        id: 'orphan-ingest-1',
        data: {
          sightingId: 'missing-sighting-id',
          stagingObjectKey: stagingKey,
          projectId: PROJECT_ID,
          mimeType: 'image/jpeg',
          originalFilename: 'orphan.jpg',
          emptyFramePolicy: 'keep',
        },
      } as any)
    ).resolves.toBeUndefined();

    expect(deletedKeys).toContain(stagingKey);
    expect(enqueuedDetect).toHaveLength(0);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const after = await orphanedJobsTotal.get();
    const afterVal = after.values.find((v) => v.labels.queue === 'ingest-media')?.value ?? 0;
    expect(afterVal).toBe(beforeVal + 1);
    warnSpy.mockRestore();
  });
});
