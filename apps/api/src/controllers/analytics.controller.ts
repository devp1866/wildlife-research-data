import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getProjectAnalytics = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { camera_id, location_status } = req.query;

    const applyFilters = (query: any) => {
      let q = query.eq('project_id', projectId);
      if (camera_id) {
        if (camera_id === 'unlinked') {
          q = q.is('camera_id', null);
        } else {
          q = q.eq('camera_id', camera_id);
        }
      }
      if (location_status) {
        if (location_status === 'has_location') {
          q = q.not('location', 'is', null);
        } else if (location_status === 'no_location') {
          q = q.is('location', null);
        }
      }
      return q;
    };

    // 1. Fetch auxiliary counts
    const [{ count: totalCameras }, { count: totalDocuments }] = await Promise.all([
      supabase.from('cameras').select('*', { count: 'exact', head: true }).eq('project_id', projectId),
      supabase.from('documents').select('*', { count: 'exact', head: true }).eq('project_id', projectId)
    ]);

    // 2. Fetch all sightings lightweight
    const { data: sightings, error: sightingsError } = await applyFilters(
      supabase.from('sightings').select('id, status, camera_id, created_at, timestamp, verified_at, metadata, location')
    );

    if (sightingsError) throw sightingsError;

    // 3. Compute Metrics
    const totalSightings = sightings ? sightings.length : 0;
    const statusCounts: Record<string, number> = {
      needs_review: 0,
      verified: 0,
      auto_tagged: 0,
      ml_failed: 0,
      empty: 0,
      unprocessed: 0,
      processing: 0
    };

    let mappedCount = 0;
    let unmappedCount = 0;
    
    const speciesSet = new Set<string>();
    const speciesCounts: Record<string, number> = {};
    const timeSeries: Record<string, { total: number, verified: number, auto_tagged: number, needs_review: number, empty: number }> = {};
    const perCamera: Record<string, { sightings_count: number, empty_frame_count: number, last_activity: string | null }> = {};
    const confidenceBuckets = Array(10).fill(0).map((_, i) => ({ range: `${i * 10}-${(i + 1) * 10}%`, count: 0 }));
    
    let totalTimeToVerifyMs = 0;
    let verifiedWithTimeCount = 0;
    const reviewBacklogTrend: Record<string, { added: number, verified: number, remaining: number }> = {};

    if (sightings) {
      sightings.forEach((s: any) => {
        // Status & Location
        statusCounts[s.status] = (statusCounts[s.status] || 0) + 1;
        if (s.location !== null) {
          mappedCount++;
        } else {
          unmappedCount++;
        }

        // Species & Confidence
        const species = s.metadata?.classification?.species;
        if (species && s.status !== 'empty') {
          speciesSet.add(species);
          speciesCounts[species] = (speciesCounts[species] || 0) + 1;
        }

        const confidence = s.metadata?.confidence;
        if (typeof confidence === 'number') {
          let bucketIndex = Math.floor(confidence * 10);
          if (bucketIndex >= 10) bucketIndex = 9;
          confidenceBuckets[bucketIndex].count++;
        }

        // Time Series
        if (s.created_at) {
          const day = new Date(s.created_at).toISOString().split('T')[0];
          if (!timeSeries[day]) timeSeries[day] = { total: 0, verified: 0, auto_tagged: 0, needs_review: 0, empty: 0 };
          timeSeries[day].total++;
          if (s.status === 'verified') timeSeries[day].verified++;
          else if (s.status === 'auto_tagged') timeSeries[day].auto_tagged++;
          else if (s.status === 'needs_review') timeSeries[day].needs_review++;
          else if (s.status === 'empty') timeSeries[day].empty++;

          // Review Backlog
          if (!reviewBacklogTrend[day]) reviewBacklogTrend[day] = { added: 0, verified: 0, remaining: 0 };
          if (s.status === 'needs_review') {
            reviewBacklogTrend[day].added++;
          }
        }

        // Time to verify
        if (s.status === 'verified' && s.created_at && s.verified_at) {
          const created = new Date(s.created_at).getTime();
          const verified = new Date(s.verified_at).getTime();
          if (verified >= created) {
            totalTimeToVerifyMs += (verified - created);
            verifiedWithTimeCount++;
            
            // Log verification in trend
            const verifyDay = new Date(s.verified_at).toISOString().split('T')[0];
            if (!reviewBacklogTrend[verifyDay]) reviewBacklogTrend[verifyDay] = { added: 0, verified: 0, remaining: 0 };
            reviewBacklogTrend[verifyDay].verified++;
          }
        }

        // Per Camera
        if (s.camera_id) {
          if (!perCamera[s.camera_id]) perCamera[s.camera_id] = { sightings_count: 0, empty_frame_count: 0, last_activity: null };
          perCamera[s.camera_id].sightings_count++;
          if (s.status === 'empty') {
            perCamera[s.camera_id].empty_frame_count++;
          }
          if (s.timestamp) {
            if (!perCamera[s.camera_id].last_activity || new Date(s.timestamp) > new Date(perCamera[s.camera_id].last_activity!)) {
              perCamera[s.camera_id].last_activity = s.timestamp;
            }
          }
        }
      });
    }

    const sortedSpecies = Object.entries(speciesCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

    const formattedTimeSeries = Object.entries(timeSeries)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, counts]) => ({ date, ...counts }));

    // Calculate cumulative backlog
    const formattedBacklogTrend = Object.entries(reviewBacklogTrend)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, counts]) => ({ date, ...counts }));
    let cumulativeBacklog = 0;
    formattedBacklogTrend.forEach(day => {
      cumulativeBacklog += day.added;
      cumulativeBacklog -= day.verified;
      if (cumulativeBacklog < 0) cumulativeBacklog = 0;
      day.remaining = cumulativeBacklog;
    });

    const avgTimeToVerifyHours = verifiedWithTimeCount > 0 ? (totalTimeToVerifyMs / verifiedWithTimeCount) / (1000 * 60 * 60) : 0;

    res.json({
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
      timeSeries: formattedTimeSeries,
      perCamera,
      confidenceDistribution: confidenceBuckets,
      reviewQueueHealth: {
        backlogTrend: formattedBacklogTrend,
        avgTimeToVerifyHours
      },
      locationCoverage: {
        mapped: mappedCount,
        unmapped: unmappedCount
      }
    });
  } catch (error) {
    next(error);
  }
};
