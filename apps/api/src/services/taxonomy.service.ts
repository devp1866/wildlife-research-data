import { logger } from '../utils/logger';
import { supabase } from '../db/supabase';
import { sanitizePostgrestValue } from '../utils/security';
import { shouldPersistSpeciesSensitive } from './location-privacy.service';

export interface ResolvedTaxonomy {
  scientificName: string;
  canonicalName: string;
  commonName: string;
  iucnCategory: string | null; // 'CR' | 'EN' | 'VU' | 'NT' | 'LC' | 'DD' | 'NE'
  gbifTaxonKey?: number;
  kingdom?: string;
  phylum?: string;
  className?: string;
  order?: string;
  family?: string;
  genus?: string;
  taxonomicRank?: string;
}

// Canonical common name to scientific binomial map for camera-trap wildlife
// Ensures instant resolution without search ambiguity
const COMMON_NAME_MAP: Record<string, string> = {
  // Big Cats & Felids
  'tiger': 'Panthera tigris',
  'snow leopard': 'Panthera uncia',
  'leopard': 'Panthera pardus',
  'jaguar': 'Panthera onca',
  'lion': 'Panthera leo',
  'cheetah': 'Acinonyx jubatus',
  'puma': 'Puma concolor',
  'cougar': 'Puma concolor',
  'mountain lion': 'Puma concolor',
  'ocelot': 'Leopardus pardalis',
  'bobcat': 'Lynx rufus',
  'caracal': 'Caracal caracal',
  'serval': 'Leptailurus serval',
  'eurasian lynx': 'Lynx lynx',
  'clouded leopard': 'Neofelis nebulosa',

  // Ungulates & Herbivores
  'wild boar': 'Sus scrofa',
  'boar': 'Sus scrofa',
  'white-tailed deer': 'Odocoileus virginianus',
  'red deer': 'Cervus elaphus',
  'mule deer': 'Odocoileus hemionus',
  'roe deer': 'Capreolus capreolus',
  'elk': 'Cervus canadensis',
  'moose': 'Alces alces',
  'common eland': 'Taurotragus oryx',
  'eland': 'Taurotragus oryx',
  'impala': 'Aepyceros melampus',
  'thomson gazelle': 'Eudorcas thomsonii',
  'springbok': 'Antidorcas marsupialis',
  'warthog': 'Phacochoerus africanus',
  'african buffalo': 'Syncerus caffer',
  'plains zebra': 'Equus quagga',
  'giraffe': 'Giraffa camelopardalis',
  'hippopotamus': 'Hippopotamus amphibius',

  // Pachyderms & Megaherbivores
  'black rhino': 'Diceros bicornis',
  'white rhino': 'Ceratotherium simum',
  'asian elephant': 'Elephas maximus',
  'african elephant': 'Loxodonta africana',

  // Canids & Hyaenas
  'gray wolf': 'Canis lupus',
  'wolf': 'Canis lupus',
  'coyote': 'Canis latrans',
  'red fox': 'Vulpes vulpes',
  'spotted hyaena': 'Crocuta crocuta',
  'striped hyaena': 'Hyaena hyaena',
  'african wild dog': 'Lycaon pictus',
  'dhole': 'Cuon alpinus',
  'domestic dog': 'Canis lupus familiaris',
  'dog': 'Canis lupus familiaris',

  // Bears
  'brown bear': 'Ursus arctos',
  'grizzly bear': 'Ursus arctos',
  'black bear': 'Ursus americanus',
  'polar bear': 'Ursus maritimus',
  'giant panda': 'Ailuropoda melanoleuca',
  'sloth bear': 'Melursus ursinus',
  'sun bear': 'Helarctos malayanus',

  // Primates
  'chimpanzee': 'Pan troglodytes',
  'bonobo': 'Pan paniscus',
  'eastern gorilla': 'Gorilla beringei',
  'western gorilla': 'Gorilla gorilla',
  'olive baboon': 'Papio anubis',
  'chacma baboon': 'Papio ursinus',
  'rhesus macaque': 'Macaca mulatta',

  // Rodents, Pangolins & Small Mammals
  'cape porcupine': 'Hystrix africaeaustralis',
  'malayan porcupine': 'Hystrix brachyura',
  'porcupine': 'Hystrix cristata',
  'sunda pangolin': 'Manis javanica',
  'ground pangolin': 'Smutsia temminckii',
  'badger': 'Meles meles',
  'honey badger': 'Mellivora capensis',
  'raccoon': 'Procyon lotor',
  'striped skunk': 'Mephitis mephitis',

  // Livestock & Domestic
  'domestic cattle': 'Bos taurus',
  'cattle': 'Bos taurus',
  'cow': 'Bos taurus',
  'goat': 'Capra hircus',
  'sheep': 'Ovis aries',
  'horse': 'Equus caballus',
};

