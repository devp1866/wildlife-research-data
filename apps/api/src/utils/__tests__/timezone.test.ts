import { describe, it, expect, afterEach } from 'vitest';
import {
  classifyDayNight,
  formatIsoWithOffset,
  getLocalHourInZone,
  isValidIanaTimezone,
  parseExifLocalDateTime,
  resolveEffectiveTimezone,
} from '../time';

describe('time utilities (process.env.TZ independent)', () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('validates IANA timezone strings and resolves camera -> project -> UTC precedence', () => {
    expect(isValidIanaTimezone('Asia/Kolkata')).toBe(true);
    expect(isValidIanaTimezone('UTC')).toBe(true);
    expect(isValidIanaTimezone('Not/AZone')).toBe(false);
    expect(resolveEffectiveTimezone('Asia/Kolkata', 'UTC')).toBe('Asia/Kolkata');
    expect(resolveEffectiveTimezone(null, 'Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(resolveEffectiveTimezone(null, null)).toBe('UTC');
  });

  it('parses raw EXIF timestamps identically in Asia/Kolkata and UTC regardless of process.env.TZ', () => {
    const rawExif = '2026:03:15 08:30:00';
    const hostZones = ['UTC', 'America/New_York', 'Asia/Kolkata'];
    const kolkataResults: string[] = [];
    const utcResults: string[] = [];

    for (const tz of hostZones) {
      process.env.TZ = tz;
      const kolkata = parseExifLocalDateTime(rawExif, 'Asia/Kolkata');
      const utc = parseExifLocalDateTime(rawExif, 'UTC');

      expect(kolkata).not.toBeNull();
      expect(utc).not.toBeNull();
      kolkataResults.push(`${kolkata!.utcIso}|${kolkata!.localIso}|${kolkata!.offset}`);
      utcResults.push(`${utc!.utcIso}|${utc!.localIso}|${utc!.offset}`);

      expect(kolkata!.utcIso).toBe('2026-03-15T03:00:00.000Z');
      expect(kolkata!.offset).toBe('+05:30');
      expect(kolkata!.localIso).toBe('2026-03-15T08:30:00.000+05:30');

      expect(utc!.utcIso).toBe('2026-03-15T08:30:00.000Z');
      expect(utc!.offset).toBe('+00:00');
    }

    expect(new Set(kolkataResults).size).toBe(1);
    expect(new Set(utcResults).size).toBe(1);
  });

  it('formats Camtrap DP ISO 8601 timestamps with offsets and resolves local diel hours', () => {
    const utcIso = '2026-03-15T03:00:00.000Z';
    expect(formatIsoWithOffset(utcIso, 'Asia/Kolkata')).toBe('2026-03-15T08:30:00.000+05:30');
    expect(formatIsoWithOffset(utcIso, 'UTC')).toBe('2026-03-15T03:00:00.000Z');
    expect(getLocalHourInZone(utcIso, 'Asia/Kolkata')).toBe(8);
    expect(getLocalHourInZone(utcIso, 'UTC')).toBe(3);
  });

  it('classifies day/night with suncalc using camera coords and flags fallback hours when coords are missing', () => {
    // 03:00 UTC on March 15 is 08:30 IST in Kanha, India (well after sunrise)
    const kanhaCoords = { lat: 22.3364, lng: 77.2651 };
    const day = classifyDayNight('2026-03-15T03:00:00.000Z', 'Asia/Kolkata', kanhaCoords);
    expect(day.method).toBe('suncalc');
    expect(day.isDaylight).toBe(true);
    expect(day.localHour).toBe(8);
    expect(day.sunriseUtc).toBeDefined();
    expect(day.sunsetUtc).toBeDefined();

    // 18:00 UTC on March 15 is 23:30 IST in Kanha, India (night)
    const night = classifyDayNight('2026-03-15T18:00:00.000Z', 'Asia/Kolkata', kanhaCoords);
    expect(night.method).toBe('suncalc');
    expect(night.isDaylight).toBe(false);
    expect(night.localHour).toBe(23);

    // Without coords: falls back to 06:00-18:00 camera-local time, explicitly flagged
    const fallbackDay = classifyDayNight('2026-03-15T03:00:00.000Z', 'Asia/Kolkata', null);
    expect(fallbackDay.method).toBe('fallback_fixed_hours');
    expect(fallbackDay.isDaylight).toBe(true);

    const fallbackNight = classifyDayNight('2026-03-15T03:00:00.000Z', 'UTC', null);
    expect(fallbackNight.method).toBe('fallback_fixed_hours');
    expect(fallbackNight.isDaylight).toBe(false);
  });

  it('handles explicit EXIF offsets, invalid timestamps, and non-EXIF buffers safely', async () => {
    const withOffset = parseExifLocalDateTime('2026:03:15 08:30:00', 'UTC', '+05:30');
    expect(withOffset?.utcIso).toBe('2026-03-15T03:00:00.000Z');
    expect(parseExifLocalDateTime('', 'UTC')).toBeNull();
    expect(parseExifLocalDateTime('not-a-date', 'UTC')).toBeNull();

    const { parseMediaExif } = await import('../exif');
    const empty = await parseMediaExif(Buffer.from('not-an-image'), 'Asia/Kolkata');
    expect(empty.captureTimestamp).toBeNull();
    expect(empty.captureTimezone).toBe('Asia/Kolkata');
  });
});
