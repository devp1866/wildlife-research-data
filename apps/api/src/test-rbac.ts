import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  { auth: { autoRefreshToken: false, persistSession: false } }
);

async function runTest() {
  console.log('--- Starting Manual RBAC Test ---');
  
  // 1. Create org
  const { data: org, error: orgErr } = await supabase.from('organizations').insert({ name: 'Test Org' }).select().single();
  if (orgErr) throw orgErr;
  console.log('Created Org:', org.id);

  // 2. Create users
  const { data: userA, error: userAErr } = await supabase.auth.admin.createUser({ email: 'usera@test.com', password: 'password123', email_confirm: true });
  if (userAErr) throw userAErr;
  const { data: userB, error: userBErr } = await supabase.auth.admin.createUser({ email: 'userb@test.com', password: 'password123', email_confirm: true });
  if (userBErr) throw userBErr;
  console.log('Created User A:', userA.user.id);
  console.log('Created User B:', userB.user.id);

  await supabase.from('users').insert([{ id: userA.user.id, email: 'usera@test.com' }, { id: userB.user.id, email: 'userb@test.com' }]);

  // 3. Create projects
  const { data: projA, error: projAErr } = await supabase.from('projects').insert({ org_id: org.id, name: 'Project A' }).select().single();
  if (projAErr) throw projAErr;
  const { data: projB, error: projBErr } = await supabase.from('projects').insert({ org_id: org.id, name: 'Project B' }).select().single();
  if (projBErr) throw projBErr;
  console.log('Created Project A:', projA.id);
  console.log('Created Project B:', projB.id);

  // 4. Create project_members
  await supabase.from('project_members').insert([
    { project_id: projA.id, user_id: userA.user.id, role: 'researcher' },
    { project_id: projB.id, user_id: userB.user.id, role: 'researcher' }
  ]);
  console.log('Assigned roles.');

  // 5. Get JWT for User A by signing in
  const supabaseClientAuth = createClient(process.env.SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  const { data: signInData, error: signInErr } = await supabaseClientAuth.auth.signInWithPassword({ email: 'usera@test.com', password: 'password123' });
  if (signInErr) throw signInErr;
  
  const tokenA = signInData.session?.access_token;
  console.log('Obtained JWT for User A.');

  // 6. Test API access
  const apiBase = 'http://localhost:3001/api';
  const headers = { Authorization: `Bearer ${tokenA}` };

  console.log('\n--- API Access Tests ---');
  
  const resA = await fetch(`${apiBase}/projects/${projA.id}/data`, { headers });
  const dataA = await resA.json();
  if (resA.ok) {
    console.log(`[SUCCESS] User A accessing Project A:`, dataA.message);
  } else {
    console.log(`[FAILED] User A accessing Project A:`, dataA);
  }

  const resB = await fetch(`${apiBase}/projects/${projB.id}/data`, { headers });
  const dataB = await resB.json();
  if (resB.ok) {
    console.log(`[FAILED] User A accessing Project B succeeded (THIS IS BAD)`);
  } else {
    console.log(`[SUCCESS] User A accessing Project B was rejected as expected:`, dataB.error);
  }

  console.log('--- Cleaning up ---');
  await supabase.from('organizations').delete().eq('id', org.id);
  await supabase.auth.admin.deleteUser(userA.user.id);
  await supabase.auth.admin.deleteUser(userB.user.id);
  console.log('Cleanup complete.');
}

runTest().catch(console.error);