// In-memory cache for taxonomy resolutions across request lifecycles
const taxonomyCache = new Map<string, ResolvedTaxonomy>();

/**
 * Resolves any common or scientific animal name against the GBIF Backbone Taxonomy
 * and queries the official IUCN Red List category via GBIF's integration.
 */
export async function resolveTaxonomy(name: string): Promise<ResolvedTaxonomy> {
  const normalized = name.trim().toLowerCase();
  if (taxonomyCache.has(normalized)) {
    return taxonomyCache.get(normalized)!;
  }

  // 1. Check common name dictionary for candidate scientific binomial
  const candidateScientific = COMMON_NAME_MAP[normalized] || name.trim();

  try {
    // 2. Query GBIF Backbone Taxonomy Match API
    const matchUrl = `https://api.gbif.org/v1/species/match?name=${encodeURIComponent(candidateScientific)}&verbose=false`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const matchRes = await fetch(matchUrl, { signal: controller.signal });
    clearTimeout(timeout);

    if (matchRes.ok) {
      const match = await matchRes.json();
      if (match.usageKey && match.matchType !== 'NONE') {
        const canonical = match.canonicalName || match.species || candidateScientific;
        const scientificWithAuthor = match.scientificName || canonical;
        const usageKey = match.usageKey;

        // 3. Query GBIF IUCN Red List category endpoint
        let iucnCode: string | null = null;
        try {
          const iucnCtrl = new AbortController();
          const iucnTimeout = setTimeout(() => iucnCtrl.abort(), 3000);
          const iucnRes = await fetch(`https://api.gbif.org/v1/species/${usageKey}/iucnRedListCategory`, {
            signal: iucnCtrl.signal,
          });
          clearTimeout(iucnTimeout);

          if (iucnRes.ok) {
            const iucnData = await iucnRes.json();
            if (iucnData.code) {
              iucnCode = String(iucnData.code).toUpperCase().trim();
            }
          }
        } catch {
          // Non-blocking: if IUCN endpoint times out, keep taxonomic data
        }

        const resolved: ResolvedTaxonomy = {
          scientificName: scientificWithAuthor,
          canonicalName: canonical,
          commonName: name.trim(),
          iucnCategory: iucnCode,
          gbifTaxonKey: usageKey,
          kingdom: match.kingdom,
          phylum: match.phylum,
          className: match.class,
          order: match.order,
          family: match.family,
          genus: match.genus,
          taxonomicRank: match.rank,
        };

        taxonomyCache.set(normalized, resolved);
        return resolved;
      }
    }
  } catch (err) {
    logger.warn({ err: err }, `[TaxonomyService] GBIF API lookup failed for "${name}":`);
  }

  // Fallback if GBIF is unreachable or no match (do not cache permanently so enrichment retries)
  const fallback: ResolvedTaxonomy = {
    scientificName: candidateScientific !== normalized ? candidateScientific : name.trim(),
    canonicalName: candidateScientific !== normalized ? candidateScientific : name.trim(),
    commonName: name.trim(),
    iucnCategory: null,
  };
  return fallback;
}

/**
 * Ensures a species record exists in the database.
 * If missing, automatically resolves scientific name & IUCN status via GBIF and persists it.
 * If existing record has missing scientific name or IUCN status, automatically enriches it.
 */
