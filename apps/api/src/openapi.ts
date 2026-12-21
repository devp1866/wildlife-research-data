import { z, type ZodType } from 'zod';
import {
  autoVerifySchema,
  bulkMoveSchema,
  bulkTagSchema,
  confirmUploadSchema,
  createCameraSchema,
  createCommentSchema,
  createManualSightingSchema,
  createProjectSchema,
  deleteMeSchema,
  logMaintenanceSchema,
  permissionOverrideSchema,
  triageHumanSchema,
  updateCameraSchema,
  updateProjectSchema,
  updateSightingSchema,
  uploadUrlSchema,
  verifyCertificateSchema,
  verifySightingSchema,
} from './schemas/api.schemas';

function toSchemaObject(schema: ZodType): Record<string, unknown> {
  try {
    const raw = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
    delete raw.$schema;
    return raw;
  } catch {
    return { type: 'object' };
  }
}

export function buildOpenApiSpec(): Record<string, unknown> {
  const jsonBody = (schema: ZodType) => ({
    required: true,
    content: { 'application/json': { schema: toSchemaObject(schema) } },
  });

  const stdResponses = {
    '200': { description: 'Success' },
    '400': { description: 'Validation error' },
    '401': { description: 'Unauthorized' },
    '403': { description: 'Forbidden' },
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'Wildlife Research Data Management API',
      version: '1.0.0',
      description:
        'Production-hardened API Gateway for camera trap ingestion, ML orchestration, HMAC location privacy, and signed export verification.',
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      '/health': { get: { summary: 'Liveness probe', security: [], responses: { '200': { description: 'Alive' } } } },
      '/ready': { get: { summary: 'Readiness probe (Redis, Supabase, S3, ML)', security: [], responses: { '200': { description: 'Ready' }, '503': { description: 'Degraded' } } } },
      '/.well-known/cert-public-key': { get: { summary: 'Ed25519 certificate verification public key', security: [], responses: { '200': { description: 'Public key PEM bundle' } } } },
      '/api/projects': {
        get: { summary: 'List member projects', responses: stdResponses },
        post: { summary: 'Create project', requestBody: jsonBody(createProjectSchema), responses: { ...stdResponses, '201': { description: 'Created' } } },
      },
      '/api/projects/{projectId}': {
        put: { summary: 'Update project settings', requestBody: jsonBody(updateProjectSchema), responses: stdResponses },
        delete: { summary: 'Delete project and purge audit logs via RPC', responses: { ...stdResponses, '204': { description: 'Deleted' } } },
      },
      '/api/projects/{projectId}/events': {
        get: { summary: 'Authenticated SSE stream ({type, sightingId, status})', responses: { '200': { description: 'text/event-stream' } } },
      },
      '/api/projects/{projectId}/sightings': {
        get: { summary: 'List sightings (sensitive locations redacted)', responses: stdResponses },
        post: { summary: 'Create manual sighting', requestBody: jsonBody(createManualSightingSchema), responses: { ...stdResponses, '201': { description: 'Created' } } },
      },
      '/api/projects/{projectId}/sightings/upload-url': {
        post: { summary: 'Issue direct-to-S3 presigned POST policy', requestBody: jsonBody(uploadUrlSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/confirm': {
        post: { summary: 'Confirm staged S3 upload and enqueue ingest worker', requestBody: jsonBody(confirmUploadSchema), responses: { ...stdResponses, '202': { description: 'Accepted for ingest' } } },
      },
      '/api/projects/{projectId}/sightings/{sightingId}': {
        patch: { summary: 'Update sighting', requestBody: jsonBody(updateSightingSchema), responses: stdResponses },
        delete: { summary: 'Delete sighting (audit snapshot retained)', responses: { ...stdResponses, '204': { description: 'Deleted' } } },
      },
      '/api/projects/{projectId}/sightings/{sightingId}/verify': {
        post: { summary: 'Verify or correct sighting species', requestBody: jsonBody(verifySightingSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/bulk-move': {
        post: { summary: 'Bulk move sightings', requestBody: jsonBody(bulkMoveSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/bulk-tag': {
        post: { summary: 'Bulk tag sightings', requestBody: jsonBody(bulkTagSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/auto-verify': {
        post: { summary: 'Auto-verify high-confidence sightings', requestBody: jsonBody(autoVerifySchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/triage-human': {
        post: { summary: 'Triage human/vehicle detections', requestBody: jsonBody(triageHumanSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/sightings/{sightingId}/comments': {
        post: { summary: 'Add comment', requestBody: jsonBody(createCommentSchema), responses: { ...stdResponses, '201': { description: 'Created' } } },
      },
      '/api/projects/{projectId}/cameras': {
        get: { summary: 'List cameras (sensitive stations redacted)', responses: stdResponses },
        post: { summary: 'Create camera', requestBody: jsonBody(createCameraSchema), responses: { ...stdResponses, '201': { description: 'Created' } } },
      },
      '/api/projects/{projectId}/cameras/{cameraId}': {
        patch: { summary: 'Update camera', requestBody: jsonBody(updateCameraSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/cameras/{cameraId}/maintenance': {
        post: { summary: 'Log camera maintenance', requestBody: jsonBody(logMaintenanceSchema), responses: { ...stdResponses, '201': { description: 'Created' } } },
      },
      '/api/projects/{projectId}/permissions/{userId}/{permissionKey}': {
        put: { summary: 'Set permission override', requestBody: jsonBody(permissionOverrideSchema), responses: stdResponses },
      },
      '/api/projects/{projectId}/provenance-certificate': {
        get: { summary: 'Generate signed Ed25519 data export certificate', responses: stdResponses },
      },
      '/api/certificates/verify': {
        post: { summary: 'Verify Ed25519 certificate signature and audit chain', requestBody: jsonBody(verifyCertificateSchema), responses: stdResponses },
      },
      '/api/users/me': {
        delete: { summary: 'GDPR / DPDP account erasure', requestBody: jsonBody(deleteMeSchema), responses: stdResponses },
      },
    },
  };
}
