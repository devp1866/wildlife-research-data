import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';

vi.mock('ioredis', () => {
  return {
    default: class MockRedis extends EventEmitter {
      subscribe = vi.fn().mockResolvedValue(1);
      unsubscribe = vi.fn().mockResolvedValue(1);
      quit = vi.fn().mockResolvedValue('OK');
      disconnect = vi.fn();
    },
  };
});

vi.mock('../queue.service', () => ({
  redisClient: {
    publish: vi.fn().mockResolvedValue(1),
  },
}));

import { getActiveSseCounts, handleProjectEventsSse, sanitizeEventPayload } from '../events.service';

describe('events.service', () => {
  it('strips location and extraneous fields from SSE event payloads', () => {
    const dirty = {
      type: 'sighting.updated' as const,
      sightingId: 'abc-123',
      status: 'verified',
      lat: 22.3364,
      lng: 77.2651,
      location: { type: 'Point', coordinates: [77.2651, 22.3364] },
      species: 'Panthera tigris',
    };
    const sanitized = sanitizeEventPayload(dirty as any);
    expect(sanitized).toEqual({
      type: 'sighting.updated',
      sightingId: 'abc-123',
      status: 'verified',
    });
  });

  it('sets SSE headers including X-Accel-Buffering: no and cleans up on disconnect', async () => {
    const req = new EventEmitter() as any;
    req.params = { projectId: '10000000-0000-4000-8000-000000000001' };

    const headers: Record<string, string> = {};
    const chunks: string[] = [];
    const res = new EventEmitter() as any;
    res.writableEnded = false;
    res.status = vi.fn().mockReturnValue(res);
    res.setHeader = vi.fn((k: string, v: string) => {
      headers[k] = v;
    });
    res.flushHeaders = vi.fn();
    res.write = vi.fn((chunk: string) => {
      chunks.push(chunk);
    });

    await handleProjectEventsSse(req, res);

    expect(headers['Content-Type']).toContain('text/event-stream');
    expect(headers['X-Accel-Buffering']).toBe('no');
    expect(headers['Cache-Control']).toContain('no-cache');
    expect(chunks[0]).toContain('event: connected');

    req.emit('close');
    res.emit('close');
    expect(getActiveSseCounts().users).toEqual({});
    expect(getActiveSseCounts().projects).toEqual({});
  });

  it('caps concurrent SSE connections per user (default 5) and per project', async () => {
    const prevProjMax = process.env.SSE_MAX_CONNECTIONS_PER_PROJECT;
    const projectId = '10000000-0000-4000-8000-000000000099';
    const makePair = (userId: string) => {
      const req = new EventEmitter() as any;
      req.params = { projectId };
      req.user = { id: userId };
      const res = new EventEmitter() as any;
      res.writableEnded = false;
      res.statusCode = 0;
      res.jsonBody = null;
      res.status = vi.fn((code: number) => {
        res.statusCode = code;
        return res;
      });
      res.json = vi.fn((body: unknown) => {
        res.jsonBody = body;
        return res;
      });
      res.setHeader = vi.fn();
      res.flushHeaders = vi.fn();
      res.write = vi.fn();
      return { req, res };
    };

    const userPairs = Array.from({ length: 6 }, () => makePair('user-cap'));
    for (let i = 0; i < 5; i++) {
      await handleProjectEventsSse(userPairs[i].req, userPairs[i].res);
      expect(userPairs[i].res.statusCode).toBe(200);
    }
    await handleProjectEventsSse(userPairs[5].req, userPairs[5].res);
    expect(userPairs[5].res.statusCode).toBe(429);
    expect(userPairs[5].res.jsonBody?.error?.code).toBe('SSE_USER_LIMIT_EXCEEDED');

    // Closing one frees a slot
    userPairs[0].req.emit('close');
    const retry = makePair('user-cap');
    await handleProjectEventsSse(retry.req, retry.res);
    expect(retry.res.statusCode).toBe(200);

    // Cleanup user-cap connections and test project cap
    for (let i = 1; i < 5; i++) userPairs[i].req.emit('close');
    retry.req.emit('close');

    process.env.SSE_MAX_CONNECTIONS_PER_PROJECT = '2';
    try {
      const p1 = makePair('u1');
      const p2 = makePair('u2');
      const p3 = makePair('u3');
      await handleProjectEventsSse(p1.req, p1.res);
      await handleProjectEventsSse(p2.req, p2.res);
      await handleProjectEventsSse(p3.req, p3.res);
      expect(p3.res.statusCode).toBe(429);
      expect(p3.res.jsonBody?.error?.code).toBe('SSE_PROJECT_LIMIT_EXCEEDED');
      p1.req.emit('close');
      p2.req.emit('close');
    } finally {
      if (prevProjMax === undefined) delete process.env.SSE_MAX_CONNECTIONS_PER_PROJECT;
      else process.env.SSE_MAX_CONNECTIONS_PER_PROJECT = prevProjMax;
    }
  });
});
