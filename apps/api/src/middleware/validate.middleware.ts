import { Request, Response, NextFunction } from 'express';
import { type ZodType } from 'zod';

export interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/**
 * Validates Express request body, query, and/or params using Zod.
 * Returns a consistent 400 error shape on validation failure.
 */
export function validate(schemas: ValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const details: Array<{ target: string; path: string; message: string }> = [];

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({
            target: 'params',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        Object.assign(req.params, parsed.data);
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({
            target: 'query',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      }
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body ?? {});
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          details.push({
            target: 'body',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        req.body = parsed.data;
      }
    }

    if (details.length > 0) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: `Request validation failed: ${details.map((d) => `${d.target}${d.path ? `.${d.path}` : ''} ${d.message}`).join('; ')}`,
          details,
        },
      });
      return;
    }

    next();
  };
}
