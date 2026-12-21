import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PassThrough } from 'node:stream';
import zlib from 'node:zlib';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const CAM_ID = '20000000-0000-4000-8000-000000000002';

const mockSightings = [
  {
    id: 's1',
    camera_id: CAM_ID,
    species_id: 'sp-tiger',
    s3_object_key: 'projects/p/1.jpg',
    location: null,
    timestamp: '2026-03-15T03:00:00.000Z', // 08:30 IST
    created_at: '2026-03-15T03:00:00.000Z',
    verified_at: null,
    status: 'auto_tagged',
    metadata: {
      original_filename: 'burst1.jpg',
      classification: { species: 'Panthera tigris', confidence: 0.94 },
      model_provenance: {
        detector: { name: 'MegaDetector/MDV6-yolov10-e', version: '1.3.0' },
        classifier: { name: 'SpeciesNet', version: '5.0.5' },
      },
    },
    species: { id: 'sp-tiger', common_name: 'tiger', scientific_name: 'Panthera tigris', conservation_status: 'EN', is_sensitive: true },
  },
  {
    id: 's2',
    camera_id: CAM_ID,
    species_id: 'sp-tiger',
    s3_object_key: 'projects/p/2.jpg',
    location: null,
    timestamp: '2026-03-15T03:00:25.000Z', // 25s later -> same burst
    created_at: '2026-03-15T03:00:25.000Z',
    verified_at: null,
    status: 'auto_tagged',
    metadata: { original_filename: 'burst2.jpg' },
    species: { id: 'sp-tiger', common_name: 'tiger', scientific_name: 'Panthera tigris', conservation_status: 'EN', is_sensitive: true },
  },
  {
    id: 's3',
    camera_id: CAM_ID,
    species_id: 'sp-tiger',
    s3_object_key: 'projects/p/3.jpg',
    location: null,
    timestamp: '2026-03-15T03:45:00.000Z', // 45 min later -> new independent encounter
    created_at: '2026-03-15T03:45:00.000Z',
    verified_at: null,
    status: 'auto_tagged',
    metadata: { original_filename: 'later.jpg' },
    species: { id: 'sp-tiger', common_name: 'tiger', scientific_name: 'Panthera tigris', conservation_status: 'EN', is_sensitive: true },
  },
];

const updatedMetas = new Map<string, any>();

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: PROJECT_ID, name: 'Kanha', description: 'Study', created_at: '2026-01-01T00:00:00.000Z', timezone: 'Asia/Kolkata' },
                error: null,
              }),
              maybeSingle: async () => ({
                data: { sensitive_species_overrides: { include_species_ids: [], exclude_species_ids: [] } },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'cameras') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: CAM_ID,
                  name: 'CAM-01',
                  location: '0101000020E6100000' + Buffer.from([
                    ...(() => { const b = Buffer.alloc(16); b.writeDoubleLE(77.2651, 0); b.writeDoubleLE(22.3364, 8); return b; })(),
                  ]).toString('hex'),
                  install_date: '2026-01-01T00:00:00.000Z',
                  created_at: '2026-01-01T00:00:00.000Z',
                  timezone: 'Asia/Kolkata',
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'sightings') {
        return {
          select: () => {
            const c: any = {
              eq: () => c,
              not: () => c,
              order: () => c,
              then: (resolve: any) => resolve({ data: mockSightings.map((s) => ({ ...s })), error: null }),
            };
            return c;
          },
          update: (payload: any) => ({
            eq: async (_c: string, id: string) => {
              updatedMetas.set(id, payload.metadata);
              return { error: null };
            },
          }),
        };
      }
      if (table === 'project_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                single: async () => ({ data: { role: 'viewer' }, error: null }),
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
      return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
    },
  },
}));

import { computeSequencesForProject } from '../sequence.service';
import { streamCamtrapDpPackage } from '../camtrap-dp.service';

