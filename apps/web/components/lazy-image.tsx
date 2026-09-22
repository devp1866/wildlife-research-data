import { useState, useEffect, useRef } from "react";
import { Image as ImageIcon } from "lucide-react";
import { getMediaUrl } from "@/lib/api";

interface SightingItem {
  id: string;
  mediaUrl?: string | null;
  s3_object_key?: string;
  version?: number;
}

/**
 * LazyImage — 2.1 Progressive thumbnail loading
 *
 * Strategy:
 *   1. Show a CSS shimmer skeleton while nothing is loaded
 *   2. The browser loads the full-res presigned URL, but we apply a CSS
 *      blur filter that transitions from blurry → sharp as the image loads.
 *      This gives a "blur-up" progressive feel without extra S3 objects.
 *   3. Once onLoad fires, opacity and blur animate in with CSS transitions.
 *   4. Detail view (Explorer modal) always receives the full-res URL — no degradation.
 *
 * Uses IntersectionObserver so URLs are only fetched when the card is visible.
 */

const globalUrlCache = new Map<string, string>();

export function LazyImage({
  projectId,
  sighting,
  className = "",
  imgClassName = "object-cover",
}: {
  projectId: string;
  sighting: SightingItem;
  className?: string;
  imgClassName?: string;
}) {
  // Track which sighting ID the loaded/error state belongs to.
  // When sighting.id changes, 'loaded' and 'error' automatically derive to false
  // without needing a separate reset effect (avoids synchronous setState in effects).
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [errorId, setErrorId]   = useState<string | null>(null);
  
  // Initialize from props OR from global cache
  const [url, setUrl] = useState<string | null>(() => {
    if (sighting.mediaUrl) return sighting.mediaUrl;
    if (globalUrlCache.has(sighting.id)) return globalUrlCache.get(sighting.id)!;
    return null;
  });
  const ref = useRef<HTMLDivElement>(null);

  const loaded = loadedId === sighting.id;
  const error  = errorId  === sighting.id;

  useEffect(() => {
    if (!sighting.s3_object_key || url) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          observer.disconnect();
          getMediaUrl(projectId, sighting.id)
            .then((newUrl) => {
              if (newUrl) globalUrlCache.set(sighting.id, newUrl);
              setUrl(newUrl);
            })
            .catch(() => setErrorId(sighting.id));
        }
      },
      { threshold: 0.05, rootMargin: "100px" } // start loading 100px before entering viewport
    );

    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [projectId, sighting.id, sighting.s3_object_key, url]);

  const hasMedia = !!sighting.s3_object_key;

  return (
    <div
      ref={ref}
      className={`w-full h-full bg-surface-sunken flex items-center justify-center overflow-hidden relative ${className}`}
    >
      {/* Shimmer skeleton — visible until image is fully loaded */}
      {!loaded && !error && hasMedia && (
        <div className="absolute inset-0 z-10 overflow-hidden bg-surface-sunken">
          {/* Animated shimmer sweep */}
          <div
            className="absolute inset-0 animate-pulse bg-linear-to-r from-surface-sunken via-surface to-surface-sunken"
            style={{ backgroundSize: "200% 100%", animation: "shimmer 1.5s infinite" }}
          />
        </div>
      )}

      {/* Image with blur-up progressive effect */}
      {url && !error ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt="Wildlife sighting"
          loading="lazy"
          decoding="async"
          onLoad={() => setLoadedId(sighting.id)}
          onError={() => setErrorId(sighting.id)}
          className={`absolute inset-0 w-full h-full ${imgClassName}`}
          style={{
            transition: "opacity 0.4s ease, filter 0.6s ease",
            opacity: loaded ? 1 : 0,
            filter: loaded ? "blur(0px)" : "blur(8px)",
            transform: loaded ? "scale(1)" : "scale(1.04)", // subtle scale-in
            transitionProperty: "opacity, filter, transform",
          }}
        />
      ) : null}

      {/* No-media / error placeholder */}
      {(!hasMedia || error) && (
        <div className="flex flex-col items-center justify-center text-muted-foreground/50 z-10 gap-1.5">
          <div className="h-10 w-10 rounded-full bg-surface flex items-center justify-center">
            <ImageIcon className="h-5 w-5" />
          </div>
          <span className="text-[10px] font-medium">
            {error ? "Load failed" : "Field Note"}
          </span>
        </div>
      )}
    </div>
  );
}
