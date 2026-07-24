"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireProjectRole = void 0;
const error_middleware_1 = require("./error.middleware");
const supabase_1 = require("../db/supabase");
// Helper to determine the project ID for the current request
// It looks for projectId in req.params, then req.body, then req.query
const extractProjectId = (req) => {
    if (req.params.projectId)
        return req.params.projectId;
    if (req.body && req.body.projectId)
        return req.body.projectId;
    if (req.query && req.query.projectId)
        return req.query.projectId;
    return null;
};
const requireProjectRole = (allowedRoles) => {
    return async (req, res, next) => {
        try {
            if (!req.user || !req.user.id) {
                throw new error_middleware_1.APIError('User not authenticated', 'UNAUTHORIZED', 401);
            }
            const projectId = extractProjectId(req);
            if (!projectId) {
                throw new error_middleware_1.APIError('Project ID is required to authorize this request', 'MISSING_PROJECT_ID', 400);
            }
            // Check the project_members table for the specific project_id and user_id
            // We use the service_role client (supabase) to query the database since RLS might block normal users from seeing all members
            const { data, error } = await supabase_1.supabase
                .from('project_members')
                .select('role')
                .eq('project_id', projectId)
                .eq('user_id', req.user.id)
                .single();
            if (error || !data) {
                throw new error_middleware_1.APIError('You do not have access to this project', 'FORBIDDEN', 403);
            }
            if (!allowedRoles.includes(data.role)) {
                throw new error_middleware_1.APIError('You do not have the required permissions for this action', 'INSUFFICIENT_PERMISSIONS', 403);
            }
            // If authorized, proceed
            next();
        }
        catch (err) {
            next(err);
        }
    };
};
exports.requireProjectRole = requireProjectRole;
