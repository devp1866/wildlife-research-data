/**
 * Full end-to-end smoke verification against a running stack:
 *   Supabase + Redis + MinIO + ML Service + API + Worker + Web
 *
 * Verifies:
 *   1. Real user registration/login (researcher + viewer), project & camera creation
 *   2. Direct presigned POST upload (browser-reachable URL, not http://minio:9000)
 *   3. Worker ingest processing & zero GPS/location EXIF in stored S3 object
 *   4. Viewer receives fuzzed coordinates (identical point across camera + all sightings)
 *   5. Researcher receives exact coordinates
 *   6. Provenance certificate issuance and Ed25519 + audit-chain verification
 *   7. Database rejects UPDATE and DELETE on sighting_audit_logs (when DB_URL + psql present)
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve(process.cwd(), 'apps/api/package.json'));
const { createClient } = require('@supabase/supabase-js');
const exifr = require('exifr');

const API_URL = (process.env.API_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DB_URL = process.env.DB_URL || '';

if (!SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(1);
}

const TRUE_LAT = 22.336421;
const TRUE_LNG = 77.265189;
const EARTH_R = 6_371_008.8;

function haversineM(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function apiJson(pathname, token, opts = {}) {
  const res = await fetch(`${API_URL}${pathname}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  assert.ok(res.ok, `${opts.method || 'GET'} ${pathname} failed (${res.status}): ${text}`);
  return json;
}

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const runTag = crypto.randomBytes(6).toString('hex');
const researcherEmail = `e2e-researcher-${runTag}@example.invalid`;
const viewerEmail = `e2e-viewer-${runTag}@example.invalid`;
const testPassword = `E2e!${crypto.randomBytes(12).toString('hex')}`;

let researcherId = null;
let viewerId = null;
let projectId = null;

async function uploadViaPresignedPost(token, projId, cameraId, filePath, filename) {
  const fileBuf = fs.readFileSync(filePath);
  const uploadUrlRes = await apiJson(`/api/projects/${projId}/sightings/upload-url`, token, {
    method: 'POST',
    body: JSON.stringify({ filename, mime_type: 'image/jpeg', file_size: fileBuf.length }),
  });
  const { url, fields, key } = uploadUrlRes.data;
  assert.ok(!url.includes('://minio:'), `Presigned URL leaked internal Docker host: ${url}`);

  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    form.append(k, String(v));
  }
  form.append('file', new Blob([fileBuf], { type: 'image/jpeg' }), filename);

  const s3Res = await fetch(url, { method: 'POST', body: form });
  assert.ok(s3Res.ok, `Direct S3 POST failed (${s3Res.status}): ${await s3Res.text()}`);

  const confirmRes = await apiJson(`/api/projects/${projId}/sightings/confirm`, token, {
    method: 'POST',
    body: JSON.stringify({
      key,
      mime_type: 'image/jpeg',
      original_filename: filename,
      camera_id: cameraId,
      empty_frame_policy: 'keep',
    }),
  });
  return confirmRes.data.id;
}

async function run() {
  // Ensure sample JPEGs exist
  const sample1 = path.resolve(process.cwd(), 'demo-samples/sample-tiger-gps.jpg');
  const sample2 = path.resolve(process.cwd(), 'demo-samples/sample-canopy-gps.jpg');
  if (!fs.existsSync(sample1) || !fs.existsSync(sample2)) {
    execFileSync(process.execPath, ['scripts/generate-sample-images.mjs'], { stdio: 'inherit' });
  }

  // 1. Create researcher & viewer accounts and sign in
  const rUser = await admin.auth.admin.createUser({
    email: researcherEmail,
    password: testPassword,
    email_confirm: true,
  });
  assert.ok(!rUser.error && rUser.data.user, `Create researcher failed: ${rUser.error?.message}`);
  researcherId = rUser.data.user.id;

  const vUser = await admin.auth.admin.createUser({
    email: viewerEmail,
    password: testPassword,
    email_confirm: true,
  });
  assert.ok(!vUser.error && vUser.data.user, `Create viewer failed: ${vUser.error?.message}`);
  viewerId = vUser.data.user.id;

  const rLogin = await anon.auth.signInWithPassword({ email: researcherEmail, password: testPassword });
  assert.ok(!rLogin.error && rLogin.data.session, `Researcher sign-in failed: ${rLogin.error?.message}`);
  const rToken = rLogin.data.session.access_token;

  const vLogin = await anon.auth.signInWithPassword({ email: viewerEmail, password: testPassword });
  assert.ok(!vLogin.error && vLogin.data.session, `Viewer sign-in failed: ${vLogin.error?.message}`);
  const vToken = vLogin.data.session.access_token;

  await apiJson('/api/users/sync', rToken, { method: 'POST', body: JSON.stringify({}) });
  await apiJson('/api/users/sync', vToken, { method: 'POST', body: JSON.stringify({}) });

  // 2. Create project & camera with timezone, add viewer role
  const projRes = await apiJson('/api/projects', rToken, {
    method: 'POST',
    body: JSON.stringify({ name: `E2E Smoke ${runTag}`, timezone: 'Asia/Kolkata' }),
  });
  projectId = projRes.id || projRes.data?.id;
  assert.ok(projectId, `Project ID missing from response: ${JSON.stringify(projRes)}`);

  const memErr = await admin.from('project_members').insert({
    project_id: projectId,
    user_id: viewerId,
    role: 'viewer',
  });
  assert.ok(!memErr.error, `Insert viewer membership failed: ${memErr.error?.message}`);

  const camRes = await apiJson(`/api/projects/${projectId}/cameras`, rToken, {
    method: 'POST',
    body: JSON.stringify({
      name: 'E2E-CAM-01',
      timezone: 'Asia/Kolkata',
      location: { lat: TRUE_LAT, lng: TRUE_LNG },
    }),
  });
  const cameraId = camRes.data.id;
  assert.ok(cameraId, 'Camera ID missing');

  // 3. Upload 2 GPS-tagged JPEGs through the real presigned POST flow
  const s1 = await uploadViaPresignedPost(rToken, projectId, cameraId, sample1, 'e2e-tiger-1.jpg');
  const s2 = await uploadViaPresignedPost(rToken, projectId, cameraId, sample2, 'e2e-tiger-2.jpg');

  // 4. Wait for worker ingest step to finish processing both uploads
  const deadline = Date.now() + 90_000;
  let processed = [];
  while (Date.now() < deadline) {
    const { data: rows, error } = await admin
      .from('sightings')
      .select('id, s3_object_key, media_sha256, status, location')
      .in('id', [s1, s2]);
    assert.ok(!error, `Polling sightings failed: ${error?.message}`);
    if (rows && rows.length === 2 && rows.every((r) => r.s3_object_key && r.media_sha256)) {
      processed = rows;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  assert.equal(processed.length, 2, 'Timed out waiting for ingest-media worker to process uploads');

  // 5. Download stored object and verify ZERO GPS/location EXIF tags remain
  const mediaRes = await apiJson(`/api/projects/${projectId}/sightings/${s1}/media-url`, rToken);
  const signedUrl = mediaRes.url || mediaRes.mediaUrl || mediaRes.data?.url;
  assert.ok(signedUrl, `Missing media URL from ${JSON.stringify(mediaRes)}`);
  const storedBuf = await new Promise((resolve, reject) => {
    const u = new URL(signedUrl);
    const isInternalMinio = u.hostname === 'minio';
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(
      {
        hostname: isInternalMinio ? '127.0.0.1' : u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: `${u.pathname}${u.search}`,
        headers: isInternalMinio ? { Host: u.host } : {},
      },
      (resp) => {
        if (!resp.statusCode || resp.statusCode < 200 || resp.statusCode >= 300) {
          reject(new Error(`Downloading stored media failed: HTTP ${resp.statusCode}`));
          return;
        }
        const chunks = [];
        resp.on('data', (c) => chunks.push(c));
        resp.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
  });
  const parsedTags = (await exifr.parse(storedBuf, { tiff: true, exif: true, gps: true, xmp: true, iptc: true })) || {};
  const gpsKeys = Object.keys(parsedTags).filter((k) => /^(latitude|longitude|gps|location)/i.test(k));
  assert.deepEqual(gpsKeys, [], `Stored S3 object still contains GPS/location tags: ${gpsKeys.join(', ')}`);

  // 6. Assign an EN sensitive species so redaction is tested deterministically
  let { data: sp } = await admin
    .from('species')
    .select('id, is_sensitive')
    .eq('conservation_status', 'EN')
    .limit(1)
    .maybeSingle();
  if (!sp) {
    const ins = await admin
      .from('species')
      .insert({ common_name: `e2e tiger ${runTag}`, scientific_name: 'Panthera tigris', conservation_status: 'EN' })
      .select('id, is_sensitive')
      .single();
    assert.ok(!ins.error, `Insert EN species failed: ${ins.error?.message}`);
    sp = ins.data;
  }
  assert.equal(sp.is_sensitive, true, 'EN species trigger must set is_sensitive = true');

  const updErr = await admin.from('sightings').update({ species_id: sp.id }).in('id', [s1, s2]);
  assert.ok(!updErr.error, `Assign EN species failed: ${updErr.error?.message}`);

  // 7. Viewer sees fuzzed coords (identical across camera + both sightings); researcher sees exact coords
  const vCams = await apiJson(`/api/projects/${projectId}/cameras`, vToken);
  const vCam = vCams.data.find((c) => c.id === cameraId);
  assert.equal(vCam.is_obfuscated, true, 'Viewer camera marker must be obfuscated');
  const [camLng, camLat] = vCam.location.coordinates;
  assert.ok(haversineM(TRUE_LAT, TRUE_LNG, camLat, camLng) >= 2000, 'Fuzzed camera point too close to truth');

  const vMap = await apiJson(`/api/projects/${projectId}/map/sightings?bbox=77.0,22.0,78.0,23.0`, vToken);
  const vs1 = vMap.data.find((p) => p.id === s1);
  const vs2 = vMap.data.find((p) => p.id === s2);
  assert.ok(vs1 && vs2, 'Both sightings must appear in viewer map bbox');
  assert.equal(vs1.is_obfuscated, true);
  assert.equal(vs2.is_obfuscated, true);
  assert.deepEqual([vs1.lng, vs1.lat], [camLng, camLat], 'Sighting 1 must match camera fuzzed point');
  assert.deepEqual([vs2.lng, vs2.lat], [camLng, camLat], 'Sighting 2 must match camera fuzzed point');

  const rDetail = await apiJson(`/api/projects/${projectId}/map/sightings/${s1}`, rToken);
  assert.equal(rDetail.data.is_obfuscated, false, 'Researcher must receive exact coordinates');
  assert.deepEqual(rDetail.data.location.coordinates, [TRUE_LNG, TRUE_LAT]);

  // 8. Verify sighting (creates audit row), issue certificate, and verify signature + audit chain
  await apiJson(`/api/projects/${projectId}/sightings/${s1}/verify`, rToken, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const certRes = await apiJson(`/api/projects/${projectId}/provenance-certificate`, rToken);
  const certId = certRes.data.certificate_id;
  assert.ok(certId, 'Certificate ID missing');
  assert.equal(certRes.data.project.bounding_box_generalized, true, 'Certificate bbox must be generalized');

  const verifyRes = await apiJson('/api/certificates/verify', rToken, {
    method: 'POST',
    body: JSON.stringify({ certificate_id: certId }),
  });
  assert.equal(verifyRes.data.valid, true, `Certificate verification failed: ${JSON.stringify(verifyRes.data)}`);
  assert.equal(verifyRes.data.signature_valid, true);
  assert.equal(verifyRes.data.audit_chain_valid, true);

  // 9. Confirm UPDATE and DELETE on sighting_audit_logs are rejected by DB triggers
  if (DB_URL) {
    const sql = `
      DO $$
      DECLARE v_id uuid;
      BEGIN
        SELECT id INTO v_id FROM public.sighting_audit_logs WHERE project_id = '${projectId}' LIMIT 1;
        IF v_id IS NULL THEN
          RAISE EXCEPTION 'FAIL: expected at least one audit log row';
        END IF;
        BEGIN
          UPDATE public.sighting_audit_logs SET reason = 'e2e-tamper' WHERE id = v_id;
          RAISE EXCEPTION 'FAIL: audit UPDATE was not blocked';
        EXCEPTION WHEN OTHERS THEN
          IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
        END;
        BEGIN
          DELETE FROM public.sighting_audit_logs WHERE id = v_id;
          RAISE EXCEPTION 'FAIL: audit DELETE was not blocked';
        EXCEPTION WHEN OTHERS THEN
          IF SQLERRM LIKE 'FAIL:%' THEN RAISE; END IF;
        END;
      END $$;
    `;
    execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'inherit' });
  } else {
    console.warn('DB_URL not set; skipping direct psql audit trigger check in e2e-smoke.mjs');
  }

  console.log('E2E smoke passed: presigned upload, GPS strip, per-place fuzzing, cert verify, and audit triggers.');
}

async function cleanup() {
  if (projectId) {
    try {
      await admin.rpc('delete_project_cascade_rpc', { p_project_id: projectId });
    } catch (err) {
      console.warn('Cleanup delete_project_cascade_rpc warning:', err?.message || err);
    }
  }
  if (viewerId) {
    try {
      await admin.auth.admin.deleteUser(viewerId);
    } catch (err) {
      console.warn('Cleanup viewer deleteUser warning:', err?.message || err);
    }
  }
  if (researcherId) {
    try {
      await admin.auth.admin.deleteUser(researcherId);
    } catch (err) {
      console.warn('Cleanup researcher deleteUser warning:', err?.message || err);
    }
  }
}

try {
  await run();
} catch (err) {
  console.error('E2E smoke error:', err?.stack || err);
  process.exitCode = 1;
} finally {
  await cleanup();
}
