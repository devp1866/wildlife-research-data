import { Router } from 'express';
import { requirePermission, requireMembership } from '../middleware/rbac.middleware';
import * as permissionsController from '../controllers/permissions.controller';

const router = Router({ mergeParams: true });

// Ensure basic membership to view permissions
router.use(requireMembership());

// Fetch permission catalog (for admin UI rendering)
router.get('/catalog/all', requirePermission('permissions.manage_overrides'), permissionsController.getPermissionCatalog);

// Fetch resolved permissions for a specific member
router.get('/:userId', permissionsController.getMemberPermissions);

// Override management (Admin only via permissions.manage_overrides)
router.put('/:userId/:permissionKey', requirePermission('permissions.manage_overrides'), permissionsController.setPermissionOverride);
router.delete('/:userId/:permissionKey', requirePermission('permissions.manage_overrides'), permissionsController.clearPermissionOverride);

export default router;
