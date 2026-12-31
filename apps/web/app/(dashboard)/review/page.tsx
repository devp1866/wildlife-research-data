'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { fetchNeedsReview, verifySighting, autoVerifySightings } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useProject } from '@/contexts/ProjectContext';
import { CheckCircle2, XCircle, AlertTriangle, BarChart2, Keyboard, Sparkles } from 'lucide-react';
import { LazyImage } from '@/components/lazy-image';
import { toast } from 'sonner';
import { getQueryCache, setQueryCache, invalidateQueryCache } from '@/lib/query-cache';

interface Sighting {
  id: string;
  created_at: string;
  mediaUrl?: string;
  thumbnailUrl?: string;
  s3_object_key?: string;
  metadata?: {
    classification?: {
      species?: string;
      confidence?: number;
      top5?: Array<{ label: string; confidence: number }>;
    };
    detection?: { max_confidence?: number };
    original_filename?: string;
  };
}

// ── Review Card ───────────────────────────────────────────────────────────────
function ReviewCard({
  sighting,
  projectId,
  onConfirm,
  onCorrect,
  processing,
  isFocused,
  knownSpecies,
}: {
  sighting: Sighting;
  projectId: string;
  onConfirm: () => void;
  onCorrect: (species: string) => void;
  processing: boolean;
  isFocused: boolean;
  knownSpecies: string[];
}) {
  const [correction, setCorrection] = useState('');
  const [showTop5, setShowTop5] = useState(false);
  const correctionRef = useRef<HTMLInputElement>(null);

  const cls = sighting.metadata?.classification;
  const filename = sighting.metadata?.original_filename || sighting.id.slice(0, 12);
  const aiSpecies = cls?.species || 'Unknown';
  const confidence = cls?.confidence != null ? (cls.confidence * 100).toFixed(1) : '—';
  // Guard: top5 must be a real array — ML can return objects, null, or strings
  const top5 = Array.isArray(cls?.top5) ? cls.top5 : [];
  const confidenceNum = cls?.confidence ? cls.confidence * 100 : 0;
  const confidenceColor = confidenceNum >= 60 ? 'text-success' : confidenceNum >= 30 ? 'text-accent-amber-text' : 'text-error';

  // Expose correctionRef focus to parent via keyboard shortcut 'C'
  useEffect(() => {
    if (!isFocused) return;
    const handler = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        correctionRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFocused]);

  return (
    <div className={`bg-surface border rounded-md overflow-hidden transition-shadow hover:shadow-md ${
      isFocused ? 'border-accent-forest ring-2 ring-accent-forest/25' : 'border-border-subtle'
    }`}>
      <div className="flex flex-col md:flex-row">
        {/* Image */}
        <div className="w-full md:w-72 shrink-0 aspect-video md:aspect-auto md:h-auto bg-[#0d0d0d] relative overflow-hidden">
          <LazyImage projectId={projectId} sighting={sighting} className="w-full h-full" imgClassName="object-cover" />
          <div className="absolute bottom-0 left-0 right-0 bg-linear-to-t from-black/80 to-transparent p-3 pointer-events-none">
            <p className="text-white/90 text-xs font-medium truncate">{filename}</p>
            <p className="text-white/50 text-[10px]">{new Date(sighting.created_at).toLocaleString()}</p>
          </div>
        </div>

        {/* Details */}
        <div className="flex-1 p-5 flex flex-col gap-4 min-w-0">
          {/* AI Prediction */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <BarChart2 className="h-4 w-4 text-muted-foreground" />
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">AI Classification</span>
            </div>
            <div className="flex items-center gap-3 mb-3">
              <span className="text-xl font-heading font-bold capitalize">{aiSpecies}</span>
              <span className={`text-sm font-mono font-medium ${confidenceColor}`}>{confidence}%</span>
            </div>
            {/* Confidence bar */}
            <div className="w-full bg-surface-sunken rounded-full h-1.5 mb-3">
              <div
                className={`h-1.5 rounded-full transition-all ${
                  confidenceNum >= 60 ? 'bg-success' : confidenceNum >= 30 ? 'bg-warning' : 'bg-error'
                }`}
                style={{ width: `${confidenceNum}%` }}
              />
            </div>
            {/* Top 5 */}
            {top5.length > 1 && (
              <div>
                <button
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                  onClick={() => setShowTop5(!showTop5)}
                >
                  {showTop5 ? '▾' : '▸'} {top5.length} AI guesses
                </button>
                {showTop5 && (
                  <div className="mt-2 space-y-1.5">
                    {top5.map((item, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground w-4 font-mono">{i + 1}.</span>
                        <button
                          className="text-xs capitalize flex-1 text-left hover:text-accent-forest transition-colors"
                          onClick={() => { setCorrection(item.label); correctionRef.current?.focus(); }}
                          title="Use this as correction"
                        >
                          {item.label}
                        </button>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          {(item.confidence * 100).toFixed(1)}%
                        </span>
                        <div className="w-16 bg-surface-sunken rounded-full h-1">
                          <div className="h-1 bg-border-subtle rounded-full" style={{ width: `${item.confidence * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="space-y-3 mt-auto">
            {/* Confirm AI guess */}
            <Button
              className="w-full bg-accent-forest text-white hover:opacity-90 h-9"
              onClick={onConfirm}
              disabled={processing}
            >
              <CheckCircle2 className="h-4 w-4 mr-2" />
              Confirm: <span className="capitalize ml-1">{aiSpecies}</span>
              {isFocused && <kbd className="ml-auto text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-mono">V</kbd>}
            </Button>

            {/* Correct with different species — with autocomplete */}
            <div className="space-y-1.5">
              <Label htmlFor={`correction-${sighting.id}`} className="text-xs font-medium text-muted-foreground">
                Or correct species
              </Label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="flex-1 relative">
                  <Input
                    id={`correction-${sighting.id}`}
                    ref={correctionRef}
                    list="species-autocomplete"
                    placeholder="Enter correct species…"
                    value={correction}
                    onChange={e => setCorrection(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && correction.trim()) onCorrect(correction.trim()); }}
                    className="flex-1 h-9 text-sm"
                    disabled={processing}
                  />
                  {/* Species autocomplete datalist */}
                  <datalist id="species-autocomplete">
                    {knownSpecies.map(s => <option key={s} value={s} />)}
                  </datalist>
                </div>
                <Button
                  variant="outline"
                  className="h-9 shrink-0 border-border-subtle"
                  onClick={() => { if (correction.trim()) onCorrect(correction.trim()); }}
                  disabled={processing || !correction.trim()}
                >
                  <XCircle className="h-4 w-4 mr-1.5 text-muted-foreground" />
                  Correct
                  {isFocused && <kbd className="ml-2 text-[10px] bg-surface-sunken px-1.5 py-0.5 rounded-sm font-mono">Enter</kbd>}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Keyboard Shortcut Help Dialog ────────────────────────────────────────────
function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-accent-forest" />
            Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription>
            Speed through verification using the keyboard.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2.5 text-sm py-2">
          {[
            { keys: ['V', 'Space'], action: 'Confirm AI species guess', dir: 'Press while focused on a card' },
            { keys: ['→'], action: 'Next sighting in queue', dir: 'Navigate forward' },
            { keys: ['←'], action: 'Previous sighting', dir: 'Navigate backward' },
            { keys: ['C'], action: 'Focus correction input', dir: 'Start typing correction' },
            { keys: ['Enter'], action: 'Submit correction', dir: 'When correction field has text' },
            { keys: ['Esc'], action: 'Blur input / close dialog', dir: '' },
            { keys: ['?'], action: 'Toggle this help', dir: '' },
          ].map(({ keys, action, dir }) => (
            <div key={action} className="flex items-start gap-3">
              <div className="flex gap-1 shrink-0 pt-0.5">
                {keys.map(k => (
                  <kbd key={k} className="bg-surface-sunken border border-border-subtle rounded-sm px-1.5 py-0.5 text-[11px] font-mono">{k}</kbd>
                ))}
              </div>
              <div>
                <span className="text-foreground">{action}</span>
                {dir && <p className="text-[11px] text-muted-foreground">{dir}</p>}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Auto-Verify Modal with Dry Run ────────────────────────────────────────────
function AutoVerifyModal({
  projectId,
  isOpen,
  onClose,
  onSuccess,
}: {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [threshold, setThreshold] = useState(85);
  const [dryRunLoading, setDryRunLoading] = useState(false);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!isOpen || !projectId) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      setDryRunLoading(true);
      try {
        const res = await autoVerifySightings(projectId, threshold / 100, undefined, true);
        if (!cancelled) {
          setPreviewCount(res.matchedCount ?? res.verifiedCount ?? 0);
        }
      } catch (err) {
        console.error('Dry run error:', err);
      } finally {
        if (!cancelled) setDryRunLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, projectId, threshold]);

  const handleApply = async () => {
    setApplying(true);
    try {
      const res = await autoVerifySightings(projectId, threshold / 100, undefined, false);
      toast.success(`Successfully auto-verified ${res.verifiedCount} sightings!`);
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Auto-verification failed';
      toast.error(msg);
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(next) => !next && !applying && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!applying}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent-forest" />
            Batch Auto-Verify
          </DialogTitle>
          <DialogDescription>
            Automatically approve pending sightings where the AI classification confidence meets or exceeds your threshold.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 space-y-4">
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <Label htmlFor="auto-verify-threshold" className="text-xs font-medium">Confidence Threshold</Label>
              <span className="font-mono text-sm font-bold text-accent-forest">{threshold}%</span>
            </div>
            <input
              id="auto-verify-threshold"
              type="range"
              min="50"
              max="99"
              step="1"
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-full accent-accent-forest cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-muted-foreground font-mono mt-1">
              <span>50% (Permissive)</span>
              <span>85% (Recommended)</span>
              <span>99% (Strict)</span>
            </div>
          </div>

          <div className="bg-surface-sunken p-3.5 rounded-md border border-border-subtle flex items-center justify-between gap-2">
            <div className="text-xs">
              <span className="text-muted-foreground">Qualifying sightings:</span>
              <p className="font-semibold text-foreground">
                {dryRunLoading
                  ? 'Calculating candidate count...'
                  : previewCount === 0
                  ? 'No sightings meet this threshold'
                  : `${previewCount ?? 0} sightings qualify`}
              </p>
            </div>
            {dryRunLoading && (
              <div className="w-4 h-4 border-2 border-accent-forest border-t-transparent rounded-full animate-spin shrink-0" />
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose} disabled={applying}>Cancel</Button>
          <Button
            size="sm"
            onClick={handleApply}
            disabled={applying || dryRunLoading || (previewCount === 0)}
            className="bg-accent-forest hover:bg-canopy-mid text-white"
          >
            {applying ? 'Verifying...' : `Auto-Verify (${previewCount ?? 0})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ReviewPage() {
  const { activeProjectId: projectId, activeProject, hasPermission } = useProject();
  const canVerify = hasPermission('sightings.verify');

  const [sort, setSort] = useState<string>('date_desc');
  const [sightings, setSightings] = useState<Sighting[]>(() => {
    if (projectId) return getQueryCache<Sighting[]>(`review:${projectId}:${sort}`) || [];
    return [];
  });
  const [loading, setLoading] = useState(() => {
    if (projectId && getQueryCache(`review:${projectId}:${sort}`)) return false;
    return true;
  });
  const [error, setError] = useState<string | null>(null);
  const [processing] = useState<Record<string, boolean>>({});
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [showHelp, setShowHelp] = useState(false);
  const [showAutoVerify, setShowAutoVerify] = useState(false);
  const [knownSpecies, setKnownSpecies] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    if (!projectId) { setLoading(false); return; }
    const cached = getQueryCache<Sighting[]>(`review:${projectId}:${sort}`);
    if (cached && cached.length > 0) {
      setSightings(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const rawData = await fetchNeedsReview(projectId, sort);
      const safeData = Array.isArray(rawData) ? rawData : [];
      setSightings(safeData);
      setQueryCache(`review:${projectId}:${sort}`, safeData);
      setFocusedIndex(0);

      // Build species list for autocomplete from verified sightings in result
      const species = Array.from(new Set(
        safeData
          .map((s: Sighting) => s.metadata?.classification?.species)
          .filter(Boolean) as string[]
      ));
      setKnownSpecies(species);
    } catch {
      setError('Failed to load review queue. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [projectId, sort]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleConfirm = useCallback(async (sighting: Sighting) => {
    if (!projectId) return;
    // Optimistic removal: instantly advance UI with 0ms delay
    setSightings(prev => {
      const next = Array.isArray(prev) ? prev.filter(s => s.id !== sighting.id) : [];
      setFocusedIndex(i => Math.min(i, Math.max(0, next.length - 1)));
      setQueryCache(`review:${projectId}:${sort}`, next);
      return next;
    });
    toast.success('Sighting confirmed ✓');
    try {
      await verifySighting(projectId, sighting.id);
      invalidateQueryCache(`sightings:${projectId}`);
    } catch {
      toast.error('Failed to confirm sighting. Restoring to queue.');
      loadData();
    }
  }, [projectId, sort, loadData]);

  const handleCorrect = useCallback(async (sighting: Sighting, corrected: string) => {
    if (!projectId) return;
    // Optimistic removal: instantly advance UI with 0ms delay
    setSightings(prev => {
      const next = Array.isArray(prev) ? prev.filter(s => s.id !== sighting.id) : [];
      setFocusedIndex(i => Math.min(i, Math.max(0, next.length - 1)));
      setQueryCache(`review:${projectId}:${sort}`, next);
      return next;
    });
    toast.success(`Corrected to "${corrected}" ✓`);
    try {
      await verifySighting(projectId, sighting.id, corrected);
      invalidateQueryCache(`sightings:${projectId}`);
    } catch {
      toast.error('Failed to correct sighting. Restoring to queue.');
      loadData();
    }
  }, [projectId, sort, loadData]);

  // ── Keyboard shortcuts ──────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;

      if (e.key === '?') { setShowHelp(h => !h); return; }
      if (e.key === 'Escape') { setShowHelp(false); if (inInput) (e.target as HTMLElement).blur(); return; }

      if (inInput) return; // Don't intercept typing in inputs

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex(i => Math.min(i + 1, sightings.length - 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex(i => Math.max(i - 1, 0));
      } else if ((e.key === 'v' || e.key === 'V' || e.key === ' ') && sightings[focusedIndex]) {
        e.preventDefault();
        handleConfirm(sightings[focusedIndex]);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [sightings, focusedIndex, handleConfirm]);

  // Guard: ensure sightings is always an array of objects before sorting
  // (defensive against API shape mismatches or stale state)
  const safeSightings = Array.isArray(sightings) ? sightings.filter(Boolean) : [];

  const sortedSightings = [...safeSightings].sort((a, b) => {
    if (!a || !b) return 0;
    
    // Use created_at, fallback to timestamp (Supabase sightings may use either)
    const dateA = a.created_at ?? (a as { timestamp?: string }).timestamp;
    const dateB = b.created_at ?? (b as { timestamp?: string }).timestamp;
    
    if (sort === 'species') {
      const sa = String(a.metadata?.classification?.species || '');
      const sb = String(b.metadata?.classification?.species || '');
      return sa.localeCompare(sb);
    }

    // Parse dates safely, fallback to 0 if NaN/Invalid
    let ta = dateA ? new Date(dateA).getTime() : 0;
    let tb = dateB ? new Date(dateB).getTime() : 0;
    if (Number.isNaN(ta)) ta = 0;
    if (Number.isNaN(tb)) tb = 0;

    if (sort === 'date_asc') return ta - tb;
    return tb - ta; // date_desc
  });

  return (
    <div className="h-full overflow-y-auto">
      <ShortcutHelp open={showHelp} onClose={() => setShowHelp(false)} />
      {projectId && (
        <AutoVerifyModal
          projectId={projectId}
          isOpen={showAutoVerify}
          onClose={() => setShowAutoVerify(false)}
          onSuccess={loadData}
        />
      )}

      {/* Header */}
      <div className="border-b border-border-subtle bg-surface sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="font-heading text-xl font-bold flex items-center gap-2 text-foreground">
                <AlertTriangle className="h-5 w-5 text-accent-amber-text" />
                Needs Review
              </h1>
              {activeProject && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Project: <span className="font-medium text-foreground">{activeProject.name}</span>
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canVerify && (
                <Button
                  onClick={() => setShowAutoVerify(true)}
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 border-accent-forest/30 text-accent-forest hover:bg-accent-forest/10 text-xs font-medium"
                  title="Auto-verify sightings that meet confidence threshold"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Auto-Verify
                </Button>
              )}

              <select
                aria-label="Sort review queue"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="h-8 text-xs bg-surface border border-border-subtle rounded-md px-2 focus-visible:ring-2 focus-visible:ring-ring outline-none"
              >
                <option value="date_desc">Newest First</option>
                <option value="date_asc">Oldest First</option>
                <option value="species">Species</option>
              </select>
              {!loading && (
                <Badge
                  className={`text-xs px-2.5 py-1 h-8 ${
                    sightings.length > 0
                      ? 'bg-accent-amber/12 text-accent-amber-text border-accent-amber/30'
                      : 'bg-success/12 text-success border-success/30'
                  }`}
                  variant="outline"
                >
                  {safeSightings.length} pending
                </Badge>
              )}
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                aria-label="Keyboard shortcuts"
                className="h-8 w-8 flex items-center justify-center rounded-md border border-border-subtle bg-surface-sunken hover:bg-surface text-muted-foreground hover:text-foreground transition-colors"
                title="Keyboard shortcuts (?)"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* No project selected */}
        {!projectId && !loading && (
          <div className="flex flex-col items-center justify-center p-12 sm:p-16 bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md text-center">
            <AlertTriangle className="h-10 w-10 text-muted-foreground/40 mb-4" />
            <h3 className="text-lg font-heading font-semibold mb-2">No Project Selected</h3>
            <p className="text-sm text-muted-foreground max-w-sm">
              Select a project from the sidebar to see its review queue.
            </p>
          </div>
        )}

        {/* Loading skeleton */}
        {loading && (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="bg-surface border border-border-subtle rounded-md overflow-hidden animate-pulse">
                <div className="flex flex-col md:flex-row">
                  <div className="w-full md:w-72 h-48 bg-surface-sunken" />
                  <div className="flex-1 p-5 space-y-4">
                    <div className="h-4 bg-surface-sunken rounded w-1/2" />
                    <div className="h-8 bg-surface-sunken rounded w-3/4" />
                    <div className="h-2 bg-surface-sunken rounded w-full" />
                    <div className="h-9 bg-surface-sunken rounded" />
                    <div className="h-9 bg-surface-sunken rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div role="alert" className="p-4 bg-error/10 border border-error/30 rounded-md text-error text-sm flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button size="sm" variant="outline" onClick={loadData} className="border-error/30 text-error hover:bg-error/10">
              Retry
            </Button>
          </div>
        )}

        {/* Enhanced "All Caught Up" empty state */}
        {!loading && !error && projectId && safeSightings.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 px-4 gap-4 text-center bg-surface bg-topo-pattern border border-border-subtle rounded-md">
            <div className="h-16 w-16 rounded-md bg-success/10 flex items-center justify-center border border-success/20">
              <CheckCircle2 className="h-8 w-8 text-success" />
            </div>
            <div>
              <h2 className="font-heading text-2xl font-bold mb-2 text-foreground">All caught up</h2>
              <p className="text-muted-foreground max-w-md text-sm leading-relaxed">
                No sightings need review in <strong className="text-foreground">{activeProject?.name}</strong>.
                New uploads appear here automatically after AI processing when confidence is below threshold.
              </p>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Press <kbd className="bg-surface-sunken border border-border-subtle rounded-sm px-1.5 py-0.5 font-mono">?</kbd> anytime for keyboard shortcuts
            </p>
          </div>
        )}

        {/* Review cards */}
        {!loading && !error && sortedSightings.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Review AI classifications below. Use <kbd className="bg-surface-sunken border border-border-subtle rounded px-1 font-mono">V</kbd> to confirm,{' '}
                <kbd className="bg-surface-sunken border border-border-subtle rounded px-1 font-mono">←</kbd>/<kbd className="bg-surface-sunken border border-border-subtle rounded px-1 font-mono">→</kbd> to navigate.
              </p>
              <button
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                onClick={() => setShowHelp(true)}
              >
                <Keyboard className="h-3 w-3" /> shortcuts
              </button>
            </div>
            {sortedSightings.map((s, idx) => (
              <div key={s.id} onClick={() => setFocusedIndex(idx)}>
                <ReviewCard
                  sighting={s}
                  projectId={projectId!}
                  processing={!!processing[s.id]}
                  onConfirm={() => handleConfirm(s)}
                  onCorrect={(corrected) => handleCorrect(s, corrected)}
                  isFocused={idx === focusedIndex}
                  knownSpecies={knownSpecies}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Subtle inline shortcut button on desktop avoids overlapping Toaster */}
      {!loading && safeSightings.length > 0 && (
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-8 hidden sm:flex justify-end">
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-surface border border-border-subtle rounded-md text-xs text-muted-foreground hover:text-foreground shadow-xs transition-colors"
          >
            <Keyboard className="h-3.5 w-3.5" />
            <kbd className="font-mono">?</kbd> shortcuts
          </button>
        </div>
      )}
    </div>
  );
}
