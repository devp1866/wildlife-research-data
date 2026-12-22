/**
 * config.ts — Single typed Zod configuration module for apps/api.
 *
 * Parses and validates ALL environment variables once. Call `loadConfig()`
 * at startup (server.ts / worker.ts) to fail fast with a complete list of
 * configuration errors rather than failing later at request time.
 */

import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const boolFlag = z
  .string()
  .optional()
  .transform((v) => v === 'true');

const boolFlagDefaultTrue = z
  .string()
  .optional()
  .transform((v) => {
    const normalized = (v ?? '').trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no') {
      return false;
    }
    return true;
  });

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY_HOPS: z
    .string()
    .optional()
    .transform((v) => (v !== undefined && v !== '' ? Number(v) : undefined))
    .refine((v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= 10), {
      message: 'TRUST_PROXY_HOPS must be an integer between 0 and 10',
    }),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  NEXT_PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),

  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid URL'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),

  AWS_REGION: z.string().min(1, 'AWS_REGION is required'),
  AWS_S3_BUCKET_NAME: z.string().min(1, 'AWS_S3_BUCKET_NAME is required'),
  AWS_ACCESS_KEY_ID: z.string().optional().default(''),
  AWS_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_ENDPOINT: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || /^https?:\/\//.test(v), {
      message: 'S3_ENDPOINT must start with http:// or https://',
    }),
  S3_PUBLIC_ENDPOINT: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || /^https?:\/\//.test(v), {
      message: 'S3_PUBLIC_ENDPOINT must start with http:// or https://',
    })
    .default('http://localhost:9000'),
  S3_FORCE_PATH_STYLE: boolFlag,

  REDIS_URL: z
    .string()
    .min(1, 'REDIS_URL is required')
    .refine((v) => /^rediss?:\/\//.test(v), {
      message: 'REDIS_URL must start with redis:// or rediss://',
    }),

  ML_SERVICE_URL: z.string().url().default('http://127.0.0.1:8000'),
  ML_SERVICE_API_KEY: z.string().optional().default(''),
  ML_CONCURRENCY_OVERRIDE: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? Number(v) : undefined))
    .refine((v) => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 32), {
      message: 'ML_CONCURRENCY_OVERRIDE must be an integer between 1 and 32',
    }),

  OBFUSCATION_SECRET: z.string().optional().default(''),
  OBFUSCATION_MIN_RADIUS_M: z.coerce.number().finite().min(100).max(50000).default(2000),
  OBFUSCATION_MAX_RADIUS_M: z.coerce.number().finite().min(100).max(50000).default(5000),
  OBFUSCATION_GRID_DEG: z.coerce.number().finite().min(0.005).max(1.0).default(0.05),
  SENSITIVE_WHEN_STATUS_UNKNOWN: boolFlagDefaultTrue,

  CERT_SIGNING_PRIVATE_KEY: z.string().optional().default(''),
  CERT_SIGNING_KEY_ID: z.string().optional().default(''),

  RUN_WORKER_IN_API: boolFlag,
  ENABLE_LEGACY_MULTIPART_UPLOAD: boolFlag,
  METRICS_TOKEN: z.string().optional().default(''),
});

export type AppConfig = z.infer<typeof baseSchema> & {
  allowedOrigins: string[];
  trustProxyHops: number;
  isProduction: boolean;
};

export function parseConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = baseSchema.safeParse(env);
  const issues: string[] = [];

  if (!result.success) {
    for (const issue of result.error.issues) {
      const path = issue.path.join('.') || 'env';
      issues.push(`${path}: ${issue.message}`);
    }
  } else {
    const data = result.data;
    if (data.OBFUSCATION_MIN_RADIUS_M > data.OBFUSCATION_MAX_RADIUS_M) {
      issues.push('OBFUSCATION_MIN_RADIUS_M must be <= OBFUSCATION_MAX_RADIUS_M');
    }

    if (data.NODE_ENV === 'production') {
      if (Buffer.byteLength(data.OBFUSCATION_SECRET, 'utf8') < 32) {
        issues.push('OBFUSCATION_SECRET: must be at least 32 bytes in production');
      }

      const rawCertKey = data.CERT_SIGNING_PRIVATE_KEY.replace(/\\n/g, '\n').trim();
      if (!rawCertKey) {
        issues.push('CERT_SIGNING_PRIVATE_KEY: required Ed25519 PEM private key in production');
      } else {
        try {
          const keyObj = crypto.createPrivateKey(rawCertKey);
          if (keyObj.asymmetricKeyType !== 'ed25519') {
            issues.push('CERT_SIGNING_PRIVATE_KEY: must be an Ed25519 private key');
          }
        } catch {
          issues.push('CERT_SIGNING_PRIVATE_KEY: invalid PEM key format');
        }
      }

      if (!data.ML_SERVICE_API_KEY.trim()) {
        issues.push('ML_SERVICE_API_KEY: required in production');
      }
    }
  }

  if (issues.length > 0 || !result.success) {
    throw new Error(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
  }

  const data = result.data;
  const isProduction = data.NODE_ENV === 'production';
  const allowedOrigins = data.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const trustProxyHops = data.TRUST_PROXY_HOPS ?? (isProduction ? 1 : 0);

  return {
    ...data,
    allowedOrigins,
    trustProxyHops,
    isProduction,
  };
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = parseConfig(process.env);
  }
  return cachedConfig;
}
