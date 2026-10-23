/**
 * ml-client.service.ts
 *
 * HTTP client that calls the internal FastAPI ML service.
 * This is the ONLY place in the Node API that communicates with the
 * ML service — per Architecture.md §2 service boundary rule.
 *
 * Never call these functions directly from route handlers.
 * They must be called exclusively from the BullMQ worker (jobs/).
 */

import FormData from 'form-data';
import dotenv from 'dotenv';

dotenv.config();

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';
const TIMEOUT_MS = 300_000; // 300 s (5 min) — to handle heavy concurrent CPU inference batches

export interface DetectionBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  confidence: number;
  category?: 'animal' | 'person' | 'vehicle';
}

export interface HumanActivityInfo {
  detected: boolean;
  type?: 'person' | 'vehicle' | 'both' | null;
  person_count: number;
  vehicle_count: number;
  max_confidence: number;
  boxes?: DetectionBox[];
}

export interface DetectionResult {
  animal_detected: boolean;
  max_confidence: number;
  boxes: DetectionBox[];
  human_activity?: HumanActivityInfo;
}

export interface ClassificationResult {
  species: string;
  confidence: number;
  top5: Array<{ label: string; confidence: number }>;
}

/**
 * Send an image buffer to FastAPI /detect (MegaDetector).
 *
 * @throws On network error or non-2xx response.
 */
export async function detectAnimal(
  imageBuffer: Buffer,
  mimeType: string,
  filename: string = 'image.jpg'
): Promise<DetectionResult> {
  const form = new FormData();
  form.append('file', imageBuffer, { filename, contentType: mimeType });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${ML_SERVICE_URL}/detect`, {
      method: 'POST',
      headers: form.getHeaders(),
      body: form.getBuffer() as unknown as BodyInit,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ML /detect returned ${response.status}: ${text}`);
    }

    return (await response.json()) as DetectionResult;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Send a (optionally cropped) image buffer to FastAPI /classify.
 *
 * @param box - Normalized bounding box {x1,y1,x2,y2}; if provided the
 *              ML service will crop the image before classifying.
 * @throws On network error or non-2xx response.
 */
export async function classifySpecies(
  imageBuffer: Buffer,
  mimeType: string,
  box?: DetectionBox,
  filename: string = 'image.jpg'
): Promise<ClassificationResult> {
  const form = new FormData();
  form.append('file', imageBuffer, { filename, contentType: mimeType });
  if (box) {
    form.append('box', JSON.stringify({ x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 }));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${ML_SERVICE_URL}/classify`, {
      method: 'POST',
      headers: form.getHeaders(),
      body: form.getBuffer() as unknown as BodyInit,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ML /classify returned ${response.status}: ${text}`);
    }

    return (await response.json()) as ClassificationResult;
  } finally {
    clearTimeout(timer);
  }
}
