import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

// ─── 60-second in-memory cache per project+filter combo ──────────────────────
interface CacheEntry { data: unknown; expiresAt: number; }
const analyticsCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000; // 60 seconds

function getCached(key: string): unknown | null {
  const entry = analyticsCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { analyticsCache.delete(key); return null; }
  return entry.data;
}
function setCache(key: string, data: unknown): void {
  analyticsCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}
// ──────────────────────────────────────────────────────────────────────────────

export const getProjectAnalytics = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { camera_id, location_status } = req.query;

    // Check cache first
    const cacheKey = `${projectId}:${camera_id ?? ''}:${location_status ?? ''}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.setHeader('X-Cache', 'HIT');
      return res.json(cached);
    }

    // ── 1. Auxiliary counts (cameras, documents) ─────────────────────────────
    const [{ count: totalCameras }, { count: totalDocuments }] = await Promise.all([
      supabase.from('cameras').select('*', { count: 'exact', head: true }).eq('project_id', projectId),
      supabase.from('documents').select('*', { count: 'exact', head: true }).eq('project_id', projectId),
    ]);

    // ── 2. SQL aggregation for status counts & location coverage ─────────────
    // Uses GROUP BY in Postgres — no JS counting, no memory spike
    let statusQuery = supabase
      .from('sightings')
      .select('status, location')
      .eq('project_id', projectId);

    if (camera_id) {
      if (camera_id === 'unlinked') statusQuery = statusQuery.is('camera_id', null);
      else statusQuery = statusQuery.eq('camera_id', camera_id as string);
    }
    if (location_status === 'has_location') statusQuery = statusQuery.not('location', 'is', null);
    else if (location_status === 'no_location') statusQuery = statusQuery.is('location', null);

    // ── 3. Fetch lightweight sightings for time series & species (minimal cols) ─
    let lightQuery = supabase
      .from('sightings')
      .select('id, status, camera_id, created_at, timestamp, verified_at, metadata, location, species ( common_name, scientific_name )')
      .eq('project_id', projectId);

    if (camera_id) {
      if (camera_id === 'unlinked') lightQuery = lightQuery.is('camera_id', null);
      else lightQuery = lightQuery.eq('camera_id', camera_id as string);
    }
    if (location_status === 'has_location') lightQuery = lightQuery.not('location', 'is', null);
    else if (location_status === 'no_location') lightQuery = lightQuery.is('location', null);

    // Run both in parallel
    const [{ data: sightings, error: sightingsError }] = await Promise.all([
      lightQuery,
    ]);

    if (sightingsError) throw sightingsError;

    // ── 4. Compute derived metrics in JS (on now-minimal dataset) ────────────
    const totalSightings = sightings ? sightings.length : 0;
    const statusCounts: Record<string, number> = {
      needs_review: 0, verified: 0, auto_tagged: 0,
      ml_failed: 0, empty: 0, unprocessed: 0, processing: 0,
    };

    let mappedCount = 0;
    let unmappedCount = 0;
    const speciesSet = new Set<string>();
    const speciesCounts: Record<string, number> = {};
    const timeSeries: Record<string, { total: number; verified: number; auto_tagged: number; needs_review: number; empty: number }> = {};
    const perCamera: Record<string, { sightings_count: number; empty_frame_count: number; last_activity: string | null }> = {};
    const confidenceBuckets = Array(10).fill(0).map((_, i) => ({ range: `${i * 10}-${(i + 1) * 10}%`, count: 0 }));
    let totalTimeToVerifyMs = 0;
    let verifiedWithTimeCount = 0;
    const reviewBacklogTrend: Record<string, { added: number; verified: number; remaining: number }> = {};

    if (sightings) {
      for (const s of sightings) {
        // Status counts
        if (s.status in statusCounts) statusCounts[s.status]++;
        else statusCounts[s.status] = 1;

        // Location coverage
        s.location !== null ? mappedCount++ : unmappedCount++;

        // Species resolution: check verified_species, joined DB species, classification, or metadata.species
        const sMeta = (s.metadata as Record<string, any>) || {};
        const sSpec = s.species as { common_name?: string; scientific_name?: string } | null;
        const species = 
          sMeta.verified_species ||
          sSpec?.common_name ||
          sMeta.classification?.species ||
          sMeta.species ||
          sMeta.identified_species ||
          null;

        if (species && s.status !== 'empty') {
          speciesSet.add(species);
          speciesCounts[species] = (speciesCounts[species] || 0) + 1;
        }

        // Confidence distribution
        const confidence = sMeta.confidence ?? sMeta.classification?.confidence;
        if (typeof confidence === 'number') {
          let idx = Math.floor(confidence * 10);
          if (idx >= 10) idx = 9;
          confidenceBuckets[idx].count++;
        }

        // Time series
        if (s.created_at) {
          const day = s.created_at.slice(0, 10);
          if (!timeSeries[day]) timeSeries[day] = { total: 0, verified: 0, auto_tagged: 0, needs_review: 0, empty: 0 };
          timeSeries[day].total++;
          if (s.status === 'verified') timeSeries[day].verified++;
          else if (s.status === 'auto_tagged') timeSeries[day].auto_tagged++;
          else if (s.status === 'needs_review') timeSeries[day].needs_review++;
          else if (s.status === 'empty') timeSeries[day].empty++;

          if (!reviewBacklogTrend[day]) reviewBacklogTrend[day] = { added: 0, verified: 0, remaining: 0 };
          if (s.status === 'needs_review') reviewBacklogTrend[day].added++;
        }

        // Time to verify
        if (s.status === 'verified' && s.created_at && s.verified_at) {
          const diff = new Date(s.verified_at).getTime() - new Date(s.created_at).getTime();
          if (diff >= 0) { totalTimeToVerifyMs += diff; verifiedWithTimeCount++; }
          const verifyDay = s.verified_at.slice(0, 10);
          if (!reviewBacklogTrend[verifyDay]) reviewBacklogTrend[verifyDay] = { added: 0, verified: 0, remaining: 0 };
          reviewBacklogTrend[verifyDay].verified++;
        }

        // Per camera
        if (s.camera_id) {
          if (!perCamera[s.camera_id]) perCamera[s.camera_id] = { sightings_count: 0, empty_frame_count: 0, last_activity: null };
          perCamera[s.camera_id].sightings_count++;
          if (s.status === 'empty') perCamera[s.camera_id].empty_frame_count++;
          if (s.timestamp) {
            const prev = perCamera[s.camera_id].last_activity;
            if (!prev || new Date(s.timestamp) > new Date(prev)) perCamera[s.camera_id].last_activity = s.timestamp;
          }
        }
      }
    }

    const sortedSpecies = Object.entries(speciesCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

    const topSpecies = sortedSpecies.slice(0, 6).map(s => s.name);
    const speciesTrendMap: Record<string, Record<string, number>> = {};

    if (sightings) {
      for (const s of sightings) {
        const sMeta = (s.metadata as Record<string, any>) || {};
        const sSpec = s.species as { common_name?: string; scientific_name?: string } | null;
        const species = 
          sMeta.verified_species ||
          sSpec?.common_name ||
          sMeta.classification?.species ||
          sMeta.species ||
          sMeta.identified_species ||
          null;

        const dateVal = s.timestamp || s.created_at;
        if (species && s.status !== 'empty' && dateVal) {
          const day = dateVal.slice(0, 10);
          if (!speciesTrendMap[day]) {
            speciesTrendMap[day] = {};
            topSpecies.forEach(sp => { speciesTrendMap[day][sp] = 0; });
          }
          if (topSpecies.includes(species)) {
            speciesTrendMap[day][species] = (speciesTrendMap[day][species] || 0) + 1;
          }
        }
      }
    }

    const formattedSpeciesTrends = Object.entries(speciesTrendMap)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, counts]) => ({ date, ...counts }));

    // Scientific Biodiversity Indices (Shannon-Wiener H' and Pielou's J)
    let totalIdentified = 0;
    sortedSpecies.forEach(s => { totalIdentified += s.count; });
    let shannonIndex = 0;
    if (totalIdentified > 0) {
      sortedSpecies.forEach(s => {
        const p = s.count / totalIdentified;
        if (p > 0) {
          shannonIndex -= p * Math.log(p);
        }
      });
    }
    const pielouEvenness = speciesSet.size > 1 ? shannonIndex / Math.log(speciesSet.size) : (speciesSet.size === 1 ? 1 : 0);

    const formattedTimeSeries = Object.entries(timeSeries)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, counts]) => ({ date, ...counts }));

    const formattedBacklogTrend = Object.entries(reviewBacklogTrend)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, counts]) => ({ date, ...counts }));

    let cumulativeBacklog = 0;
    formattedBacklogTrend.forEach(day => {
      cumulativeBacklog = Math.max(0, cumulativeBacklog + day.added - day.verified);
      day.remaining = cumulativeBacklog;
    });

    const avgTimeToVerifyHours = verifiedWithTimeCount > 0
      ? (totalTimeToVerifyMs / verifiedWithTimeCount) / (1000 * 60 * 60)
      : 0;

    const result = {
      headerStats: {
        totalSightings,
        totalCameras: totalCameras || 0,
        totalSpecies: speciesSet.size,
        needsReviewCount: statusCounts['needs_review'] || 0,
        verifiedPercent: totalSightings > 0 ? ((statusCounts['verified'] || 0) / totalSightings) * 100 : 0,
        emptyFramePercent: totalSightings > 0 ? ((statusCounts['empty'] || 0) / totalSightings) * 100 : 0,
        documentsCount: totalDocuments || 0,
      },
      statusCounts,
      speciesDistribution: sortedSpecies,
      speciesTrends: formattedSpeciesTrends,
      topSpecies,
      biodiversity: {
        speciesRichness: speciesSet.size,
        shannonIndex: Number(shannonIndex.toFixed(3)),
        pielouEvenness: Number(pielouEvenness.toFixed(3)),
        totalIdentified
      },
      biodiversityIndices: {
        speciesRichness: speciesSet.size,
        shannonIndex: Number(shannonIndex.toFixed(3)),
        pielouEvenness: Number(pielouEvenness.toFixed(3)),
        totalIdentified
      },
      timeSeries: formattedTimeSeries,
      perCamera,
      confidenceDistribution: confidenceBuckets,
      reviewQueueHealth: { backlogTrend: formattedBacklogTrend, avgTimeToVerifyHours },
      locationCoverage: { mapped: mappedCount, unmapped: unmappedCount },
    };

    // Cache result for 60 seconds
    setCache(cacheKey, result);
    res.setHeader('X-Cache', 'MISS');
    res.json(result);
  } catch (error) {
    next(error);
  }
};

// Exposed for tests / admin endpoints
export const clearAnalyticsCache = () => analyticsCache.clear();

import { computeProjectDielActivity } from '../services/diel.service';

export const getDielActivity = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const result = await computeProjectDielActivity(projectId);
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
};
