"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const species_controller_1 = require("../controllers/species.controller");
const projects_controller_1 = require("../controllers/projects.controller");
const auth_middleware_1 = require("../middleware/auth.middleware");
const supabase_1 = require("../db/supabase");
const router = (0, express_1.Router)();
// Projects
router.post('/projects', auth_middleware_1.authMiddleware, projects_controller_1.createProject);
// Get all projects the user is a member of
router.get('/projects', auth_middleware_1.authMiddleware, async (req, res) => {
    try {
        const { data, error } = await supabase_1.supabase
            .from('project_members')
            .select('role, projects(id, name, empty_frame_policy)')
            .eq('user_id', req.user.id);
        if (error)
            throw error;
        const projects = data.map((pm) => ({
            ...pm.projects,
            role: pm.role
        }));
        res.json(projects);
    }
    catch (err) {
        console.error("Error fetching projects:", err);
        res.status(500).json({ error: err.message });
    }
});
// Global species list requires authentication, but not a specific project role
router.get('/species', auth_middleware_1.authMiddleware, species_controller_1.getSpecies);
exports.default = router;
