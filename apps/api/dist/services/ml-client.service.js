"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.detectAnimal = detectAnimal;
exports.classifySpecies = classifySpecies;
const form_data_1 = __importDefault(require("form-data"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const ML_SERVICE_URL = process.env.ML_SERVICE_URL || 'http://localhost:8000';
const TIMEOUT_MS = 300_000; // 300 s (5 min) — to handle heavy concurrent CPU inference batches
/**
 * Send an image buffer to FastAPI /detect (MegaDetector).
 *
 * @throws On network error or non-2xx response.
 */
async function detectAnimal(imageBuffer, mimeType, filename = 'image.jpg') {
    const form = new form_data_1.default();
    form.append('file', imageBuffer, { filename, contentType: mimeType });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(`${ML_SERVICE_URL}/detect`, {
            method: 'POST',
            headers: form.getHeaders(),
            body: form.getBuffer(),
            signal: controller.signal,
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`ML /detect returned ${response.status}: ${text}`);
        }
        return (await response.json());
    }
    finally {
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
async function classifySpecies(imageBuffer, mimeType, box, filename = 'image.jpg') {
    const form = new form_data_1.default();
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
            body: form.getBuffer(),
            signal: controller.signal,
        });
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`ML /classify returned ${response.status}: ${text}`);
        }
        return (await response.json());
    }
    finally {
        clearTimeout(timer);
    }
}
