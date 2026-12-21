import { supabase } from '../db/supabase';
import { getLocalHourInZone, resolveEffectiveTimezone } from '../utils/time';

export type DielPatternCategory = 'Diurnal' | 'Nocturnal' | 'Crepuscular' | 'Cathemeral';

export interface HourlyBin {
  hour: number; // 0 to 23
  label: string; // '00:00', '01:00', etc.
  count: number;
  percentage: number;
  smoothedDensity: number;
  period: 'night' | 'dawn' | 'day' | 'dusk';
}

export interface SpeciesDielProfile {
  speciesId: string;
  species_id?: string;
  commonName: string;
  common_name?: string;
  scientificName: string;
  scientific_name?: string;
  conservationStatus: string | null;
  conservation_status?: string | null;
  totalSightings: number;
  total_sightings?: number;
  independentSightings: number;
  independent_sightings?: number;
  dielCategory: DielPatternCategory;
  diel_category?: DielPatternCategory;
  peakHour: number;
  peak_hour?: number;
  peakHourLabel: string;
  hourly: HourlyBin[];
  hourly_bins?: HourlyBin[];
  nightProportion: number;
  night_proportion?: number;
  dayProportion: number;
  day_proportion?: number;
  crepuscularProportion: number;
  crepuscular_proportion?: number;
}

export interface DielAnalysisResult {
  projectId: string;
  project_id?: string;
  totalSightingsAnalyzed: number;
  total_sightings_analyzed?: number;
  overallHourly: HourlyBin[];
  speciesProfiles: SpeciesDielProfile[];
  species_profiles?: SpeciesDielProfile[];
  topOverlapPairs: Array<{
    speciesA: string;
    speciesB: string;
    overlapCoefficient: number; // 0.0 to 1.0
    overlapPercentage: number;  // 0% to 100%
  }>;
}

/**
 * Returns time period tag for an hour (0-23) based on standard ecological brackets:
 *   Dawn: 05:00 - 07:00
 *   Day:  07:00 - 17:00
 *   Dusk: 17:00 - 20:00
 *   Night: 20:00 - 05:00
 */
