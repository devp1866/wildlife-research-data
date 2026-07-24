"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteProject = exports.updateProject = exports.createProject = void 0;
const supabase_1 = require("../db/supabase");
const createProject = async (req, res, next) => {
    try {
        const { name, description } = req.body;
        const userId = req.user.id;
        if (!name) {
            res.status(400).json({ error: { message: 'Project name is required' } });
            return;
        }
        // Ensure the user exists in public.users to satisfy foreign key constraints
        const { error: userUpsertError } = await supabase_1.supabase
            .from('users')
            .upsert({
            id: userId,
            email: req.user.email || '',
            full_name: req.user.user_metadata?.full_name || ''
        });
        if (userUpsertError)
            throw userUpsertError;
        // Find or create an organization for the user
        let orgId = req.body.org_id;
        if (!orgId) {
            const { data: existingOrgs, error: findOrgError } = await supabase_1.supabase.from('organizations').select('id').limit(1);
            if (findOrgError)
                throw findOrgError;
            if (existingOrgs && existingOrgs.length > 0) {
                orgId = existingOrgs[0].id;
            }
            else {
                const { data: newOrg, error: createOrgError } = await supabase_1.supabase.from('organizations').insert({ name: 'Default Org' }).select().single();
                if (createOrgError)
                    throw createOrgError;
                orgId = newOrg?.id;
            }
        }
        if (!orgId) {
            throw new Error('Failed to find or create an organization for the project');
        }
        // Insert into projects table
        const { data: project, error: projectError } = await supabase_1.supabase
            .from('projects')
            .insert({ org_id: orgId, name, description })
            .select()
            .single();
        if (projectError)
            throw projectError;
        // Insert into project_members table
        const { error: memberError } = await supabase_1.supabase
            .from('project_members')
            .insert({
            project_id: project.id,
            user_id: userId,
            role: 'admin',
        });
        if (memberError)
            throw memberError;
        res.status(201).json(project);
    }
    catch (error) {
        next(error);
    }
};
exports.createProject = createProject;
const updateProject = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { name, empty_frame_policy } = req.body;
        if (!name) {
            res.status(400).json({ error: { message: 'Project name is required' } });
            return;
        }
        const { data: project, error } = await supabase_1.supabase
            .from('projects')
            .update({ name, empty_frame_policy })
            .eq('id', projectId)
            .select()
            .single();
        if (error)
            throw error;
        res.json(project);
    }
    catch (error) {
        next(error);
    }
};
exports.updateProject = updateProject;
const deleteProject = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        // Supabase foreign keys should handle cascade, but let's just delete the project directly
        const { error } = await supabase_1.supabase
            .from('projects')
            .delete()
            .eq('id', projectId);
        if (error)
            throw error;
        res.status(204).send();
    }
    catch (error) {
        next(error);
    }
};
exports.deleteProject = deleteProject;
