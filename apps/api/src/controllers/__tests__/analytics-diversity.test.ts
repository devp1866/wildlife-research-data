import { describe, it, expect, vi, beforeEach } from 'vitest';

let mockSightings: any[] = [];

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'sightings') {
        return {
          select: (_sel?: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) {
              return { eq: async () => ({ count: mockSightings.length, error: null }) };
            }
            return {
              eq: async () => ({ data: mockSightings, error: null }),
            };
          },
        };
      }
      return {
        select: (_sel?: string, opts?: { count?: string; head?: boolean }) => ({
          eq: async () => (opts?.head ? { count: 1, error: null } : { data: [], error: null }),
        }),
      };
    },
  },
}));

import { clearAnalyticsCache, getProjectAnalytics } from '../analytics.controller';

describe('analytics biodiversity diversity indices (Shannon H\' and Pielou J)', () => {
  beforeEach(() => {
    clearAnalyticsCache();
    mockSightings = [];
  });

  function callAnalytics(projectId: string) {
    return new Promise<any>((resolve, reject) => {
      const res: any = {
        setHeader: vi.fn(),
        json: (payload: any) => resolve(payload),
      };
      getProjectAnalytics({ params: { projectId }, query: {} } as any, res, reject);
    });
  }

  it('computes exact Shannon H\' = ln(2) and Pielou J = 1 for two equally abundant species', async () => {
    mockSightings = [
      { id: '1', status: 'verified', species: { common_name: 'tiger' }, metadata: {}, location: {}, created_at: '2026-01-01T00:00:00Z' },
      { id: '2', status: 'verified', species: { common_name: 'tiger' }, metadata: {}, location: {}, created_at: '2026-01-01T00:00:00Z' },
      { id: '3', status: 'verified', species: { common_name: 'leopard' }, metadata: {}, location: {}, created_at: '2026-01-02T00:00:00Z' },
      { id: '4', status: 'verified', species: { common_name: 'leopard' }, metadata: {}, location: {}, created_at: '2026-01-02T00:00:00Z' },
    ];
    const result = await callAnalytics('p-even');
    expect(result.biodiversity.speciesRichness).toBe(2);
    expect(result.biodiversity.shannonIndex).toBeCloseTo(Math.LN2, 3);
    expect(result.biodiversity.pielouEvenness).toBe(1);
    expect(result.biodiversity.totalIdentified).toBe(4);
  });

  it('handles empty and single-species datasets safely without NaN', async () => {
    const empty = await callAnalytics('p-empty');
    expect(empty.biodiversity.shannonIndex).toBe(0);
    expect(empty.biodiversity.pielouEvenness).toBe(0);

    clearAnalyticsCache();
    mockSightings = [
      { id: '1', status: 'verified', species: { common_name: 'tiger' }, metadata: {}, location: null, created_at: '2026-01-01T00:00:00Z' },
    ];
    const single = await callAnalytics('p-single');
    expect(single.biodiversity.shannonIndex).toBe(0);
    expect(single.biodiversity.pielouEvenness).toBe(1);
  });
});