function getPeriodForHour(hour: number): 'night' | 'dawn' | 'day' | 'dusk' {
  if (hour >= 5 && hour < 7) return 'dawn';
  if (hour >= 7 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'dusk';
  return 'night';
}

/**
 * Classifies biological activity pattern from 24h hourly bins.
 */
function classifyDielPattern(hourlyCounts: number[]): {
  category: DielPatternCategory;
  peakHour: number;
} {
  const total = hourlyCounts.reduce((a, b) => a + b, 0);
  if (total === 0) return { category: 'Cathemeral', peakHour: 12 };

  let dayCount = 0;
  let nightCount = 0;
  let crepuscularCount = 0;
  let peakHour = 0;
  let maxCount = -1;

  for (let h = 0; h < 24; h++) {
    const c = hourlyCounts[h];
    if (c > maxCount) {
      maxCount = c;
      peakHour = h;
    }
    const period = getPeriodForHour(h);
    if (period === 'day') dayCount += c;
    else if (period === 'night') nightCount += c;
    else if (period === 'dawn' || period === 'dusk') crepuscularCount += c;
  }

  const dayRatio = dayCount / total;
  const nightRatio = nightCount / total;
  const crepuscularRatio = crepuscularCount / total;

  if (dayRatio >= 0.55) return { category: 'Diurnal', peakHour };
  if (nightRatio >= 0.55) return { category: 'Nocturnal', peakHour };
  if (crepuscularRatio >= 0.35) return { category: 'Crepuscular', peakHour };
  return { category: 'Cathemeral', peakHour };
}

/**
 * Applies circular Gaussian kernel smoothing across 24 circular hourly bins.
 */
function smoothCircularBins(bins: number[]): number[] {
  const smoothed = new Array(24).fill(0);
  const kernel = [0.06, 0.24, 0.40, 0.24, 0.06]; // 5-point discrete Gaussian kernel

  for (let i = 0; i < 24; i++) {
    let sum = 0;
    for (let k = -2; k <= 2; k++) {
      const idx = (i + k + 24) % 24;
      sum += bins[idx] * kernel[k + 2];
    }
    smoothed[i] = Number(sum.toFixed(3));
  }
  return smoothed;
}

/**
 * Calculates temporal overlap coefficient Delta between two 24h normalized distributions.
 * Formula: Delta = sum(min(pA[h], pB[h]))
 */
export function calculateTemporalOverlap(distA: number[], distB: number[]): number {
  const sumA = distA.reduce((a, b) => a + b, 0);
  const sumB = distB.reduce((a, b) => a + b, 0);
  if (sumA === 0 || sumB === 0) return 0;

  const normA = distA.map((v) => v / sumA);
  const normB = distB.map((v) => v / sumB);

  let overlap = 0;
  for (let i = 0; i < 24; i++) {
    overlap += Math.min(normA[i], normB[i]);
  }
  return Number(overlap.toFixed(3));
}

/**
 * Computes 24-Hour Circadian Diel Activity Analysis for a project.
 */
export async function computeProjectDielActivity(projectId: string): Promise<DielAnalysisResult> {
  const [{ data: project }, { data: sightings, error }] = await Promise.all([
    supabase.from('projects').select('timezone').eq('id', projectId).maybeSingle(),
    supabase
      .from('sightings')
      .select(`
        id,
        timestamp,
        camera_id,
        species_id,
        metadata,
        cameras ( id, timezone ),
        species ( id, common_name, scientific_name, conservation_status )
      `)
      .eq('project_id', projectId)
      .not('timestamp', 'is', null),
  ]);

  const projectTimezone = resolveEffectiveTimezone((project as { timezone?: string | null } | null)?.timezone);

  if (error || !sightings || sightings.length === 0) {
    const emptyHourly: HourlyBin[] = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      count: 0,
      percentage: 0,
      smoothedDensity: 0,
      period: getPeriodForHour(h),
    }));
    return {
      projectId,
      totalSightingsAnalyzed: 0,
      overallHourly: emptyHourly,
      speciesProfiles: [],
      topOverlapPairs: [],
    };
  }

  // 1. Overall hourly tally
  const overallTally = new Array(24).fill(0);
  // Species-level tallies
  const speciesTallyMap = new Map<
    string,
    {
      counts: number[];
      species: { id: string; common_name?: string; scientific_name?: string; conservation_status?: string | null };
    }
  >();

  for (const s of sightings) {
    if (!s.timestamp) continue;
    const camTz = (s.cameras as { timezone?: string | null } | null)?.timezone;
    const metaTz = (s.metadata as { capture_time?: { timezone?: string } } | null)?.capture_time?.timezone;
    const effectiveTz = resolveEffectiveTimezone(camTz || metaTz, projectTimezone);
    const hour = getLocalHourInZone(s.timestamp, effectiveTz); // 0 to 23 in camera-local IANA timezone
    overallTally[hour]++;

    const sp = s.species as unknown as { id: string; common_name?: string; scientific_name?: string; conservation_status?: string | null } | null;
    if (sp && sp.id) {
      if (!speciesTallyMap.has(sp.id)) {
        speciesTallyMap.set(sp.id, {
          counts: new Array(24).fill(0),
          species: sp,
        });
      }
      speciesTallyMap.get(sp.id)!.counts[hour]++;
    }
  }

  const totalSightings = sightings.length;
  const smoothedOverall = smoothCircularBins(overallTally);
  const overallHourly: HourlyBin[] = overallTally.map((count, h) => ({
    hour: h,
    label: `${String(h).padStart(2, '0')}:00`,
    count,
    percentage: totalSightings > 0 ? Number(((count / totalSightings) * 100).toFixed(1)) : 0,
    smoothedDensity: smoothedOverall[h],
    period: getPeriodForHour(h),
  }));

  // 2. Build species diel profiles
  const speciesProfiles: SpeciesDielProfile[] = [];
  for (const [spId, item] of speciesTallyMap.entries()) {
    const spTotal = item.counts.reduce((a, b) => a + b, 0);
    if (spTotal < 1) continue;

    const { category, peakHour } = classifyDielPattern(item.counts);
    const smoothedSp = smoothCircularBins(item.counts);

    const nightCount = item.counts.filter((_, h) => h < 5 || h >= 20).reduce((a, b) => a + b, 0);
    const dayCount = item.counts.filter((_, h) => h >= 7 && h < 17).reduce((a, b) => a + b, 0);
    const crepCount = item.counts.filter((_, h) => (h >= 5 && h < 7) || (h >= 17 && h < 20)).reduce((a, b) => a + b, 0);

    const nightProp = spTotal > 0 ? Number((nightCount / spTotal).toFixed(2)) : 0;
    const dayProp = spTotal > 0 ? Number((dayCount / spTotal).toFixed(2)) : 0;
    const crepProp = spTotal > 0 ? Number((crepCount / spTotal).toFixed(2)) : 0;

    const hourly: HourlyBin[] = item.counts.map((cnt, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      count: cnt,
      percentage: Number(((cnt / spTotal) * 100).toFixed(1)),
      smoothedDensity: smoothedSp[h],
      period: getPeriodForHour(h),
    }));

    const commonName = item.species.common_name || 'Unknown Species';
    const scientificName = item.species.scientific_name || '';

    speciesProfiles.push({
      speciesId: spId,
      species_id: spId,
      commonName,
      common_name: commonName,
      scientificName,
      scientific_name: scientificName,
      conservationStatus: item.species.conservation_status || null,
      conservation_status: item.species.conservation_status || null,
      totalSightings: spTotal,
      total_sightings: spTotal,
      independentSightings: spTotal,
      independent_sightings: spTotal,
      dielCategory: category,
      diel_category: category,
      peakHour,
      peak_hour: peakHour,
      peakHourLabel: `${String(peakHour).padStart(2, '0')}:00`,
      hourly,
      hourly_bins: hourly,
      nightProportion: nightProp,
      night_proportion: nightProp,
      dayProportion: dayProp,
      day_proportion: dayProp,
      crepuscularProportion: crepProp,
      crepuscular_proportion: crepProp,
    });
  }

  // Sort species by total sightings descending
  speciesProfiles.sort((a, b) => b.totalSightings - a.totalSightings);

  // 3. Compute pairwise temporal overlap for top 5 species
  const topOverlapPairs: DielAnalysisResult['topOverlapPairs'] = [];
  const topSpecies = speciesProfiles.slice(0, 5);

  for (let i = 0; i < topSpecies.length; i++) {
    for (let j = i + 1; j < topSpecies.length; j++) {
      const spA = topSpecies[i];
      const spB = topSpecies[j];
      const countsA = spA.hourly.map((h) => h.count);
      const countsB = spB.hourly.map((h) => h.count);
      const coeff = calculateTemporalOverlap(countsA, countsB);

      topOverlapPairs.push({
        speciesA: spA.commonName,
        speciesB: spB.commonName,
        overlapCoefficient: coeff,
        overlapPercentage: Math.round(coeff * 100),
      });
    }
  }

  return {
    projectId,
    project_id: projectId,
    totalSightingsAnalyzed: totalSightings,
    total_sightings_analyzed: totalSightings,
    overallHourly,
    speciesProfiles,
    species_profiles: speciesProfiles,
    topOverlapPairs,
  };
}
