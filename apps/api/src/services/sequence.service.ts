import { logger } from '../utils/logger';
import { supabase } from '../db/supabase';

export interface SightingSequenceInfo {
  sequence_id: string;
  sequence_index: number;
  burst_size: number;
  burst_duration_sec: number;
  is_independent: boolean;
  time_since_previous_sec?: number;
}

export interface SequenceProcessingResult {
  totalProcessed: number;
  totalSequences: number;
  independentEncounters: number;
  reductionPercentage: number;
}

const DEFAULT_BURST_THRESHOLD_SEC = 60; // 60s continuous burst
const DEFAULT_INDEPENDENCE_THRESHOLD_MIN = 30; // 30-min biological encounter independence

/**
 * Computes and links burst sequences and biological independence across all sightings in a project.
 * Adheres to TDWG Camtrap DP & Wildlife Insights specifications.
 */
export async function computeSequencesForProject(
  projectId: string,
  options: {
    burstThresholdSec?: number;
    independenceThresholdMin?: number;
  } = {}
): Promise<SequenceProcessingResult> {
  const burstThresholdSec = options.burstThresholdSec ?? DEFAULT_BURST_THRESHOLD_SEC;
  const independenceThresholdMs = (options.independenceThresholdMin ?? DEFAULT_INDEPENDENCE_THRESHOLD_MIN) * 60 * 1000;

  // 1. Fetch all sightings for the project with valid timestamps
  const { data: sightings, error } = await supabase
    .from('sightings')
    .select('id, camera_id, species_id, timestamp, metadata')
    .eq('project_id', projectId)
    .not('timestamp', 'is', null)
    .order('camera_id', { ascending: true })
    .order('timestamp', { ascending: true });

  if (error || !sightings || sightings.length === 0) {
    return { totalProcessed: 0, totalSequences: 0, independentEncounters: 0, reductionPercentage: 0 };
  }

  // 2. Group sightings by camera_id
  const cameraGroups = new Map<string, typeof sightings>();
  for (const s of sightings) {
    const camKey = s.camera_id || 'unassigned_cam';
    if (!cameraGroups.has(camKey)) {
      cameraGroups.set(camKey, []);
    }
    cameraGroups.get(camKey)!.push(s);
  }

  const updates: Array<{ id: string; metadata: Record<string, unknown> }> = [];
  let totalSequences = 0;
  let independentEncounters = 0;

  // 3. Process each camera's timeline
  for (const [camKey, camSightings] of cameraGroups.entries()) {
    // Track biological independence per species at this camera
    const lastEncounterTimeBySpecies = new Map<string, number>();

    let currentSequenceId = '';
    let currentSequenceSightings: Array<{
      sighting: (typeof sightings)[0];
      time: number;
    }> = [];

    const flushSequence = () => {
      if (currentSequenceSightings.length === 0) return;
      totalSequences++;

      const firstTime = currentSequenceSightings[0].time;
      const lastTime = currentSequenceSightings[currentSequenceSightings.length - 1].time;
      const burstDurationSec = Math.max(0, Math.round((lastTime - firstTime) / 1000));
      const burstSize = currentSequenceSightings.length;

      for (let idx = 0; idx < currentSequenceSightings.length; idx++) {
        const item = currentSequenceSightings[idx];
        const isFirstInBurst = idx === 0;

        // Check 30-min biological independence
        const spKey = item.sighting.species_id || 'unidentified';
        const lastSeen = lastEncounterTimeBySpecies.get(spKey);
        let isIndependent = false;

        if (isFirstInBurst) {
          if (!lastSeen || item.time - lastSeen >= independenceThresholdMs) {
            isIndependent = true;
            independentEncounters++;
            lastEncounterTimeBySpecies.set(spKey, item.time);
          }
        }

        const seqInfo: SightingSequenceInfo = {
          sequence_id: currentSequenceId,
          sequence_index: idx + 1,
          burst_size: burstSize,
          burst_duration_sec: burstDurationSec,
          is_independent: isIndependent,
          time_since_previous_sec: idx > 0 
            ? Math.round((item.time - currentSequenceSightings[idx - 1].time) / 1000) 
            : undefined,
        };

        const existingMeta = (item.sighting.metadata as Record<string, unknown>) || {};
        updates.push({
          id: item.sighting.id,
          metadata: {
            ...existingMeta,
            sequence: seqInfo,
          },
        });
      }

      currentSequenceSightings = [];
    };

    for (let i = 0; i < camSightings.length; i++) {
      const s = camSightings[i];
      const timeMs = new Date(s.timestamp!).getTime();

      if (currentSequenceSightings.length === 0) {
        // Start first sequence
        currentSequenceId = `seq_${camKey.slice(0, 8)}_${Math.floor(timeMs / 1000)}`;
        currentSequenceSightings.push({ sighting: s, time: timeMs });
      } else {
        const prevTimeMs = currentSequenceSightings[currentSequenceSightings.length - 1].time;
        const diffSec = (timeMs - prevTimeMs) / 1000;

        if (diffSec <= burstThresholdSec) {
          // Part of current burst sequence
          currentSequenceSightings.push({ sighting: s, time: timeMs });
        } else {
          // End current sequence and start new one
          flushSequence();
          currentSequenceId = `seq_${camKey.slice(0, 8)}_${Math.floor(timeMs / 1000)}`;
          currentSequenceSightings.push({ sighting: s, time: timeMs });
        }
      }
    }
    // Flush the last sequence for this camera
    flushSequence();
  }

  // 4. Batch update sightings in chunks of 50 to avoid request payload limits
  const CHUNK_SIZE = 50;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map((item) =>
        supabase
          .from('sightings')
          .update({ metadata: item.metadata })
          .eq('id', item.id)
      )
    );
  }

  const reductionPercentage = sightings.length > 0
    ? Math.round((1 - independentEncounters / sightings.length) * 100)
    : 0;

  logger.info(`[SequenceService] Processed ${sightings.length} sightings in project ${projectId}: ` +
    `${totalSequences} sequences, ${independentEncounters} independent encounters (${reductionPercentage}% burst reduction)`);

  return {
    totalProcessed: sightings.length,
    totalSequences,
    independentEncounters,
    reductionPercentage,
  };
}

