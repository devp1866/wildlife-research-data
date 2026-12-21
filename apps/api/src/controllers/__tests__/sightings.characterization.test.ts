import { describe, it, expect, vi, beforeEach } from 'vitest';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const SIGHTING_ID = '30000000-0000-4000-8000-000000000003';
const FOLDER_ID = '70000000-0000-4000-8000-000000000007';

const sightingsRow = {
  id: SIGHTING_ID,
  project_id: PROJECT_ID,
  folder_id: FOLDER_ID,
  camera_id: null,
  species_id: 'sp-1',
  s3_object_key: `projects/${PROJECT_ID}/sample.jpg`,
  location: { type: 'Point', coordinates: [77.26, 22.33] },
  location_source: 'manual',
  status: 'needs_review',
  version: 1,
  timestamp: '2026-03-01T10:00:00.000Z',
  created_at: '2026-03-01T10:00:00.000Z',
  metadata: {
    original_filename: 'sample.jpg',
    classification: { species: 'Axis axis', confidence: 0.91 },
    human_activity: { detected: true, triage_status: 'unverified' },
  },
  species: {
    id: 'sp-1',
    common_name: 'chital',
    scientific_name: 'Axis axis',
    conservation_status: 'LC',
    is_sensitive: false,
  },
  cameras: null,
  sighting_tags: [],
};

const queueCalls: any[] = [];

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      const makeChain = (rows: any[]) => {
        const c: any = {
          select: () => c,
          eq: () => c,
          neq: () => c,
          in: () => c,
          is: () => c,
          not: () => c,
          order: () => c,
          range: () => c,
          limit: () => c,
          update: () => c,
          insert: () => c,
          delete: () => c,
          upsert: () => c,
          ilike: () => c,
          single: async () => ({ data: rows[0] ?? null, error: rows[0] ? null : { message: 'missing' } }),
          maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
          then: (resolve: any) => resolve({ data: rows, error: null }),
        };
        return c;
      };
      if (table === 'sightings') return makeChain([sightingsRow]);
      if (table === 'folders') return makeChain([{ id: FOLDER_ID, name: 'Grid A', parent_folder_id: null }]);
      if (table === 'tags') return makeChain([]);
      if (table === 'project_members') return makeChain([{ role: 'researcher' }]);
      if (table === 'permission_overrides') return makeChain([]);
      if (table === 'projects') return makeChain([{ id: PROJECT_ID, sensitive_species_overrides: {} }]);
      return makeChain([]);
    },
    rpc: vi.fn().mockResolvedValue({ data: { valid: true, row_count: 0, head_hash: '0'.repeat(64) }, error: null }),
  },
}));

vi.mock('../../services/storage.service', () => ({
  MAX_UPLOAD_BYTES: 50 * 1024 * 1024,
  uploadObject: vi.fn().mockResolvedValue('k'),
  getPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid/media'),
  getCachedPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid/media'),
  getBatchPresignedUrls: vi.fn().mockResolvedValue({ ['projects/10000000-0000-4000-8000-000000000001/sample.jpg']: 'https://example.invalid/media' }),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  uploadStream: vi.fn().mockResolvedValue('k'),
  generateThumbnailBuffer: vi.fn().mockResolvedValue(Buffer.from('thumb')),
  createMediaPresignedPost: vi.fn().mockResolvedValue({ url: 'https://s3.invalid', fields: {} }),
}));

vi.mock('../../services/queue.service', () => ({
  enqueueDetectJob: vi.fn(async (d: any) => queueCalls.push(d)),
  enqueueIngestJob: vi.fn(async (d: any) => queueCalls.push(d)),
}));

vi.mock('../../services/audit.service', () => ({
  logSightingAudit: vi.fn().mockResolvedValue(undefined),
  getSightingAuditTrail: vi.fn().mockResolvedValue([]),
  generateProjectProvenanceCertificate: vi.fn().mockResolvedValue({ certificate_id: 'cert-1' }),
}));

