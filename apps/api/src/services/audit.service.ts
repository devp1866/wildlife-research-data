import { logger } from '../utils/logger';
import { APIError } from '../middleware/error.middleware';
import crypto from 'node:crypto';
import canonicalize from 'canonicalize';
import { supabase } from '../db/supabase';
import {
  coarsenBoundingBox,
  isSpeciesSensitive,
  normalizeSensitiveOverrides,
  parseLocationPoint,
} from './location-privacy.service';

export type SightingAuditAction =
  | 'verify_species'
  | 'correct_species'
  | 'staff_triage'
  | 'update_notes'
  | 'update_location'
  | 'rescan_ml'
  | 'auto_verify'
  | 'tag_assigned'
  | 'tag_removed'
  | 'delete_sighting';

export interface LogAuditParams {
  sightingId: string;
  projectId: string;
  userId?: string | null;
  userEmail?: string | null; // accepted for caller compatibility; intentionally NOT persisted to avoid PII in append-only logs
  action: SightingAuditAction;
  previousState?: Record<string, any> | null;
  newState?: Record<string, any> | null;
  reason?: string | null;
}

export interface SightingAuditEntry {
  id: string;
  sighting_id: string;
  project_id: string;
  user_id: string | null;
  user_email: string | null;
  action: SightingAuditAction;
  previous_state: Record<string, any> | null;
  new_state: Record<string, any> | null;
  reason: string | null;
  chain_seq?: number | null;
  prev_hash?: string | null;
  row_hash?: string | null;
  timestamp: string;
}

export interface CertificatePayload {
  schema_version: '2.0';
  certificate_id: string;
  issued_at: string;
  statement: string;
  project: {
    id: string;
    name: string;
    description?: string | null;
    created_at: string;
    bounding_box?: {
      min_lat: number;
      max_lat: number;
      min_lng: number;
      max_lng: number;
    } | null;
    bounding_box_generalized: boolean;
  };
  telemetry_summary: {
    camera_stations_count: number;
    total_sightings: number;
    verified_sightings: number;
    verification_rate_percent: number;
    empty_frames_count: number;
    human_activity_screenings: number;
    date_range: {
      earliest_capture: string | null;
      latest_capture: string | null;
    };
  };
  biodiversity_inventory: {
    species_richness: number;
    species_list: Array<{
      scientific_name: string;
      common_name: string;
      conservation_status?: string | null;
      verified_records: number;
    }>;
  };
  verified_records: Array<{
    sighting_id: string;
    media_sha256: string | null;
    species_scientific_name: string | null;
    timestamp: string | null;
  }>;
  audit_chain: {
    total_entries: number;
    unique_verifiers: number;
    head_hash: string;
    verified_at_issuance: boolean;
  };
}

export interface ProvenanceCertificate {
  certificate_id: string;
  issued_at: string;
  standard: string;
  statement: string;
  project: CertificatePayload['project'];
  telemetry_summary: CertificatePayload['telemetry_summary'];
  biodiversity_inventory: CertificatePayload['biodiversity_inventory'];
  scientific_lineage: {
    total_human_audits: number;
    unique_peer_verifiers: number;
    audit_chain_verified: boolean;
    audit_head_hash: string;
  };
  cryptographic_verification: {
    algorithm: 'Ed25519';
    canonicalization: 'RFC-8785';
    payload_sha256: string;
    signature: string;
    key_id: string;
    public_key_url: string;
    verify_endpoint: string;
    canonical_payload_bytes: number;
    verification_instructions: string;
  };
  payload: CertificatePayload;
  disclaimer: string;
}

export interface AuditChainVerificationResult {
  valid: boolean;
  row_count: number;
  head_hash: string;
  broken_row_id?: string | null;
  reason?: string;
}

export interface CertificateVerificationResult {
  valid: boolean;
  signature_valid: boolean;
  audit_chain_valid: boolean | null;
  payload_matches_records: boolean | null;
  key_id: string | null;
  mismatches: string[];
  audit_chain?: AuditChainVerificationResult | null;
}

export const HONEST_EXPORT_STATEMENT =
  'Integrity-checked, digitally signed data export. Not a regulatory attestation.';

