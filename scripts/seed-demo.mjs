/**
 * Seeds a demo user + demo project + camera station against a running Supabase instance.
 * Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment (never hardcoded).
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createClient } = require(path.resolve(process.cwd(), 'apps/api/node_modules/@supabase/supabase-js'));

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running seed-demo.mjs');
  process.exit(1);
}

const demoEmail = process.env.DEMO_USER_EMAIL || 'demo-researcher@example.local';
const demoPassword = process.env.DEMO_USER_PASSWORD || crypto.randomBytes(12).toString('base64url');

const supabase = createClient(url, key);

const { data: created, error: authErr } = await supabase.auth.admin.createUser({
  email: demoEmail,
  password: demoPassword,
  email_confirm: true,
  user_metadata: { full_name: 'Demo Researcher' },
});
if (authErr && !authErr.message.toLowerCase().includes('already')) {
  throw authErr;
}

const userId = created?.user?.id;
if (!userId) {
  console.log(`Demo user ${demoEmail} already exists.`);
  process.exit(0);
}

await supabase.from('users').upsert({ id: userId, email: demoEmail, full_name: 'Demo Researcher' });

const { data: org } = await supabase
  .from('organizations')
  .select('id')
  .eq('name', 'Demo Conservation Reserve')
  .maybeSingle();
const orgId = org?.id || (await supabase.from('organizations').insert({ name: 'Demo Conservation Reserve' }).select('id').single()).data.id;

const { data: project } = await supabase
  .from('projects')
  .insert({ org_id: orgId, name: 'Demo Reserve Survey', description: 'Synthetic demo project', timezone: 'Asia/Kolkata' })
  .select()
  .single();

await supabase.from('project_members').insert({ project_id: project.id, user_id: userId, role: 'admin' });
await supabase.from('cameras').insert({
  project_id: project.id,
  name: 'CAM-DEMO-01',
  location: 'POINT(77.2651 22.3364)',
  timezone: 'Asia/Kolkata',
  is_demo: true,
});

console.log(`Seeded demo project ${project.id} (${project.name}) for ${demoEmail}`);
if (!process.env.DEMO_USER_PASSWORD) {
  console.log(`Generated temporary password (save locally, not committed): ${demoPassword}`);
}
