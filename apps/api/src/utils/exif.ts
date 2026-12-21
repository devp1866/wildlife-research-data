import exifr from 'exifr';
import { parseExifLocalDateTime } from './time';

export interface ParsedExifData {
  captureTimestamp: string | null;
  captureLocalTimestamp?: string | null;
  captureOffset?: string | null;
  captureTimezone?: string;
  rawCaptureDateTime?: string | null;
  make?: string;
  model?: string;
  lensModel?: string;
  iso?: number;
  fNumber?: number;
  exposureTime?: number;
  flash?: string | number | boolean;
  latitude?: number;
  longitude?: number;
  temperatureC?: number;
  moonPhase?: string;
}

function dmsArrayToDecimal(dms: unknown, ref: unknown): number | undefined {
  if (!Array.isArray(dms) || dms.length !== 3) return undefined;
  const [deg, min, sec] = dms.map(Number);
  if (![deg, min, sec].every((v) => Number.isFinite(v))) return undefined;
  let decimal = deg + min / 60 + sec / 3600;
  const refStr = typeof ref === 'string' ? ref.trim().toUpperCase() : '';
  if (refStr === 'S' || refStr === 'W') decimal = -decimal;
  return Number.isFinite(decimal) ? decimal : undefined;
}

function decodeUserComment(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw instanceof Uint8Array || Buffer.isBuffer(raw)) {
    const buf = Buffer.from(raw);
    // EXIF UserComment often starts with 8-byte encoding prefix (e.g. "ASCII\0\0\0")
    const body = buf.length > 8 ? buf.subarray(8) : buf;
    return body.toString('utf8').replace(/\0/g, '').trim();
  }
  return '';
}

/**
 * Extracts camera trap EXIF metadata (DateTimeOriginal, hardware model, ambient sensors, GPS)
 * using `reviveValues: false` so capture timestamps are parsed explicitly in the camera's
 * IANA timezone via Luxon — never in the Node server timezone.
 */
export async function parseMediaExif(
  buffer: Buffer,
  cameraTimezone: string = 'UTC'
): Promise<ParsedExifData> {
  try {
    const output = await exifr.parse(buffer, {
      tiff: true,
      xmp: true,
      icc: false,
      jfif: true,
      ihdr: true,
      iptc: true,
      gps: true,
      makerNote: true,
      userComment: true,
      reviveValues: false,
    });

    if (!output) {
      return { captureTimestamp: null, captureTimezone: cameraTimezone };
    }

    // 1. Capture Timestamp resolution in camera's IANA timezone
    const rawDate =
      output.DateTimeOriginal || output.CreateDate || output.ModifyDate || output.DateTime;
    const rawOffset =
      output.OffsetTimeOriginal || output.OffsetTimeDigitized || output.OffsetTime;
    const parsedTime = parseExifLocalDateTime(
      typeof rawDate === 'string' ? rawDate : rawDate instanceof Date ? rawDate.toISOString() : null,
      cameraTimezone,
      rawOffset
    );

    // 2. Temperature parsing (common camera trap formats in UserComment / MakerNote)
    let temperatureC: number | undefined;
    const commentStr = decodeUserComment(output.userComment ?? output.UserComment);

    const tempCMatch = commentStr.match(/(-?\d+)\s*(?:C|°C|deg\s*C)/i);
    const tempFMatch = commentStr.match(/(-?\d+)\s*(?:F|°F|deg\s*F)/i);
    if (tempCMatch) {
      temperatureC = parseInt(tempCMatch[1], 10);
    } else if (tempFMatch) {
      const tempF = parseInt(tempFMatch[1], 10);
      temperatureC = Math.round(((tempF - 32) * 5) / 9);
    }

    // 3. Moon Phase parsing if present
    let moonPhase: string | undefined;
    const moonMatch = commentStr.match(
      /(new\s*moon|waxing|waning|full\s*moon|crescent|gibbous|first\s*quarter|last\s*quarter)/i
    );
    if (moonMatch) {
      moonPhase = moonMatch[1].trim();
    }

    // 4. GPS extraction (handles both revived decimal and raw DMS arrays from reviveValues: false)
    let latitude: number | undefined;
    let longitude: number | undefined;
    if (typeof output.latitude === 'number' && typeof output.longitude === 'number') {
      latitude = output.latitude;
      longitude = output.longitude;
    } else {
      latitude = dmsArrayToDecimal(output.GPSLatitude, output.GPSLatitudeRef);
      longitude = dmsArrayToDecimal(output.GPSLongitude, output.GPSLongitudeRef);
    }

    if (
      latitude !== undefined &&
      longitude !== undefined &&
      !(latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180)
    ) {
      latitude = undefined;
      longitude = undefined;
    }

    return {
      captureTimestamp: parsedTime?.utcIso ?? null,
      captureLocalTimestamp: parsedTime?.localIso ?? null,
      captureOffset: parsedTime?.offset ?? null,
      captureTimezone: parsedTime?.zone ?? cameraTimezone,
      rawCaptureDateTime: typeof rawDate === 'string' ? rawDate : null,
      make: output.Make ? String(output.Make).trim() : undefined,
      model: output.Model ? String(output.Model).trim() : undefined,
      lensModel: output.LensModel ? String(output.LensModel).trim() : undefined,
      iso: typeof output.ISO === 'number' ? output.ISO : undefined,
      fNumber: typeof output.FNumber === 'number' ? output.FNumber : undefined,
      exposureTime: typeof output.ExposureTime === 'number' ? output.ExposureTime : undefined,
      flash: output.Flash !== undefined ? String(output.Flash) : undefined,
      latitude,
      longitude,
      temperatureC,
      moonPhase,
    };
  } catch {
    return { captureTimestamp: null, captureTimezone: cameraTimezone };
  }
}
