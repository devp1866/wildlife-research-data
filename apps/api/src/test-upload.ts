import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { createClient } from '@supabase/supabase-js';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const API_URL = 'http://localhost:3001/api';

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function runTests() {
  console.log('--- Phase 3 Upload Test ---\n');
  
  const testEmail = `test_upload_${Date.now()}@example.com`;
  let userId = '';
  let projectId = '';
  
  try {
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: testEmail,
      password: 'password123',
      email_confirm: true
    });
    if (authError) throw authError;
    userId = authData.user.id;

    const { data: org } = await supabaseAdmin.from('organizations').insert({ name: 'Upload Test Org' }).select().single();
    const { data: proj } = await supabaseAdmin.from('projects').insert({ org_id: org.id, name: 'Upload Test Project' }).select().single();
    projectId = proj.id;
    
    await supabaseAdmin.from('users').insert({ id: userId, email: testEmail });
    await supabaseAdmin.from('project_members').insert({ project_id: projectId, user_id: userId, role: 'admin' });

    const { data: loginData } = await supabaseAdmin.auth.signInWithPassword({
      email: testEmail,
      password: 'password123'
    });
    const token = loginData.session!.access_token;

    console.log('Testing oversized file rejection...');
    // Create a dummy large file using Buffer
    const largeBuffer = Buffer.alloc(51 * 1024 * 1024); // 51MB
    const largeBlob = new Blob([largeBuffer], { type: 'image/jpeg' });
    const largeForm = new FormData();
    largeForm.append('file', largeBlob, 'large.jpg');
    
    let res = await fetch(`${API_URL}/projects/${projectId}/sightings/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: largeForm as any
    });
    if (res.status !== 400 && res.status !== 500) throw new Error(`Expected 400 or 500 for oversized file, got ${res.status}`);
    console.log('Oversized file rejected correctly.');

    console.log('Testing disallowed file type...');
    const invalidForm = new FormData();
    invalidForm.append('file', new Blob(['test'], { type: 'text/plain' }), 'test.txt');
    res = await fetch(`${API_URL}/projects/${projectId}/sightings/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: invalidForm as any
    });
    if (res.status !== 400) throw new Error(`Expected 400 for invalid file type, got ${res.status}`);
    console.log('Disallowed file rejected correctly.');

    console.log('Testing valid upload...');
    // We create a tiny valid image buffer
    const validImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==', 'base64');
    const validForm = new FormData();
    validForm.append('file', new Blob([validImage], { type: 'image/png' }), 'test.png');
    validForm.append('empty_frame_policy', 'discard');

    res = await fetch(`${API_URL}/projects/${projectId}/sightings/upload`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: validForm as any
    });
    
    const data = await res.json();
    if (!res.ok) throw new Error(`Upload failed: ${JSON.stringify(data)}`);
    console.log('Valid upload successful. Sighting ID:', data.data.id);
    console.log('Metadata empty_frame_policy:', data.data.metadata.empty_frame_policy);
    console.log('Status:', data.data.status);
    console.log('S3 Key:', data.data.s3_object_key);

    console.log('\nTesting GET endpoints to verify presigned URL...');
    const getRes = await fetch(`${API_URL}/projects/${projectId}/sightings`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const getData = await getRes.json();
    if (!getData.data[0].mediaUrl) throw new Error('No mediaUrl returned from GET sightings!');
    console.log('Successfully retrieved presigned URL:', getData.data[0].mediaUrl.substring(0, 60) + '...');

    console.log('\nAll Upload Tests Passed!');
  } catch (err: any) {
    console.error('\nTest Failed:', err.message);
  } finally {
    if (userId) await supabaseAdmin.auth.admin.deleteUser(userId);
  }
}

runTests();
