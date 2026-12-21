import express from 'express';
import cors from 'cors';
import compression from 'compression';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import dotenv from 'dotenv';
import dns from 'node:dns';

// Force Node.js (and its global fetch/undici) to resolve IPv4 addresses first.
// This permanently fixes the `ConnectTimeoutError` / `ECONNRESET` when the API 
// connects to Cloudflare/Supabase on networks where IPv6 is flaky.
dns.setDefaultResultOrder('ipv4first');
import { supabase } from './db/supabase';
import { testS3Connection } from './services/storage.service';
import { closeQueueConnections, redisClient, testQueueConnection } from './services/queue.service';
import { closeEventsSubscriber } from './services/events.service';
import { errorMiddleware } from './middleware/error.middleware';
import { authMiddleware } from './middleware/auth.middleware';
import { requireMembership } from './middleware/rbac.middleware';
import { assertCertSigningConfig, getPublicSigningKeyBundle } from './services/audit.service';
import { assertObfuscationConfig } from './services/location-privacy.service';
import projectRoutes from './routes/project.routes';
import globalRoutes from './routes/global.routes';
import { startDetectWorker, type RunningWorkers } from './jobs/detect-species.worker';

dotenv.config();

// ─── Startup env var validation ───────────────────────────────────────────────
// AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are optional so production uses IAM default credential chain.
const REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'AWS_S3_BUCKET_NAME',
  'AWS_REGION',
  'REDIS_URL',
];

const missingEnv = REQUIRED_ENV.filter(k => !process.env[k]);
if (missingEnv.length > 0) {
  console.error(
    `[startup] Missing required environment variables: ${missingEnv.join(', ')}\n` +
    `Ensure these are set in your .env file. Refer to .env.example for required keys.`
  );
  process.exit(1);
}
// Fail closed in production if required security secrets are missing/invalid
try {
  assertObfuscationConfig();
  assertCertSigningConfig();
} catch (err) {
  console.error(`[startup] Security configuration error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

const app = express();
const port = process.env.PORT || 3001;

// Respect reverse proxy X-Forwarded-For in production (e.g., Nginx -> Express)
// so express-rate-limit identifies individual clients instead of one shared proxy IP.
const trustProxyHops = process.env.TRUST_PROXY_HOPS !== undefined
  ? Number(process.env.TRUST_PROXY_HOPS)
  : (process.env.NODE_ENV === 'production' ? 1 : 0);
if (Number.isFinite(trustProxyHops) && trustProxyHops > 0) {
  app.set('trust proxy', trustProxyHops);
}

// ─── Security Middleware ───────────────────────────────────────────────────────
// helmet: sets secure HTTP headers (disables X-Powered-By, sets sane CSP/HSTS defaults)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }, // allow presigned S3 URLs in img tags
}));

// CORS: locked to configured allowed origins (not wildcard *)
const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (server-to-server, curl, health checks)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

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

// Public routes
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Published Ed25519 public key for offline certificate signature verification
app.get('/.well-known/cert-public-key', (_req, res) => {
  res.json(getPublicSigningKeyBundle());
});

// Connection test — dev/staging only, requires auth
if (process.env.NODE_ENV !== 'production') {
  app.get('/test-connections', authMiddleware, async (req, res) => {
    const results: Record<string, string> = {};
    
    try {
      const { data, error } = await supabase.from('projects').select('id').limit(1);
      results.supabase = error ? `Error: ${error.message}` : 'Connected';
    } catch (err: any) {
      results.supabase = `Error: ${err.message}`;
    }

    try {
      await testS3Connection();
      results.s3 = 'Connected';
    } catch (err: any) {
      results.s3 = `Error: ${err.message}`;
    }

    try {
      await testQueueConnection();
      results.redis = 'Connected';
    } catch (err: any) {
      results.redis = `Error: ${err.message}`;
    }

    res.json(results);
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

// Test Route for RBAC (Phase 1 Manual Test)
app.get('/api/projects/:projectId/data', 
  requireMembership(),
  (req, res) => {
    res.json({ message: `Access granted to project data for project ${req.params.projectId}` });
  }
);

// Phase 2 Routes
app.use('/api', globalRoutes);
app.use('/api/projects/:projectId', projectRoutes);

// Centralized error handler MUST be the last middleware
app.use(errorMiddleware);

let inApiWorkers: RunningWorkers | null = null;

const server = app.listen(port, () => {
  console.log(`API Gateway listening at http://localhost:${port}`);
  if (process.env.RUN_WORKER_IN_API === 'true') {
    startDetectWorker()
      .then((w) => {
        inApiWorkers = w;
      })
      .catch((err) => {
        console.error('[Worker] Failed to start in-API worker:', err);
      });
  } else {
    console.log('[Worker] Standalone worker mode (run `npm run worker`). Set RUN_WORKER_IN_API=true to co-locate.');
  }
});

// Configure keep-alive timeouts to prevent ECONNRESET when proxied by Next.js
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

let shuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[API] Received ${signal}. Closing server and connections...`);
  server.close(async () => {
    try {
      if (inApiWorkers) {
        await inApiWorkers.close();
      }
      await Promise.allSettled([closeEventsSubscriber(), closeQueueConnections()]);
      console.log('[API] Graceful shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('[API] Shutdown error:', err);
      process.exit(1);
    }
  });
  setTimeout(() => process.exit(1), 15_000).unref();
}

process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
