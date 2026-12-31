import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import dotenv from 'dotenv';
import dns from 'node:dns';

// Force Node.js (and its global fetch/undici) to resolve IPv4 addresses first.
// This permanently fixes the `ConnectTimeoutError` / `ECONNRESET` when the API 
// connects to Cloudflare/Supabase on networks where IPv6 is flaky.
dns.setDefaultResultOrder('ipv4first');
import { parseConfig } from './config';
import { logger, httpLogger } from './utils/logger';
import { checkReadiness, createMetricsHandler, httpRequestsTotal } from './services/observability.service';
import { closeQueueConnections, redisClient } from './services/queue.service';
import { closeEventsSubscriber } from './services/events.service';
import { errorMiddleware } from './middleware/error.middleware';
import { authMiddleware } from './middleware/auth.middleware';
import { getPublicSigningKeyBundle } from './services/audit.service';
import { buildOpenApiSpec } from './openapi';
import projectRoutes from './routes/project.routes';
import globalRoutes from './routes/global.routes';
import { startDetectWorker, type RunningWorkers } from './jobs/detect-species.worker';

dotenv.config();

// ─── Startup typed env validation (fail fast with complete error list) ──────
let config;
try {
  config = parseConfig(process.env);
} catch (err) {
  logger.error(`[startup] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

const app = express();
const port = config.PORT;

// Respect reverse proxy X-Forwarded-For in production (e.g., Nginx -> Express)
// so express-rate-limit identifies individual clients instead of one shared proxy IP.
if (config.trustProxyHops > 0) {
  app.set('trust proxy', config.trustProxyHops);
}

// ─── Security Middleware ───────────────────────────────────────────────────────
// helmet: sets secure HTTP headers (disables X-Powered-By, sets sane CSP/HSTS defaults)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // allow presigned S3 URLs in img tags
}));

// CORS: locked to configured allowed origins (not wildcard *)
const allowedOrigins = config.allowedOrigins;

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (server-to-server, curl, health checks)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

app.use(httpLogger);
app.use((req, res, next) => {
  res.on('finish', () => {
    httpRequestsTotal.inc({ method: req.method, status_code: String(res.statusCode) });
  });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(compression()); // gzip all responses — reduces payload size 60–80%

function makeRedisRateLimitStore(prefix: string): RedisStore {
  return new RedisStore({
    prefix,
    sendCommand: (command: string, ...args: string[]) =>
      redisClient.call(command, ...args) as Promise<RedisReply>,
  });
}

const isProd = process.env.NODE_ENV === 'production';

// General rate limit: 1000 req per 15 min per IP (Redis-backed across replicas)
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  store: makeRedisRateLimitStore('rl:general:'),
  passOnStoreError: !isProd,
  message: { error: { code: 'RATE_LIMIT', message: 'Too many requests. Please wait and try again.' } },
});

// Auth endpoint rate limit: 20 req per 15 min (login/register are expensive)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  store: makeRedisRateLimitStore('rl:auth:'),
  passOnStoreError: !isProd,
  message: { error: { code: 'RATE_LIMIT', message: 'Too many login attempts. Please try again later.' } },
});

// Upload rate limit: Enterprise capacity for batch camera trap imports (2000 per 15 min)
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  store: makeRedisRateLimitStore('rl:upload:'),
  passOnStoreError: !isProd,
  skip: () => !isProd,
  message: { error: { code: 'RATE_LIMIT', message: 'Upload rate limit reached. Please wait a few moments before uploading more files.' } },
});

app.use(generalLimiter);
// ─────────────────────────────────────────────────────────────────────────────

// Liveness probe (always fast, no external checks)
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Readiness probe (checks Redis, Supabase, S3 HeadBucket, ML /health with short timeouts)
app.get('/ready', async (_req, res) => {
  const readiness = await checkReadiness(config.ML_SERVICE_URL);
  res.status(readiness.ready ? 200 : 503).json(readiness);
});

// Optional Prometheus metrics (token-protected; 404 when METRICS_TOKEN is unset)
app.get('/metrics', createMetricsHandler(config.METRICS_TOKEN));

// OpenAPI 3.1 spec & docs — non-production only
if (!config.isProduction) {
  const openApiDoc = buildOpenApiSpec();
  app.get('/openapi.json', (_req, res) => {
    res.json(openApiDoc);
  });
  app.get('/docs', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Wildlife Research API Docs</title></head><body style="font-family:system-ui;padding:2rem;max-width:960px;margin:auto"><h1>Wildlife Research API — OpenAPI 3.1</h1><p>Development-only specification endpoint. Raw spec: <a href="/openapi.json">/openapi.json</a></p><pre id="spec" style="background:#f5f5f5;padding:1rem;overflow:auto;border-radius:8px"></pre><script>fetch('/openapi.json').then(r=>r.json()).then(d=>{document.getElementById('spec').textContent=JSON.stringify(d,null,2);});</script></body></html>`);
  });
}

// Published Ed25519 public key for offline certificate signature verification
app.get('/.well-known/cert-public-key', (_req, res) => {
  res.json(getPublicSigningKeyBundle());
});

// Connection test — dev/staging only, requires auth
if (!config.isProduction) {
  app.get('/test-connections', authMiddleware, async (_req, res) => {
    const readiness = await checkReadiness(config.ML_SERVICE_URL);
    res.status(readiness.ready ? 200 : 503).json(readiness);
  });
}

// Apply tighter rate limit to auth & account-deletion endpoints
app.use('/api/users/sync', authLimiter);
app.use('/api/users/me', authLimiter);
// Upload endpoints
app.use('/api/projects/:projectId/sightings/upload', uploadLimiter);
app.use('/api/projects/:projectId/sightings/upload-url', uploadLimiter);
app.use('/api/projects/:projectId/sightings/confirm', uploadLimiter);
app.use('/api/projects/:projectId/documents/upload', uploadLimiter);

// Protected routes (apply auth middleware to everything below)
app.use('/api', authMiddleware);

// Phase 2 Routes
app.use('/api', globalRoutes);
app.use('/api/projects/:projectId', projectRoutes);

// Centralized error handler MUST be the last middleware
app.use(errorMiddleware);

let inApiWorkers: RunningWorkers | null = null;

const server = app.listen(port, () => {
  logger.info(`API Gateway listening at http://localhost:${port}`);
  if (process.env.RUN_WORKER_IN_API === 'true') {
    startDetectWorker()
      .then((w) => {
        inApiWorkers = w;
      })
      .catch((err) => {
        logger.error({ err: err }, '[Worker] Failed to start in-API worker:');
      });
  } else {
    logger.info('[Worker] Standalone worker mode (run `npm run worker`). Set RUN_WORKER_IN_API=true to co-locate.');
  }
});

// Configure keep-alive timeouts to prevent ECONNRESET when proxied by Next.js
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

let shuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`[API] Received ${signal}. Closing server and connections...`);
  server.close(async () => {
    try {
      if (inApiWorkers) {
        await inApiWorkers.close();
      }
      await Promise.allSettled([closeEventsSubscriber(), closeQueueConnections()]);
      logger.info('[API] Graceful shutdown complete.');
      process.exit(0);
    } catch (err) {
      logger.error({ err: err }, '[API] Shutdown error:');
      process.exit(1);
    }
  });
  setTimeout(() => process.exit(1), 15_000).unref();
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
