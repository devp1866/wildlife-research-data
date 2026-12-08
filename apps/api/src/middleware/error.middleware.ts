import { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';

// Define a consistent error shape as per rules.md §3
export interface AppError {
  code: string;
  message: string;
  statusCode?: number;
}

export class APIError extends Error {
  public code: string;
  public statusCode: number;

  constructor(message: string, code: string = 'INTERNAL_ERROR', statusCode: number = 500) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    // Set prototype explicitly for built-in Error extending in TS
    Object.setPrototypeOf(this, APIError.prototype);
  }
}

const LOG_FILE = path.join(process.cwd(), 'error.log');

const IS_PROD = process.env.NODE_ENV === 'production';

export const errorMiddleware = (err: any, req: Request, res: Response, next: NextFunction) => {
  // Always log full details server-side (never sent to the client in production)
  console.error(`[Error] ${req.method} ${req.path} — ${err.message}`, IS_PROD ? '' : err.stack);

  // Write to error.log — full stack always goes to file, never to HTTP response
  try {
    fs.appendFileSync(
      LOG_FILE,
      `[${new Date().toISOString()}] ${req.method} ${req.path}\n${err.message}\n${err.stack ?? ''}\n\n`
    );
  } catch {
    // Log write failure is non-fatal
  }

  if (err instanceof APIError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        // In production, suppress internal messages from unintended info leaks;
        // known APIErrors use safe human-readable codes so the message is fine.
        message: err.message,
      },
    });
  }

  // Fallback for unhandled/unexpected errors — never expose stack or raw message in production
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: IS_PROD
        ? 'An unexpected error occurred. Please try again later.'
        : err.message || 'An unexpected error occurred.',
    },
  });
};
