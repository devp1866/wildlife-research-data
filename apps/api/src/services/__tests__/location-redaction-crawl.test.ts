import { describe, it, expect, vi, beforeEach } from 'vitest';
import zlib from 'node:zlib';
import express from 'express';
import request from 'supertest';
import ExcelJS from 'exceljs';

function readZipEntries(zipBuf: Buffer): Record<string, string> {
  const entries: Record<string, string> = {};
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    if (compSize > 0) {
      const slice = zipBuf.subarray(dataStart, dataStart + compSize);
      entries[name] = method === 8 ? zlib.inflateRawSync(slice).toString('utf8') : slice.toString('utf8');
      offset = dataStart + compSize;
    } else {
      // Data descriptor (bit 3) — scan for next local header or central directory
      const nextLocal = zipBuf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart);
      const nextCd = zipBuf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), dataStart);
      const boundary = [nextLocal, nextCd].filter((i) => i !== -1).sort((a, b) => a - b)[0];
      const ddOffset = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]), boundary);
      const end = ddOffset !== -1 ? ddOffset : boundary - 12;
      const slice = zipBuf.subarray(dataStart, end);
      entries[name] = method === 8 ? zlib.inflateRawSync(slice).toString('utf8') : slice.toString('utf8');
      offset = boundary;
    }
  }
  return entries;
}

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const CAMERA_ID = '20000000-0000-4000-8000-000000000002';
const SENSITIVE_SIGHTING_ID = '30000000-0000-4000-8000-000000000003';
const COMMON_SIGHTING_ID = '40000000-0000-4000-8000-000000000004';
const TIGER_SPECIES_ID = '50000000-0000-4000-8000-000000000005';
const DEER_SPECIES_ID = '60000000-0000-4000-8000-000000000006';

const SECRET_LAT = 22.336421;
const SECRET_LNG = 77.265189;
const COMMON_LAT = 21.123456;
const COMMON_LNG = 78.654321;

let currentUserId = 'viewer-user-id';
let currentUserRole = 'viewer';

