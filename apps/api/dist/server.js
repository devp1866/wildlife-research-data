"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const supabase_1 = require("./db/supabase");
const storage_service_1 = require("./services/storage.service");
const queue_service_1 = require("./services/queue.service");
const error_middleware_1 = require("./middleware/error.middleware");
const auth_middleware_1 = require("./middleware/auth.middleware");
const rbac_middleware_1 = require("./middleware/rbac.middleware");
const project_routes_1 = __importDefault(require("./routes/project.routes"));
const global_routes_1 = __importDefault(require("./routes/global.routes"));
const detect_species_worker_1 = require("./jobs/detect-species.worker");
dotenv_1.default.config();
const app = (0, express_1.default)();
const port = process.env.PORT || 3001;
app.use((0, cors_1.default)());
app.use(express_1.default.json());
// Public routes
app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
});
app.get('/test-connections', async (req, res) => {
    const results = {};
    try {
        const { data, error } = await supabase_1.supabase.from('projects').select('id').limit(1);
        results.supabase = error ? `Error: ${error.message}` : 'Connected';
    }
    catch (err) {
        results.supabase = `Error: ${err.message}`;
    }
    try {
        await (0, storage_service_1.testS3Connection)();
        results.s3 = 'Connected';
    }
    catch (err) {
        results.s3 = `Error: ${err.message}`;
    }
    try {
        await (0, queue_service_1.testQueueConnection)();
        results.redis = 'Connected';
    }
    catch (err) {
        results.redis = `Error: ${err.message}`;
    }
    res.json(results);
});
// Protected routes (apply auth middleware to everything below)
app.use('/api', auth_middleware_1.authMiddleware);
// Test Route for RBAC (Phase 1 Manual Test)
// Requires the user to have at least 'viewer' role on the project
app.get('/api/projects/:projectId/data', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher', 'viewer']), (req, res) => {
    res.json({
        message: 'Access granted to project data',
        projectId: req.params.projectId
    });
});
// Phase 2 Routes
app.use('/api', global_routes_1.default);
app.use('/api/projects/:projectId', project_routes_1.default);
// Centralized error handler MUST be the last middleware
app.use(error_middleware_1.errorMiddleware);
app.listen(port, () => {
    console.log(`API Gateway listening at http://localhost:${port}`);
    // Start the ML detection worker alongside the server
    (0, detect_species_worker_1.startDetectWorker)();
});
