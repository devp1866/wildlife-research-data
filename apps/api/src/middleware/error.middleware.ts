import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';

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
    Object.setPrototypeOf(this, APIError.prototype);
  }
}

export const errorMiddleware = (err: any, req: Request, res: Response, _next: NextFunction) => {
  const isProd = process.env.NODE_ENV === 'production';
  const requestId = (req as { id?: string }).id || req.headers['x-request-id'];

  logger.error(
    {
      err: {
        message: err?.message,
        code: err?.code,
        stack: isProd ? undefined : err?.stack,
      },
      method: req.method,
      path: req.path,
      requestId,
    },
    'Unhandled request error'
  );

  if (err instanceof APIError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }

  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: isProd
        ? 'An unexpected error occurred. Please try again later.'
        : err?.message || 'An unexpected error occurred.',
    },
  });
};