interface SigningKeyState {
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  publicKeyPem: string;
  keyId: string;
}

let cachedSigningKeys: SigningKeyState | null = null;
let cachedEnvKeyRaw: string | null = null;
let warnedEphemeralKey = false;

function computeKeyId(publicKey: crypto.KeyObject): string {
  const explicit = process.env.CERT_SIGNING_KEY_ID?.trim();
  if (explicit) return explicit;
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return crypto.createHash('sha256').update(der).digest('hex').slice(0, 16);
}

/**
 * Validates Ed25519 signing configuration at startup.
 * In production, refuses to start unless CERT_SIGNING_PRIVATE_KEY is set and valid.
 */
export function assertCertSigningConfig(): void {
  const raw = (process.env.CERT_SIGNING_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (process.env.NODE_ENV === 'production') {
    if (!raw) {
      throw new Error('CERT_SIGNING_PRIVATE_KEY (Ed25519 PEM) is required in production.');
    }
    const keyObj = crypto.createPrivateKey(raw);
    if (keyObj.asymmetricKeyType !== 'ed25519') {
      throw new Error('CERT_SIGNING_PRIVATE_KEY must be an Ed25519 private key.');
    }
    return;
  }
  getSigningKeys();
}

export function getSigningKeys(): SigningKeyState {
  const raw = (process.env.CERT_SIGNING_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  if (cachedSigningKeys && cachedEnvKeyRaw === raw) {
    return cachedSigningKeys;
  }

  if (raw) {
    const privateKey = crypto.createPrivateKey(raw);
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      throw new Error('CERT_SIGNING_PRIVATE_KEY must be an Ed25519 private key.');
    }
    const publicKey = crypto.createPublicKey(privateKey);
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    cachedSigningKeys = {
      privateKey,
      publicKey,
      publicKeyPem,
      keyId: computeKeyId(publicKey),
    };
    cachedEnvKeyRaw = raw;
    return cachedSigningKeys;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('CERT_SIGNING_PRIVATE_KEY (Ed25519 PEM) is required in production.');
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  if (!warnedEphemeralKey) {
    warnedEphemeralKey = true;
    logger.warn(
      '[AuditService] CERT_SIGNING_PRIVATE_KEY not set; generated ephemeral Ed25519 keypair for this non-production process.'
    );
  }
  cachedSigningKeys = {
    privateKey,
    publicKey,
    publicKeyPem,
    keyId: computeKeyId(publicKey),
  };
  cachedEnvKeyRaw = raw;
  return cachedSigningKeys;
}

export function getPublicSigningKeyBundle(): {
  key_id: string;
  algorithm: 'Ed25519';
  canonicalization: 'RFC-8785';
  public_key_pem: string;
} {
  const keys = getSigningKeys();
  return {
    key_id: keys.keyId,
    algorithm: 'Ed25519',
    canonicalization: 'RFC-8785',
    public_key_pem: keys.publicKeyPem,
  };
}

/**
 * Canonicalizes a JSON payload using RFC 8785 (JCS).
 */
export function canonicalizeJson(payload: unknown): string {
  const out = canonicalize(payload);
  if (typeof out !== 'string') {
    throw new Error('Failed to canonicalize payload according to RFC 8785');
  }
  return out;
}

/**
 * Signs a payload with Ed25519 after RFC 8785 canonicalization.
 */
export function signCanonicalPayload(payload: unknown): {
  canonicalJson: string;
  payloadSha256: string;
  signatureBase64: string;
  keyId: string;
} {
  const keys = getSigningKeys();
  const canonicalJson = canonicalizeJson(payload);
  const bytes = Buffer.from(canonicalJson, 'utf8');
  const payloadSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const signatureBase64 = crypto.sign(null, bytes, keys.privateKey).toString('base64');
  return {
    canonicalJson,
    payloadSha256,
    signatureBase64,
    keyId: keys.keyId,
  };
}

/**
 * Verifies an Ed25519 signature over an RFC 8785 canonicalized payload.
 */
export function verifyCanonicalPayloadSignature(
  payload: unknown,
  signatureBase64: string,
  publicKeyPem?: string
): boolean {
  try {
    const canonicalJson = canonicalizeJson(payload);
    const bytes = Buffer.from(canonicalJson, 'utf8');
    const pubKey = publicKeyPem
      ? crypto.createPublicKey(publicKeyPem)
      : getSigningKeys().publicKey;
    const sigBuf = Buffer.from(signatureBase64, 'base64');
    return crypto.verify(null, bytes, pubKey, sigBuf);
  } catch {
    return false;
  }
}

/**
 * Pure TypeScript audit-row hash helper mirroring SQL compute_audit_row_hash for unit testing.
 */
export function computeAuditRowHashLocal(row: {
  prev_hash: string;
  project_id: string;
  sighting_id: string;
  user_id: string | null;
  action: string;
  previous_state: Record<string, any> | null;
  new_state: Record<string, any> | null;
  reason: string | null;
  timestamp: string;
}): string {
  const input = [
    row.prev_hash || '0'.repeat(64),
    row.project_id || '',
    row.sighting_id || '',
    row.user_id || '',
    row.action || '',
    row.previous_state ? canonicalizeJson(row.previous_state) : '',
    row.new_state ? canonicalizeJson(row.new_state) : '',
    row.reason || '',
    row.timestamp || '',
  ].join('|');
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Appends a hash-chained scientific audit entry.
 * Intentionally omits raw email addresses so GDPR erasure never requires mutating append-only rows.
 */
export async function logSightingAudit(params: LogAuditParams): Promise<void> {
  try {
    const { error } = await supabase
      .from('sighting_audit_logs')
      .insert({
        sighting_id: params.sightingId,
        project_id: params.projectId,
        user_id: params.userId || null,
        user_email: null,
        action: params.action,
        previous_state: params.previousState || null,
        new_state: params.newState || null,
        reason: params.reason || null,
        timestamp: new Date().toISOString(),
      });

    if (error) {
      logger.warn({ err: error.message }, '[AuditService] Sighting audit log insert failed');
    }
  } catch (err) {
    logger.warn({ err: err }, '[AuditService] Sighting audit logging exception:');
  }
}

/**
 * Fetches chronological audit history for a specific sighting.
 */
export async function getSightingAuditTrail(
  projectId: string,
  sightingId: string
): Promise<SightingAuditEntry[]> {
  try {
    const { data, error } = await supabase
      .from('sighting_audit_logs')
      .select('*')
      .eq('project_id', projectId)
      .eq('sighting_id', sightingId)
      .order('timestamp', { ascending: false });

    if (error) {
      logger.warn({ err: error.message }, '[AuditService] Sighting audit table error');
      return [];
    }

    return (data || []) as SightingAuditEntry[];
  } catch {
    return [];
  }
}

/**
 * Calls Postgres `verify_project_audit_chain` RPC to recompute every row's SHA-256 hash
 * and linkage in the append-only audit chain.
 */
export async function verifyProjectAuditChain(
  projectId: string
): Promise<AuditChainVerificationResult> {
  const { data, error } = await supabase.rpc('verify_project_audit_chain', {
    p_project_id: projectId,
  });

  if (error || !data) {
    return {
      valid: false,
      row_count: 0,
      head_hash: '0'.repeat(64),
      reason: error?.message || 'verify_project_audit_chain RPC unavailable',
    };
  }

  return data as AuditChainVerificationResult;
}

/**
 * Generates, signs (Ed25519 over RFC 8785 canonical JSON), and persists a
 * verifiable provenance export certificate.
 * Never includes exact coordinates of sensitive species.
 */
export async function generateProjectProvenanceCertificate(
  projectId: string,
  issuedBy?: string | null
): Promise<ProvenanceCertificate> {
  // 1. Fetch project details
  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select('id, name, description, created_at, sensitive_species_overrides')
    .eq('id', projectId)
    .single();

  if (projErr || !project) {
    throw new Error('Project not found');
  }

  const overrides = normalizeSensitiveOverrides(project.sensitive_species_overrides);

  // 2. Fetch cameras for generalized bounding box
  const { data: cameras } = await supabase
    .from('cameras')
    .select('id, location')
    .eq('project_id', projectId);

  let minLat = 90,
    maxLat = -90,
    minLng = 180,
    maxLng = -180;
  let hasValidCoords = false;

  (cameras || []).forEach((cam) => {
    const parsed = parseLocationPoint(cam.location);
    if (parsed) {
      const [lng, lat] = parsed.coordinates;
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      hasValidCoords = true;
    }
  });

  // 3. Fetch sightings summary including media_sha256
  const { data: sightings, error: sightErr } = await supabase
    .from('sightings')
    .select(
      'id, status, species_id, timestamp, created_at, media_sha256, metadata, species ( id, common_name, scientific_name, conservation_status, is_sensitive )'
    )
    .eq('project_id', projectId);

  if (sightErr) throw sightErr;

  const hasSensitiveSpecies = (sightings || []).some((s) => {
    const sp = s.species as {
      id?: string;
      conservation_status?: string | null;
      is_sensitive?: boolean | null;
    } | null;
    return isSpeciesSensitive({ ...sp, id: sp?.id || s.species_id }, overrides);
  });

  const safeBoundingBox = hasValidCoords
    ? hasSensitiveSpecies
      ? coarsenBoundingBox({ min_lat: minLat, max_lat: maxLat, min_lng: minLng, max_lng: maxLng })
      : { min_lat: minLat, max_lat: maxLat, min_lng: minLng, max_lng: maxLng }
    : null;

  const totalSightings = sightings?.length || 0;
  const verifiedSightings = (sightings || []).filter((s) => s.status === 'verified');
  const emptyFrames = (sightings || []).filter((s) => s.status === 'empty');
  const humanActivityScreenings = (sightings || []).filter(
    (s) => !!(s.metadata as any)?.human_activity?.detected
  );

  let earliestCapture: string | null = null;
  let latestCapture: string | null = null;

  (sightings || []).forEach((s) => {
    const ts = s.timestamp || s.created_at;
    if (ts) {
      if (!earliestCapture || ts < earliestCapture) earliestCapture = ts;
      if (!latestCapture || ts > latestCapture) latestCapture = ts;
    }
  });

  // 4. Species breakdown (verified occurrences)
  const speciesMap = new Map<
    string,
    { scientific_name: string; common_name: string; conservation_status?: string | null; count: number }
  >();

  verifiedSightings.forEach((s) => {
    const sp = s.species as {
      scientific_name?: string;
      common_name?: string;
      conservation_status?: string | null;
    } | null;
    const name =
      sp?.scientific_name ||
      (s.metadata as any)?.verified_species ||
      (s.metadata as any)?.classification?.species;
    if (name) {
      const current = speciesMap.get(name) || {
        scientific_name: name,
        common_name: sp?.common_name || name,
        conservation_status: sp?.conservation_status || null,
        count: 0,
      };
      current.count += 1;
      speciesMap.set(name, current);
    }
  });

  const speciesList = Array.from(speciesMap.values())
    .map((sp) => ({
      scientific_name: sp.scientific_name,
      common_name: sp.common_name,
      conservation_status: sp.conservation_status,
      verified_records: sp.count,
    }))
    .sort((a, b) => b.verified_records - a.verified_records || a.scientific_name.localeCompare(b.scientific_name));

  // 5. Verify actual Postgres append-only audit chain
  const chainCheck = await verifyProjectAuditChain(projectId);
  const uniqueVerifiers = new Set<string>();
  let totalAudits = chainCheck.row_count || 0;

  try {
    const { data: audits } = await supabase
      .from('sighting_audit_logs')
      .select('user_id')
      .eq('project_id', projectId);

    if (audits) {
      totalAudits = audits.length;
      audits.forEach((a) => {
        if (a.user_id) uniqueVerifiers.add(a.user_id);
      });
    }
  } catch {
    // Non-fatal; chainCheck already reflects verification state
  }

  // 6. Build deterministic, coordinate-safe payload including per-sighting media hashes
  const certificateId = crypto.randomUUID();
  const issuedAt = new Date().toISOString();

  const verifiedRecords = verifiedSightings
    .map((s) => {
      const sp = s.species as { scientific_name?: string | null } | null;
      const metaHash = (s.metadata as Record<string, unknown> | null)?.media_sha256;
      const mediaSha =
        typeof s.media_sha256 === 'string' && s.media_sha256.length > 0
          ? s.media_sha256
          : typeof metaHash === 'string' && metaHash.length > 0
            ? metaHash
            : null;
      return {
        sighting_id: s.id,
        media_sha256: mediaSha,
        species_scientific_name: sp?.scientific_name || null,
        timestamp: s.timestamp || s.created_at || null,
      };
    })
    .sort((a, b) => a.sighting_id.localeCompare(b.sighting_id));

  const payload: CertificatePayload = {
    schema_version: '2.0',
    certificate_id: certificateId,
    issued_at: issuedAt,
    statement: HONEST_EXPORT_STATEMENT,
    project: {
      id: project.id,
      name: project.name,
      description: project.description ?? null,
      created_at: project.created_at,
      bounding_box: safeBoundingBox,
      bounding_box_generalized: hasValidCoords && hasSensitiveSpecies,
    },
    telemetry_summary: {
      camera_stations_count: cameras?.length || 0,
      total_sightings: totalSightings,
      verified_sightings: verifiedSightings.length,
      verification_rate_percent:
        totalSightings > 0
          ? Number(((verifiedSightings.length / totalSightings) * 100).toFixed(1))
          : 0,
      empty_frames_count: emptyFrames.length,
      human_activity_screenings: humanActivityScreenings.length,
      date_range: {
        earliest_capture: earliestCapture,
        latest_capture: latestCapture,
      },
    },
    biodiversity_inventory: {
      species_richness: speciesList.length,
      species_list: speciesList,
    },
    verified_records: verifiedRecords,
    audit_chain: {
      total_entries: totalAudits,
      unique_verifiers: uniqueVerifiers.size,
      head_hash: chainCheck.head_hash,
      verified_at_issuance: chainCheck.valid,
    },
  };

  // 7. Canonicalize (RFC 8785) and sign with Ed25519
  const signed = signCanonicalPayload(payload);

  // 8. Persist certificate row — fail closed so an unpersisted certificate is never returned
  const { error: persistError } = await supabase.from('provenance_certificates').insert({
    id: certificateId,
    project_id: project.id,
    issued_by: issuedBy || null,
    issued_at: issuedAt,
    payload,
    audit_head_hash: chainCheck.head_hash,
    signature: signed.signatureBase64,
    key_id: signed.keyId,
  });

  if (persistError) {
    logger.error(
      { err: persistError, projectId: project.id, certificateId },
      '[Audit] Failed to persist provenance certificate'
    );
    throw new APIError('Failed to persist provenance certificate', 'CERTIFICATE_PERSIST_FAILED', 500);
  }

  return {
    certificate_id: certificateId,
    issued_at: issuedAt,
    standard: 'Camtrap DP Data Export Provenance v2.0 (Ed25519 / RFC 8785)',
    statement: HONEST_EXPORT_STATEMENT,
    project: payload.project,
    telemetry_summary: payload.telemetry_summary,
    biodiversity_inventory: payload.biodiversity_inventory,
    scientific_lineage: {
      total_human_audits: totalAudits,
      unique_peer_verifiers: uniqueVerifiers.size,
      audit_chain_verified: chainCheck.valid,
      audit_head_hash: chainCheck.head_hash,
    },
    cryptographic_verification: {
      algorithm: 'Ed25519',
      canonicalization: 'RFC-8785',
      payload_sha256: signed.payloadSha256,
      signature: signed.signatureBase64,
      key_id: signed.keyId,
      public_key_url: '/.well-known/cert-public-key',
      verify_endpoint: '/api/certificates/verify',
      canonical_payload_bytes: Buffer.byteLength(signed.canonicalJson, 'utf8'),
      verification_instructions:
        'Verify the Ed25519 signature over the RFC 8785 canonical JSON payload using the public key at /.well-known/cert-public-key, or submit to POST /api/certificates/verify to also re-check the audit chain and media hashes.',
    },
    payload,
    disclaimer: HONEST_EXPORT_STATEMENT,
  };
}

/**
 * Verifies a provenance certificate by ID or inline payload+signature:
 * 1. Verifies Ed25519 signature over RFC 8785 canonical JSON payload.
 * 2. Recomputes the project's append-only audit chain via Postgres RPC.
 * 3. Checks that current DB verified sightings and media_sha256 hashes still match.
 */
export async function verifyProvenanceCertificate(input: {
  certificate_id?: string;
  payload?: CertificatePayload;
  signature?: string;
  key_id?: string;
  public_key_pem?: string;
}): Promise<CertificateVerificationResult> {
  const mismatches: string[] = [];
  let payload = input.payload;
  let signature = input.signature;
  let keyId = input.key_id || null;
  let storedProjectId: string | null = payload?.project?.id || null;

  if (input.certificate_id && (!payload || !signature)) {
    const { data: certRow, error } = await supabase
      .from('provenance_certificates')
      .select('id, project_id, payload, signature, key_id')
      .eq('id', input.certificate_id)
      .maybeSingle();

    if (error || !certRow) {
      return {
        valid: false,
        signature_valid: false,
        audit_chain_valid: null,
        payload_matches_records: null,
        key_id: null,
        mismatches: ['Certificate record not found'],
        audit_chain: null,
      };
    }

    payload = (input.payload ?? certRow.payload) as CertificatePayload;
    signature = input.signature ?? certRow.signature;
    keyId = certRow.key_id;
    storedProjectId = certRow.project_id;
  }

  if (!payload || !signature) {
    return {
      valid: false,
      signature_valid: false,
      audit_chain_valid: null,
      payload_matches_records: null,
      key_id: keyId,
      mismatches: ['Both payload and signature (or certificate_id) are required'],
      audit_chain: null,
    };
  }

  const signatureValid = verifyCanonicalPayloadSignature(payload, signature, input.public_key_pem);
  if (!signatureValid) {
    mismatches.push('Ed25519 signature verification failed (payload or signature altered)');
  }

  let auditChain: AuditChainVerificationResult | null = null;
  let auditChainValid: boolean | null = null;
  let payloadMatchesRecords: boolean | null = null;

  if (storedProjectId) {
    auditChain = await verifyProjectAuditChain(storedProjectId);
    auditChainValid = auditChain.valid;
    if (!auditChain.valid) {
      mismatches.push(`Audit chain verification failed: ${auditChain.reason || 'hash mismatch'}`);
    }

    // Re-check certified records & media hashes against live DB
    if (Array.isArray(payload.verified_records)) {
      const { data: liveSightings, error: liveErr } = await supabase
        .from('sightings')
        .select('id, status, media_sha256, metadata, species ( scientific_name )')
        .eq('project_id', storedProjectId);

      if (!liveErr && liveSightings) {
        payloadMatchesRecords = true;
        const liveById = new Map(liveSightings.map((s) => [s.id, s]));

        for (const rec of payload.verified_records) {
          const live = liveById.get(rec.sighting_id);
          if (!live) {
            payloadMatchesRecords = false;
            mismatches.push(`Certified sighting ${rec.sighting_id} is missing`);
            continue;
          }
          if (live.status !== 'verified') {
            payloadMatchesRecords = false;
            mismatches.push(`Certified sighting ${rec.sighting_id} status changed to ${live.status}`);
          }
          const liveSp = (live.species as { scientific_name?: string | null } | null)?.scientific_name || null;
          if (rec.species_scientific_name !== liveSp) {
            payloadMatchesRecords = false;
            mismatches.push(`Certified sighting ${rec.sighting_id} species changed`);
          }
          const metaHash = (live.metadata as Record<string, unknown> | null)?.media_sha256;
          const liveHash =
            typeof live.media_sha256 === 'string' && live.media_sha256.length > 0
              ? live.media_sha256
              : typeof metaHash === 'string' && metaHash.length > 0
                ? metaHash
                : null;
          if (rec.media_sha256 && liveHash !== rec.media_sha256) {
            payloadMatchesRecords = false;
            mismatches.push(`Certified sighting ${rec.sighting_id} media_sha256 mismatch`);
          }
        }
      }
    }
  }

  const overallValid =
    signatureValid &&
    auditChainValid !== false &&
    payloadMatchesRecords !== false;

  return {
    valid: overallValid,
    signature_valid: signatureValid,
    audit_chain_valid: auditChainValid,
    payload_matches_records: payloadMatchesRecords,
    key_id: keyId || getSigningKeys().keyId,
    mismatches,
    audit_chain: auditChain,
  };
}
