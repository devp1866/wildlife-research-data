import { z } from 'zod';
import { isValidIanaTimezone } from '../utils/time';

export const uuidSchema = z.string().uuid('must be a valid UUID');

export const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine(isValidIanaTimezone, { message: 'must be a valid IANA timezone identifier' });

export const coordsSchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
});

// ─── Write Schemas ───────────────────────────────────────────────────────────

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  timezone: ianaTimezoneSchema.optional(),
  org_id: z.string().optional(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(120),
  empty_frame_policy: z.enum(['keep', 'discard']).optional(),
  timezone: ianaTimezoneSchema.optional(),
  sensitive_species_overrides: z
    .object({
      include_species_ids: z.array(z.string()).default([]),
      exclude_species_ids: z.array(z.string()).default([]),
    })
    .optional(),
});

export const createCameraSchema = z.object({
  name: z.string().trim().min(1, 'Camera name is required').max(120),
  location: coordsSchema.nullable().optional(),
  install_date: z.string().nullable().optional(),
  timezone: ianaTimezoneSchema.nullable().optional().or(z.literal('')),
  is_demo: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
});

export const updateCameraSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  location: coordsSchema.nullable().optional(),
  install_date: z.string().nullable().optional(),
  timezone: ianaTimezoneSchema.nullable().optional().or(z.literal('')),
  is_demo: z.union([z.boolean(), z.enum(['true', 'false'])]).optional(),
  battery_type: z.enum(['Lithium', 'Alkaline', 'NiMH']).optional(),
  sd_card_capacity_gb: z.coerce.number().finite().positive().max(4096).optional(),
  maintenance_interval_days: z.coerce.number().int().min(1).max(3650).optional(),
  hardware_notes: z.string().max(2000).nullable().optional(),
});

export const logMaintenanceSchema = z.object({
  action_type: z.enum([
    'battery_change',
    'sd_swap',
    'lens_cleaning',
    'relocation',
    'general_inspection',
  ]),
  battery_type: z.enum(['Lithium', 'Alkaline', 'NiMH']).optional(),
  battery_level_before: z.coerce.number().min(0).max(100).optional(),
  sd_card_status: z.string().max(200).optional(),
  notes: z.string().max(2000).optional(),
});

export const uploadUrlSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  file_size: z.coerce.number().int().min(1).max(50 * 1024 * 1024).optional(),
});

export const confirmUploadSchema = z.object({
  key: z.string().trim().min(1).max(512),
  mime_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  original_filename: z.string().trim().max(255).optional(),
  folder_id: uuidSchema.nullable().optional(),
  camera_id: uuidSchema.nullable().optional(),
  empty_frame_policy: z.enum(['keep', 'discard']).optional(),
  manual_lat: z.coerce.number().finite().min(-90).max(90).nullable().optional(),
  manual_lng: z.coerce.number().finite().min(-180).max(180).nullable().optional(),
});

export const createManualSightingSchema = z.object({
  species_id: uuidSchema.nullable().optional(),
  folder_id: uuidSchema.nullable().optional(),
  camera_id: uuidSchema.nullable().optional(),
  location: coordsSchema.nullable().optional(),
  timestamp: z.string().optional(),
  notes: z.string().max(5000).nullable().optional(),
  tags: z.array(uuidSchema).optional(),
});

export const updateSightingSchema = z.object({
  notes: z.string().max(5000).nullable().optional(),
  folder_id: uuidSchema.nullable().optional().or(z.literal('')),
  location: coordsSchema.nullable().optional(),
  camera_id: uuidSchema.nullable().optional().or(z.literal('')),
  version: z.coerce.number().int().min(1).optional(),
});

export const verifySightingSchema = z.object({
  corrected_species: z.string().trim().min(1).max(200).optional(),
  version: z.coerce.number().int().min(1).optional(),
});

export const bulkMoveSchema = z.object({
  sighting_ids: z.array(uuidSchema).min(1).max(500),
  folder_id: uuidSchema.nullable().optional(),
});

export const bulkTagSchema = z.object({
  sighting_ids: z.array(uuidSchema).min(1).max(500),
  tag_ids: z.array(uuidSchema).min(1).max(100),
  action: z.enum(['add', 'remove']).default('add'),
});

export const autoVerifySchema = z.object({
  min_confidence: z.coerce.number().min(0).max(1).default(0.8),
  folder_id: z.string().optional(),
  dry_run: z.boolean().default(false),
});

export const triageHumanSchema = z.object({
  sighting_ids: z.array(uuidSchema).min(1).max(500),
  triage_status: z.enum(['routine_staff', 'flagged', 'dismissed']),
  notes: z.string().max(2000).optional(),
});

export const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment body is required').max(5000),
});

export const permissionOverrideSchema = z.object({
  effect: z.enum(['grant', 'revoke']),
});

export const verifyCertificateSchema = z.object({
  certificate_id: uuidSchema.optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  signature: z.string().min(1).optional(),
  key_id: z.string().optional(),
  public_key_pem: z.string().optional(),
});

export const deleteMeSchema = z.object({
  confirm: z.literal('DELETE'),
});

// ─── Read Query Schemas ──────────────────────────────────────────────────────

export const getSightingsQuerySchema = z.object({
  folder: z.string().optional(),
  tags: z.string().optional(),
  sort: z.enum(['date_desc', 'date_asc', 'species', 'name_asc', 'name_desc']).optional(),
  status: z.enum(['all', 'ml_failed', 'needs_review', 'verified', 'empty', 'human_activity', 'auto_tagged', 'unprocessed', 'processing']).optional(),
  camera_id: z.string().optional(),
  location_status: z.enum(['has_location', 'no_location']).optional(),
  min_confidence: z.coerce.number().min(0).max(1).optional(),
  max_confidence: z.coerce.number().min(0).max(1).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const getMapSightingsQuerySchema = z.object({
  bbox: z.string().min(1, 'bbox query param is required (lng_min,lat_min,lng_max,lat_max)'),
  folder: z.string().optional(),
  tag: z.string().optional(),
  species: z.string().optional(),
  status: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
});

export const exportSightingsQuerySchema = z.object({
  format: z.enum(['xlsx', 'dwc', 'geojson', 'kml', 'camtrap-dp', 'camtrap']).default('xlsx'),
  delivery: z.enum(['download', 'save']).optional(),
  folder: z.string().optional(),
  tags: z.string().optional(),
  status: z.string().optional(),
  camera_id: z.string().optional(),
  location_status: z.enum(['has_location', 'no_location']).optional(),
  min_confidence: z.coerce.number().min(0).max(1).optional(),
  max_confidence: z.coerce.number().min(0).max(1).optional(),
});
