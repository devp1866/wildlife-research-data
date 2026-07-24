"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteTag = exports.updateTag = exports.createTag = exports.getTags = void 0;
const supabase_1 = require("../db/supabase");
const getTags = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { data, error } = await supabase_1.supabase
            .from('tags')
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
exports.getTags = getTags;
const createTag = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { name, color } = req.body;
        const { data, error } = await supabase_1.supabase
            .from('tags')
            .insert({ project_id: projectId, name, color: color || '#B5720B' })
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
exports.createTag = createTag;
const updateTag = async (req, res, next) => {
    try {
        const { projectId, tagId } = req.params;
        const { name, color } = req.body;
        const { data, error } = await supabase_1.supabase
            .from('tags')
            .update({ name, color, updated_at: new Date().toISOString() })
            .eq('id', tagId)
            .eq('project_id', projectId)
            .select()
            .single();
        if (error)
            throw error;
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.updateTag = updateTag;
const deleteTag = async (req, res, next) => {
    try {
        const { projectId, tagId } = req.params;
        const { error } = await supabase_1.supabase
            .from('tags')
            .delete()
            .eq('id', tagId)
            .eq('project_id', projectId);
        if (error)
            throw error;
        res.json({ success: true });
    }
    catch (error) {
        next(error);
    }
};
exports.deleteTag = deleteTag;
