import { logger } from '../utils/logger';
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

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
const ML_SERVICE_API_KEY = (() => {
  const primary = process.env.ML_SERVICE_API_KEY?.trim() || '';
  if (primary) return primary;
  const legacy = process.env.API_KEY?.trim() || '';
  if (legacy) {
    logger.warn('[ML Client] DEPRECATION: API_KEY is deprecated; use ML_SERVICE_API_KEY instead.');
  }
  return legacy;
})();
const TIMEOUT_MS = 300_000; // 300 s (5 min) — to handle heavy concurrent CPU inference batches

function mlRequestHeaders(form: FormData): Record<string, string> {
  const headers: Record<string, string> = { ...form.getHeaders() };
  if (ML_SERVICE_API_KEY) {
    headers['X-Internal-API-Key'] = ML_SERVICE_API_KEY;
  }
  return headers;
}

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

export interface ModelProvenanceInfo {
  detector: {
    name: string;
    version: string;
    weights_sha256?: string | null;
  };
  classifier: {
    name: string;
    version: string;
  };
}

export interface DetectionResult {
  animal_detected: boolean;
  max_confidence: number;
  boxes: DetectionBox[];
  human_activity?: HumanActivityInfo;
  model_info?: ModelProvenanceInfo | null;
}

export interface ClassificationResult {
  species: string;
  confidence: number;
  top5: Array<{ label: string; confidence: number }>;
  model_info?: ModelProvenanceInfo | null;
}

export interface AnalyzeResult {
  animal_detected: boolean;
  max_confidence: number;
  boxes: DetectionBox[];
  human_activity?: HumanActivityInfo;
  classification?: ClassificationResult | null;
  inference_time_ms: number;
  model_info?: ModelProvenanceInfo | null;
}

class CircuitBreaker {
  private failureCount = 0;
  private lastFailureTime = 0;
  private state: 'CLOSED' | 'OPEN' | 'HALF_OPEN' = 'CLOSED';
  private readonly failureThreshold = 3;
  private readonly recoveryTimeoutMs = 15_000;

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const now = Date.now();
    if (this.state === 'OPEN') {
      if (now - this.lastFailureTime > this.recoveryTimeoutMs) {
        this.state = 'HALF_OPEN';
      } else {
        throw new Error('CircuitBreaker is OPEN — ML Service temporarily unavailable to protect queue from cascading failures');
      }
    }

    try {
      const result = await fn();
      if (this.state === 'HALF_OPEN') {
        this.state = 'CLOSED';
        this.failureCount = 0;
      }
      return result;
    } catch (err: any) {
      this.failureCount++;
      this.lastFailureTime = Date.now();
      if (this.failureCount >= this.failureThreshold) {
        this.state = 'OPEN';
        logger.warn(`[ML CircuitBreaker] OPEN: ${this.failureCount} consecutive failures. Tripped for 15s.`);
      }
      throw err;
    }
  }
}

const mlBreaker = new CircuitBreaker();

/**
 * Execute an async operation with exponential backoff and jitter.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number = 2,
  baseDelayMs: number = 500
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await mlBreaker.execute(fn);
    } catch (err: any) {
      attempt++;
      if (attempt > retries || (err.message && err.message.includes('CircuitBreaker is OPEN'))) {
        throw err;
      }
      const jitter = Math.random() * 200;
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      logger.warn(`[ML Retry] Attempt ${attempt} failed: ${err.message}. Retrying in ${Math.round(delay)}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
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
  return withRetry(async () => {
    const form = new FormData();
    form.append('file', imageBuffer, { filename, contentType: mimeType });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(`${ML_SERVICE_URL}/detect`, {
        method: 'POST',
        headers: mlRequestHeaders(form),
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
  });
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
  return withRetry(async () => {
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
        headers: mlRequestHeaders(form),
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
  });
}

/**
 * Send an image buffer to FastAPI /analyze (unified MegaDetector + SpeciesNet single-hop pipeline).
 * Eliminates duplicate image upload over HTTP and executes crop classification in-memory.
 */
export async function analyzeImage(
  imageBuffer: Buffer,
  mimeType: string,
  filename: string = 'image.jpg'
): Promise<AnalyzeResult> {
  return withRetry(async () => {
    const form = new FormData();
    form.append('file', imageBuffer, { filename, contentType: mimeType });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const response = await fetch(`${ML_SERVICE_URL}/analyze`, {
        method: 'POST',
        headers: mlRequestHeaders(form),
        body: form.getBuffer() as unknown as BodyInit,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`ML /analyze returned ${response.status}: ${text}`);
      }

      return (await response.json()) as AnalyzeResult;
    } finally {
      clearTimeout(timer);
    }
  });
}
