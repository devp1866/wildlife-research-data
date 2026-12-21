/**
 * sanitize-existing-media.ts
 *
 * Backfill script to inspect and strip embedded GPS/location EXIF metadata from
 * existing S3 objects referenced by `public.sightings`.
 *
 * Usage (run from apps/api):
 *   npx ts-node scripts/sanitize-existing-media.ts           # dry-run (default)
 *   npx ts-node scripts/sanitize-existing-media.ts --apply   # sanitize and overwrite S3 objects
 *
 * Never prints raw GPS coordinates to stdout.
 */

import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { supabase } from '../src/db/supabase';
import { getObjectBuffer, uploadObject } from '../src/services/storage.service';
import { findLocationExifTags, sanitizeMediaBuffer } from '../src/services/media-sanitizer.service';
import { parseMediaExif } from '../src/utils/exif';

dotenv.config();

const APPLY = process.argv.includes('--apply');
const PAGE_SIZE = 100;

function inferMimeType(key: string, metaMime?: unknown): string {
  if (typeof metaMime === 'string' && metaMime.length > 0) return metaMime;
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  return 'image/jpeg';
}

async function run(): Promise<void> {
  console.log(`[sanitize-existing-media] Mode: ${APPLY ? 'APPLY (will overwrite S3 objects)' : 'DRY-RUN (read-only)'}`);

  let offset = 0;
  let scanned = 0;
  let dirty = 0;
  let sanitizedCount = 0;
  let skipped = 0;
  let failed = 0;
  const processedKeys = new Set<string>();

  while (true) {
    const { data: sightings, error } = await supabase
      .from('sightings')
      .select('id, s3_object_key, location, location_source, metadata')
      .not('s3_object_key', 'is', null)
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`Failed querying sightings: ${error.message}`);
    }
    if (!sightings || sightings.length === 0) break;

    for (const s of sightings) {
      const key = s.s3_object_key as string;
      if (processedKeys.has(key)) continue;
      processedKeys.add(key);
      scanned++;

      const meta = (s.metadata as Record<string, unknown>) || {};
      const mimeType = inferMimeType(key, meta.mime_type);

      try {
        const originalBuf = await getObjectBuffer(key);
        const locationTags = await findLocationExifTags(originalBuf);

        if (locationTags.length === 0 && mimeType !== 'video/mp4') {
          skipped++;
          continue;
        }

        if (mimeType === 'video/mp4') {
          console.log(`[MP4] key=${key} (requires ffmpeg to strip container metadata)`);
        } else {
          dirty++;
          console.log(`[DIRTY] key=${key} sighting=${s.id} tags=${locationTags.join(',')}`);
        }

        if (!APPLY) continue;

        // Backfill DB location first if missing and EXIF had GPS
        const dbUpdates: Record<string, unknown> = {};
        if (!s.location) {
          const exif = await parseMediaExif(originalBuf);
          if (exif.latitude !== undefined && exif.longitude !== undefined) {
            dbUpdates.location = `POINT(${exif.longitude} ${exif.latitude})`;
            dbUpdates.location_source = 'camera';
          }
        }

        const result = await sanitizeMediaBuffer(originalBuf, mimeType);
        if (!result.stripped) {
          skipped++;
          continue;
        }

        await uploadObject(key, result.buffer, mimeType);
        const mediaSha256 = crypto.createHash('sha256').update(result.buffer).digest('hex');

        dbUpdates.metadata = {
          ...meta,
          file_size: result.buffer.length,
          media_sha256: mediaSha256,
          media_sanitization: {
            stripped: result.stripped,
            verified: result.verified,
            method: result.method,
            backfilled_at: new Date().toISOString(),
          },
        };

        await supabase.from('sightings').update(dbUpdates).eq('id', s.id);
        sanitizedCount++;
        console.log(`[CLEANED] key=${key} sha256=${mediaSha256.slice(0, 12)}...`);
      } catch (err) {
        failed++;
        console.error(`[ERROR] key=${key}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    offset += PAGE_SIZE;
  }

  console.log(
    `[sanitize-existing-media] Done. scanned=${scanned} dirty=${dirty} sanitized=${sanitizedCount} skipped=${skipped} failed=${failed}`
  );
  if (failed > 0) process.exitCode = 1;
}

run().catch((err) => {
  console.error('[sanitize-existing-media] Fatal error:', err);
  process.exit(1);
});
