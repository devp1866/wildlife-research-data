require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function check() {
  const { data: projects, error } = await sb.from('projects').select('id, name, created_at');
  if (error) {
    console.error('Projects query error:', error);
    return;
  }
  console.log('--- PROJECTS ---');
  projects.forEach(p => console.log(`${p.name} | ID: ${p.id}`));

  for (const p of projects) {
    const { data: sightings } = await sb.from('sightings')
      .select('id, s3_object_key, metadata')
      .eq('project_id', p.id);
      
    console.log(`\n=== PROJECT: ${p.name} (${p.id}) ===`);
    console.log(`Total sightings count: ${sightings?.length}`);
    if (sightings && sightings.length > 0) {
      let hasThumbCount = 0;
      let noThumbCount = 0;
      sightings.forEach(s => {
        const thumbKey = s.metadata?.thumbnail_key;
        if (thumbKey) hasThumbCount++;
        else noThumbCount++;
      });
      console.log(`Thumbnails present: ${hasThumbCount}, Missing: ${noThumbCount}`);
      const s0 = sightings[0];
      console.log('Sample sighting 0:');
      console.log('  File:', s0.metadata?.original_filename);
      console.log('  s3_object_key:', s0.s3_object_key);
      console.log('  thumbnail_key:', s0.metadata?.thumbnail_key);
      console.log('  file_size:', s0.metadata?.file_size);
      console.log('  exif:', s0.metadata?.exif);
      console.log('  detection boxes count:', s0.metadata?.detection?.boxes?.length);
    }
  }
}

check().catch(console.error);
