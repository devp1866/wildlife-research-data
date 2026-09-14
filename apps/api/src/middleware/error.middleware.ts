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

export const errorMiddleware = (err: any, req: Request, res: Response, next: NextFunction) => {
  console.error(`[Error] ${err.message}`, err.stack);

  // Write to error.log relative to CWD — works on any OS/environment
  try {
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${err.message}\n${err.stack ?? ''}\n\n`);
  } catch {
    // Log write failure is non-fatal; already logged to console above
  }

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
