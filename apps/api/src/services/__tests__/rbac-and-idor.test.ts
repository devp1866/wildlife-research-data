import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const PROJECT_A = '10000000-0000-4000-8000-000000000001';
const PROJECT_B = '20000000-0000-4000-8000-000000000002';
const SIGHTING_B = '30000000-0000-4000-8000-000000000003';

const memberships = [
  { project_id: PROJECT_A, user_id: 'user-a', role: 'viewer' },
  { project_id: PROJECT_B, user_id: 'user-b', role: 'admin' },
];
const overrides: Array<{ project_id: string; user_id: string; permission_key: string; effect: string }> = [
  { project_id: PROJECT_A, user_id: 'user-a', permission_key: 'view_precise_location', effect: 'grant' },
];

vi.mock('../../db/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'project_members') {
        return {
          select: () => ({
            eq: (c1: string, v1: string) => ({
              eq: (c2: string, v2: string) => ({
                single: async () => {
                  const row = memberships.find((m: any) => m[c1] === v1 && m[c2] === v2);
                  return row ? { data: row, error: null } : { data: null, error: { message: 'none' } };
                },
              }),
            }),
          }),
        };
      }
      if (table === 'permission_overrides') {
        return {
          select: () => ({
            eq: (c1: string, v1: string) => ({
              eq: async (c2: string, v2: string) => ({
                data: overrides.filter((o: any) => o[c1] === v1 && o[c2] === v2),
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'sightings') {
        return {
          select: () => ({
            eq: (_c1: string, id: string) => ({
              eq: (_c2: string, pid: string) => ({
                maybeSingle: async () =>
                  id === SIGHTING_B && pid === PROJECT_B
                    ? { data: { id: SIGHTING_B }, error: null }
                    : { data: null, error: null },
              }),
            }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    },
  },
}));

import {
  PERMISSION_CATALOG,
  resolveAllPermissions,
  resolvePermission,
  resolvePermissionFast,
} from '../permission.service';
import { requireMembership, requirePermission } from '../../middleware/rbac.middleware';
import { errorMiddleware } from '../../middleware/error.middleware';
import { assertResourceInProject } from '../../utils/security';

describe('RBAC permissions & cross-project IDOR isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('includes view_precise_location in catalog with correct role defaults and overrides', async () => {
    expect(PERMISSION_CATALOG).toContain('view_precise_location');
    expect(resolvePermissionFast('viewer', {}, 'view_precise_location')).toBe(false);
    expect(resolvePermissionFast('researcher', {}, 'view_precise_location')).toBe(true);
    expect(resolvePermissionFast('project_lead', {}, 'view_precise_location')).toBe(true);
    expect(resolvePermissionFast('admin', {}, 'view_precise_location')).toBe(true);
    expect(resolvePermissionFast('researcher', { view_precise_location: 'revoke' }, 'view_precise_location')).toBe(false);
    expect(resolvePermissionFast('viewer', { permissions_manage: 'grant', 'permissions.manage_overrides': 'grant' }, 'permissions.manage_overrides')).toBe(false);

    // user-a is viewer in PROJECT_A with grant override on view_precise_location
    const perms = await resolveAllPermissions('user-a', PROJECT_A);
    expect(perms?.resolved.view_precise_location).toBe(true);
    expect(await resolvePermission('user-a', PROJECT_A, 'sightings.delete')).toBe(false);
    expect(await resolvePermission('user-a', PROJECT_B, 'view_precise_location')).toBe(false);
  });

  it('blocks user A from touching project B endpoints and resources (cross-project IDOR)', async () => {
    const app = express();
    app.use((req: any, _res, next) => {
      req.user = { id: 'user-a' };
      next();
    });
    app.get('/api/projects/:projectId/sightings', requireMembership(), (_req, res) => {
      res.json({ ok: true });
    });
    app.delete('/api/projects/:projectId/sightings', requirePermission('sightings.delete'), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorMiddleware);

    // Allowed on own project as viewer
    expect((await request(app).get(`/api/projects/${PROJECT_A}/sightings`)).status).toBe(200);
    // Forbidden to delete as viewer
    expect((await request(app).delete(`/api/projects/${PROJECT_A}/sightings`)).status).toBe(403);
    // Forbidden cross-project access to project B
    expect((await request(app).get(`/api/projects/${PROJECT_B}/sightings`)).status).toBe(403);
    expect((await request(app).delete(`/api/projects/${PROJECT_B}/sightings`)).status).toBe(403);

    // Resource scoping check rejects sighting B under project A
    await expect(assertResourceInProject('sightings', SIGHTING_B, PROJECT_A, 'Sighting')).rejects.toThrow(/not found/i);
    await expect(assertResourceInProject('sightings', SIGHTING_B, PROJECT_B, 'Sighting')).resolves.toBeUndefined();
  });
});
