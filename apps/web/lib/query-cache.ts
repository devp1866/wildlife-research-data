/**
 * query-cache.ts — Client-Side Stale-While-Revalidate (SWR) Cache Manager
 *
 * Provides:
 *   1. 0ms instant tab switching by serving in-memory cached responses immediately.
 *   2. Silent background revalidation with deduplication of in-flight promises.
 *   3. Optimistic local cache mutations with rollback support.
 *   4. Shared query cache across Explorer, Review, Map, and Analytics views.
 */

'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  inFlightPromise?: Promise<T>;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const listeners = new Map<string, Set<(data: unknown) => void>>();

export interface QueryCacheOptions {
  ttlMs?: number; // Time in ms before cached data is considered stale (default: 60,000ms = 1min)
  enabled?: boolean; // Whether the query is enabled (default: true)
}

/**
 * Directly read an item from memory cache synchronously.
 */
export function getQueryCache<T>(key: string): T | undefined {
  return memoryCache.get(key)?.data as T | undefined;
}

/**
 * Manually set or optimistically update an item in the memory cache.
 * Notifies all active subscribers listening to this key.
 */
export function setQueryCache<T>(
  key: string,
  updater: T | ((prev: T | undefined) => T)
): T {
  const current = memoryCache.get(key)?.data as T | undefined;
  const newData =
    typeof updater === 'function'
      ? (updater as (prev: T | undefined) => T)(current)
      : updater;

  memoryCache.set(key, {
    data: newData,
    timestamp: Date.now(),
  });

  const subs = listeners.get(key);
  if (subs) {
    subs.forEach((cb) => cb(newData));
  }

  return newData;
}

/**
 * Invalidate cached queries matching a string prefix or regex pattern.
 */
export function invalidateQueryCache(pattern?: string | RegExp): void {
  if (!pattern) {
    memoryCache.clear();
    return;
  }

  for (const key of memoryCache.keys()) {
    const matches =
      typeof pattern === 'string' ? key.startsWith(pattern) : pattern.test(key);
    if (matches) {
      memoryCache.delete(key);
    }
  }
}

/**
 * Custom React Hook implementing Stale-While-Revalidate with In-Flight Deduplication.
 */
export function useQueryCache<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options: QueryCacheOptions = {}
) {
  const { ttlMs = 60_000, enabled = true } = options;

  // Initialize immediately from memory cache if available (0ms instant render)
  const cachedEntry = key ? (memoryCache.get(key) as CacheEntry<T> | undefined) : undefined;
  const [data, setData] = useState<T | undefined>(() => cachedEntry?.data);
  const [isLoading, setIsLoading] = useState<boolean>(() => !cachedEntry && enabled && !!key);
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  // Subscribe to external cache mutations (e.g. optimistic updates from other components)
  useEffect(() => {
    if (!key) return;

    if (!listeners.has(key)) {
      listeners.set(key, new Set());
    }
    const subs = listeners.get(key)!;
    const handleUpdate = (newData: unknown) => {
      setData(newData as T);
    };
    subs.add(handleUpdate);

    return () => {
      subs.delete(handleUpdate);
      if (subs.size === 0) listeners.delete(key);
    };
  }, [key]);

  // Execute or revalidate query
  const executeQuery = useCallback(
    async (isBackground: boolean) => {
      if (!key || !enabled) return;

      const entry = memoryCache.get(key) as CacheEntry<T> | undefined;

      // Deduplicate in-flight requests for the exact same key
      if (entry?.inFlightPromise) {
        try {
          const res = await entry.inFlightPromise;
          setData(res);
          return res;
        } catch (err: unknown) {
          setError(err instanceof Error ? err : new Error(String(err)));
          throw err;
        }
      }

      if (isBackground) {
        setIsRevalidating(true);
      } else {
        setIsLoading(true);
      }

      const promise = fetcherRef.current();

      // Store in-flight promise in cache
      memoryCache.set(key, {
        data: entry?.data,
        timestamp: entry?.timestamp || Date.now(),
        inFlightPromise: promise,
      });

      try {
        const result = await promise;
        memoryCache.set(key, {
          data: result,
          timestamp: Date.now(),
        });
        setData(result);
        setError(null);
        return result;
      } catch (err: unknown) {
        setError(err instanceof Error ? err : new Error(String(err)));
        throw err;
      } finally {
        const updated = memoryCache.get(key);
        if (updated) {
          updated.inFlightPromise = undefined;
        }
        setIsLoading(false);
        setIsRevalidating(false);
      }
    },
    [key, enabled]
  );

  useEffect(() => {
    if (!key || !enabled) return;

    let cancelled = false;
    const entry = memoryCache.get(key) as CacheEntry<T> | undefined;
    const isStale = !entry || Date.now() - entry.timestamp > ttlMs;

    queueMicrotask(() => {
      if (cancelled) return;
      if (entry?.data !== undefined) {
        setData(entry.data);
        if (isStale) {
          // Stale-While-Revalidate: serve cached data immediately, revalidate silently
          executeQuery(true).catch(() => {});
        }
      } else {
        // Cold fetch
        executeQuery(false).catch(() => {});
      }
    });

    return () => {
      cancelled = true;
    };
  }, [key, enabled, ttlMs, executeQuery]);

  // Optimistic mutation helper for the current query
  const mutate = useCallback(
    async (
      updater: T | ((prev: T | undefined) => T),
      shouldRevalidate: boolean = true
    ) => {
      if (!key) return;
      const updated = setQueryCache(key, updater);
      setData(updated);

      if (shouldRevalidate) {
        try {
          await executeQuery(true);
        } catch {
          // Revert on revalidation error if previous existed
          if (cachedEntry?.data) {
            setQueryCache(key, cachedEntry.data);
            setData(cachedEntry.data);
          }
        }
      }
    },
    [key, cachedEntry, executeQuery]
  );

  return {
    data,
    isLoading,
    isRevalidating,
    error,
    mutate,
    revalidate: () => executeQuery(true),
  };
}
