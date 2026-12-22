import { describe, it, expect, vi, beforeEach } from 'vitest';

const sightingsStore = new Map<string, any>();
const enqueuedJobs: Array<{ data: any; opts?: any }> = [];
let mlMockFn = vi.fn();

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'sightings') {
        return {
          update: (payload: any) => {
            const filters: Array<(row: any) => boolean> = [];
            const chain: any = {
              eq: (col: string, val: any) => {
                filters.push((r) => r[col] === val);
                return chain;
              },
              in: (col: string, vals: any[]) => {
                filters.push((r) => vals.includes(r[col]));
                return chain;
              },
              select: () => ({
                single: async () => {
                  const found = [...sightingsStore.values()].find((r) => filters.every((f) => f(r)));
                  if (!found) return { data: null, error: { message: 'not found' } };
                  Object.assign(found, payload);
                  return { data: { ...found }, error: null };
                },
              }),
              then: (resolve: any) => {
                for (const r of sightingsStore.values()) {
                  if (filters.every((f) => f(r))) {
                    Object.assign(r, payload);
                  }
                }
                return resolve({ data: null, error: null });
              },
            };
            return chain;
          },
          select: () => {
            const filters: Array<(row: any) => boolean> = [];
            const chain: any = {
              eq: (col: string, val: any) => {
                filters.push((r) => r[col] === val);
                return chain;
              },
              lt: (col: string, val: any) => {
                filters.push((r) => String(r[col] || '') < String(val));
                return chain;
              },
              maybeSingle: async () => {
                const found = [...sightingsStore.values()].find((r) => filters.every((f) => f(r))) ?? null;
                return { data: found ? { ...found } : null, error: null };
              },
              then: (resolve: any) => {
                const rows = [...sightingsStore.values()].filter((r) => filters.every((f) => f(r)));
                return resolve({ data: rows.map((r) => ({ ...r })), error: null });
              },
            };
            return chain;
          },
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { timezone: 'Asia/Kolkata' }, error: null }),
            }),
          }),
        };
      }
      if (table === 'cameras') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { timezone: 'Asia/Kolkata', location: { type: 'Point', coordinates: [77.26, 22.33] } },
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

vi.mock('../../services/storage.service', () => ({
  getObjectBuffer: vi.fn().mockResolvedValue(Buffer.from('fake-jpeg')),
  deleteObject: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/ml-client.service', () => ({
  analyzeImage: (...args: any[]) => mlMockFn(...args),
}));

vi.mock('../../services/taxonomy.service', () => ({
  getOrCreateSpecies: vi.fn().mockResolvedValue({ id: 'sp-tiger' }),
}));

vi.mock('../../services/events.service', () => ({
  publishProjectEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/queue.service', () => ({
  bullConnection: {},
  DETECT_QUEUE_NAME: 'detect-species',
  INGEST_QUEUE_NAME: 'ingest-media',
  SWEEPER_QUEUE_NAME: 'maintenance-sweeper',
  MAX_DETECT_ATTEMPTS: 5,
  enqueueDetectJob: vi.fn(async (data: any, opts?: any) => {
    enqueuedJobs.push({ data, opts });
  }),
  scheduleStuckSightingsSweeper: vi.fn().mockResolvedValue(undefined),
}));

import {
  processDetectJob,
  STUCK_PROCESSING_THRESHOLD_MS,
  sweepStuckSightings,
} from '../detect-species.worker';
import { CACHE_TTL_MS } from '../../middleware/auth.middleware';
import { orphanedJobsTotal } from '../../services/observability.service';
import { logger } from '../../utils/logger';

