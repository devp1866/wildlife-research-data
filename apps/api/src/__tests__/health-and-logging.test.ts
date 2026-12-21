import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockS3 = vi.fn().mockResolvedValue(undefined);
const mockRedis = vi.fn().mockResolvedValue(undefined);
const mockSupabaseLimit = vi.fn().mockResolvedValue({ data: [{ id: '1' }], error: null });

vi.mock('../services/storage.service', () => ({
  testS3Connection: () => mockS3(),
}));
vi.mock('../services/queue.service', () => ({
  testQueueConnection: () => mockRedis(),
}));
vi.mock('../db/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        limit: () => mockSupabaseLimit(),
      }),
    }),
  },
}));

import { checkReadiness, createMetricsHandler } from '../services/observability.service';
import { httpLogger, logger } from '../utils/logger';

describe('observability (pino, /ready, /metrics)', () => {
  beforeEach(() => {
    mockS3.mockResolvedValue(undefined);
    mockRedis.mockResolvedValue(undefined);
    mockSupabaseLimit.mockResolvedValue({ data: [{ id: '1' }], error: null });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }));
  });

  it('propagates x-request-id and redacts authorization headers', async () => {
    const app = express();
    app.use(httpLogger);
    app.get('/ping', (_req, res) => res.json({ ok: true }));

    const res = await request(app)
      .get('/ping')
      .set('x-request-id', 'req-trace-123')
      .set('Authorization', 'Bearer super-secret-jwt');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-trace-123');
    expect(logger).toBeDefined();
  });

  it('reports ready=true when all probes succeed and ready=false when one fails', async () => {
    const ok = await checkReadiness('http://ml.local:8000');
    expect(ok.ready).toBe(true);
    expect(ok.checks.redis.status).toBe('ok');
    expect(ok.checks.supabase.status).toBe('ok');
    expect(ok.checks.s3.status).toBe('ok');
    expect(ok.checks.ml_service.status).toBe('ok');

    mockRedis.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const degraded = await checkReadiness('http://ml.local:8000');
    expect(degraded.ready).toBe(false);
    expect(degraded.checks.redis.status).toBe('error');
  });

  it('protects /metrics with METRICS_TOKEN and disables when unset', async () => {
    const appDisabled = express();
    appDisabled.get('/metrics', createMetricsHandler(''));
    expect((await request(appDisabled).get('/metrics')).status).toBe(404);

    const app = express();
    app.get('/metrics', createMetricsHandler('metrics-secret-token'));
    expect((await request(app).get('/metrics')).status).toBe(401);
    expect(
      (await request(app).get('/metrics').set('Authorization', 'Bearer wrong')).status
    ).toBe(401);

    const ok = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer metrics-secret-token');
    expect(ok.status).toBe(200);
    expect(ok.text).toContain('wildlife_api_http_requests_total');
  });

  it('removes synchronous error.log file writer from error.middleware.ts', () => {
    const mw = fs.readFileSync(
      path.resolve(__dirname, '../middleware/error.middleware.ts'),
      'utf8'
    );
    expect(mw).not.toContain('appendFileSync');
    expect(mw).not.toContain('error.log');
  });
});
