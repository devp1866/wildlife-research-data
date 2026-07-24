"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCamera = exports.getCameras = void 0;
const supabase_1 = require("../db/supabase");
const getCameras = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { data, error } = await supabase_1.supabase
            .from('cameras')
            .select('*')
            .eq('project_id', projectId)
            .order('name');
        if (error)
            throw error;
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.getCameras = getCameras;
const createCamera = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { name, location, install_date } = req.body;
        // Convert lat/lng to PostGIS point if provided
        let locationPoint = null;
        if (location && location.lat && location.lng) {
            locationPoint = `POINT(${location.lng} ${location.lat})`;
        }
        const { data, error } = await supabase_1.supabase
            .from('cameras')
            .insert({ project_id: projectId, name, location: locationPoint, install_date })
            .select()
            .single();
        if (error)
            throw error;
        res.status(201).json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.createCamera = createCamera;