const mockDb = {
  projects: [
    {
      id: PROJECT_ID,
      name: 'Kanha Reserve',
      description: 'Test reserve',
      created_at: '2026-01-01T00:00:00.000Z',
      org_id: 'org-1',
      sensitive_species_overrides: { include_species_ids: [], exclude_species_ids: [] },
    },
  ],
  project_members: [
    { project_id: PROJECT_ID, user_id: 'viewer-user-id', role: 'viewer' },
    { project_id: PROJECT_ID, user_id: 'researcher-user-id', role: 'researcher' },
  ],
  permission_overrides: [
    // Grant viewer download rights purely to prove exports still redact coordinates!
    { project_id: PROJECT_ID, user_id: 'viewer-user-id', permission_key: 'sightings.download', effect: 'grant' },
  ],
  cameras: [
    {
      id: CAMERA_ID,
      project_id: PROJECT_ID,
      name: 'CAM-01',
      location: { type: 'Point', coordinates: [SECRET_LNG, SECRET_LAT] },
      install_date: '2026-01-01T00:00:00.000Z',
      created_at: '2026-01-01T00:00:00.000Z',
      is_demo: false,
      has_sensitive_species: true,
    },
  ],
  sightings: [
    {
      id: SENSITIVE_SIGHTING_ID,
      project_id: PROJECT_ID,
      camera_id: CAMERA_ID,
      folder_id: null,
      species_id: TIGER_SPECIES_ID,
      s3_object_key: `projects/${PROJECT_ID}/tiger.jpg`,
      location: { type: 'Point', coordinates: [SECRET_LNG, SECRET_LAT] },
      location_source: 'camera',
      timestamp: '2026-02-01T10:00:00.000Z',
      created_at: '2026-02-01T10:00:00.000Z',
      status: 'needs_review',
      notes: 'Sensitive tiger observation',
      metadata: { original_filename: 'tiger.jpg', classification: { species: 'Panthera tigris', confidence: 0.95 } },
      species: {
        id: TIGER_SPECIES_ID,
        common_name: 'tiger',
        scientific_name: 'Panthera tigris',
        conservation_status: 'EN',
        is_sensitive: true,
      },
      cameras: {
        id: CAMERA_ID,
        name: 'CAM-01',
        location: { type: 'Point', coordinates: [SECRET_LNG, SECRET_LAT] },
        is_demo: false,
      },
      sighting_tags: [],
    },
    {
      id: COMMON_SIGHTING_ID,
      project_id: PROJECT_ID,
      camera_id: null,
      folder_id: null,
      species_id: DEER_SPECIES_ID,
      s3_object_key: `projects/${PROJECT_ID}/deer.jpg`,
      location: { type: 'Point', coordinates: [COMMON_LNG, COMMON_LAT] },
      location_source: 'manual',
      timestamp: '2026-02-02T10:00:00.000Z',
      created_at: '2026-02-02T10:00:00.000Z',
      status: 'verified',
      notes: 'Common deer',
      metadata: { original_filename: 'deer.jpg', classification: { species: 'Axis axis', confidence: 0.9 } },
      species: {
        id: DEER_SPECIES_ID,
        common_name: 'chital',
        scientific_name: 'Axis axis',
        conservation_status: 'LC',
        is_sensitive: false,
      },
      cameras: null,
      sighting_tags: [],
    },
  ],
  folders: [],
  tags: [],
  sighting_audit_logs: [
    {
      id: 'audit-1',
      sighting_id: SENSITIVE_SIGHTING_ID,
      project_id: PROJECT_ID,
      user_id: 'researcher-user-id',
      user_email: 'r@example.com',
      action: 'update_location',
      previous_state: { location: `POINT(${SECRET_LNG} ${SECRET_LAT})`, lat: SECRET_LAT, lng: SECRET_LNG },
      new_state: { location: `POINT(${SECRET_LNG} ${SECRET_LAT})`, lat: SECRET_LAT, lng: SECRET_LNG },
      reason: 'Adjusted pin',
      timestamp: '2026-02-01T11:00:00.000Z',
    },
  ],
  sighting_comments: [],
  documents: [],
};

function makeQuery(table: keyof typeof mockDb) {
  let rows = [...(mockDb[table] || [])] as Record<string, any>[];
  let isSingle = false;
  let isMaybeSingle = false;
  let countMode = false;
  let headMode = false;

  const q: any = {
    select(_sel?: string, opts?: { count?: string; head?: boolean }) {
      if (opts?.count) countMode = true;
      if (opts?.head) headMode = true;
      return q;
    },
    eq(col: string, val: any) {
      rows = rows.filter((r) => r[col] === val);
      return q;
    },
    neq(col: string, val: any) {
      rows = rows.filter((r) => r[col] !== val);
      return q;
    },
    in(col: string, vals: any[]) {
      rows = rows.filter((r) => vals.includes(r[col]));
      return q;
    },
    not(col: string, _op: string, val: any) {
      if (val === null) rows = rows.filter((r) => r[col] !== null && r[col] !== undefined);
      return q;
    },
    is(col: string, val: any) {
      if (val === null) rows = rows.filter((r) => r[col] === null || r[col] === undefined);
      return q;
    },
    filter() {
      return q;
    },
    order() {
      return q;
    },
    range(from: number, to: number) {
      rows = rows.slice(from, to + 1);
      return q;
    },
    limit(n: number) {
      rows = rows.slice(0, n);
      return q;
    },
    single() {
      isSingle = true;
      return q;
    },
    maybeSingle() {
      isMaybeSingle = true;
      return q;
    },
    insert() {
      return q;
    },
    then(resolve: any, reject?: any) {
      try {
        if (isSingle) {
          if (rows.length === 0) return resolve({ data: null, error: { message: 'Not found' } });
          return resolve({ data: rows[0], error: null });
        }
        if (isMaybeSingle) {
          return resolve({ data: rows[0] ?? null, error: null });
        }
        if (countMode && headMode) {
          return resolve({ data: null, count: rows.length, error: null });
        }
        return resolve({ data: rows, count: rows.length, error: null });
      } catch (err) {
        return reject ? reject(err) : Promise.reject(err);
      }
    },
  };
  return q;
}

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: keyof typeof mockDb) => makeQuery(table),
    rpc: vi.fn().mockResolvedValue({ data: { valid: true, row_count: 1, head_hash: '0'.repeat(64) }, error: null }),
  },
}));

