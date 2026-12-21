import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { validate } from '../validate.middleware';
import { createCameraSchema, getSightingsQuerySchema } from '../../schemas/api.schemas';
import { buildOpenApiSpec } from '../../openapi';

describe('validate middleware and OpenAPI 3.1 spec generation', () => {
  it('returns standard 400 VALIDATION_ERROR shape on invalid body and query', async () => {
    const app = express();
    app.use(express.json());
    app.post('/cameras', validate({ body: createCameraSchema }), (_req, res) => {
      res.status(201).json({ ok: true });
    });
    app.get('/sightings', validate({ query: getSightingsQuerySchema }), (_req, res) => {
      res.json({ ok: true });
    });

    const badBody = await request(app).post('/cameras').send({ name: '', timezone: 'Mars/Olympus' });
    expect(badBody.status).toBe(400);
    expect(badBody.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(badBody.body.error.details)).toBe(true);
    expect(badBody.body.error.details.length).toBeGreaterThanOrEqual(2);

    const badQuery = await request(app).get('/sightings?limit=9999');
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error.code).toBe('VALIDATION_ERROR');

    const ok = await request(app).post('/cameras').send({ name: 'CAM-1', timezone: 'Asia/Kolkata' });
    expect(ok.status).toBe(201);
  });

  it('generates a valid OpenAPI 3.1 document from Zod schemas', () => {
    const spec = buildOpenApiSpec() as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.paths['/api/projects/{projectId}/sightings/upload-url']).toBeDefined();
    expect(spec.paths['/api/projects/{projectId}/events']).toBeDefined();
    expect(spec.paths['/api/certificates/verify']).toBeDefined();
    expect(spec.paths['/ready']).toBeDefined();
  });
});
