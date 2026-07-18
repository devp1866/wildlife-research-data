import dotenv from 'dotenv';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

// Load env vars
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const API_URL = 'http://localhost:3001/api';

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing Supabase environment variables');
  process.exit(1);
}

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

// Helper to make API calls
async function apiCall(token: string, method: string, endpoint: string, body?: any) {
  const res = await fetch(`${API_URL}${endpoint}`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  
  const data = await res.json();
  if (!res.ok) throw new Error(`API Error ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function runTests() {
  console.log('--- Phase 2 CRUD Automated Manual Tests ---\n');
  
  const testEmail = `test_${Date.now()}@example.com`;
  const testPassword = 'password123';
  let userId = '';
  let projectId = '';
  
  try {
    console.log('1. Creating temporary test user and org/project...');
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true
    });
    if (authError) throw authError;
    userId = authData.user.id;

    // Create Org & Project directly via admin client to bypass API
    const { data: org, error: orgError } = await supabaseAdmin.from('organizations').insert({ name: 'Test Org' }).select().single();
    if (orgError) throw orgError;
    const { data: proj, error: projError } = await supabaseAdmin.from('projects').insert({ org_id: org.id, name: 'Test Project' }).select().single();
    if (projError) throw projError;
    projectId = proj.id;
    
    // Add user to public.users (since we bypass the normal signup trigger/flow)
    await supabaseAdmin.from('users').insert({ id: userId, email: testEmail });

    // Add user as admin to project
    const { error: pmError } = await supabaseAdmin.from('project_members').insert({ project_id: projectId, user_id: userId, role: 'admin' });
    if (pmError) throw pmError;

    console.log('2. Logging in via Supabase Auth...');
    const { data: loginData, error: loginError } = await supabaseAdmin.auth.signInWithPassword({
      email: testEmail,
      password: testPassword
    });
    if (loginError) throw loginError;
    const token = loginData.session.access_token;
    
    console.log('\nTesting Folders...');
    const f1 = await apiCall(token, 'POST', `/projects/${projectId}/folders`, { name: 'Root Folder' });
    console.log('Created Root Folder:', f1.data.id);
    
    const f2 = await apiCall(token, 'POST', `/projects/${projectId}/folders`, { name: 'Child Folder', parent_folder_id: f1.data.id });
    console.log('Created Child Folder:', f2.data.id);
    
    const foldersRes = await apiCall(token, 'GET', `/projects/${projectId}/folders`);
    console.log(`Fetched Folder Tree. Found ${foldersRes.flatList.length} total folders.`);

    console.log('\nTesting Tags...');
    const tag1 = await apiCall(token, 'POST', `/projects/${projectId}/tags`, { name: 'Urgent', color: '#FF0000' });
    console.log('Created Tag:', tag1.data.id);
    
    console.log('\nTesting Sightings...');
    const sighting = await apiCall(token, 'POST', `/projects/${projectId}/sightings`, {
      folder_id: f2.data.id,
      notes: 'Test manual observation',
      location: { lat: 45.123, lng: -122.456 },
      tags: [tag1.data.id]
    });
    console.log('Created Manual Sighting:', sighting.data.id);

    console.log('\nFetching sightings (filtered by folder & tag)...');
    const filteredSightings = await apiCall(token, 'GET', `/projects/${projectId}/sightings?folder=${f2.data.id}&tags=${tag1.data.id}`);
    console.log(`Found ${filteredSightings.data.length} sightings matching filter.`);

    console.log('\nAll CRUD Tests Passed!');
  } catch (err: any) {
    console.error('\nTest Failed:', err.message);
  } finally {
    console.log('\nCleaning up test user...');
    if (userId) await supabaseAdmin.auth.admin.deleteUser(userId);
    // Org and Project will cascade delete if we set up foreign keys, but deleting user is enough for auth tests.
  }
}

runTests();
