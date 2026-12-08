import crypto from 'crypto';
import { supabase } from '../db/supabase';
import { APIError } from '../middleware/error.middleware';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export function isValidUuid(val: unknown): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function assertValidUuid(val: unknown, label: string = 'ID'): string {
  if (!isValidUuid(val)) {
    throw new APIError(`Invalid ${label} format`, 'INVALID_ID', 400);
  }
  return val.trim();
}

export function normalizeAndValidateEmail(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254 || !EMAIL_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Validates geographic coordinates using finite bounds checks.
 */
export function validateLatLng(
  lat: unknown,
  lng: unknown
): { lat: number; lng: number } | { error: string } {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
    return { error: 'lat and lng must be finite numbers' };
  }
  if (latNum < -90 || latNum > 90) {
    return { error: 'lat must be between -90 and 90' };
  }
  if (lngNum < -180 || lngNum > 180) {
    return { error: 'lng must be between -180 and 180' };
  }
  return { lat: latNum, lng: lngNum };
}

/**
 * Strips path separators, quotes, control chars, and CR/LF to prevent
 * header injection and path traversal in filenames.
 */
export function sanitizeFilename(name: string, maxLen: number = 255): string {
  const base = name.split(/[/\\]/).pop() || 'file';
  const cleaned = base
    .replace(/[\x00-\x1f\x7f"<>|?*]/g, '_')
    .trim();
  const safe = cleaned.replace(/^\.+/, '') || 'file';
  return safe.slice(0, maxLen);
}

/**
 * Generates an RFC 6266 / RFC 5987 safe Content-Disposition header value.
 */
export function buildContentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const safe = sanitizeFilename(filename);
  const asciiFallback = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

/**
 * Escapes HTML/XML special characters (safe even inside KML CDATA HTML).
 */
export function escapeHtml(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const FORMULA_TRIGGER_REGEX = /^[=+\-@\t\r]/;
const NEGATIVE_NUMBER_REGEX = /^-\d+(\.\d+)?$/;

/**
 * Neutralizes CSV / Spreadsheet Formula Injection (OWASP) while preserving
 * legitimate negative numeric values (e.g. GPS coordinates like -12.3456),
 * and applies RFC 4180 CSV quoting.
 */
export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = String(val);

  if (FORMULA_TRIGGER_REGEX.test(str) && !NEGATIVE_NUMBER_REGEX.test(str.trim())) {
    str = `'${str}`;
  }

  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Neutralizes Spreadsheet Formula Injection for Excel (.xlsx) cell values.
 */
export function sanitizeSpreadsheetCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (FORMULA_TRIGGER_REGEX.test(str) && !NEGATIVE_NUMBER_REGEX.test(str.trim())) {
    return `'${str}`;
  }
  return str;
}

/**
 * Strips PostgREST `.or()` filter metacharacters to avoid filter injection.
 */
export function sanitizePostgrestValue(val: string): string {
  return val.replace(/[,()*\\]/g, ' ').trim();
}

/**
 * Safely maps validated upload MIME types to canonical file extensions.
 * Prevents extension spoofing (e.g., uploading `.html` with `image/jpeg` MIME).
 */
export const SAFE_MEDIA_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
};

export const SAFE_DOCUMENT_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'text/csv': '.csv',
  'application/csv': '.csv',
};

/**
 * Validates file signatures (magic bytes) to defeat client MIME-type spoofing.
 */
export function validateMagicBytes(
  buffer: Buffer,
  claimedMime: string,
  kind: 'media' | 'document',
  originalFilename?: string
): boolean {
  if (!buffer || buffer.length < 4) {
    // Allow very small valid CSVs (e.g., "a,b\n")
    if (kind === 'document' && (claimedMime === 'text/csv' || claimedMime === 'application/csv')) {
      return isSafeCsvBuffer(buffer);
    }
    return false;
  }

  if (kind === 'media') {
    switch (claimedMime) {
      case 'image/jpeg':
        return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      case 'image/png':
        return (
          buffer.length >= 8 &&
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47 &&
          buffer[4] === 0x0d &&
          buffer[5] === 0x0a &&
          buffer[6] === 0x1a &&
          buffer[7] === 0x0a
        );
      case 'image/webp':
        return (
          buffer.length >= 12 &&
          buffer.toString('ascii', 0, 4) === 'RIFF' &&
          buffer.toString('ascii', 8, 12) === 'WEBP'
        );
      case 'video/mp4':
        return buffer.length >= 8 && buffer.toString('ascii', 4, 8) === 'ftyp';
      default:
        return false;
    }
  }

  // kind === 'document'
  const lowerName = (originalFilename || '').toLowerCase();
  switch (claimedMime) {
    case 'application/pdf': {
      const head = buffer.subarray(0, Math.min(16, buffer.length)).toString('ascii');
      return head.includes('%PDF-');
    }
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
      const isZip =
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
      return isZip;
    }
    case 'application/vnd.ms-excel': {
      // Windows browsers often send CSV files with application/vnd.ms-excel MIME
      if (lowerName.endsWith('.csv')) {
        return isSafeCsvBuffer(buffer);
      }
      // Classic BIFF .xls (OLE2 compound file) OR OOXML ZIP
      const isOle2 =
        buffer.length >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0;
      const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
      return isOle2 || isZip;
    }
    case 'application/msword': {
      const isOle2 =
        buffer.length >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0;
      const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
      return isOle2 || isZip;
    }
    case 'text/csv':
    case 'application/csv':
      return isSafeCsvBuffer(buffer);
    default:
      return false;
  }
}

function isSafeCsvBuffer(buffer: Buffer): boolean {
  if (!buffer || buffer.length === 0) return false;
  // Reject binary executables (PE/MZ, ELF) or NUL bytes inside text CSV
  if (buffer.includes(0x00)) return false;
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return false; // MZ
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return false; // ELF
  }
  const sample = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.startsWith('<script') ||
    sample.startsWith('<svg')
  ) {
    return false;
  }
  return true;
}

/**
 * Verifies a resource row belongs to the authorized projectId to eliminate cross-tenant IDOR.
 */
export async function assertResourceInProject(
  table: 'folders' | 'cameras' | 'tags' | 'sightings' | 'documents',
  resourceId: string,
  projectId: string,
  label: string = 'Resource'
): Promise<void> {
  assertValidUuid(resourceId, label);
  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('id', resourceId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (error || !data) {
    throw new APIError(`${label} not found in this project`, 'NOT_FOUND', 404);
  }
}

const ROLE_RANK: Record<string, number> = {
  viewer: 0,
  researcher: 1,
  project_lead: 2,
  admin: 3,
};

/**
 * Enforces privilege hierarchy: only an admin may assign, elevate to, or remove the admin role,
 * and an actor cannot assign a role higher than their own rank.
 */
export function canManageTargetRole(actorRole: string | undefined, targetRole: string): boolean {
  const actorRank = ROLE_RANK[actorRole || ''] ?? -1;
  const targetRank = ROLE_RANK[targetRole] ?? 99;
  if (actorRank < 0 || targetRank === 99) return false;
  if (targetRole === 'admin' && actorRole !== 'admin') return false;
  return actorRank >= targetRank;
}

/**
 * Timing-safe string comparison helper for shared internal secrets.
 */
export function safeCompareSecrets(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
