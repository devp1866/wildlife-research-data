"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorMiddleware = exports.APIError = void 0;
class APIError extends Error {
    code;
    statusCode;
    constructor(message, code = 'INTERNAL_ERROR', statusCode = 500) {
        super(message);
        this.code = code;
        this.statusCode = statusCode;
        // Set prototype explicitly for built-in Error extending in TS
        Object.setPrototypeOf(this, APIError.prototype);
    }
}
exports.APIError = APIError;
const errorMiddleware = (err, req, res, next) => {
    console.error(`[Error] ${err.message}`, err.stack);
    require('fs').appendFileSync('c:/PERSONAL/Working/Wildlife-Research/apps/api/error-log.txt', `[Error] ${err.message}\n${err.stack}\n\n`);
    if (err instanceof APIError) {
        return res.status(err.statusCode).json({
            error: {
                code: err.code,
                message: err.message,
            },
        });
    }
    // Fallback for unhandled errors
    return res.status(500).json({
        error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred.',
        },
    });
};
exports.errorMiddleware = errorMiddleware;
