import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const PROJECT_ID = '10000000-0000-4000-8000-000000000001';
const SIGHTING_ID = '30000000-0000-4000-8000-000000000003';
const CERT_STORE = new Map<string, any>();
const AUDIT_LOG: any[] = [];
let LIVE_SIGHTING_STATE = {
  id: SIGHTING_ID,
  project_id: PROJECT_ID,
  status: 'verified',
  species_id: 'sp-tiger',
  timestamp: '2026-02-01T10:00:00.000Z',
  created_at: '2026-02-01T10:00:00.000Z',
  media_sha256: 'deadbeef'.repeat(8),
  metadata: { original_filename: 'tiger.jpg', media_sha256: 'deadbeef'.repeat(8) },
  species: {
    id: 'sp-tiger',
    common_name: 'tiger',
    scientific_name: 'Panthera tigris',
    conservation_status: 'EN',
    is_sensitive: true,
  },
};
let MOCK_CHAIN_VALID = true;
let MOCK_CERT_INSERT_ERROR: { message: string } | null = null;

vi.mock('../../db/supabase', () => ({
  supabase: {
    rpc: vi.fn(async (name: string) => {
      if (name === 'verify_project_audit_chain') {
        return {
          data: {
            valid: MOCK_CHAIN_VALID,
            row_count: AUDIT_LOG.length,
            head_hash: AUDIT_LOG.length > 0 ? AUDIT_LOG[AUDIT_LOG.length - 1].row_hash : '0'.repeat(64),
            reason: MOCK_CHAIN_VALID ? undefined : 'row_hash_mismatch',
          },
          error: null,
        };
      }
      if (name === 'delete_project_cascade_rpc') {
        return { data: { success: true }, error: null };
      }
      return { data: null, error: { message: `Unknown RPC ${name}` } };
    }),
    from: (table: string) => {
      if (table === 'projects') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: PROJECT_ID,
                  name: 'Kanha Reserve',
                  description: 'Test reserve',
                  created_at: '2026-01-01T00:00:00.000Z',
                  sensitive_species_overrides: { include_species_ids: [], exclude_species_ids: [] },
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'cameras') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: 'cam-1',
                  location: { type: 'Point', coordinates: [77.265189, 22.336421] },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'sightings') {
        return {
          select: () => ({
            eq: async () => ({
              data: [LIVE_SIGHTING_STATE],
              error: null,
            }),
          }),
        };
      }
      if (table === 'sighting_audit_logs') {
        return {
          insert: async (row: any) => {
            AUDIT_LOG.push({ ...row, row_hash: 'a'.repeat(64) });
            return { error: null };
          },
          select: () => ({
            eq: async () => ({ data: AUDIT_LOG, error: null }),
          }),
        };
      }
      if (table === 'provenance_certificates') {
        return {
          insert: async (row: any) => {
            if (MOCK_CERT_INSERT_ERROR) {
              return { error: MOCK_CERT_INSERT_ERROR };
            }
            CERT_STORE.set(row.id, row);
            return { error: null };
          },
          select: () => ({
            eq: (_col: string, id: string) => ({
              maybeSingle: async () => ({ data: CERT_STORE.get(id) ?? null, error: null }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
    },
  },
}));

import {
  assertCertSigningConfig,
  canonicalizeJson,
  computeAuditRowHashLocal,
  generateProjectProvenanceCertificate,
  getPublicSigningKeyBundle,
  HONEST_EXPORT_STATEMENT,
  logSightingAudit,
  verifyCanonicalPayloadSignature,
  verifyProvenanceCertificate,
} from '../audit.service';

describe('audit chain and signed provenance certificates', () => {
  const originalEnv = { ...process.env };
  const testPair = crypto.generateKeyPairSync('ed25519');
  const testPrivPem = testPair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const testPubPem = testPair.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.CERT_SIGNING_PRIVATE_KEY = testPrivPem;
    CERT_STORE.clear();
    AUDIT_LOG.length = 0;
    MOCK_CHAIN_VALID = true;
    LIVE_SIGHTING_STATE = {
      ...LIVE_SIGHTING_STATE,
      status: 'verified',
      media_sha256: 'deadbeef'.repeat(8),
      metadata: { original_filename: 'tiger.jpg', media_sha256: 'deadbeef'.repeat(8) },
      species: {
        id: 'sp-tiger',
        common_name: 'tiger',
        scientific_name: 'Panthera tigris',
        conservation_status: 'EN',
        is_sensitive: true,
      },
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('refuses to start in production without a valid Ed25519 CERT_SIGNING_PRIVATE_KEY', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.CERT_SIGNING_PRIVATE_KEY;
    expect(() => assertCertSigningConfig()).toThrow(/CERT_SIGNING_PRIVATE_KEY/);

    process.env.CERT_SIGNING_PRIVATE_KEY = testPrivPem;
    expect(() => assertCertSigningConfig()).not.toThrow();
  });

  it('produces identical RFC 8785 canonical JSON regardless of object key order', () => {
    const a = canonicalizeJson({ b: 1, a: { z: true, m: 'hi' } });
    const b = canonicalizeJson({ a: { m: 'hi', z: true }, b: 1 });
    expect(a).toBe(b);
  });

  it('completes Ed25519 sign + verify round-trip, includes media_sha256, omits sensitive exact coords, and uses honest copy', async () => {
    await logSightingAudit({
      sightingId: SIGHTING_ID,
      projectId: PROJECT_ID,
      userId: 'user-1',
      userEmail: 'should-not-be-stored@example.com',
      action: 'verify_species',
      newState: { status: 'verified' },
    });

    // Ensure raw email is NOT persisted into append-only audit logs
    expect(AUDIT_LOG[0].user_email).toBeNull();

    const cert = await generateProjectProvenanceCertificate(PROJECT_ID, 'user-1');
    expect(CERT_STORE.has(cert.certificate_id)).toBe(true);
    expect(cert.statement).toBe(HONEST_EXPORT_STATEMENT);
    expect(cert.cryptographic_verification.algorithm).toBe('Ed25519');
    expect(cert.cryptographic_verification.canonicalization).toBe('RFC-8785');
    expect(cert.payload.verified_records[0].media_sha256).toBe('deadbeef'.repeat(8));

    // No exact sensitive coordinates in certificate JSON
    const serialized = JSON.stringify(cert);
    expect(serialized).not.toContain('22.3364');
    expect(serialized).not.toContain('77.2651');
    expect(serialized.toLowerCase()).not.toContain('tamper-proof');
    expect(serialized.toLowerCase()).not.toContain('carbon credit');
    expect(serialized.toLowerCase()).not.toContain('csrd');
    expect(serialized.toLowerCase()).not.toContain('tnfd');

    const pubBundle = getPublicSigningKeyBundle();
    expect(pubBundle.public_key_pem).toBe(testPubPem);
    expect(
      verifyCanonicalPayloadSignature(
        cert.payload,
        cert.cryptographic_verification.signature,
        pubBundle.public_key_pem
      )
    ).toBe(true);

    const verification = await verifyProvenanceCertificate({ certificate_id: cert.certificate_id });
    expect(verification.valid).toBe(true);
    expect(verification.signature_valid).toBe(true);
    expect(verification.audit_chain_valid).toBe(true);
    expect(verification.payload_matches_records).toBe(true);
  });

  it('fails verification when a certified record or media hash or signature payload is altered', async () => {
    const cert = await generateProjectProvenanceCertificate(PROJECT_ID, 'user-1');

    // 1. Alter certified payload inline
    const tamperedPayload = structuredClone(cert.payload);
    tamperedPayload.telemetry_summary.verified_sightings = 999;
    const tamperedSigCheck = await verifyProvenanceCertificate({
      payload: tamperedPayload,
      signature: cert.cryptographic_verification.signature,
      public_key_pem: testPubPem,
    });
    expect(tamperedSigCheck.valid).toBe(false);
    expect(tamperedSigCheck.signature_valid).toBe(false);

    // 2. Alter DB record media_sha256 after issuance
    LIVE_SIGHTING_STATE = {
      ...LIVE_SIGHTING_STATE,
      media_sha256: 'cafebabe'.repeat(8),
      metadata: { ...LIVE_SIGHTING_STATE.metadata, media_sha256: 'cafebabe'.repeat(8) },
    };
    const alteredDbCheck = await verifyProvenanceCertificate({ certificate_id: cert.certificate_id });
    expect(alteredDbCheck.valid).toBe(false);
    expect(alteredDbCheck.payload_matches_records).toBe(false);
    expect(alteredDbCheck.mismatches.join(' ')).toMatch(/media_sha256/i);

    // 3. Broken audit chain fails verification
    LIVE_SIGHTING_STATE = {
      ...LIVE_SIGHTING_STATE,
      media_sha256: 'deadbeef'.repeat(8),
      metadata: { ...LIVE_SIGHTING_STATE.metadata, media_sha256: 'deadbeef'.repeat(8) },
    };
    MOCK_CHAIN_VALID = false;
    const brokenChainCheck = await verifyProvenanceCertificate({ certificate_id: cert.certificate_id });
    expect(brokenChainCheck.valid).toBe(false);
    expect(brokenChainCheck.audit_chain_valid).toBe(false);
  });

  it('detects tampering in local hash-chain linkage computation', () => {
    const base = {
      prev_hash: '0'.repeat(64),
      project_id: PROJECT_ID,
      sighting_id: SIGHTING_ID,
      user_id: 'user-1',
      action: 'verify_species',
      previous_state: { status: 'needs_review' },
      new_state: { status: 'verified' },
      reason: 'Confirmed',
      timestamp: '2026-02-01T10:00:00.000Z',
    };
    const h1 = computeAuditRowHashLocal(base);
    const h1Tampered = computeAuditRowHashLocal({ ...base, new_state: { status: 'empty' } });
    expect(h1Tampered).not.toBe(h1);
  });

  it('throws 500 APIError and does not store or return a certificate when DB insert fails', async () => {
    MOCK_CERT_INSERT_ERROR = { message: 'db write failed' };
    CERT_STORE.clear();
    try {
      await expect(generateProjectProvenanceCertificate(PROJECT_ID, 'user-1')).rejects.toMatchObject({
        statusCode: 500,
        code: 'CERTIFICATE_PERSIST_FAILED',
      });
      expect(CERT_STORE.size).toBe(0);
    } finally {
      MOCK_CERT_INSERT_ERROR = null;
    }
  });

  it('migration SQL enforces append-only triggers, advisory lock chaining, removes sighting cascade, and restricts purge to RPC', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../../../../supabase/migrations/20260101001800_audit_chain_and_certificates.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toMatch(/pg_advisory_xact_lock/);
    expect(sql).toMatch(/BEFORE UPDATE ON public\.sighting_audit_logs/);
    expect(sql).toMatch(/BEFORE DELETE ON public\.sighting_audit_logs/);
    expect(sql).toMatch(/app\.allow_audit_purge/);
    expect(sql).toMatch(/DROP CONSTRAINT/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.provenance_certificates/);
    expect(sql).toMatch(/sha256\(/);
    expect(sql).toMatch(/delete_project_cascade_rpc/);
  });
});
