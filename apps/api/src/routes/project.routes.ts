import { Router, Request, Response, NextFunction } from 'express';
import { requireMembership, requirePermission } from '../middleware/rbac.middleware';
import * as foldersController from '../controllers/folders.controller';
import * as tagsController from '../controllers/tags.controller';
import * as sightingsController from '../controllers/sightings.controller';
import * as camerasController from '../controllers/cameras.controller';
import * as documentsController from '../controllers/documents.controller';
import * as mapController from '../controllers/map.controller';
import * as commentsController from '../controllers/comments.controller';
import multer from 'multer';
import permissionsRoutes from './permissions.routes';

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 } // 50MB max, single file per request
});

const router = Router({ mergeParams: true });

// Ensure all these routes require at least 'viewer' role on the project
router.use(requireMembership());

// Register permissions routes under /projects/:projectId/permissions
router.use('/permissions', permissionsRoutes);

import * as projectsController from '../controllers/projects.controller';
import * as analyticsController from '../controllers/analytics.controller';
import * as invitesController from '../controllers/invites.controller';
import * as membersController from '../controllers/members.controller';
import * as sequenceController from '../controllers/sequence.controller';
import * as taxonomyController from '../controllers/taxonomy.controller';
import { handleProjectEventsSse } from '../services/events.service';

router.get('/events', requireMembership(), handleProjectEventsSse);

import { validate } from '../middleware/validate.middleware';
import {
  autoVerifySchema,
  bulkMoveSchema,
  bulkTagSchema,
  confirmUploadSchema,
  createCameraSchema,
  createCommentSchema,
  createManualSightingSchema,
  exportSightingsQuerySchema,
  getMapSightingsQuerySchema,
  getSightingsQuerySchema,
  logMaintenanceSchema,
  triageHumanSchema,
  updateCameraSchema,
  updateProjectSchema,
  updateSightingSchema,
  uploadUrlSchema,
  verifySightingSchema,
} from '../schemas/api.schemas';

router.put('/', requirePermission('project.edit_settings'), validate({ body: updateProjectSchema }), projectsController.updateProject);
router.delete('/', requirePermission('project.delete'), projectsController.deleteProject);
router.get('/analytics', analyticsController.getProjectAnalytics); // Baseline viewer
router.get('/analytics/diel-activity', analyticsController.getDielActivity); // Baseline viewer

// Burst Sequences & Deduplication
router.post('/sequences/recompute', requireMembership({ minRole: 'researcher' }), sequenceController.recomputeSequences);
router.post('/sequences/clear', requireMembership({ minRole: 'researcher' }), sequenceController.clearSequences);

// GBIF Taxonomy
router.get('/taxonomy/lookup', taxonomyController.lookupTaxonomy);
router.post('/taxonomy/batch-resolve', requireMembership({ minRole: 'researcher' }), taxonomyController.batchResolveTaxonomy);

// Invites
router.get('/invites', requireMembership(), invitesController.getInvites); // Baseline viewer
router.post('/invites', requirePermission('members.invite'), invitesController.createInvite);
router.post('/invites/:inviteId/revoke', requirePermission('members.invite'), invitesController.revokeInvite);

// Self-exit — only requires baseline membership (not members.remove)
router.post('/leave', requireMembership(), invitesController.leaveProject);

// Members
router.get('/members', requireMembership(), membersController.getMembers); // Baseline viewer
router.put('/members/:userId', requirePermission('members.change_role'), membersController.updateMemberRole);
router.delete('/members/:userId', requirePermission('members.remove'), membersController.removeMember);

// Folders
router.get('/folders', foldersController.getFolders); // Baseline viewer
router.get('/folders/counts', foldersController.getFolderCounts); // Baseline viewer
router.post('/folders', requirePermission('folders.manage'), foldersController.createFolder);
router.put('/folders/:folderId', requirePermission('folders.manage'), foldersController.updateFolder);
router.delete('/folders/:folderId', requirePermission('folders.manage'), foldersController.deleteFolder);

// Tags
router.get('/tags', tagsController.getTags); // Baseline viewer
router.get('/tags/:tagId/sighting-count', tagsController.getSightingCountForTag); // For delete confirmation
router.post('/tags', requirePermission('tags.manage'), tagsController.createTag);
router.put('/tags/:tagId', requirePermission('tags.manage'), tagsController.updateTag);
router.delete('/tags/:tagId', requirePermission('tags.manage'), tagsController.deleteTag);

