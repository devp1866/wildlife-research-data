import { logger } from '../utils/logger';
/**
 * events.service.ts
 *
 * Authenticated Server-Sent Events (SSE) fan-out backed by Redis pub/sub.
 * Replaces direct browser Supabase `postgres_changes` subscriptions so raw
 * database rows (including sensitive coordinates) NEVER leave the API.
 *
 * Events contain ONLY `{ type, sightingId, status }`. Clients refetch
 * full sighting records through normal RBAC/redaction HTTP endpoints.
 */

import { EventEmitter } from 'node:events';
import { Response } from 'express';
import Redis from 'ioredis';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { redisClient } from './queue.service';

export type ProjectEventType =
  | 'sighting.created'
  | 'sighting.updated'
  | 'sighting.deleted'
  | 'sighting.status_changed';

export interface ProjectEventPayload {
  type: ProjectEventType;
  sightingId: string;
  status?: string;
}

const CHANNEL_PREFIX = 'wrd:project-events:';
const HEARTBEAT_INTERVAL_MS = 25_000;

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : fallback;
}

export function getMaxSsePerUser(): number {
  return parsePositiveIntEnv('SSE_MAX_CONNECTIONS_PER_USER', 5);
}

export function getMaxSsePerProject(): number {
  return parsePositiveIntEnv('SSE_MAX_CONNECTIONS_PER_PROJECT', 100);
}

const localBus = new EventEmitter();
localBus.setMaxListeners(0);

let subscriber: Redis | null = null;
const channelRefCounts = new Map<string, number>();
const userConnectionCounts = new Map<string, number>();
const projectConnectionCounts = new Map<string, number>();

export function getActiveSseCounts(): { users: Record<string, number>; projects: Record<string, number> } {
  return {
    users: Object.fromEntries(userConnectionCounts),
    projects: Object.fromEntries(projectConnectionCounts),
  };
}

function channelForProject(projectId: string): string {
  return `${CHANNEL_PREFIX}${projectId}`;
}

function getSubscriber(): Redis {
  if (!subscriber) {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    subscriber = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    subscriber.on('error', (err) => {
      logger.warn({ err: err.message }, '[Events] Redis subscriber warning');
    });
    subscriber.on('message', (channel: string, message: string) => {
      localBus.emit(channel, message);
    });
  }
  return subscriber;
}

/**
 * Strips any unexpected fields so only `{ type, sightingId, status }` can ever
 * be broadcast over pub/sub or SSE.
 */
export function sanitizeEventPayload(event: ProjectEventPayload): ProjectEventPayload {
  const safe: ProjectEventPayload = {
    type: event.type,
    sightingId: String(event.sightingId),
  };
  if (typeof event.status === 'string' && event.status.length > 0) {
    safe.status = event.status;
  }
  return safe;
}

/**
 * Publishes a minimal invalidation event for a project to Redis pub/sub.
 * Non-fatal if Redis is temporarily unavailable.
 */
export async function publishProjectEvent(
  projectId: string,
  event: ProjectEventPayload
): Promise<void> {
  if (!projectId || !event.sightingId) return;
  const payload = JSON.stringify(sanitizeEventPayload(event));
  const channel = channelForProject(projectId);
  try {
    await redisClient.publish(channel, payload);
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, '[Events] Failed to publish project event');
  }
}

async function retainChannel(channel: string): Promise<void> {
  const count = channelRefCounts.get(channel) || 0;
  channelRefCounts.set(channel, count + 1);
  if (count === 0) {
    try {
      const sub = getSubscriber();
      await Promise.race([
        sub.subscribe(channel),
        new Promise<void>((resolve) => setTimeout(resolve, 2000)),
      ]);
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, '[Events] Subscribe error');
    }
  }
}

async function releaseChannel(channel: string): Promise<void> {
  const count = channelRefCounts.get(channel) || 0;
  if (count <= 1) {
    channelRefCounts.delete(channel);
    if (subscriber) {
      try {
        await subscriber.unsubscribe(channel);
      } catch {
        // Non-fatal during shutdown/disconnect
      }
    }
  } else {
    channelRefCounts.set(channel, count - 1);
  }
}

export async function closeEventsSubscriber(): Promise<void> {
  channelRefCounts.clear();
  if (subscriber) {
    const s = subscriber;
    subscriber = null;
    try {
      await s.quit();
    } catch {
      s.disconnect();
    }
  }
}

/**
 * GET /api/projects/:projectId/events
 * Authenticated SSE stream delivering minimal sighting change notifications.
 */
export const handleProjectEventsSse = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  const { projectId } = req.params;
  const userId = req.user?.id || 'anonymous';
  const channel = channelForProject(projectId);

  const currentUserCount = userConnectionCounts.get(userId) || 0;
  if (currentUserCount >= getMaxSsePerUser()) {
    res.status(429).json({
      error: {
        code: 'SSE_USER_LIMIT_EXCEEDED',
        message: 'Too many concurrent live-event streams open for this user.',
      },
    });
    return;
  }

  const currentProjectCount = projectConnectionCounts.get(projectId) || 0;
  if (currentProjectCount >= getMaxSsePerProject()) {
    res.status(429).json({
      error: {
        code: 'SSE_PROJECT_LIMIT_EXCEEDED',
        message: 'Too many concurrent live-event streams open for this project.',
      },
    });
    return;
  }

  userConnectionCounts.set(userId, currentUserCount + 1);
  projectConnectionCounts.set(projectId, currentProjectCount + 1);

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  // Send initial connected frame
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const onMessage = (raw: string) => {
    try {
      const parsed = JSON.parse(raw) as ProjectEventPayload;
      const safe = sanitizeEventPayload(parsed);
      res.write(`event: sighting\ndata: ${JSON.stringify(safe)}\n\n`);
    } catch {
      // Ignore malformed messages
    }
  };

  localBus.on(channel, onMessage);
  await retainChannel(channel);

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, HEARTBEAT_INTERVAL_MS);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(heartbeat);
    localBus.off(channel, onMessage);
    void releaseChannel(channel);

    const nextUserCount = (userConnectionCounts.get(userId) || 1) - 1;
    if (nextUserCount <= 0) userConnectionCounts.delete(userId);
    else userConnectionCounts.set(userId, nextUserCount);

    const nextProjCount = (projectConnectionCounts.get(projectId) || 1) - 1;
    if (nextProjCount <= 0) projectConnectionCounts.delete(projectId);
    else projectConnectionCounts.set(projectId, nextProjCount);
  };

  req.on('close', cleanup);
  res.on('close', cleanup);
};
