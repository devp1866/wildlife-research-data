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

    // 1. Total Sightings
    const { count: totalSightings, error: totalError } = await applyFilters(
      supabase.from('sightings').select('*', { count: 'exact', head: true })
    );
    
    if (totalError) throw totalError;

    // 2. Status Breakdown
    const statuses = ['needs_review', 'verified', 'auto_tagged', 'ml_failed'];
    const statusCounts: Record<string, number> = {};
    for (const status of statuses) {
      const { count, error } = await applyFilters(
        supabase.from('sightings').select('*', { count: 'exact', head: true })
      ).eq('status', status);
      if (!error && count !== null) statusCounts[status] = count;
    }

    // 3. Species distribution & Time Series
    const { data: sightings, error: sightingsError } = await applyFilters(
      supabase.from('sightings').select('metadata, status, created_at')
    )
      .neq('status', 'empty')
      .neq('status', 'processing')
      .neq('status', 'unprocessed')
      .neq('status', 'ml_failed');

    if (sightingsError) throw sightingsError;

    const speciesCounts: Record<string, number> = {};
    const timeSeries: Record<string, { total: number, verified: number }> = {};

    if (sightings) {
      sightings.forEach((s: any) => {
        const species = s.metadata?.classification?.species;
        if (species) {
          speciesCounts[species] = (speciesCounts[species] || 0) + 1;
        }

        if (s.created_at) {
          const day = new Date(s.created_at).toISOString().split('T')[0];
          if (!timeSeries[day]) timeSeries[day] = { total: 0, verified: 0 };
          timeSeries[day].total += 1;
          if (s.status === 'verified') {
            timeSeries[day].verified += 1;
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

    res.json({
      totalSightings: totalSightings || 0,
      statusCounts,
      speciesDistribution: sortedSpecies,
      timeSeries: formattedTimeSeries
    });
  } catch (error) {
    next(error);
  }
};