function extractZipEntries(zipBuf: Buffer): Record<string, string> {
  const entries: Record<string, string> = {};
  let offset = 0;
  while (offset + 30 <= zipBuf.length && zipBuf.readUInt32LE(offset) === 0x04034b50) {
    const compression = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const name = zipBuf.toString('utf8', offset + 30, offset + 30 + nameLen);
    const dataStart = offset + 30 + nameLen + extraLen;
    // Handle data descriptor (flag bit 3) if compSize === 0
    if (compSize === 0) break;
    const raw = zipBuf.subarray(dataStart, dataStart + compSize);
    entries[name] = compression === 8 ? zlib.inflateRawSync(raw).toString('utf8') : raw.toString('utf8');
    offset = dataStart + compSize;
  }
  return entries;
}

describe('burst clustering & Camtrap DP export', () => {
  beforeEach(() => {
    updatedMetas.clear();
    process.env.OBFUSCATION_SECRET = 'z'.repeat(64);
  });

  it('groups captures within 60s into one burst and separates 30-min independent encounters', async () => {
    const res = await computeSequencesForProject(PROJECT_ID);
    expect(res.totalProcessed).toBe(3);
    expect(res.totalSequences).toBe(2);
    expect(res.independentEncounters).toBe(2);
    expect(updatedMetas.get('s1').sequence.burst_size).toBe(2);
    expect(updatedMetas.get('s1').sequence.is_independent).toBe(true);
    expect(updatedMetas.get('s2').sequence.is_independent).toBe(false);
    expect(updatedMetas.get('s3').sequence.is_independent).toBe(true);
  });

  it('emits Camtrap DP package with ISO offsets, model provenance, and redacted sensitive coordinates for viewers', async () => {
    const chunks: Buffer[] = [];
    const pass = new PassThrough();
    pass.on('data', (c) => chunks.push(c));
    await streamCamtrapDpPackage(PROJECT_ID, pass, { userId: 'viewer-1', userRole: 'viewer' });
    const zipBuf = Buffer.concat(chunks);
    expect(zipBuf.subarray(0, 4).readUInt32LE(0)).toBe(0x04034b50);

    // Archiver streams with data descriptors, so inflate entries from Central Directory!
    const entries: Record<string, string> = {};
    const eocdOffset = zipBuf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
    let pos = cdOffset;
    while (pos + 46 <= eocdOffset && zipBuf.readUInt32LE(pos) === 0x02014b50) {
      const method = zipBuf.readUInt16LE(pos + 10);
      const compSize = zipBuf.readUInt32LE(pos + 20);
      const nameLen = zipBuf.readUInt16LE(pos + 28);
      const extraLen = zipBuf.readUInt16LE(pos + 30);
      const commentLen = zipBuf.readUInt16LE(pos + 32);
      const localOffset = zipBuf.readUInt32LE(pos + 42);
      const name = zipBuf.toString('utf8', pos + 46, pos + 46 + nameLen);
      const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
      const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const raw = zipBuf.subarray(dataStart, dataStart + compSize);
      entries[name] = method === 8 ? zlib.inflateRawSync(raw).toString('utf8') : raw.toString('utf8');
      pos += 46 + nameLen + extraLen + commentLen;
    }

    expect(Object.keys(entries).sort()).toEqual(['datapackage.json', 'deployments.csv', 'media.csv', 'observations.csv']);
    expect(entries['observations.csv']).toContain('+05:30');
    expect(entries['observations.csv']).toContain('classifiedBy');
    expect(entries['observations.csv']).toContain('classificationTimestamp');
    expect(entries['observations.csv']).toContain('MegaDetector/MDV6-yolov10-e 1.3.0 + SpeciesNet 5.0.5');
    // Neither deployments.csv nor observations.csv should leak exact sensitive coords to viewer
    expect(entries['deployments.csv']).not.toContain('22.3364');
    expect(entries['deployments.csv']).not.toContain('77.2651');
    expect(entries['observations.csv']).not.toContain('22.3364');
    expect(entries['observations.csv']).not.toContain('77.2651');
  });
});
