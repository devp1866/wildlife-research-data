import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const speciesRows: Record<string, any>[] = [];
let mockGbifStatus: Record<string, { usageKey: number; canonical: string; iucn: string | null }> = {};

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table !== 'species') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
      }
      return {
        select: () => ({
          or: (expr: string) => ({
            maybeSingle: async () => {
              const m = expr.match(/common_name\.ilike\.([^,]+)/);
              const q = (m?.[1] || '').toLowerCase();
              const found = speciesRows.find((r) => r.common_name.toLowerCase() === q) ?? null;
              return { data: found, error: null };
            },
          }),
          ilike: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: speciesRows.find((r) => r.common_name.toLowerCase() === val.toLowerCase()) ?? null,
              error: null,
            }),
          }),
          then: (resolve: any) => resolve({ data: [...speciesRows], error: null }),
        }),
        insert: (row: Record<string, any>) => {
          const inserted = { id: `sp-${speciesRows.length + 1}`, is_sensitive: false, ...row };
          speciesRows.push(inserted);
          return {
            select: () => ({
              single: async () => ({ data: inserted, error: null }),
            }),
          };
        },
        update: (patch: Record<string, any>) => ({
          eq: async (_col: string, id: string) => {
            const idx = speciesRows.findIndex((r) => r.id === id);
            if (idx >= 0) {
              speciesRows[idx] = { ...speciesRows[idx], ...patch };
            }
            return { data: speciesRows[idx] ?? null, error: null };
          },
        }),
      };
    },
  },
}));

import {
  batchResolveDatabaseSpecies,
  getOrCreateSpecies,
} from '../taxonomy.service';
import {
  haversineDistanceMeters,
  redactPointForContext,
  type ProjectPrivacyContext,
} from '../location-privacy.service';