// Sightings
router.get('/sightings', validate({ query: getSightingsQuerySchema }), sightingsController.getSightings); // Baseline viewer
router.get('/sightings/export', requirePermission('sightings.download'), validate({ query: exportSightingsQuerySchema }), sightingsController.exportSightings);
router.get('/sightings/needs-review', sightingsController.getNeedsReviewSightings); // Baseline viewer
router.post('/sightings', requirePermission('sightings.upload'), validate({ body: createManualSightingSchema }), sightingsController.createManualSighting);
router.post('/sightings/upload-url', requirePermission('sightings.upload'), validate({ body: uploadUrlSchema }), sightingsController.requestSightingUploadUrl);
router.post('/sightings/confirm', requirePermission('sightings.upload'), validate({ body: confirmUploadSchema }), sightingsController.confirmSightingUpload);
// Legacy multipart upload deprecated — gated behind ENABLE_LEGACY_MULTIPART_UPLOAD=true
router.post('/sightings/upload', requirePermission('sightings.upload'), (req: Request, res: Response, next: NextFunction) => {
  if (process.env.ENABLE_LEGACY_MULTIPART_UPLOAD !== 'true') {
    res.status(410).json({
      error: {
        code: 'DEPRECATED_ENDPOINT',
        message: 'Direct multipart sighting upload is deprecated. Use POST /sightings/upload-url and POST /sightings/confirm.',
      },
    });
    return;
  }
  res.setHeader('Deprecation', 'true');
  return upload.single('file')(req, res, (err: unknown) => {
    if (err) return next(err);
    return sightingsController.uploadMedia(req as any, res, next);
  });
});
router.post('/sightings/bulk-move', requirePermission('folders.manage'), validate({ body: bulkMoveSchema }), sightingsController.bulkMoveSightings);
router.post('/sightings/bulk-tag', requireMembership({ minRole: 'researcher' }), validate({ body: bulkTagSchema }), sightingsController.bulkTagSightings);
router.post('/sightings/auto-verify', requirePermission('sightings.verify'), validate({ body: autoVerifySchema }), sightingsController.autoVerifySightings);
router.post('/sightings/triage-human', requireMembership({ minRole: 'researcher' }), validate({ body: triageHumanSchema }), sightingsController.triageHumanActivity);
router.get('/sightings/:sightingId/media-url', requireMembership(), sightingsController.getMediaUrl); // Baseline viewer
router.post('/sightings/batch-media-urls', requireMembership(), sightingsController.batchMediaUrls); // Batch presigned URLs
router.get('/sightings/:sightingId/audit-trail', requireMembership(), sightingsController.getAuditTrail); // Scientific lineage viewer
router.post('/sightings/:sightingId/verify', requirePermission('sightings.verify'), validate({ body: verifySightingSchema }), sightingsController.verifySighting);
router.post('/sightings/:sightingId/tags', requireMembership({ minRole: 'researcher' }), sightingsController.assignTag);
router.delete('/sightings/:sightingId/tags/:tagId', requireMembership({ minRole: 'researcher' }), sightingsController.removeTag);
router.post('/sightings/:sightingId/copy', requirePermission('sightings.upload'), sightingsController.copySighting);
router.post('/sightings/:sightingId/rescan', requirePermission('sightings.verify'), sightingsController.rescanSighting);

// ESG & Scientific Data Provenance Certificate
router.get('/provenance-certificate', requireMembership(), sightingsController.getProvenanceCertificate);

const checkSightingUpdatePermissions = (req: Request, res: Response, next: NextFunction) => {
  if (req.body && (req.body.location !== undefined || req.body.camera_id !== undefined)) {
    return requirePermission('map.edit_location')(req as any, res, next);
  }
  return requireMembership({ minRole: 'researcher' })(req as any, res, next);
};

router.patch('/sightings/:sightingId', checkSightingUpdatePermissions, validate({ body: updateSightingSchema }), sightingsController.updateSighting);
router.delete('/sightings/:sightingId', requirePermission('sightings.delete'), sightingsController.deleteSighting);

// Comments
router.get('/sightings/:sightingId/comments', requireMembership(), commentsController.getComments);
router.post('/sightings/:sightingId/comments', requireMembership({ minRole: 'researcher' }), validate({ body: createCommentSchema }), commentsController.createComment);
router.put('/sightings/:sightingId/comments/:commentId', requireMembership({ minRole: 'researcher' }), validate({ body: createCommentSchema }), commentsController.updateComment);
router.delete('/sightings/:sightingId/comments/:commentId', requireMembership({ minRole: 'researcher' }), commentsController.deleteComment);

// Cameras & Station Health Telemetry
router.get('/cameras', camerasController.getCameras); // Baseline viewer
router.get('/cameras/fleet-health', requireMembership(), camerasController.getFleetHealth);
router.get('/cameras/:cameraId/health', requireMembership(), camerasController.getCameraHealth);
router.post('/cameras/:cameraId/maintenance', requirePermission('cameras.manage'), validate({ body: logMaintenanceSchema }), camerasController.logMaintenance);
router.get('/cameras/:cameraId/maintenance-logs', requireMembership(), camerasController.getMaintenanceLogs);
router.post('/cameras', requirePermission('cameras.manage'), validate({ body: createCameraSchema }), camerasController.createCamera);
router.patch('/cameras/:cameraId', requirePermission('cameras.manage'), validate({ body: updateCameraSchema }), camerasController.updateCamera);
router.delete('/cameras/:cameraId', requirePermission('cameras.manage'), camerasController.deleteCamera);

// Map — Phase 5
router.get('/map/sightings/geojson-export', requirePermission('sightings.download'), mapController.exportMapGeoJSON);
router.get('/map/sightings/:sightingId', mapController.getMapSightingDetail);
router.get('/map/sightings', validate({ query: getMapSightingsQuerySchema }), mapController.getMapSightings);

// Documents
router.get('/documents', documentsController.getDocuments); // Baseline viewer
router.post('/documents/upload', requirePermission('documents.upload'), upload.single('file'), documentsController.uploadDocument);
router.get('/documents/:documentId/download', requirePermission('documents.download'), documentsController.getDocumentDownloadUrl);
router.get('/documents/:documentId/content', requirePermission('documents.download'), documentsController.getDocumentContent);
router.patch('/documents/:documentId', requireMembership({ minRole: 'researcher' }), documentsController.updateDocument);
router.delete('/documents/:documentId', requirePermission('documents.delete'), documentsController.deleteDocument);
router.post('/documents/:documentId/tags', requireMembership({ minRole: 'researcher' }), documentsController.assignDocumentTag);
router.delete('/documents/:documentId/tags/:tagId', requireMembership({ minRole: 'researcher' }), documentsController.removeDocumentTag);

export default router;
