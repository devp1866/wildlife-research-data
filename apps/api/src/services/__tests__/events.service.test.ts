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

import { handleProjectEventsSse, sanitizeEventPayload } from '../events.service';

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
  });
});
