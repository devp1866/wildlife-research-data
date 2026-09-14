'use client';

import { useEffect, useState } from 'react';
import { fetchNeedsReview, verifySighting } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useProject } from '@/contexts/ProjectContext';
import { CheckCircle2, XCircle, AlertTriangle, BarChart2 } from 'lucide-react';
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

// Lazy-loading review card component
function ReviewCard({ 
  sighting, 
  projectId,
  onConfirm, 
  onCorrect, 
  processing 
}: { 
  sighting: Sighting; 
  projectId: string;
  onConfirm: () => void; 
  onCorrect: (species: string) => void;
  processing: boolean;
}) {
  const [correction, setCorrection] = useState('');
  const [showTop5, setShowTop5] = useState(false);

  const cls = sighting.metadata?.classification;
  const filename = sighting.metadata?.original_filename || sighting.id.slice(0, 12);
  const aiSpecies = cls?.species || 'Unknown';
  const confidence = cls?.confidence != null ? (cls.confidence * 100).toFixed(1) : '—';
  const top5 = cls?.top5 || [];
  const confidenceNum = cls?.confidence ? cls.confidence * 100 : 0;

  const confidenceColor = confidenceNum >= 60 
    ? 'text-success' 
    : confidenceNum >= 30 ? 'text-warning' : 'text-error';

  return (
    <div 
      className="bg-surface border border-border-subtle rounded-xl overflow-hidden transition-all hover:border-border-subtle/60 hover:shadow-md"
    >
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
                        <span className="text-xs capitalize flex-1">{item.label}</span>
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
            </Button>

            {/* Correct with different species */}
            <div className="flex gap-2">
              <Input
                placeholder="Enter correct species..."
                value={correction}
                onChange={e => setCorrection(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && correction.trim()) onCorrect(correction.trim()); }}
                className="flex-1 h-9 text-sm"
                disabled={processing}
              />
              <Button
                variant="outline"
                className="h-9 shrink-0 border-border-subtle"
                onClick={() => { if (correction.trim()) onCorrect(correction.trim()); }}
                disabled={processing || !correction.trim()}
              >
                <XCircle className="h-4 w-4 mr-1.5 text-muted-foreground" />
                Correct
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ReviewPage() {
  const { activeProjectId: projectId, activeProject } = useProject();
  
  const [sightings, setSightings] = useState<Sighting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState<Record<string, boolean>>({});
  const [sort, setSort] = useState<string>('date_desc');

  useEffect(() => {
    async function loadData() {
      if (!projectId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchNeedsReview(projectId, sort);
        setSightings(res.data || []);
      } catch {
        setError('Failed to load review queue.');
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [projectId, sort]);

  const handleConfirm = async (sighting: Sighting) => {
    if (!projectId) return;
    setProcessing(p => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id);
      setSightings(prev => prev.filter(s => s.id !== sighting.id));
    } catch {
      toast.error('Failed to confirm sighting.');
    } finally {
      setProcessing(p => ({ ...p, [sighting.id]: false }));
    }
  };

  const handleCorrect = async (sighting: Sighting, corrected: string) => {
    if (!projectId) return;
    setProcessing(p => ({ ...p, [sighting.id]: true }));
    try {
      await verifySighting(projectId, sighting.id, corrected);
      setSightings(prev => prev.filter(s => s.id !== sighting.id));
    } catch {
      toast.error('Failed to correct sighting.');
    } finally {
      setProcessing(p => ({ ...p, [sighting.id]: false }));
    }
  };

  return (
    <div className="min-h-screen bg-base text-foreground">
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
            <div className="flex items-center gap-4">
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
                  {sightings.length} {sightings.length === 1 ? 'sighting' : 'sightings'} pending
                </Badge>
              )}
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

        {/* Loading */}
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
          <div className="p-4 bg-error/10 border border-error/30 rounded-xl text-error text-sm">
            {error}
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && projectId && sightings.length === 0 && (
          <div className="flex flex-col items-center justify-center p-16 bg-surface/50 border border-dashed border-border-subtle rounded-2xl text-center">
            <div className="h-16 w-16 bg-success/10 text-success rounded-2xl flex items-center justify-center mb-4">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-heading font-semibold mb-2">All caught up!</h3>
            <p className="text-sm text-muted-foreground max-w-sm">
              No sightings are waiting for review in <strong>{activeProject?.name}</strong>. 
              New images will appear here after AI processing when confidence is below threshold.
            </p>
          </div>
        )}

        {/* Review cards */}
        {!loading && !error && sightings.length > 0 && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Review AI classifications below. Confirm if correct, or enter the right species name and click Correct.
            </p>
            {sightings.map(s => (
              <ReviewCard
                key={s.id}
                sighting={s}
                projectId={projectId!}
                processing={!!processing[s.id]}
                onConfirm={() => handleConfirm(s)}
                onCorrect={(corrected) => handleCorrect(s, corrected)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