export async function getOrCreateSpecies(commonName: string): Promise<{
  id: string;
  common_name: string;
  scientific_name: string;
  conservation_status: string | null;
  is_sensitive?: boolean;
}> {
  const trimmed = commonName.trim();
  if (!trimmed || trimmed === 'unknown' || trimmed === 'blank') {
    throw new Error('Invalid species name');
  }

  const safeQuery = sanitizePostgrestValue(trimmed);
  if (!safeQuery) {
    throw new Error('Invalid species name');
  }

  // 1. Search existing record by common name or scientific name
  const { data: existing } = await supabase
    .from('species')
    .select('id, common_name, scientific_name, conservation_status, is_sensitive')
    .or(`common_name.ilike.${safeQuery},scientific_name.ilike.${safeQuery}`)
    .maybeSingle();

  if (existing) {
    // If existing record has incomplete taxonomy, enrich it asynchronously
    const isPlaceholder = !existing.scientific_name || 
      existing.scientific_name.includes('Unknown') || 
      !existing.conservation_status;

    if (isPlaceholder) {
      resolveTaxonomy(existing.common_name).then(async (resolved) => {
        try {
          const nextStatus = resolved.iucnCategory || existing.conservation_status;
          const nextScientific = resolved.canonicalName || existing.scientific_name;
          const updatePayload: Record<string, unknown> = {
            scientific_name: nextScientific,
            conservation_status: nextStatus,
            updated_at: new Date().toISOString(),
          };
          // Never automatically flip is_sensitive from true back to false, and never
          // persist is_sensitive = true solely for unknown statuses (NULL/DD/NE).
          if (shouldPersistSpeciesSensitive({ conservation_status: nextStatus, scientific_name: nextScientific })) {
            updatePayload.is_sensitive = true;
          }
          await supabase
            .from('species')
            .update(updatePayload)
            .eq('id', existing.id);
          logger.info(`[TaxonomyService] Enriched existing species ${existing.common_name} -> ${resolved.canonicalName} (${resolved.iucnCategory})`);
        } catch (e) {
          logger.error({ err: e }, `[TaxonomyService] Failed to enrich species ${existing.id}:`);
        }
      });
    }

    return existing;
  }

  // 2. Resolve taxonomy via GBIF
  const resolved = await resolveTaxonomy(trimmed);
  const resolvedStatus = resolved.iucnCategory || null;
  const resolvedSensitive = shouldPersistSpeciesSensitive({
    conservation_status: resolvedStatus,
    scientific_name: resolved.canonicalName,
  });

  // 3. Insert new enriched species record
  const { data: inserted, error } = await supabase
    .from('species')
    .insert({
      common_name: trimmed.toLowerCase(),
      scientific_name: resolved.canonicalName,
      conservation_status: resolvedStatus,
      is_sensitive: resolvedSensitive,
    })
    .select('id, common_name, scientific_name, conservation_status, is_sensitive')
    .single();

  if (error || !inserted) {
    // Check if concurrent insert happened
    const { data: retry } = await supabase
      .from('species')
      .select('id, common_name, scientific_name, conservation_status, is_sensitive')
      .ilike('common_name', trimmed)
      .maybeSingle();

    if (retry) return retry;
    throw error || new Error('Failed to create species record');
  }

  logger.info(`[TaxonomyService] Created new species via GBIF: ${inserted.common_name} -> ${inserted.scientific_name} [${inserted.conservation_status}]`);
  return inserted;
}

/**
 * Batch resolves all species in the database that are missing scientific names or IUCN statuses.
 */
export async function batchResolveDatabaseSpecies(): Promise<{
  scanned: number;
  enriched: number;
}> {
  const { data: speciesList, error } = await supabase
    .from('species')
    .select('id, common_name, scientific_name, conservation_status, is_sensitive');

  if (error || !speciesList) return { scanned: 0, enriched: 0 };

  let enrichedCount = 0;
  for (const sp of speciesList) {
    const needsEnrichment = !sp.conservation_status || 
      !sp.scientific_name || 
      sp.scientific_name.includes('Unknown') || 
      sp.scientific_name.includes('Manual correction');

    if (needsEnrichment && sp.common_name && sp.common_name !== 'blank' && sp.common_name !== 'unknown') {
      try {
        const resolved = await resolveTaxonomy(sp.common_name);
        if (resolved.canonicalName || resolved.iucnCategory) {
          const nextStatus = resolved.iucnCategory || sp.conservation_status;
          const nextScientific = resolved.canonicalName || sp.scientific_name;
          const updatePayload: Record<string, unknown> = {
            scientific_name: nextScientific,
            conservation_status: nextStatus,
            updated_at: new Date().toISOString(),
          };
          if (shouldPersistSpeciesSensitive({ conservation_status: nextStatus, scientific_name: nextScientific })) {
            updatePayload.is_sensitive = true;
          }
          await supabase
            .from('species')
            .update(updatePayload)
            .eq('id', sp.id);
          enrichedCount++;
        }
      } catch (err) {
        logger.warn({ err: err }, `[TaxonomyService] Could not enrich ${sp.common_name}:`);
      }
    }
  }

  return { scanned: speciesList.length, enriched: enrichedCount };
}
