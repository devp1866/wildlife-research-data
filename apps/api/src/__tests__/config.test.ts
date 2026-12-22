import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { parseConfig } from '../config';

const validProdEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  PORT: '3001',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  AWS_REGION: 'ap-south-1',
  AWS_S3_BUCKET_NAME: 'my-bucket',
  REDIS_URL: 'redis://redis:6379',
  ML_SERVICE_URL: 'http://ml-service:8000',
  ML_SERVICE_API_KEY: 'shared-internal-key',
  OBFUSCATION_SECRET: 'x'.repeat(64),
  CERT_SIGNING_PRIVATE_KEY: crypto
    .generateKeyPairSync('ed25519')
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString(),
};

describe('config.ts (Zod typed env validation)', () => {
  it('accepts a complete valid production environment', () => {
    const cfg = parseConfig(validProdEnv);
    expect(cfg.isProduction).toBe(true);
    expect(cfg.PORT).toBe(3001);
    expect(cfg.allowedOrigins).toEqual(['http://localhost:3000']);
    expect(cfg.trustProxyHops).toBe(1);
    expect(cfg.S3_PUBLIC_ENDPOINT).toBe('http://localhost:9000');
    expect(cfg.SENSITIVE_WHEN_STATUS_UNKNOWN).toBe(true);
    expect(parseConfig({ ...validProdEnv, SENSITIVE_WHEN_STATUS_UNKNOWN: 'false' }).SENSITIVE_WHEN_STATUS_UNKNOWN).toBe(false);
  });

  it('lists every missing required production secret in one clear error', () => {
    expect(() =>
      parseConfig({
        ...validProdEnv,
        OBFUSCATION_SECRET: '',
        CERT_SIGNING_PRIVATE_KEY: '',
        ML_SERVICE_API_KEY: '',
      })
    ).toThrow(/OBFUSCATION_SECRET[\s\S]*CERT_SIGNING_PRIVATE_KEY[\s\S]*ML_SERVICE_API_KEY/);
  });

  it('rejects invalid URLs and inverted radius bounds', () => {
    expect(() =>
      parseConfig({
        ...validProdEnv,
        SUPABASE_URL: 'not-a-url',
        REDIS_URL: 'http://not-redis',
      })
    ).toThrow(/SUPABASE_URL[\s\S]*REDIS_URL/);

    expect(() =>
      parseConfig({
        ...validProdEnv,
        OBFUSCATION_MIN_RADIUS_M: '6000',
        OBFUSCATION_MAX_RADIUS_M: '3000',
      })
    ).toThrow(/OBFUSCATION_MIN_RADIUS_M/);
  });
});
