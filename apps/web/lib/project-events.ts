'use client';

import { fetchEventSource } from '@microsoft/fetch-event-source';
import { getCachedSession } from './supabase-client';

export interface ProjectSightingEvent {
  type: 'sighting.created' | 'sighting.updated' | 'sighting.deleted' | 'sighting.status_changed';
  sightingId: string;
  status?: string;
}

const getEventsBaseUrl = () =>
  typeof window !== 'undefined'
    ? '/api'
    : process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

/**
 * Subscribes to authenticated project SSE events using Authorization header.
 * Returns an abort/unsubscribe function.
 */
export function subscribeProjectEvents(
  projectId: string,
  onEvent: (event: ProjectSightingEvent) => void
): () => void {
  const controller = new AbortController();
  let stopped = false;

  const connect = async () => {
    try {
      const session = await getCachedSession();
      if (!session || stopped) return;

      await fetchEventSource(`${getEventsBaseUrl()}/projects/${projectId}/events`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
        openWhenHidden: true,
        async onopen(response) {
          if (response.ok) return;
          if (response.status === 401 || response.status === 403) {
            stopped = true;
            controller.abort();
            throw new Error(`SSE unauthorized (${response.status})`);
          }
          throw new Error(`SSE connection failed (${response.status})`);
        },
        onmessage(msg) {
          if (msg.event !== 'sighting' || !msg.data) return;
          try {
            const parsed = JSON.parse(msg.data) as ProjectSightingEvent;
            if (parsed && parsed.sightingId && parsed.type) {
              onEvent(parsed);
            }
          } catch {
            // Ignore malformed event frames
          }
        },
        onerror(err) {
          if (stopped || controller.signal.aborted) {
            throw err;
          }
          // Returning undefined lets fetch-event-source retry with backoff
          return 5000;
        },
      });
    } catch {
      // Closed or aborted cleanly
    }
  };

  void connect();

  return () => {
    stopped = true;
    controller.abort();
  };
}
