import { useState, useEffect, useRef } from "react";
import { Image as ImageIcon } from "lucide-react";
import { getMediaUrl } from "@/lib/api";

interface SightingItem {
  id: string;
  mediaUrl?: string | null;
  s3_object_key?: string;
  version?: number;
}

export function LazyImage({ projectId, sighting, className = "", imgClassName = "object-cover" }: { projectId: string; sighting: SightingItem, className?: string, imgClassName?: string }) {
  const [url, setUrl] = useState<string | null>(sighting.mediaUrl || null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sighting.s3_object_key || url) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          observer.disconnect();
          getMediaUrl(projectId, sighting.id)
            .then(setUrl)
            .catch(() => setError(true));
        }
      },
      { threshold: 0.1 }
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [projectId, sighting.id, sighting.s3_object_key, url]);

  return (
    <div ref={ref} className={`w-full h-full bg-surface-sunken flex items-center justify-center overflow-hidden relative ${className}`}>
      {url && !error ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img 
          src={url} 
          alt="Sighting Media" 
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => setError(true)}
          className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${imgClassName} ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : null}
      {!loaded && !error && (
        <div className="absolute inset-0 bg-surface-sunken animate-pulse" />
      )}
      {(!sighting.s3_object_key || error) && (
        <div className="flex flex-col items-center justify-center text-muted-foreground/50 z-10">
          <ImageIcon className="h-8 w-8 mb-2" />
          <span className="text-xs font-medium">Field Note</span>
        </div>
      )}
    </div>
  );
}
