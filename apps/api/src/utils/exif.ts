import exifr from 'exifr';

export interface ParsedExifData {
  captureTimestamp: string | null;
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

/**
 * Extracts camera trap EXIF metadata (DateTimeOriginal, hardware model, ambient sensors, GPS).
 * Safely handles any file without throwing exceptions.
 */
export async function parseMediaExif(buffer: Buffer): Promise<ParsedExifData> {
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
    });

    if (!output) {
      return { captureTimestamp: null };
    }

    // 1. Capture Timestamp resolution
    let captureTimestamp: string | null = null;
    const rawDate = output.DateTimeOriginal || output.CreateDate || output.ModifyDate || output.DateTime;
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      captureTimestamp = rawDate.toISOString();
    } else if (typeof rawDate === 'string') {
      // EXIF date strings often come as "YYYY:MM:DD HH:MM:SS"
      const normalizedStr = rawDate.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
      const parsed = new Date(normalizedStr);
      if (!isNaN(parsed.getTime())) {
        captureTimestamp = parsed.toISOString();
      }
    }

    // 2. Temperature parsing (common camera trap formats in UserComment / MakerNote)
    let temperatureC: number | undefined;
    const commentStr = typeof output.userComment === 'string'
      ? output.userComment
      : (typeof output.UserComment === 'string' ? output.UserComment : '');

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
    const moonMatch = commentStr.match(/(new\s*moon|waxing|waning|full\s*moon|crescent|gibbous|first\s*quarter|last\s*quarter)/i);
    if (moonMatch) {
      moonPhase = moonMatch[1].trim();
    }

    // 4. GPS extraction
    let latitude: number | undefined;
    let longitude: number | undefined;
    if (typeof output.latitude === 'number' && typeof output.longitude === 'number') {
      if (output.latitude >= -90 && output.latitude <= 90 && output.longitude >= -180 && output.longitude <= 180) {
        latitude = output.latitude;
        longitude = output.longitude;
      }
    }

    return {
      captureTimestamp,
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
    return { captureTimestamp: null };
  }
}
