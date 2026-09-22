'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { fetchNeedsReview, verifySighting } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useProject } from '@/contexts/ProjectContext';
import { CheckCircle2, XCircle, AlertTriangle, BarChart2, Keyboard } from 'lucide-react';
import { LazyImage } from '@/components/lazy-image';
import { toast } from 'sonner';

interface Sighting {
  id: string;
  created_at: string;
  mediaUrl?: string;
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
  const confidenceColor = confidenceNum >= 60 ? 'text-success' : confidenceNum >= 30 ? 'text-warning' : 'text-error';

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
    <div className={`bg-surface border rounded-xl overflow-hidden transition-all hover:shadow-md ${
      isFocused ? 'border-accent-forest ring-2 ring-accent-forest/20' : 'border-border-subtle'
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
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Input
                  ref={correctionRef}
                  list="species-autocomplete"
                  placeholder="Enter correct species…"
                  value={correction}
                  onChange={e => setCorrection(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && correction.trim()) onCorrect(correction.trim()); }}
                  className="flex-1 h-9 text-sm"
                  disabled={processing}
                />
                {/* 2.8 — Species autocomplete datalist */}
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
                {isFocused && <kbd className="ml-2 text-[10px] bg-surface-sunken px-1.5 py-0.5 rounded font-mono">Enter</kbd>}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Keyboard Shortcut Help Overlay ────────────────────────────────────────────
function ShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-surface border border-border-subtle rounded-2xl shadow-2xl p-6 max-w-sm w-full mx-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-4">
          <Keyboard className="h-5 w-5 text-accent-forest" />
          <h3 className="font-heading font-semibold text-base">Keyboard Shortcuts</h3>
          <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground transition-colors">✕</button>
        </div>
        <div className="space-y-2 text-sm">
          {[
            { keys: ['V', 'Space'], action: 'Confirm AI species guess', dir: 'Press while focused on a card' },
            { keys: ['→'], action: 'Next sighting in queue', dir: 'Navigate forward' },
            { keys: ['←'], action: 'Previous sighting', dir: 'Navigate backward' },
            { keys: ['C'], action: 'Focus correction input', dir: 'Start typing correction' },
            { keys: ['Enter'], action: 'Submit correction', dir: 'When correction field has text' },
            { keys: ['Esc'], action: 'Blur input / close overlay', dir: '' },
            { keys: ['?'], action: 'Toggle this help', dir: '' },
          ].map(({ keys, action, dir }) => (
            <div key={action} className="flex items-start gap-3">
              <div className="flex gap-1 shrink-0 pt-0.5">
                {keys.map(k => (
                  <kbd key={k} className="bg-surface-sunken border border-border-subtle rounded px-1.5 py-0.5 text-[11px] font-mono">{k}</kbd>
                ))}
              </div>
              <div>
                <span className="text-foreground">{action}</span>
                {dir && <p className="text-[11px] text-muted-foreground">{dir}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ReviewPage() {
  const { activeProjectId: projectId, activeProject } = useProject();

  const [sightings, setSightings] = useState<Sighting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState<Record<string, boolean>>({});
  const [sort, setSort] = useState<string>('date_desc');
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [showHelp, setShowHelp] = useState(false);
  const [knownSpecies, setKnownSpecies] = useState<string[]>([]);

  useEffect(() => {
    async function loadData() {
      if (!projectId) { setLoading(false); return; }
      setLoading(true);
      setError(null);
      try {
        const rawData = await fetchNeedsReview(projectId, sort);
        const safeData = Array.isArray(rawData) ? rawData : [];
        setSightings(safeData);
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
    }
    loadData();
  }, [projectId, sort]);

  const handleConfirm = useCallback(async (sighting: Sighting) => {
    if (!projectId) return;
    setProcessing(p => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id);
      setSightings(prev => {
        const next = Array.isArray(prev) ? prev.filter(s => s.id !== sighting.id) : [];
        setFocusedIndex(i => Math.min(i, Math.max(0, next.length - 1)));
        return next;
      });
      toast.success('Sighting confirmed ✓');
    } catch {
      toast.error('Failed to confirm sighting.');
    } finally {
      setProcessing(p => ({ ...p, [sighting.id]: false }));
    }
  }, [projectId]);

  const handleCorrect = useCallback(async (sighting: Sighting, corrected: string) => {
    if (!projectId) return;
    setProcessing(p => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id, corrected);
      setSightings(prev => {
        const next = Array.isArray(prev) ? prev.filter(s => s.id !== sighting.id) : [];
        setFocusedIndex(i => Math.min(i, Math.max(0, next.length - 1)));
        return next;
      });
      toast.success(`Corrected to "${corrected}" ✓`);
    } catch {
      toast.error('Failed to correct sighting.');
    } finally {
      setProcessing(p => ({ ...p, [sighting.id]: false }));
    }
  }, [projectId]);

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
      {showHelp && <ShortcutHelp onClose={() => setShowHelp(false)} />}

      {/* Header */}
      <div className="border-b border-border-subtle bg-surface sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-heading text-xl font-bold flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-warning" />
                Needs Review
              </h1>
              {activeProject && (
                <p className="text-xs text-muted-foreground mt-0.5">
                  Project: <span className="font-medium text-foreground">{activeProject.name}</span>
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="h-8 text-xs bg-surface border border-border-subtle rounded-md px-2 focus:ring-1 focus:ring-accent-forest outline-none"
              >
                <option value="date_desc">Newest First</option>
                <option value="date_asc">Oldest First</option>
                <option value="species">Species</option>
              </select>
              {!loading && (
                <Badge
                  className={`text-sm px-3 py-1 ${
                    sightings.length > 0
                      ? 'bg-warning/15 text-warning border-warning/30'
                      : 'bg-success/15 text-success border-success/30'
                  }`}
                  variant="outline"
                >
                  {safeSightings.length} {safeSightings.length === 1 ? 'sighting' : 'sightings'} pending
                </Badge>
              )}
              {/* Keyboard shortcut hint */}
              <button
                onClick={() => setShowHelp(true)}
                className="h-8 w-8 flex items-center justify-center rounded-md border border-border-subtle bg-surface-sunken hover:bg-surface text-muted-foreground hover:text-foreground transition-colors"
                title="Keyboard shortcuts (?)"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-6 py-8">
        {/* No project selected */}
        {!projectId && !loading && (
          <div className="flex flex-col items-center justify-center p-16 bg-surface/50 border border-dashed border-border-subtle rounded-2xl text-center">
            <AlertTriangle className="h-12 w-12 text-muted-foreground/30 mb-4" />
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
              <div key={i} className="bg-surface border border-border-subtle rounded-xl overflow-hidden animate-pulse">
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
          <div className="p-4 bg-error/10 border border-error/30 rounded-xl text-error text-sm">{error}</div>
        )}

        {/* 2.7 — Enhanced "All Caught Up" empty state */}
        {!loading && !error && projectId && safeSightings.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-4 text-center">
            <div className="relative">
              <div className="h-24 w-24 rounded-full bg-success/10 flex items-center justify-center">
                <CheckCircle2 className="h-12 w-12 text-success" />
              </div>
              <span className="absolute -top-1 -right-1 text-2xl">🎉</span>
            </div>
            <div>
              <h2 className="font-heading text-2xl font-bold mb-2">All caught up!</h2>
              <p className="text-muted-foreground max-w-md leading-relaxed">
                No sightings need review in <strong className="text-foreground">{activeProject?.name}</strong>.
                New uploads will appear here automatically after AI processing when confidence is below threshold.
              </p>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Press <kbd className="bg-surface-sunken border border-border-subtle rounded px-1.5 py-0.5 font-mono">?</kbd> anytime to see keyboard shortcuts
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

      {/* Persistent keyboard hint */}
      {!loading && safeSightings.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40">
          <button
            onClick={() => setShowHelp(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-surface/90 backdrop-blur-sm border border-border-subtle rounded-full text-xs text-muted-foreground hover:text-foreground shadow-md transition-colors"
          >
            <Keyboard className="h-3 w-3" />
            <kbd className="font-mono">?</kbd> shortcuts
          </button>
        </div>
      )}
    </div>
  );
}
