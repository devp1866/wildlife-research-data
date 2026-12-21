/**
 * time.ts
 *
 * Timezone-safe EXIF parsing, ISO 8601 offset formatting, local diel hour
 * resolution, and astronomical sunrise/sunset day/night classification.
 *
 * Never relies on the Node server's process.env.TZ.
 */

import { DateTime, IANAZone } from 'luxon';
import * as SunCalc from 'suncalc';

export interface ParsedLocalDateTime {
  utcIso: string;
  localIso: string;
  offset: string;
  zone: string;
}

export interface DayNightResult {
  isDaylight: boolean;
  method: 'suncalc' | 'fallback_fixed_hours';
  localHour: number;
  timezone: string;
  sunriseUtc?: string;
  sunsetUtc?: string;
}

export function isValidIanaTimezone(tz: unknown): tz is string {
  return typeof tz === 'string' && tz.trim().length > 0 && IANAZone.isValidZone(tz.trim());
}

export function resolveEffectiveTimezone(
  cameraTimezone?: string | null,
  projectTimezone?: string | null
): string {
  if (isValidIanaTimezone(cameraTimezone)) return cameraTimezone.trim();
  if (isValidIanaTimezone(projectTimezone)) return projectTimezone.trim();
  return 'UTC';
}

/**
 * Parses a raw EXIF timestamp string (e.g. "2026:03:15 06:45:12") in the given
 * IANA timezone (or explicit EXIF OffsetTimeOriginal if present), returning UTC ISO
 * plus local ISO with offset. Independent of process.env.TZ.
 */
export function parseExifLocalDateTime(
  rawDate: unknown,
  cameraTimezone: string,
  offsetOverride?: unknown
): ParsedLocalDateTime | null {
  if (typeof rawDate !== 'string' || !rawDate.trim()) return null;

  const zone = isValidIanaTimezone(cameraTimezone) ? cameraTimezone.trim() : 'UTC';
  const trimmed = rawDate.trim();
  const cleanOffset =
    typeof offsetOverride === 'string' && /^[+-]\d{2}:\d{2}$/.test(offsetOverride.trim())
      ? offsetOverride.trim()
      : null;

  // Format 1: EXIF standard "YYYY:MM:DD HH:mm:ss" (optionally with fractional seconds)
  let dt: DateTime<boolean> = DateTime.invalid('unparsed');
  const exifMatch = trimmed.match(/^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/);
  if (exifMatch) {
    const [, y, m, d, hh, mm, ss, frac, embeddedOffset] = exifMatch;
    const ms = frac ? Math.round(Number(`0.${frac}`) * 1000) : 0;
    const effectiveOffset = embeddedOffset || cleanOffset;
    const parseZone = effectiveOffset ? `UTC${effectiveOffset === 'Z' ? '' : effectiveOffset}` : zone;
    dt = DateTime.fromObject(
      {
        year: Number(y),
        month: Number(m),
        day: Number(d),
        hour: Number(hh),
        minute: Number(mm),
        second: Number(ss),
        millisecond: ms,
      },
      { zone: parseZone }
    );
  } else {
    dt = DateTime.fromISO(trimmed, { zone: cleanOffset ? `UTC${cleanOffset}` : zone });
  }

  if (!dt.isValid) return null;

  const utcIso = dt.toUTC().toISO({ suppressMilliseconds: false });
  const localDt = dt.setZone(zone);
  const localIso = localDt.toISO({ suppressMilliseconds: false });
  if (!utcIso || !localIso) return null;

  return {
    utcIso,
    localIso,
    offset: localDt.toFormat('ZZ'),
    zone,
  };
}

/**
 * Formats a UTC ISO timestamp (or Date) into ISO 8601 with the camera/project offset.
 */
export function formatIsoWithOffset(timestamp: string | Date, timezone: string): string {
  const zone = isValidIanaTimezone(timezone) ? timezone.trim() : 'UTC';
  const dt =
    timestamp instanceof Date
      ? DateTime.fromJSDate(timestamp, { zone: 'utc' })
      : DateTime.fromISO(timestamp, { setZone: true });

  if (!dt.isValid) {
    return typeof timestamp === 'string' ? timestamp : timestamp.toISOString();
  }
  return dt.setZone(zone).toISO({ suppressMilliseconds: false }) || dt.toUTC().toISO() || '';
}

/**
 * Returns the hour of day (0-23) in the specified IANA timezone.
 */
export function getLocalHourInZone(timestamp: string | Date, timezone: string): number {
  const zone = isValidIanaTimezone(timezone) ? timezone.trim() : 'UTC';
  const dt =
    timestamp instanceof Date
      ? DateTime.fromJSDate(timestamp, { zone: 'utc' })
      : DateTime.fromISO(timestamp, { setZone: true });
  if (!dt.isValid) return 0;
  return dt.setZone(zone).hour;
}

/**
 * Determines whether a capture occurred during daylight using astronomical sunrise/sunset
 * (`suncalc`) at the camera's coordinates. Falls back to 06:00-18:00 camera-local time
 * (explicitly flagged via `method: 'fallback_fixed_hours'`) if coordinates are unavailable
 * or solar events do not exist (e.g. polar night/day).
 */
export function classifyDayNight(
  utcTimestamp: string | Date,
  timezone: string,
  coords?: { lat: number; lng: number } | null
): DayNightResult {
  const zone = isValidIanaTimezone(timezone) ? timezone.trim() : 'UTC';
  const date = utcTimestamp instanceof Date ? utcTimestamp : new Date(utcTimestamp);
  const localHour = getLocalHourInZone(date, zone);

  if (
    coords &&
    Number.isFinite(coords.lat) &&
    Number.isFinite(coords.lng) &&
    coords.lat >= -90 &&
    coords.lat <= 90 &&
    coords.lng >= -180 &&
    coords.lng <= 180
  ) {
    const times = SunCalc.getTimes(date, coords.lat, coords.lng);
    const sunrise = times.sunrise;
    const sunset = times.sunset;
    if (
      sunrise instanceof Date &&
      sunset instanceof Date &&
      Number.isFinite(sunrise.getTime()) &&
      Number.isFinite(sunset.getTime())
    ) {
      const ts = date.getTime();
      return {
        isDaylight: ts >= sunrise.getTime() && ts < sunset.getTime(),
        method: 'suncalc',
        localHour,
        timezone: zone,
        sunriseUtc: sunrise.toISOString(),
        sunsetUtc: sunset.toISOString(),
      };
    }
  }

  return {
    isDaylight: localHour >= 6 && localHour < 18,
    method: 'fallback_fixed_hours',
    localHour,
    timezone: zone,
  };
}
