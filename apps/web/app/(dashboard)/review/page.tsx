'use client';

/**
 * /review — Needs Review queue
 *
 * Functional-only page (Phase 4). No styling pass — visual polish is
 * deferred to the parallel UI/UX track per Phase 4 coordination note.
 *
 * Shows sightings with status='needs_review', lets the researcher
 * confirm the AI guess (→ status='verified') or correct it.
 */

import { useEffect, useState } from 'react';
import { fetchNeedsReview, verifySighting, fetchProjects } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface Sighting {
  id: string;
  created_at: string;
  mediaUrl?: string;
  metadata?: {
    classification?: {
      species?: string;
      confidence?: number;
      top5?: Array<{ label: string; confidence: number }>;
    };
    detection?: {
      max_confidence?: number;
    };
    original_filename?: string;
  };
}

export default function ReviewPage() {
  const [sightings, setSightings] = useState<Sighting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const [processing, setProcessing] = useState<Record<string, boolean>>({});

  // Load the first project (same as Explorer — no project switcher in MVP)
  useEffect(() => {
    fetchProjects()
      .then((res) => {
        const pid = Array.isArray(res) && res.length > 0 ? res[0].id : null;
        setProjectId(pid);
      })
      .catch(() => setError('Could not load projects.'));
  }, []);

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    fetchNeedsReview(projectId)
      .then((res) => setSightings(res.data || []))
      .catch(() => setError('Failed to load needs-review sightings.'))
      .finally(() => setLoading(false));
  }, [projectId]);

  const handleConfirm = async (sighting: Sighting) => {
    if (!projectId) return;
    setProcessing((p) => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id);
      setSightings((prev) => prev.filter((s) => s.id !== sighting.id));
    } catch {
      alert('Failed to confirm sighting.');
    } finally {
      setProcessing((p) => ({ ...p, [sighting.id]: false }));
    }
  };

  const handleCorrect = async (sighting: Sighting) => {
    if (!projectId) return;
    const corrected = corrections[sighting.id]?.trim();
    if (!corrected) {
      alert('Please enter a species name to correct.');
      return;
    }
    setProcessing((p) => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id, corrected);
      setSightings((prev) => prev.filter((s) => s.id !== sighting.id));
    } catch {
      alert('Failed to correct sighting.');
    } finally {
      setProcessing((p) => ({ ...p, [sighting.id]: false }));
    }
  };

  if (loading) return <div className="p-8 text-muted-foreground">Loading needs-review queue…</div>;
  if (error) return <div className="p-8 text-warning">{error}</div>;

  return (
    <div className="p-8 bg-base h-full overflow-y-auto">
      <h1 className="font-heading text-2xl font-bold mb-2">Needs Review</h1>
      <p className="text-muted-foreground text-sm mb-6">
        {sightings.length} sighting{sightings.length !== 1 ? 's' : ''} awaiting human verification.
        Confirm the AI species guess or enter the correct species.
      </p>

      {sightings.length === 0 && (
        <p className="text-muted-foreground">No sightings need review right now.</p>
      )}

      <div className="space-y-4">
        {sightings.map((s) => {
          const cls = s.metadata?.classification;
          const filename = s.metadata?.original_filename || 'Unknown file';
          const aiSpecies = cls?.species || 'Unknown';
          const confidence = cls?.confidence != null ? (cls.confidence * 100).toFixed(1) : '—';

          return (
            <div
              key={s.id}
              className="border border-border-subtle bg-surface rounded-md p-4 flex gap-4 items-start"
            >
              {/* Thumbnail */}
              <div className="w-40 h-28 shrink-0 bg-surface-sunken rounded overflow-hidden flex items-center justify-center">
                {s.mediaUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.mediaUrl} alt={filename} className="w-full h-full object-cover" />
                ) : (
                  <span className="text-xs text-muted-foreground">No image</span>
                )}
              </div>

              {/* Details */}
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate text-sm mb-1" title={filename}>{filename}</p>
                <p className="text-xs text-muted-foreground mb-2">
                  Uploaded {new Date(s.created_at).toLocaleString()}
                </p>

                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xs text-muted-foreground">AI guess:</span>
                  <Badge variant="outline" className="text-xs font-mono">{aiSpecies}</Badge>
                  <span className="text-xs text-muted-foreground">({confidence}% confidence)</span>
                </div>

                {/* Top-5 (for transparency) */}
                {cls?.top5 && cls.top5.length > 1 && (
                  <details className="mb-3">
                    <summary className="text-xs text-muted-foreground cursor-pointer">Top-5 guesses</summary>
                    <ul className="text-xs mt-1 space-y-0.5 ml-2">
                      {cls.top5.map((item, i) => (
                        <li key={i} className="font-mono text-muted-foreground">
                          {i + 1}. {item.label} — {(item.confidence * 100).toFixed(1)}%
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {/* Actions */}
                <div className="flex gap-2 items-center flex-wrap">
                  <Button
                    size="sm"
                    className="bg-accent-forest text-white"
                    onClick={() => handleConfirm(s)}
                    disabled={processing[s.id]}
                  >
                    ✓ Confirm: {aiSpecies}
                  </Button>

                  <Input
                    placeholder="Correct species…"
                    value={corrections[s.id] || ''}
                    onChange={(e) => setCorrections((c) => ({ ...c, [s.id]: e.target.value }))}
                    className="w-40 h-8 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleCorrect(s)}
                    disabled={processing[s.id] || !corrections[s.id]?.trim()}
                  >
                    Correct &amp; Verify
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
