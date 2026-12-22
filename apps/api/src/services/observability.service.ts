import client from 'prom-client';
import { Request, Response } from 'express';
import { supabase } from '../db/supabase';
import { testS3Connection } from '../services/storage.service';
import { testQueueConnection } from '../services/queue.service';
import { safeCompareSecrets } from '../utils/security';

export const metricsRegistry = new client.Registry();
client.collectDefaultMetrics({ register: metricsRegistry });

export const httpRequestsTotal = new client.Counter({
  name: 'wildlife_api_http_requests_total',
  help: 'Total HTTP requests handled by the API gateway',
  labelNames: ['method', 'status_code'] as const,
  registers: [metricsRegistry],
});

export const orphanedJobsTotal = new client.Counter({
  name: 'wildlife_worker_orphaned_jobs_total',
  help: 'Total BullMQ worker jobs completed without retry because the referenced sighting row no longer exists',
  labelNames: ['queue'] as const,
  registers: [metricsRegistry],
});

const PROBE_TIMEOUT_MS = 2500;

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} probe timed out`)), PROBE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function checkReadiness(mlServiceUrl: string): Promise<{
  ready: boolean;
  checks: Record<string, { status: 'ok' | 'error'; latency_ms: number; error?: string }>;
}> {
  const runCheck = async (name: string, fn: () => Promise<void>) => {
    const start = Date.now();
    try {
      await withTimeout(fn(), name);
      return [name, { status: 'ok' as const, latency_ms: Date.now() - start }] as const;
    } catch (err) {
      return [
        name,
        {
          status: 'error' as const,
          latency_ms: Date.now() - start,
          error: err instanceof Error ? err.message : String(err),
        },
      ] as const;
    }
  };

  const results = await Promise.all([
    runCheck('redis', async () => {
      await testQueueConnection();
    }),
    runCheck('supabase', async () => {
      const { error } = await supabase.from('projects').select('id').limit(1);
      if (error) throw new Error(error.message);
    }),
    runCheck('s3', async () => {
      await testS3Connection();
    }),
    runCheck('ml_service', async () => {
      const res = await fetch(`${mlServiceUrl}/health`, {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    }),
  ]);

  const checks: Record<string, { status: 'ok' | 'error'; latency_ms: number; error?: string }> =
    Object.fromEntries(results);
  const ready = Object.values(checks).every((c) => c.status === 'ok');
  return { ready, checks };
}

export function createMetricsHandler(metricsToken: string) {
  return async (req: Request, res: Response): Promise<void> => {
    if (!metricsToken) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Metrics endpoint disabled' } });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const presented = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!presented || !safeCompareSecrets(presented, metricsToken)) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid metrics token' } });
      return;
    }

    res.setHeader('Content-Type', metricsRegistry.contentType);
    res.send(await metricsRegistry.metrics());
  };
}
