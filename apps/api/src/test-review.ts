import { supabase } from './db/supabase';

async function run() {
  const { data, error } = await supabase.from('sightings').select('*').eq('status', 'needs_review');
  console.log('Needs Review:', data?.length);
  if (data?.length) {
    console.log(data.map(d => ({ id: d.id, project_id: d.project_id })));
  }
}
run();
