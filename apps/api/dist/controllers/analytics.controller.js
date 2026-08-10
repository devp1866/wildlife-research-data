"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getProjectAnalytics = void 0;
const supabase_1 = require("../db/supabase");
const getProjectAnalytics = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { camera_id, location_status } = req.query;
        const applyFilters = (query) => {
            let q = query.eq('project_id', projectId);
            if (camera_id) {
                if (camera_id === 'unlinked') {
                    q = q.is('camera_id', null);
                }
                else {
                    q = q.eq('camera_id', camera_id);
                }
            }
            if (location_status) {
                if (location_status === 'has_location') {
                    q = q.not('location', 'is', null);
                }
                else if (location_status === 'no_location') {
                    q = q.is('location', null);
                }
            }
            return q;
        };
        // 1. Total Sightings
        const { count: totalSightings, error: totalError } = await applyFilters(supabase_1.supabase.from('sightings').select('*', { count: 'exact', head: true }));
        if (totalError)
            throw totalError;
        // 2. Status Breakdown
        const statuses = ['needs_review', 'verified', 'auto_tagged', 'ml_failed'];
        const statusCounts = {};
        for (const status of statuses) {
            const { count, error } = await applyFilters(supabase_1.supabase.from('sightings').select('*', { count: 'exact', head: true })).eq('status', status);
            if (!error && count !== null)
                statusCounts[status] = count;
        }
        // 3. Species distribution & Time Series
        const { data: sightings, error: sightingsError } = await applyFilters(supabase_1.supabase.from('sightings').select('metadata, status, created_at'))
            .neq('status', 'empty')
            .neq('status', 'processing')
            .neq('status', 'unprocessed')
            .neq('status', 'ml_failed');
        if (sightingsError)
            throw sightingsError;
        const speciesCounts = {};
        const timeSeries = {};
        if (sightings) {
            sightings.forEach((s) => {
                const species = s.metadata?.classification?.species;
                if (species) {
                    speciesCounts[species] = (speciesCounts[species] || 0) + 1;
                }
                if (s.created_at) {
                    const day = new Date(s.created_at).toISOString().split('T')[0];
                    if (!timeSeries[day])
                        timeSeries[day] = { total: 0, verified: 0 };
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
    }
    catch (error) {
        next(error);
    }
};
exports.getProjectAnalytics = getProjectAnalytics;
