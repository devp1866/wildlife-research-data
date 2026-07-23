import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getProjectAnalytics = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    // 1. Total Sightings
    const { count: totalSightings, error: totalError } = await supabase
      .from('sightings')
      .select('*', { count: 'exact', head: true })
      .eq('project_id', projectId);
    
    if (totalError) throw totalError;

    // 2. Status Breakdown
    // To get group by counts, we could use RPC or do a simple fetch if small.
    // For now, let's do individual count queries for the main statuses for simplicity.
    const statuses = ['needs_review', 'verified', 'auto_tagged', 'ml_failed'];
    const statusCounts: Record<string, number> = {};
    for (const status of statuses) {
      const { count, error } = await supabase
        .from('sightings')
        .select('*', { count: 'exact', head: true })
        .eq('project_id', projectId)
        .eq('status', status);
      if (!error && count !== null) statusCounts[status] = count;
    }

    // 3. Species distribution (using classification -> species inside JSONB)
    // Supabase JS doesn't support complex group by on JSONB easily without RPC.
    // Let's just fetch sightings with species set and group them in memory for now.
    // Only fetch necessary fields to minimize payload.
    const { data: sightings, error: sightingsError } = await supabase
      .from('sightings')
      .select('metadata, status, created_at')
      .eq('project_id', projectId)
      .neq('status', 'empty')
      .neq('status', 'processing')
      .neq('status', 'unprocessed')
      .neq('status', 'ml_failed');

    if (sightingsError) throw sightingsError;

    const speciesCounts: Record<string, number> = {};
    const timeSeries: Record<string, { total: number, verified: number }> = {};

    if (sightings) {
      sightings.forEach(s => {
        const species = s.metadata?.classification?.species;
        if (species) {
          speciesCounts[species] = (speciesCounts[species] || 0) + 1;
        }

        // Time series (group by day)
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

    // Sort species by count desc
    const sortedSpecies = Object.entries(speciesCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

    // Format time series as array sorted by date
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
