require('dotenv').config();
const { S3Client, GetObjectCommand, PutObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { createClient } = require('@supabase/supabase-js');
const sharp = require('sharp');

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});
const BUCKET = process.env.AWS_S3_BUCKET_NAME;

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function run() {
  console.log('[Thumbnail Worker] Scanning for sightings with missing thumbnail_key...');
  const { data: sightings, error } = await sb
    .from('sightings')
    .select('id, project_id, s3_object_key, metadata')
    .not('s3_object_key', 'is', null);

  if (error) {
    console.error('Failed to fetch sightings:', error);
    return;
  }

  const missing = sightings.filter(s => !s.metadata?.thumbnail_key && s.s3_object_key);
  console.log(`Total sightings: ${sightings.length}. Missing thumbnail_key: ${missing.length}`);

  let restored = 0;
  for (const s of missing) {
    try {
      const origKey = s.s3_object_key;
      // Pattern: projects/{projectId}/{uuid}.ext -> projects/{projectId}/thumbs/{uuid}_thumb.webp
      const parts = origKey.split('/');
      const filename = parts[parts.length - 1];
      const uuid = filename.substring(0, filename.lastIndexOf('.')) || filename;
      const expectedThumbKey = `projects/${s.project_id}/thumbs/${uuid}_thumb.webp`;

      let thumbExists = false;
      try {
        await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: expectedThumbKey }));
        thumbExists = true;
      } catch (e) {
        thumbExists = false;
      }

      if (!thumbExists) {
        // Generate from original
        console.log(`Generating thumbnail for ${origKey} (sighting ${s.id})...`);
        const origObj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: origKey }));
        const origBuf = await streamToBuffer(origObj.Body);

        const thumbBuf = await sharp(origBuf)
          .resize(400, 300, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer();

        await s3.send(new PutObjectCommand({
          Bucket: BUCKET,
          Key: expectedThumbKey,
          Body: thumbBuf,
          ContentType: 'image/webp',
        }));
        console.log(`Uploaded thumb to ${expectedThumbKey} (${thumbBuf.length} bytes)`);
      } else {
        console.log(`Found existing thumbnail in S3 for ${origKey}: ${expectedThumbKey}`);
      }

      // Update sighting metadata
      const newMeta = {
        ...(s.metadata || {}),
        thumbnail_key: expectedThumbKey,
      };

      await sb
        .from('sightings')
        .update({ metadata: newMeta })
        .eq('id', s.id);

      restored++;
    } catch (err) {
      console.error(`Failed to process sighting ${s.id}:`, err.message);
    }
  }

  console.log(`[Thumbnail Worker] Completed! Restored ${restored} / ${missing.length} sightings.`);
}

run().catch(console.error);
