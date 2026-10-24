"use client";

import React, { createContext, useContext, useState, useRef, useCallback, ReactNode } from 'react';
import { fetchMapSightingDetail, getMediaUrl, fetchTags } from '@/lib/api';
import { SightingDetailModal } from '@/components/sighting-detail-modal';
import { useProject } from '@/contexts/ProjectContext';

interface NavigationContext {
  clusterSightings: string[];
  currentIndex: number;
}

// Minimal shape that matches SightingDetailModal's `sighting` prop.
// Keep in sync with the Sighting interface in sighting-detail-modal.tsx.
interface SightingShape {
  id: string;
  created_at: string;
  status: string;
  notes?: string;
  mediaUrl?: string | null;
  s3_object_key?: string;
  metadata?: Record<string, unknown>;
  tags?: string[];
  camera_id?: string;
  location?: { coordinates?: [number, number] };
  location_source?: string;
  cameras?: { name: string; is_demo: boolean };
  [key: string]: unknown; // allow extra fields from API / preloaded data
}

interface SightingSelectionContextValue {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  selectSighting: (id: string, preloadedData?: Record<string, any>, navContext?: NavigationContext) => void;
  clearSelection: () => void;
  selectedSightingId: string | null;
  navigationContext: NavigationContext | null;
}

const SightingSelectionContext = createContext<SightingSelectionContextValue | undefined>(undefined);

export function SightingSelectionProvider({ children }: { children: ReactNode }) {
  const { activeProject } = useProject();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [navContext, setNavContext] = useState<NavigationContext | null>(null);
  const [projectTags, setProjectTags] = useState<{id: string; name: string; type?: string}[]>([]);

  React.useEffect(() => {
    if (!activeProject) return;
    
    let isMounted = true;
    fetchTags(activeProject.id)
      .then(res => {
        if (isMounted) {
          setProjectTags(Array.isArray(res) ? res : (res as { data?: {id: string; name: string; type?: string}[] }).data || []);
        }
      })
      .catch(console.error);
      
    return () => { isMounted = false; };
  }, [activeProject]);

  // Typed to match the modal's prop exactly so TypeScript is satisfied.
  const [sightingData, setSightingData] = useState<SightingShape | null>(null);

  // Tag outgoing fetches to discard stale responses (race-condition guard).
  const currentFetchIdRef = useRef<string | null>(null);

  const clearSelection = useCallback(() => {
    setSelectedId(null);
    setSightingData(null);
    setNavContext(null);
    currentFetchIdRef.current = null;
  }, []);

  const selectSighting = useCallback(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (id: string, preloadedData?: Record<string, any>, newNavContext?: NavigationContext) => {
      if (!activeProject) return;

      setSelectedId(id);
      setNavContext(newNavContext ?? null);
      currentFetchIdRef.current = id;

      // Immediately show the modal with preloaded data + mediaUrl without blanking out
      const initialMediaUrl = preloadedData?.mediaUrl || null;
      setSightingData(
        preloadedData
          ? { created_at: '', status: 'unprocessed', ...preloadedData, id, mediaUrl: initialMediaUrl }
          : { id, created_at: '', status: 'unprocessed', mediaUrl: null }
      );

      const fetchId = id;

      const dataPromise = preloadedData
        ? Promise.resolve(preloadedData)
        : fetchMapSightingDetail(activeProject.id, id).catch(() => null);

      // If mediaUrl is already inlined on preloadedData, use it directly (0ms latency!)
      const imagePromise = initialMediaUrl
        ? Promise.resolve(initialMediaUrl)
        : getMediaUrl(activeProject.id, id, false).catch(() => null);

      Promise.all([dataPromise, imagePromise]).then(([data, mediaUrl]) => {
        // Discard if the user has already moved to a different sighting.
        if (currentFetchIdRef.current !== fetchId) return;

        if (data) {
          setSightingData({
            created_at: '',
            status: 'unprocessed',
            ...data,
            id,
            mediaUrl: mediaUrl ?? initialMediaUrl,
          } as SightingShape);
        }
      });
    },
    [activeProject]
  );

  return (
    <SightingSelectionContext.Provider
      value={{ selectSighting, clearSelection, selectedSightingId: selectedId, navigationContext: navContext }}
    >
      {children}
      {activeProject && selectedId && (
        <SightingDetailModal
          isOpen={!!selectedId}
          onClose={clearSelection}
          sighting={sightingData}
          projectId={activeProject.id}
          projectTags={projectTags}
          onUpdated={() => {
            if (selectedId) selectSighting(selectedId);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('sighting-updated', { detail: { id: selectedId } }));
            }
          }}
          onDelete={() => {
            clearSelection();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new Event('refresh-sightings'));
            }
          }}
        />
      )}
    </SightingSelectionContext.Provider>
  );
}

export function useSightingSelection() {
  const context = useContext(SightingSelectionContext);
  if (!context) throw new Error('useSightingSelection must be used within SightingSelectionProvider');
  return context;
}