describe('worker reliability (BullMQ retry + sweeper + auth cache TTL)', () => {
  beforeEach(() => {
    sightingsStore.clear();
    enqueuedJobs.length = 0;
    mlMockFn = vi.fn();
  });

  it('lowers auth token cache TTL to 60 seconds', () => {
    expect(CACHE_TTL_MS).toBe(60_000);
  });

  it('retries transient ML errors without marking ml_failed and succeeds on retry', async () => {
    const id = 'sighting-retry-1';
    sightingsStore.set(id, {
      id,
      project_id: 'proj-1',
      camera_id: 'cam-1',
      s3_object_key: 'projects/proj-1/a.jpg',
      status: 'unprocessed',
      timestamp: '2026-03-15T03:00:00.000Z',
      metadata: { empty_frame_policy: 'keep' },
    });

    const jobData = {
      sightingId: id,
      s3ObjectKey: 'projects/proj-1/a.jpg',
      projectId: 'proj-1',
      emptyFramePolicy: 'keep' as const,
      mimeType: 'image/jpeg',
      originalFilename: 'a.jpg',
    };

    // Attempt 1: transient failure -> must rethrow & NOT mark ml_failed
    mlMockFn.mockRejectedValueOnce(new Error('ML 503 temporary overload'));
    await expect(
      processDetectJob({ id, data: jobData, opts: { attempts: 5 }, attemptsMade: 0 } as any)
    ).rejects.toThrow(/503/);
    expect(sightingsStore.get(id).status).toBe('processing');

    // Attempt 2: succeeds -> auto_tagged
    mlMockFn.mockResolvedValueOnce({
      animal_detected: true,
      max_confidence: 0.92,
      boxes: [{ x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5, confidence: 0.92, category: 'animal' }],
      classification: { species: 'Panthera tigris', confidence: 0.91, top5: [] },
      inference_time_ms: 420,
    });
    await processDetectJob({ id, data: jobData, opts: { attempts: 5 }, attemptsMade: 1 } as any);
    expect(sightingsStore.get(id).status).toBe('auto_tagged');
    expect(sightingsStore.get(id).species_id).toBe('sp-tiger');
  });

  it('sets ml_failed ONLY on the final attempt', async () => {
    const id = 'sighting-final-fail';
    sightingsStore.set(id, {
      id,
      project_id: 'proj-1',
      s3_object_key: 'projects/proj-1/b.jpg',
      status: 'processing',
      timestamp: '2026-03-15T03:00:00.000Z',
      metadata: {},
    });

    mlMockFn.mockRejectedValueOnce(new Error('ML permanent failure'));
    await expect(
      processDetectJob({
        id,
        data: {
          sightingId: id,
          s3ObjectKey: 'projects/proj-1/b.jpg',
          projectId: 'proj-1',
          emptyFramePolicy: 'keep',
          mimeType: 'image/jpeg',
          originalFilename: 'b.jpg',
        },
        opts: { attempts: 5 },
        attemptsMade: 4, // 5th (final) attempt
      } as any)
    ).rejects.toThrow(/permanent failure/);

    expect(sightingsStore.get(id).status).toBe('ml_failed');
  });

  it('recovers sightings stuck in processing > 15 min when worker is killed mid-job', async () => {
    const nowMs = Date.parse('2026-03-15T12:00:00.000Z');
    const staleIso = new Date(nowMs - STUCK_PROCESSING_THRESHOLD_MS - 60_000).toISOString();
    const recentIso = new Date(nowMs - 2 * 60_000).toISOString();

    sightingsStore.set('stuck-1', {
      id: 'stuck-1',
      project_id: 'proj-1',
      s3_object_key: 'projects/proj-1/stuck.jpg',
      status: 'processing',
      updated_at: staleIso,
      metadata: { mime_type: 'image/jpeg', original_filename: 'stuck.jpg', empty_frame_policy: 'keep' },
    });
    sightingsStore.set('active-1', {
      id: 'active-1',
      project_id: 'proj-1',
      s3_object_key: 'projects/proj-1/active.jpg',
      status: 'processing',
      updated_at: recentIso,
      metadata: {},
    });

    const recovered = await sweepStuckSightings(nowMs);
    expect(recovered).toBe(1);
    expect(sightingsStore.get('stuck-1').status).toBe('unprocessed');
    expect(sightingsStore.get('active-1').status).toBe('processing');
    expect(enqueuedJobs).toHaveLength(1);
    expect(enqueuedJobs[0].data.sightingId).toBe('stuck-1');
  });

  it('completes orphaned detect jobs cleanly without throwing, warns once, and increments metric', async () => {
    const warnSpy = vi.spyOn(logger, 'warn');
    const before = await orphanedJobsTotal.get();
    const beforeVal = before.values.find((v) => v.labels.queue === 'detect-species')?.value ?? 0;

    await expect(
      processDetectJob({
        id: 'orphan-detect-1',
        data: {
          sightingId: 'deleted-sighting-id',
          s3ObjectKey: 'projects/proj-1/gone.jpg',
          projectId: 'proj-1',
          emptyFramePolicy: 'keep',
          mimeType: 'image/jpeg',
          originalFilename: 'gone.jpg',
        },
        opts: { attempts: 5 },
        attemptsMade: 0,
      } as any)
    ).resolves.toBeUndefined();

    expect(mlMockFn).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const after = await orphanedJobsTotal.get();
    const afterVal = after.values.find((v) => v.labels.queue === 'detect-species')?.value ?? 0;
    expect(afterVal).toBe(beforeVal + 1);
    warnSpy.mockRestore();
  });
});