describe('taxonomy sensitivity propagation & trigger migration', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    speciesRows.length = 0;
    mockGbifStatus = {};
    process.env.OBFUSCATION_SECRET = 'd'.repeat(64);

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/v1/species/match')) {
        const name = new URL(url).searchParams.get('name') || '';
        const hit = mockGbifStatus[name];
        if (!hit) return new Response(JSON.stringify({ matchType: 'NONE' }), { status: 200 });
        return new Response(
          JSON.stringify({ usageKey: hit.usageKey, matchType: 'EXACT', canonicalName: hit.canonical }),
          { status: 200 }
        );
      }
      if (url.includes('/iucnRedListCategory')) {
        const hit = Object.values(mockGbifStatus).find((v) => url.includes(`/${v.usageKey}/`));
        return new Response(JSON.stringify({ code: hit?.iucn ?? null }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('sets is_sensitive = true when inserting a new EN species and fuzzes coordinates for viewers', async () => {
    mockGbifStatus['Test Endangered Cat'] = {
      usageKey: 1001,
      canonical: 'Felis testus',
      iucn: 'EN',
    };

    const created = await getOrCreateSpecies('Test Endangered Cat');
    expect(created.conservation_status).toBe('EN');
    expect(created.is_sensitive).toBe(true);
    expect(speciesRows[0].is_sensitive).toBe(true);

    const viewerCtx: ProjectPrivacyContext = {
      projectId: 'p1',
      canViewPreciseLocation: false,
      overrides: { include_species_ids: [], exclude_species_ids: [] },
      minRadiusM: 2000,
      maxRadiusM: 5000,
    };
    const origLat = 22.3364;
    const origLng = 77.2651;
    const redacted = redactPointForContext(
      { type: 'Point', coordinates: [origLng, origLat] },
      'cam-en-1',
      created,
      viewerCtx
    );
    expect(redacted.isObfuscated).toBe(true);
    expect(haversineDistanceMeters(origLat, origLng, redacted.lat!, redacted.lng!)).toBeGreaterThanOrEqual(2000);
  });

  it('sets is_sensitive = true when enriching a NULL-status species to CR and never flips true back to false', async () => {
    speciesRows.push({
      id: 'sp-null-1',
      common_name: 'test pangolin',
      scientific_name: 'Unknown Pangolin',
      conservation_status: null,
      is_sensitive: false,
    });
    mockGbifStatus['test pangolin'] = {
      usageKey: 2002,
      canonical: 'Manis testus',
      iucn: 'CR',
    };

    await getOrCreateSpecies('test pangolin');
    await vi.waitFor(() => {
      expect(speciesRows[0].conservation_status).toBe('CR');
      expect(speciesRows[0].is_sensitive).toBe(true);
    });

    // Batch enrichment with LC on an already-sensitive species must not reset is_sensitive to false
    speciesRows.push({
      id: 'sp-sens-2',
      common_name: 'protected fox',
      scientific_name: 'Unknown Fox',
      conservation_status: null,
      is_sensitive: true,
    });
    mockGbifStatus['protected fox'] = {
      usageKey: 3003,
      canonical: 'Vulpes testus',
      iucn: 'LC',
    };

    const res = await batchResolveDatabaseSpecies();
    expect(res.enriched).toBeGreaterThanOrEqual(1);
    const fox = speciesRows.find((r) => r.id === 'sp-sens-2');
    expect(fox?.conservation_status).toBe('LC');
    expect(fox?.is_sensitive).toBe(true);
  });

  it('defines idempotent BEFORE INSERT OR UPDATE OF conservation_status trigger without auto-clearing true', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../../../../supabase/migrations/20260101002000_species_sensitive_trigger.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain('BEFORE INSERT OR UPDATE OF conservation_status ON public.species');
    expect(sql).toContain("IN ('CR', 'EN', 'VU')");
    expect(sql).toContain('NEW.is_sensitive := true');
    expect(sql).not.toMatch(/NEW\.is_sensitive\s*:=\s*false/i);
    expect(sql).toContain('UPDATE public.species');
  });

  it('(i)-(ii) fails closed when GBIF fails (without persisting is_sensitive=true), then un-fuzzes after enrichment to LC', async () => {
    delete process.env.SENSITIVE_WHEN_STATUS_UNKNOWN;
    const origFetch = global.fetch;
    global.fetch = vi.fn(async () => {
      throw new Error('GBIF outage');
    }) as typeof fetch;

    const created = await getOrCreateSpecies('Mystery Antelope');
    expect(created.conservation_status).toBeNull();
    // Do NOT persist is_sensitive = true for unknown status
    expect(created.is_sensitive).toBe(false);

    const viewerCtx: ProjectPrivacyContext = {
      projectId: 'p-cold',
      canViewPreciseLocation: false,
      overrides: { include_species_ids: [], exclude_species_ids: [] },
      minRadiusM: 2000,
      maxRadiusM: 5000,
    };
    const origLat = 22.3364;
    const origLng = 77.2651;
    const fuzzed = redactPointForContext(
      { type: 'Point', coordinates: [origLng, origLat] },
      'cam-cold-1',
      created,
      viewerCtx
    );
    expect(fuzzed.isObfuscated).toBe(true);
    expect(haversineDistanceMeters(origLat, origLng, fuzzed.lat!, fuzzed.lng!)).toBeGreaterThanOrEqual(2000);

    // (ii) GBIF recovers and enriches species to LC -> viewer gets exact coordinates
    global.fetch = origFetch;
    mockGbifStatus['mystery antelope'] = {
      usageKey: 4004,
      canonical: 'Antilope mysterius',
      iucn: 'LC',
    };
    await batchResolveDatabaseSpecies();
    const enriched = speciesRows.find((r) => r.id === created.id)!;
    expect(enriched.conservation_status).toBe('LC');
    expect(enriched.is_sensitive).toBe(false);

    const afterEnrich = redactPointForContext(
      { type: 'Point', coordinates: [origLng, origLat] },
      'cam-cold-1',
      enriched,
      viewerCtx
    );
    expect(afterEnrich.isObfuscated).toBe(false);
    expect(afterEnrich.lat).toBe(origLat);
    expect(afterEnrich.lng).toBe(origLng);
  });

  it('(iii) flags Panthera pardus melas as is_sensitive=true via genus allow-list even when status is unknown', async () => {
    const created = await getOrCreateSpecies('Panthera pardus melas');
    expect(created.conservation_status).toBeNull();
    expect(created.is_sensitive).toBe(true);
  });
});