vi.mock('../../services/events.service', () => ({
  publishProjectEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../services/taxonomy.service', () => ({
  getOrCreateSpecies: vi.fn().mockResolvedValue({ id: 'sp-1' }),
}));

vi.mock('../../services/sequence.service', () => ({
  assignRealtimeSequence: vi.fn().mockResolvedValue(null),
}));

import * as ctrl from '../sightings.controller';

function makeRes() {
  const headers: Record<string, string> = {};
  const res: any = {
    statusCode: 200,
    body: undefined,
    headers,
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    json(b: any) {
      this.body = b;
      return this;
    },
    send(b?: any) {
      this.body = b;
      return this;
    },
  };
  return res;
}

describe('sightings.controller characterization suite (pre/post refactor contract)', () => {
  beforeEach(() => {
    queueCalls.length = 0;
  });

  it('exposes every expected route handler export', () => {
    const requiredExports = [
      'getSightings',
      'getNeedsReviewSightings',
      'getMediaUrl',
      'batchMediaUrls',
      'getAuditTrail',
      'getProvenanceCertificate',
      'requestSightingUploadUrl',
      'confirmSightingUpload',
      'uploadMedia',
      'createManualSighting',
      'copySighting',
      'assignTag',
      'removeTag',
      'verifySighting',
      'updateSighting',
      'deleteSighting',
      'bulkMoveSightings',
      'bulkTagSightings',
      'autoVerifySightings',
      'rescanSighting',
      'triageHumanActivity',
      'exportSightings',
    ];
    for (const fn of requiredExports) {
      expect(typeof (ctrl as Record<string, unknown>)[fn], `missing export ${fn}`).toBe('function');
    }
  });

  it('getSightings returns paginated shape with resolved mediaUrl and tags', async () => {
    const res = makeRes();
    await ctrl.getSightings(
      { params: { projectId: PROJECT_ID }, query: { limit: '10', offset: '0' }, user: { id: 'u1' }, userRole: 'researcher' } as any,
      res,
      vi.fn()
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].mediaUrl).toBe('https://example.invalid/media');
    expect(res.body.pagination).toEqual({ limit: 10, offset: 0, returned: 1, hasMore: false });
  });

  it('autoVerifySightings supports dry_run preview without mutating', async () => {
    const res = makeRes();
    await ctrl.autoVerifySightings(
      { params: { projectId: PROJECT_ID }, body: { min_confidence: 0.8, dry_run: true }, user: { id: 'u1' } } as any,
      res,
      vi.fn()
    );
    expect(res.body.dry_run).toBe(true);
    expect(res.body.eligible_count).toBe(1);
    expect(res.body.eligible_ids).toEqual([SIGHTING_ID]);
  });

  it('rescanSighting re-enqueues sighting into BullMQ', async () => {
    const res = makeRes();
    await ctrl.rescanSighting(
      { params: { projectId: PROJECT_ID, sightingId: SIGHTING_ID }, user: { id: 'u1' } } as any,
      res,
      vi.fn()
    );
    expect(res.body.success).toBe(true);
    expect(queueCalls).toHaveLength(1);
    expect(queueCalls[0].sightingId).toBe(SIGHTING_ID);
  });

  it('exportSightings generates GeoJSON FeatureCollection with CRS metadata', async () => {
    const res = makeRes();
    await ctrl.exportSightings(
      { params: { projectId: PROJECT_ID }, query: { format: 'geojson' }, user: { id: 'u1' }, userRole: 'researcher' } as any,
      res,
      vi.fn()
    );
    expect(res.headers['Content-Type']).toContain('application/geo+json');
    const parsed = JSON.parse(res.body);
    expect(parsed.type).toBe('FeatureCollection');
    expect(parsed.features).toHaveLength(1);
    expect(parsed.features[0].properties.species).toBe('chital');
  });
});
