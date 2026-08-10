"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const rbac_middleware_1 = require("../middleware/rbac.middleware");
const foldersController = __importStar(require("../controllers/folders.controller"));
const tagsController = __importStar(require("../controllers/tags.controller"));
const sightingsController = __importStar(require("../controllers/sightings.controller"));
const camerasController = __importStar(require("../controllers/cameras.controller"));
const documentsController = __importStar(require("../controllers/documents.controller"));
const mapController = __importStar(require("../controllers/map.controller"));
const multer_1 = __importDefault(require("multer"));
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 } // 50MB max
});
const router = (0, express_1.Router)({ mergeParams: true });
// Ensure all these routes require at least 'viewer' role on the project
router.use((0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher', 'viewer']));
const projectsController = __importStar(require("../controllers/projects.controller"));
const analyticsController = __importStar(require("../controllers/analytics.controller"));
router.put('/', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead']), projectsController.updateProject);
router.delete('/', (0, rbac_middleware_1.requireProjectRole)(['admin']), projectsController.deleteProject);
router.get('/analytics', analyticsController.getProjectAnalytics);
// Folders
router.get('/folders', foldersController.getFolders);
router.get('/folders/counts', foldersController.getFolderCounts);
router.post('/folders', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), foldersController.createFolder);
router.put('/folders/:folderId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), foldersController.updateFolder);
router.delete('/folders/:folderId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), foldersController.deleteFolder);
// Tags
router.get('/tags', tagsController.getTags);
router.post('/tags', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), tagsController.createTag);
router.put('/tags/:tagId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), tagsController.updateTag);
router.delete('/tags/:tagId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), tagsController.deleteTag);
// Sightings
router.get('/sightings', sightingsController.getSightings);
router.get('/sightings/export', sightingsController.exportSightings);
router.get('/sightings/needs-review', sightingsController.getNeedsReviewSightings);
router.post('/sightings', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.createManualSighting);
router.post('/sightings/upload', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), upload.single('file'), sightingsController.uploadMedia);
router.post('/sightings/bulk-move', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.bulkMoveSightings);
router.get('/sightings/:sightingId/media-url', sightingsController.getMediaUrl);
router.post('/sightings/:sightingId/verify', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.verifySighting);
router.post('/sightings/:sightingId/tags', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.assignTag);
router.delete('/sightings/:sightingId/tags/:tagId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.removeTag);
router.post('/sightings/:sightingId/copy', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.copySighting);
router.post('/sightings/:sightingId/rescan', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.rescanSighting);
router.patch('/sightings/:sightingId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.updateSighting);
router.delete('/sightings/:sightingId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), sightingsController.deleteSighting);
// Cameras
router.get('/cameras', camerasController.getCameras);
router.post('/cameras', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead']), camerasController.createCamera);
router.patch('/cameras/:cameraId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead']), camerasController.updateCamera);
router.delete('/cameras/:cameraId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead']), camerasController.deleteCamera);
// Map — Phase 5
// GeoJSON export must come before /:sightingId to avoid route ambiguity
router.get('/map/sightings/geojson-export', mapController.exportMapGeoJSON);
router.get('/map/sightings/:sightingId', mapController.getMapSightingDetail);
router.get('/map/sightings', mapController.getMapSightings);
// Documents
router.get('/documents', documentsController.getDocuments);
router.post('/documents/upload', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), upload.single('file'), documentsController.uploadDocument);
router.get('/documents/:documentId/download', documentsController.getDocumentDownloadUrl);
router.patch('/documents/:documentId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), documentsController.updateDocument);
router.delete('/documents/:documentId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), documentsController.deleteDocument);
router.post('/documents/:documentId/tags', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), documentsController.assignDocumentTag);
router.delete('/documents/:documentId/tags/:tagId', (0, rbac_middleware_1.requireProjectRole)(['admin', 'project_lead', 'researcher']), documentsController.removeDocumentTag);
exports.default = router;