/**
 * Assigns sequence metadata in real-time when a single new sighting is uploaded or ingested.
 */
export async function assignRealtimeSequence(sighting: {
  id: string;
  project_id: string;
  camera_id?: string | null;
  timestamp?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<SightingSequenceInfo | null> {
  if (!sighting.timestamp || !sighting.camera_id) {
    return null;
  }

  const captureTime = new Date(sighting.timestamp);
  const lookbackStart = new Date(captureTime.getTime() - DEFAULT_BURST_THRESHOLD_SEC * 1000).toISOString();

  // Find recent preceding sighting at the same camera within 60s
  const { data: recent } = await supabase
    .from('sightings')
    .select('id, metadata, timestamp')
    .eq('camera_id', sighting.camera_id)
    .gte('timestamp', lookbackStart)
    .lte('timestamp', sighting.timestamp)
    .neq('id', sighting.id)
    .order('timestamp', { ascending: false })
    .limit(1)
    .maybeSingle();

  const prevMeta = recent?.metadata as Record<string, unknown> | undefined;
  const prevSeq = prevMeta?.sequence as SightingSequenceInfo | undefined;

  let sequenceId: string;
  let sequenceIndex = 1;

  if (prevSeq && prevSeq.sequence_id) {
    sequenceId = prevSeq.sequence_id;
    sequenceIndex = prevSeq.sequence_index + 1;
  } else {
    sequenceId = `seq_${sighting.camera_id.slice(0, 8)}_${Math.floor(captureTime.getTime() / 1000)}`;
  }

  const seqInfo: SightingSequenceInfo = {
    sequence_id: sequenceId,
    sequence_index: sequenceIndex,
    burst_size: Math.max(sequenceIndex, 1),
    burst_duration_sec: 0,
    is_independent: sequenceIndex === 1,
  };

  return seqInfo;
}

/**
 * Clears/removes all burst sequence metadata across sightings in a project.
 */
export async function clearSequencesForProject(projectId: string): Promise<{ cleared: number }> {
  const { data: sightings, error } = await supabase
    .from('sightings')
    .select('id, metadata')
    .eq('project_id', projectId);

  if (error || !sightings) {
    return { cleared: 0 };
  }

  const updates: Array<{ id: string; metadata: Record<string, unknown> }> = [];
  for (const s of sightings) {
    const meta = (s.metadata as Record<string, unknown>) || {};
    if (meta.sequence) {
      const newMeta = { ...meta };
      delete newMeta.sequence;
      updates.push({ id: s.id, metadata: newMeta });
    }
  }

  const CHUNK_SIZE = 50;
  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    await Promise.all(
      chunk.map((item) =>
        supabase
          .from('sightings')
          .update({ metadata: item.metadata })
          .eq('id', item.id)
      )
    );
  }

  return { cleared: updates.length };
}
