import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  assertObfuscationConfig,
  coarsenBoundingBox,
  expandBoundingBoxForRedaction,
  fuzzCoordinates,
  haversineDistanceMeters,
  isSpeciesSensitive,
  redactCameraLocationForContext,
  redactPointForContext,
  type ProjectPrivacyContext,
} from '../location-privacy.service';

const SECRET_A = 'a'.repeat(64);
const SECRET_B = 'b'.repeat(64);
const ORIG_LAT = 22.3364;
const ORIG_LNG = 77.2651;
const SIGHTING_ID = '11111111-2222-4333-8444-555555555555';

describe('location-privacy.service', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.OBFUSCATION_MIN_RADIUS_M;
    delete process.env.OBFUSCATION_MAX_RADIUS_M;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('(a) produces identical output for the same input and secret', () => {
    const first = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_A });
    const second = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_A });
    expect(second).toEqual(first);
  });

  it('(b) produces different outputs for different secrets', () => {
    const outA = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_A });
    const outB = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_B });
    expect(outA).not.toEqual(outB);
  });

  it('(c) cannot be reversed or derived from sighting ID alone (distinct from legacy unkeyed hash)', () => {
    // Legacy reversible offset formula derived solely from sighting ID
    let hash = 0;
    for (let i = 0; i < SIGHTING_ID.length; i++) {
      hash = (hash << 5) - hash + SIGHTING_ID.charCodeAt(i);
      hash |= 0;
    }
    const legacyLatOffset = (((Math.abs(hash) % 1000) / 1000) - 0.5) * 0.06;
    const legacyLngOffset = ((((Math.abs(hash * 31)) % 1000) / 1000) - 0.5) * 0.06;

    const outA = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_A });
    expect(outA[0]).not.toBeCloseTo(ORIG_LAT + legacyLatOffset, 3);
    expect(outA[1]).not.toBeCloseTo(ORIG_LNG + legacyLngOffset, 3);

    // Subtracting offset computed for a different secret never recovers original point
    const outB = fuzzCoordinates(ORIG_LAT, ORIG_LNG, SIGHTING_ID, { secret: SECRET_B });
    const deltaLatB = outB[0] - ORIG_LAT;
    const deltaLngB = outB[1] - ORIG_LNG;
    const guessLat = outA[0] - deltaLatB;
    const guessLng = outA[1] - deltaLngB;
    expect(haversineDistanceMeters(guessLat, guessLng, ORIG_LAT, ORIG_LNG)).toBeGreaterThan(100);
  });

  it('(d) places every fuzzed point within the configured 2-5 km ring', () => {
    for (let i = 0; i < 200; i++) {
      const id = `sighting-${i}`;
      const [fLat, fLng] = fuzzCoordinates(ORIG_LAT, ORIG_LNG, id, {
        secret: SECRET_A,
        minRadiusM: 2000,
        maxRadiusM: 5000,
      });
      const dist = haversineDistanceMeters(ORIG_LAT, ORIG_LNG, fLat, fLng);
      expect(dist).toBeGreaterThanOrEqual(2000);
      expect(dist).toBeLessThanOrEqual(5000);
    }
  });

  it('respects custom configured ring bounds via environment variables', () => {
    process.env.OBFUSCATION_MIN_RADIUS_M = '3000';
    process.env.OBFUSCATION_MAX_RADIUS_M = '4500';
    for (let i = 0; i < 50; i++) {
      const [fLat, fLng] = fuzzCoordinates(ORIG_LAT, ORIG_LNG, `env-${i}`, { secret: SECRET_A });
      const dist = haversineDistanceMeters(ORIG_LAT, ORIG_LNG, fLat, fLng);
      expect(dist).toBeGreaterThanOrEqual(3000);
      expect(dist).toBeLessThanOrEqual(4500);
    }
  });

  it('refuses to start in production when OBFUSCATION_SECRET is missing or shorter than 32 bytes', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.OBFUSCATION_SECRET;
    expect(() => assertObfuscationConfig()).toThrow(/OBFUSCATION_SECRET/);

    process.env.OBFUSCATION_SECRET = 'too-short';
    expect(() => assertObfuscationConfig()).toThrow(/OBFUSCATION_SECRET/);

    process.env.OBFUSCATION_SECRET = SECRET_A;
    expect(() => assertObfuscationConfig()).not.toThrow();
  });

  it('evaluates data-driven sensitivity and per-project overrides', () => {
    expect(isSpeciesSensitive({ id: 's1', conservation_status: 'CR' })).toBe(true);
    expect(isSpeciesSensitive({ id: 's2', conservation_status: 'EN' })).toBe(true);
    expect(isSpeciesSensitive({ id: 's3', conservation_status: 'VU' })).toBe(true);
    expect(isSpeciesSensitive({ id: 's4', conservation_status: 'LC' })).toBe(false);
    expect(isSpeciesSensitive({ id: 's5', conservation_status: 'LC', is_sensitive: true })).toBe(true);
    expect(isSpeciesSensitive({ id: 's6', conservation_status: 'CR', is_sensitive: false })).toBe(false);

    const overrides = { include_species_ids: ['s4'], exclude_species_ids: ['s1'] };
    expect(isSpeciesSensitive({ id: 's4', conservation_status: 'LC', is_sensitive: false }, overrides)).toBe(true);
    expect(isSpeciesSensitive({ id: 's1', conservation_status: 'CR', is_sensitive: true }, overrides)).toBe(false);
  });

  it('redacts sensitive sightings and cameras only when caller lacks view_precise_location', () => {
    process.env.OBFUSCATION_SECRET = SECRET_A;
    const restrictedCtx: ProjectPrivacyContext = {
      projectId: 'p1',
      canViewPreciseLocation: false,
      overrides: { include_species_ids: [], exclude_species_ids: [] },
      minRadiusM: 2000,
      maxRadiusM: 5000,
    };
    const privilegedCtx: ProjectPrivacyContext = { ...restrictedCtx, canViewPreciseLocation: true };
    const rawPoint = { type: 'Point', coordinates: [ORIG_LNG, ORIG_LAT] };
    const tiger = { id: 'sp-tiger', conservation_status: 'EN', is_sensitive: true };
    const deer = { id: 'sp-deer', conservation_status: 'LC', is_sensitive: false };

    const redacted = redactPointForContext(rawPoint, SIGHTING_ID, tiger, restrictedCtx);
    expect(redacted.isObfuscated).toBe(true);
    expect(redacted.uncertaintyMeters).toBe(5000);
    expect(haversineDistanceMeters(ORIG_LAT, ORIG_LNG, redacted.lat!, redacted.lng!)).toBeGreaterThanOrEqual(2000);

    const allowed = redactPointForContext(rawPoint, SIGHTING_ID, tiger, privilegedCtx);
    expect(allowed.isObfuscated).toBe(false);
    expect(allowed.lat).toBe(ORIG_LAT);
    expect(allowed.lng).toBe(ORIG_LNG);

    const nonSensitive = redactPointForContext(rawPoint, SIGHTING_ID, deer, restrictedCtx);
    expect(nonSensitive.isObfuscated).toBe(false);
    expect(nonSensitive.lat).toBe(ORIG_LAT);

    const camRedacted = redactCameraLocationForContext(rawPoint, 'cam-1', new Set(['cam-1']), restrictedCtx);
    expect(camRedacted.isObfuscated).toBe(true);
    expect(haversineDistanceMeters(ORIG_LAT, ORIG_LNG, camRedacted.lat!, camRedacted.lng!)).toBeGreaterThanOrEqual(2000);
  });

  it('expands bbox for restricted queries and coarsens certificate bounding boxes', () => {
    const bbox = { lngMin: 77.26, latMin: 22.33, lngMax: 77.27, latMax: 22.34 };
    const expanded = expandBoundingBoxForRedaction(bbox, 5000);
    expect(expanded.latMin).toBeLessThan(bbox.latMin - 0.04);
    expect(expanded.latMax).toBeGreaterThan(bbox.latMax + 0.04);
    expect(expanded.lngMin).toBeLessThan(bbox.lngMin - 0.04);
    expect(expanded.lngMax).toBeGreaterThan(bbox.lngMax + 0.04);

    const coarse = coarsenBoundingBox({ min_lat: 22.3364, max_lat: 22.3364, min_lng: 77.2651, max_lng: 77.2651 });
    expect(coarse.min_lat).toBeLessThanOrEqual(22.25);
    expect(coarse.max_lat).toBeGreaterThanOrEqual(22.4);
    expect(coarse.min_lng).toBeLessThanOrEqual(77.2);
    expect(coarse.max_lng).toBeGreaterThanOrEqual(77.35);
  });
});
