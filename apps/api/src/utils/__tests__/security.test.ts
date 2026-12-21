import { describe, it, expect } from 'vitest';
import {
  assertValidUuid,
  buildContentDisposition,
  canManageTargetRole,
  escapeCsvCell,
  escapeHtml,
  isValidUuid,
  normalizeAndValidateEmail,
  safeCompareSecrets,
  sanitizeFilename,
  sanitizePostgrestValue,
  sanitizeSpreadsheetCell,
  validateLatLng,
  validateMagicBytes,
} from '../security';

describe('utils/security.ts', () => {
  it('validates UUIDs and throws APIError on malformed IDs', () => {
    const valid = '10000000-0000-4000-8000-000000000001';
    expect(isValidUuid(valid)).toBe(true);
    expect(assertValidUuid(valid, 'projectId')).toBe(valid);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(() => assertValidUuid("'; DROP TABLE--", 'sightingId')).toThrow(/Invalid sightingId/);
  });

  it('normalizes and validates emails', () => {
    expect(normalizeAndValidateEmail('  Researcher@Example.Org  ')).toBe('researcher@example.org');
    expect(normalizeAndValidateEmail('bad-email')).toBeNull();
    expect(normalizeAndValidateEmail('')).toBeNull();
  });

  it('validates geographic lat/lng bounds', () => {
    expect(validateLatLng(22.33, 77.26)).toEqual({ lat: 22.33, lng: 77.26 });
    expect('error' in validateLatLng(91, 0)).toBe(true);
    expect('error' in validateLatLng(0, -181)).toBe(true);
    expect('error' in validateLatLng(NaN, 0)).toBe(true);
  });

  it('sanitizes filenames and builds RFC 6266 Content-Disposition headers', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('a\r\nb"<>|*.jpg')).toBe('a__b_____.jpg');
    expect(buildContentDisposition('attachment', 'report "2026".pdf')).toContain('attachment;');
  });

  it('escapes HTML and neutralizes CSV/Excel formula injection while preserving negative numbers', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-12.3456')).toBe('-12.3456');
    expect(sanitizeSpreadsheetCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('-77.2651')).toBe('-77.2651');
    expect(sanitizePostgrestValue('a,b(c)*d\\e')).toBe('a b c  d e');
  });

  it('validates magic bytes for media and documents and rejects spoofing', () => {
    expect(validateMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg', 'media')).toBe(true);
    expect(validateMagicBytes(Buffer.from('<html>evil</html>'), 'image/jpeg', 'media')).toBe(false);
    expect(validateMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png', 'media')).toBe(true);
    expect(validateMagicBytes(Buffer.from('RIFF\x00\x00\x00\x00WEBP'), 'image/webp', 'media')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]), 'video/mp4', 'media')).toBe(true);
    expect(validateMagicBytes(Buffer.from([1, 2, 3, 4]), 'image/gif', 'media')).toBe(false);
    expect(validateMagicBytes(Buffer.from([1, 2]), 'image/jpeg', 'media')).toBe(false);
    expect(validateMagicBytes(Buffer.from('%PDF-1.7\n...'), 'application/pdf', 'document')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'document')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0x50, 0x4b, 0x05, 0x06, 0, 0]), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'document')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'application/vnd.ms-excel', 'document', 'old.xls')).toBe(true);
    expect(validateMagicBytes(Buffer.from('a,b\n1,2'), 'application/vnd.ms-excel', 'document', 'data.csv')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'application/msword', 'document', 'old.doc')).toBe(true);
    expect(validateMagicBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]), 'application/msword', 'document', 'new.doc')).toBe(true);
    expect(validateMagicBytes(Buffer.from('<script>x</script>'), 'text/csv', 'document')).toBe(false);
    expect(validateMagicBytes(Buffer.from('<!doctype html><html>'), 'text/csv', 'document')).toBe(false);
    expect(validateMagicBytes(Buffer.from([0x4d, 0x5a, 0x90, 0x00]), 'text/csv', 'document')).toBe(false);
    expect(validateMagicBytes(Buffer.from([0x7f, 0x45, 0x4c, 0x46]), 'text/csv', 'document')).toBe(false);
    expect(validateMagicBytes(Buffer.from('a\x00b'), 'text/csv', 'document')).toBe(false);
    expect(validateMagicBytes(Buffer.from('a,b'), 'text/csv', 'document')).toBe(true);
    expect(validateMagicBytes(Buffer.from('col1,col2\n1,2\n'), 'text/csv', 'document')).toBe(true);
    expect(validateMagicBytes(Buffer.from('abcd'), 'application/x-unknown', 'document')).toBe(false);
  });

  it('enforces role hierarchy and timing-safe secret equality', () => {
    expect(canManageTargetRole('admin', 'admin')).toBe(true);
    expect(canManageTargetRole('project_lead', 'admin')).toBe(false);
    expect(canManageTargetRole('project_lead', 'researcher')).toBe(true);
    expect(canManageTargetRole('viewer', 'researcher')).toBe(false);
    expect(safeCompareSecrets('secret-123', 'secret-123')).toBe(true);
    expect(safeCompareSecrets('secret-123', 'secret-124')).toBe(false);
    expect(safeCompareSecrets('short', 'much-longer')).toBe(false);
  });
});
