'use client';

/**
 * /review — Needs Review queue
 *
 * Polished layout view matching Design.md specifications.
 * Shows sightings with status='needs_review', lets the researcher
 * confirm the AI guess (→ status='verified') or correct it.
 */

import { useEffect, useState } from 'react';
import { fetchNeedsReview, verifySighting, fetchProjects } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { TopographyBackground } from '@/components/topography-bg';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ImageIcon, Loader2 } from 'lucide-react';
import Image from 'next/image';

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
  const [expandedTop5, setExpandedTop5] = useState<Record<string, boolean>>({});

  // Load the first project
  useEffect(() => {
    fetchProjects()
      .then((res) => {
        const pid = Array.isArray(res) && res.length > 0 ? res[0].id : null;
        setProjectId(pid);
      })
      .catch(() => setError('Could not load projects.'))
      .finally(() => {
        if (!projectId) setLoading(false);
      });
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    let mounted = true;
    
    const timer = setTimeout(() => {
      if (mounted) setLoading(true);
    }, 0);

    fetchNeedsReview(projectId)
      .then((res) => {
        clearTimeout(timer);
        if (mounted) setSightings(res.data || []);
      })
      .catch(() => setError('Failed to load needs-review sightings. Verify connection.'))
      .finally(() => {
        clearTimeout(timer);
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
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

  const toggleTop5 = (id: string) => {
    setExpandedTop5(prev => ({ ...prev, [id]: !prev[id] }));
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-text-secondary">
        <Loader2 className="h-8 w-8 animate-spin text-accent-forest mb-2" />
        <p className="text-xs font-mono tracking-wider">RETRIEVING AUDIT QUEUE...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 max-w-md mx-auto my-12 text-center border border-accent-rust/30 bg-accent-rust/5 text-accent-rust rounded-md">
        <AlertTriangle className="h-8 w-8 mx-auto mb-3" />
        <h3 className="font-heading font-bold text-base mb-1">Queue Synchronization Failure</h3>
        <p className="text-xs leading-relaxed">{error}</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 bg-base h-full overflow-y-auto">
      <header className="mb-8 border-b border-border-subtle/50 pb-6 shrink-0">
        <h1 className="font-heading text-3xl font-bold text-foreground mb-1.5">Verification Queue</h1>
        <p className="text-text-secondary text-sm">
          {sightings.length} camera-trap sighting{sightings.length !== 1 ? 's' : ''} awaiting human verification audit.
        </p>
      </header>

      {sightings.length === 0 ? (
        /* Empty Queue State matching Design.md */
        <div className="relative border border-border-subtle/80 bg-surface rounded-md p-12 text-center max-w-lg mx-auto my-12 overflow-hidden shadow-sm flex flex-col items-center justify-center">
          <TopographyBackground />
          <div className="relative z-10 flex flex-col items-center">
            <div className="h-12 w-12 bg-accent-forest/5 rounded-full flex items-center justify-center text-accent-forest mb-4 border border-accent-forest/20">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h3 className="font-heading text-lg font-bold text-foreground mb-2">Verification Queue Clear</h3>
            <p className="text-text-secondary text-sm max-w-sm">
              All ML classifications have been verified. Outstanding records are currently processing or clear.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6 max-w-4xl">
          {sightings.map((s) => {
            const cls = s.metadata?.classification;
            const filename = s.metadata?.original_filename || 'Unknown trap file';
            const aiSpecies = cls?.species || 'Unclassified';
            const confidence = cls?.confidence != null ? (cls.confidence * 100).toFixed(1) : '—';
            const isTop5Open = !!expandedTop5[s.id];

            return (
              <div
                key={s.id}
                className="border border-border-subtle bg-surface rounded-md p-4 flex flex-col sm:flex-row gap-4 items-start shadow-sm focus-within:ring-3 focus-within:ring-ring/50 focus-within:border-ring outline-none"
                tabIndex={0}
              >
                {/* Responsive Thumbnail Frame */}
                <div className="w-full sm:w-44 h-48 sm:h-32 shrink-0 bg-surface-sunken rounded-md overflow-hidden relative border border-border-subtle/40 flex items-center justify-center">
                  {s.mediaUrl ? (
                    <Image 
                      src={s.mediaUrl} 
                      alt={filename} 
                      fill 
                      sizes="(max-width: 640px) 100vw, 176px"
                      className="object-cover" 
                      unoptimized
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-text-secondary/40 select-none">
                      <ImageIcon className="h-8 w-8 mb-1.5" />
                      <span className="text-[10px] font-mono uppercase">No Image Frame</span>
                    </div>
                  )}
                </div>

                {/* Details / Ingestion Panel */}
                <div className="flex-1 min-w-0 w-full flex flex-col justify-between self-stretch">
                  <div>
                    <h3 className="font-semibold text-text-primary text-sm sm:text-base truncate mb-1" title={filename}>
                      {filename}
                    </h3>
                    <p className="font-mono text-[10px] text-text-secondary mb-3">
                      RECORDED: {new Date(s.created_at).toLocaleString()}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-4 text-xs">
                      <span className="text-text-secondary">AI CLASSIFICATION GUESS:</span>
                      <Badge className="bg-accent-amber text-white border-none shadow-none text-[11px] font-mono px-2 py-0.5 rounded-sm">
                        {aiSpecies}
                      </Badge>
                      <span className="text-text-secondary font-mono">({confidence}% CONF)</span>
                    </div>

                    {/* Top-5 telemetry visualization */}
                    {cls?.top5 && cls.top5.length > 1 && (
                      <div className="mb-4 border border-border-subtle bg-surface-sunken/40 rounded p-2.5">
                        <button 
                          onClick={() => toggleTop5(s.id)}
                          className="flex items-center justify-between w-full text-xs font-semibold text-text-secondary hover:text-foreground select-none"
                        >
                          <span>PROBABILITY RANKINGS (TOP-5)</span>
                          {isTop5Open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                        
                        {isTop5Open && (
                          <ul className="text-xs mt-2.5 space-y-2 font-mono">
                            {cls.top5.map((item, i) => (
                              <li key={i} className="flex flex-col">
                                <div className="flex justify-between items-center text-[10px] mb-1">
                                  <span>{i + 1}. {item.label}</span>
                                  <span className="font-bold">{(item.confidence * 100).toFixed(1)}%</span>
                                </div>
                                <div className="h-1 bg-border-subtle rounded-full w-full overflow-hidden">
                                  <div 
                                    className="h-full bg-accent-forest rounded-full transition-all duration-300"
                                    style={{ width: `${item.confidence * 100}%` }}
                                  />
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions Section */}
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center pt-3 border-t border-border-subtle/30 mt-auto">
                    <Button
                      size="sm"
                      className="bg-accent-forest text-white hover:bg-accent-forest/90 h-9 px-4 text-xs font-semibold shrink-0"
                      onClick={() => handleConfirm(s)}
                      disabled={processing[s.id]}
                    >
                      ✓ Confirm species guess
                    </Button>

                    <div className="flex items-center gap-2 flex-1 w-full sm:max-w-xs">
                      <Input
                        placeholder="Type correct species..."
                        value={corrections[s.id] || ''}
                        onChange={(e) => setCorrections((c) => ({ ...c, [s.id]: e.target.value }))}
                        className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest text-xs h-9"
                        disabled={processing[s.id]}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCorrect(s)}
                        disabled={processing[s.id] || !corrections[s.id]?.trim()}
                        className="h-9 px-3 text-xs shrink-0 border-border-subtle bg-surface hover:bg-surface-sunken font-semibold"
                      >
                        Override &amp; Verify
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
