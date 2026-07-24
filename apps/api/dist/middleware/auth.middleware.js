"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authMiddleware = void 0;
const supabase_1 = require("../db/supabase");
const error_middleware_1 = require("./error.middleware");
const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            throw new error_middleware_1.APIError('Missing or invalid authorization header', 'UNAUTHORIZED', 401);
        }
        const token = authHeader.split(' ')[1];
        // Using Supabase to verify the JWT
        const { data: { user }, error } = await supabase_1.supabase.auth.getUser(token);
        if (error || !user) {
            throw new error_middleware_1.APIError('Invalid or expired token', 'UNAUTHORIZED', 401);
        }
        // Attach user to request
        req.user = user;
        next();
    }
    catch (err) {
        next(err);
    }
};
exports.authMiddleware = authMiddleware;