vi.mock('../storage.service', () => ({
  getBatchPresignedUrls: vi.fn().mockResolvedValue({}),
  getPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid/signed.jpg'),
  getCachedPresignedDownloadUrl: vi.fn().mockResolvedValue('https://example.invalid/signed.jpg'),
  uploadObject: vi.fn().mockResolvedValue('key'),
  uploadStream: vi.fn().mockResolvedValue('key'),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  generateThumbnailBuffer: vi.fn().mockResolvedValue(Buffer.from('thumb')),
  testS3Connection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../queue.service', () => ({
  enqueueDetectJob: vi.fn().mockResolvedValue(undefined),
  enqueueIngestJob: vi.fn().mockResolvedValue(undefined),
  redisClient: { get: vi.fn(), set: vi.fn(), mget: vi.fn().mockResolvedValue([]), del: vi.fn(), publish: vi.fn().mockResolvedValue(1) },
  testQueueConnection: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../middleware/auth.middleware', () => ({
  authMiddleware: (req: any, _res: any, next: any) => {
    req.user = { id: currentUserId, email: `${currentUserRole}@example.com` };
    next();
  },
}));

import projectRoutes from '../../routes/project.routes';
import { authMiddleware } from '../../middleware/auth.middleware';
import { errorMiddleware } from '../../middleware/error.middleware';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api', authMiddleware);
  app.use('/api/projects/:projectId', projectRoutes);
  app.use(errorMiddleware);
  return app;
}

function assertNoExactSecretCoords(text: string, routeLabel: string) {
  expect(text, `${routeLabel} leaked exact latitude`).not.toContain('22.3364');
  expect(text, `${routeLabel} leaked exact longitude`).not.toContain('77.2651');
  expect(text, `${routeLabel} leaked exact rounded latitude`).not.toContain('22.336');
  expect(text, `${routeLabel} leaked exact rounded longitude`).not.toContain('77.265');
}

