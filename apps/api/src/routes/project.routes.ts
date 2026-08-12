import { Router } from 'express';
import { requireProjectRole } from '../middleware/rbac.middleware';
import * as foldersController from '../controllers/folders.controller';
import * as tagsController from '../controllers/tags.controller';
import * as sightingsController from '../controllers/sightings.controller';
import * as camerasController from '../controllers/cameras.controller';
import * as documentsController from '../controllers/documents.controller';
import * as mapController from '../controllers/map.controller';
import * as commentsController from '../controllers/comments.controller';
import multer from 'multer';

const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB max
});

const router = Router({ mergeParams: true });

// Ensure all these routes require at least 'viewer' role on the project
router.use(requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']));

import * as projectsController from '../controllers/projects.controller';
import * as analyticsController from '../controllers/analytics.controller';
import * as invitesController from '../controllers/invites.controller';
import * as membersController from '../controllers/members.controller';

router.put('/', requireProjectRole(['admin', 'project_lead']), projectsController.updateProject);
router.delete('/', requireProjectRole(['admin']), projectsController.deleteProject);
router.get('/analytics', analyticsController.getProjectAnalytics);

// Invites
router.get('/invites', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), invitesController.getInvites);
router.post('/invites', requireProjectRole(['admin', 'project_lead']), invitesController.createInvite);
router.post('/invites/:inviteId/revoke', requireProjectRole(['admin', 'project_lead']), invitesController.revokeInvite);

// Members
router.get('/members', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), membersController.getMembers);
router.put('/members/:userId', requireProjectRole(['admin', 'project_lead']), membersController.updateMemberRole);
router.delete('/members/:userId', requireProjectRole(['admin', 'project_lead']), membersController.removeMember);
// Folders
router.get('/folders', foldersController.getFolders);
router.get('/folders/counts', foldersController.getFolderCounts);
router.post('/folders', requireProjectRole(['admin', 'project_lead', 'researcher']), foldersController.createFolder);
router.put('/folders/:folderId', requireProjectRole(['admin', 'project_lead', 'researcher']), foldersController.updateFolder);
router.delete('/folders/:folderId', requireProjectRole(['admin', 'project_lead', 'researcher']), foldersController.deleteFolder);

// Tags
router.get('/tags', tagsController.getTags);
router.post('/tags', requireProjectRole(['admin', 'project_lead', 'researcher']), tagsController.createTag);
router.put('/tags/:tagId', requireProjectRole(['admin', 'project_lead', 'researcher']), tagsController.updateTag);
router.delete('/tags/:tagId', requireProjectRole(['admin', 'project_lead', 'researcher']), tagsController.deleteTag);

// Sightings
router.get('/sightings', sightingsController.getSightings);
router.get('/sightings/export', sightingsController.exportSightings);
router.get('/sightings/needs-review', sightingsController.getNeedsReviewSightings);
router.post('/sightings', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.createManualSighting);
router.post('/sightings/upload', requireProjectRole(['admin', 'project_lead', 'researcher']), upload.single('file'), sightingsController.uploadMedia);
router.post('/sightings/bulk-move', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.bulkMoveSightings);
router.get('/sightings/:sightingId/media-url', sightingsController.getMediaUrl);
router.post('/sightings/:sightingId/verify', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.verifySighting);
router.post('/sightings/:sightingId/tags', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.assignTag);
router.delete('/sightings/:sightingId/tags/:tagId', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.removeTag);
router.post('/sightings/:sightingId/copy', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.copySighting);
router.post('/sightings/:sightingId/rescan', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.rescanSighting);
router.patch('/sightings/:sightingId', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.updateSighting);
router.delete('/sightings/:sightingId', requireProjectRole(['admin', 'project_lead', 'researcher']), sightingsController.deleteSighting);

// Comments
router.get('/sightings/:sightingId/comments', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), commentsController.getComments);
router.post('/sightings/:sightingId/comments', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), commentsController.createComment);
router.put('/sightings/:sightingId/comments/:commentId', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), commentsController.updateComment);
router.delete('/sightings/:sightingId/comments/:commentId', requireProjectRole(['admin', 'project_lead', 'researcher', 'viewer']), commentsController.deleteComment);

// Cameras
router.get('/cameras', camerasController.getCameras);
router.post('/cameras', requireProjectRole(['admin', 'project_lead']), camerasController.createCamera);
router.patch('/cameras/:cameraId', requireProjectRole(['admin', 'project_lead']), camerasController.updateCamera);
router.delete('/cameras/:cameraId', requireProjectRole(['admin', 'project_lead']), camerasController.deleteCamera);

// Map — Phase 5
// GeoJSON export must come before /:sightingId to avoid route ambiguity
router.get('/map/sightings/geojson-export', mapController.exportMapGeoJSON);
router.get('/map/sightings/:sightingId', mapController.getMapSightingDetail);
router.get('/map/sightings', mapController.getMapSightings);

// Documents
router.get('/documents', documentsController.getDocuments);
router.post('/documents/upload', requireProjectRole(['admin', 'project_lead', 'researcher']), upload.single('file'), documentsController.uploadDocument);
router.get('/documents/:documentId/download', documentsController.getDocumentDownloadUrl);
router.patch('/documents/:documentId', requireProjectRole(['admin', 'project_lead', 'researcher']), documentsController.updateDocument);
router.delete('/documents/:documentId', requireProjectRole(['admin', 'project_lead', 'researcher']), documentsController.deleteDocument);
router.post('/documents/:documentId/tags', requireProjectRole(['admin', 'project_lead', 'researcher']), documentsController.assignDocumentTag);
router.delete('/documents/:documentId/tags/:tagId', requireProjectRole(['admin', 'project_lead', 'researcher']), documentsController.removeDocumentTag);

export default router;