describe('(e) Location redaction crawl across all GET routes', () => {
  beforeEach(() => {
    process.env.OBFUSCATION_SECRET = 'c'.repeat(64);
    currentUserId = 'viewer-user-id';
    currentUserRole = 'viewer';
  });

  it('never leaks exact sensitive coordinates to a viewer across all GET endpoints', async () => {
    const app = buildApp();
    const base = `/api/projects/${PROJECT_ID}`;

    const jsonAndTextRoutes = [
      `${base}/sightings`,
      `${base}/sightings/needs-review`,
      `${base}/sightings/export?format=dwc`,
      `${base}/sightings/export?format=geojson`,
      `${base}/sightings/export?format=kml`,
      `${base}/map/sightings?bbox=77.0,22.0,78.0,23.0`,
      `${base}/map/sightings/${SENSITIVE_SIGHTING_ID}`,
      `${base}/map/sightings/geojson-export?bbox=77.0,22.0,78.0,23.0`,
      `${base}/cameras`,
      `${base}/provenance-certificate`,
      `${base}/sightings/${SENSITIVE_SIGHTING_ID}/audit-trail`,
    ];

    for (const url of jsonAndTextRoutes) {
      const res = await request(app).get(url);
      expect(res.status, `GET ${url} failed`).toBe(200);
      const bodyStr = res.text || JSON.stringify(res.body);
      assertNoExactSecretCoords(bodyStr, url);
    }

    // Excel export (binary xlsx)
    const xlsxRes = await request(app)
      .get(`${base}/sightings/export?format=xlsx`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);
    const sheetText: string[] = [];
    wb.eachSheet((ws) => {
      ws.eachRow((row) => sheetText.push(JSON.stringify(row.values)));
    });
    assertNoExactSecretCoords(sheetText.join('\n'), `${base}/sightings/export?format=xlsx`);

    // Camtrap DP zip export (binary zip)
    const zipRes = await request(app)
      .get(`${base}/sightings/export?format=camtrap-dp`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(zipRes.status).toBe(200);
    // Check raw/uncompressed markers (and verify deflated zip bytes don't contain plaintext either)
    assertNoExactSecretCoords((zipRes.body as Buffer).toString('latin1'), `${base}/sightings/export?format=camtrap-dp`);

    // (d) Verify camera marker, map, export, Camtrap DP, and certificate outputs all agree on one fuzzed place point
    const camRes = await request(app).get(`${base}/cameras`);
    const mapListRes = await request(app).get(`${base}/map/sightings?bbox=77.0,22.0,78.0,23.0`);
    const mapDetailRes = await request(app).get(`${base}/map/sightings/${SENSITIVE_SIGHTING_ID}`);
    const mapGeoRes = await request(app).get(`${base}/map/sightings/geojson-export?bbox=77.0,22.0,78.0,23.0`);
    const exportGeoRes = await request(app).get(`${base}/sightings/export?format=geojson`);
    const certRes = await request(app).get(`${base}/provenance-certificate`);

    const camCoords = camRes.body.data[0].location.coordinates;
    const mapPoint = mapListRes.body.data.find((p: { id: string }) => p.id === SENSITIVE_SIGHTING_ID);
    expect([mapPoint.lng, mapPoint.lat]).toEqual(camCoords);
    expect(mapDetailRes.body.data.location.coordinates).toEqual(camCoords);
    expect(mapDetailRes.body.data.cameras.location.coordinates).toEqual(camCoords);
    const mapGeoFeat = mapGeoRes.body.features.find((f: { properties: { id: string } }) => f.properties.id === SENSITIVE_SIGHTING_ID);
    expect(mapGeoFeat.geometry.coordinates).toEqual(camCoords);
    const exportGeoFeat = exportGeoRes.body.features.find((f: { properties: { id: string } }) => f.properties.id === SENSITIVE_SIGHTING_ID);
    expect(exportGeoFeat.geometry.coordinates).toEqual(camCoords);

    const zipEntries = readZipEntries(zipRes.body as Buffer);
    expect(zipEntries['deployments.csv']).toContain(`${camCoords[1].toFixed(6)},${camCoords[0].toFixed(6)}`);
    expect(zipEntries['observations.csv']).toContain(`${camCoords[1].toFixed(6)},${camCoords[0].toFixed(6)}`);

    expect(certRes.body.data.project.bounding_box_generalized).toBe(true);
    assertNoExactSecretCoords(JSON.stringify(certRes.body.data.project.bounding_box), `${base}/provenance-certificate bbox`);
  });

  it('still returns exact coordinates to a researcher with view_precise_location', async () => {
    currentUserId = 'researcher-user-id';
    currentUserRole = 'researcher';
    const app = buildApp();
    const res = await request(app).get(`/api/projects/${PROJECT_ID}/map/sightings/${SENSITIVE_SIGHTING_ID}`);
    expect(res.status).toBe(200);
    expect(res.body.data.location.coordinates).toEqual([SECRET_LNG, SECRET_LAT]);
    expect(res.body.data.is_obfuscated).toBe(false);
    expect(res.body.data.cameras.location.coordinates).toEqual([SECRET_LNG, SECRET_LAT]);
  });
});
