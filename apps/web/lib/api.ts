import { supabase } from './supabase-client';

const getApiUrl = () => typeof window !== 'undefined' ? '/api' : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api');

export async function getAuthHeaders() {
  // Always attempt a token refresh if within 60s of expiry, or if no session
  let { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    // Try refreshing — handles the case where the page loaded with an expired token
    const { data: refreshed } = await supabase.auth.refreshSession();
    session = refreshed.session;
  } else if (session.expires_at) {
    const expiresAt = session.expires_at * 1000; // convert from seconds to ms
    const nowMs = Date.now();
    if (expiresAt - nowMs < 60_000) {
      // Token expires in less than 60s — proactively refresh
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed.session) session = refreshed.session;
    }
  }
  if (!session) throw new Error('Not authenticated');

  return {
    'Authorization': `Bearer ${session.access_token}`,
    'Content-Type': 'application/json',
  };
}

async function apiRequest(method: string, endpoint: string, body?: unknown) {
  const headers = await getAuthHeaders();
  const options: RequestInit = { method, headers };
  if (body) {
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`${getApiUrl()}${endpoint}`, options);
  
  if (!res.ok) {
    let errorMsg = 'An error occurred';
    try {
      const data = await res.json();
      errorMsg = data.error?.message || JSON.stringify(data);
      throw { response: { data } };
    } catch (e: unknown) {
      if (typeof e === 'object' && e !== null && 'response' in e) throw e;
      throw new Error(errorMsg);
    }
  }
  
  if (res.status === 204) return { data: null };
  const data = await res.json();
  return { data };
}

export const api = {
  get: (endpoint: string) => apiRequest('GET', endpoint),
  post: (endpoint: string, body?: unknown) => apiRequest('POST', endpoint, body),
  put: (endpoint: string, body?: unknown) => apiRequest('PUT', endpoint, body),
  delete: (endpoint: string) => apiRequest('DELETE', endpoint),
};

export async function fetchMemberPermissions(projectId: string, userId: string = 'me') {
  const { data } = await api.get(`/projects/${projectId}/permissions/${userId}`);
  return data as { role: string, resolved: Record<string, boolean>, overrides: { permission_key: string, effect: string }[] };
}

export async function fetchPermissionCatalog(projectId: string) {
  const { data } = await api.get(`/projects/${projectId}/permissions/catalog/all`);
  return data as { catalog: string[], defaults: Record<string, string[]> };
}

export async function setPermissionOverride(projectId: string, userId: string, permissionKey: string, effect: 'grant' | 'revoke') {
  const { data } = await api.put(`/projects/${projectId}/permissions/${userId}/${permissionKey}`, { effect });
  return data;
}

export async function clearPermissionOverride(projectId: string, userId: string, permissionKey: string) {
  const { data } = await api.delete(`/projects/${projectId}/permissions/${userId}/${permissionKey}`);
  return data;
}

export async function fetchProjects() {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects`, { headers });
  if (!res.ok) {
    const text = await res.text();
    console.error('Projects Error:', text);
    throw new Error('Failed to fetch projects: ' + text);
  }
  return res.json();
}

export async function createProject(data: { name: string, description?: string }) {
  const res = await apiRequest('POST', '/projects', data);
  return res.data;
}

export async function syncUser() {
  const res = await apiRequest('POST', '/users/sync');
  return res.data;
}

export async function fetchMyPendingInvites() {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/invitations/pending`, { headers });
  if (!res.ok) throw new Error('Failed to fetch pending invitations');
  return res.json();
}

export async function fetchProjectAnalytics(projectId: string, cameraId?: string, locationStatus?: string) {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams();
  if (cameraId && cameraId !== 'undefined') params.append('camera_id', cameraId);
  if (locationStatus && locationStatus !== 'undefined') params.append('location_status', locationStatus);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/analytics${qs}`, { 
    headers,
    cache: 'no-store'
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Failed to fetch analytics: ' + text);
  }
  return res.json();
}

export async function updateProject(projectId: string, data: { name: string, empty_frame_policy?: string }) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Failed to update project: ' + text);
  }
  return res.json();
}

export async function deleteProject(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Failed to delete project: ' + text);
  }
  return true;
}
export async function fetchSightings(
  projectId: string,
  folderId?: string,
  tagId?: string,
  status?: string,
  sort?: string,
  cameraId?: string,
  locationStatus?: string,
  limit: number = 100,
  offset: number = 0,
  minConfidence?: number,
  maxConfidence?: number
) {
  const headers = await getAuthHeaders();
  
  const params = new URLSearchParams();
  if (folderId) params.append('folder', folderId);
  if (tagId) params.append('tags', tagId);
  if (status && status !== 'all') params.append('status', status);
  if (sort) params.append('sort', sort);
  if (cameraId) params.append('camera_id', cameraId);
  if (locationStatus && locationStatus !== 'all') params.append('location_status', locationStatus);
  if (minConfidence !== undefined) params.append('min_confidence', String(minConfidence));
  if (maxConfidence !== undefined) params.append('max_confidence', String(maxConfidence));
  params.append('limit', String(limit));
  params.append('offset', String(offset));
  
  const qs = params.toString();
  const url = `${getApiUrl()}/projects/${projectId}/sightings${qs ? `?${qs}` : ''}`;
  
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('Failed to fetch sightings');
  return res.json();
}

export async function createManualSighting(projectId: string, data: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Failed to create sighting');
  }
  return res.json();
}

export async function fetchNeedsReview(projectId: string, sort: string = 'date_desc') {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams({ sort }).toString();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/needs-review?${qs}`, { headers });
  if (!res.ok) throw new Error('Failed to fetch needs-review sightings');
  const json = await res.json();
  // Backend returns { data: [...] } — extract the array
  return Array.isArray(json) ? json : (json.data ?? []);
}

export async function verifySighting(projectId: string, sightingId: string, correctedSpecies?: string, version?: number) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ 
      ...(correctedSpecies ? { corrected_species: correctedSpecies } : {}),
      version
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error?.message || 'Failed to verify sighting');
  }
  return res.json();
}

export async function fetchFolders(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/folders`, { headers });
  if (!res.ok) throw new Error('Failed to fetch folders');
  return res.json();
}

export async function fetchFolderCounts(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/folders/counts`, { headers });
  if (!res.ok) throw new Error('Failed to fetch folder counts');
  return res.json();
}

export async function createFolder(projectId: string, name: string, parent_id?: string | null) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/folders`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name, parent_id })
  });
  if (!res.ok) throw new Error('Failed to create folder');
  return res.json();
}

export async function updateFolder(projectId: string, folderId: string, name: string, version?: number) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/folders/${folderId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ name, version })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Failed to update folder');
  }
  return res.json();
}

export async function deleteFolder(projectId: string, folderId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/folders/${folderId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to delete folder');
  return true;
}

export async function fetchTags(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/tags`, { headers });
  if (!res.ok) throw new Error('Failed to fetch tags');
  return res.json();
}

export async function createTag(projectId: string, name: string, type: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/tags`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name, type })
  });
  if (!res.ok) throw new Error('Failed to create tag');
  return res.json();
}

export async function updateTag(projectId: string, tagId: string, name: string, version?: number) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/tags/${tagId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ name, version })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Failed to update tag');
  }
  return res.json();
}

export async function deleteTag(projectId: string, tagId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/tags/${tagId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to delete tag');
  return true;
}

export async function updateSighting(
  projectId: string,
  sightingId: string,
  data: {
    notes?: string;
    folder_id?: string | null;
    location?: { lat: number; lng: number } | null;
    camera_id?: string | null;
    version?: number;
  }
) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || 'Failed to update sighting');
  }
  return res.json();
}

export async function deleteSighting(projectId: string, sightingId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to delete sighting');
  return true;
}

export async function rescanSighting(projectId: string, sightingId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/rescan`, {
    method: 'POST',
    headers
  });
  if (!res.ok) throw new Error('Failed to rescan sighting');
  return res.json();
}

// On-demand presigned URL for a single sighting's media
export async function getMediaUrl(projectId: string, sightingId: string): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/media-url`, { headers });
  if (!res.ok) throw new Error('Failed to get media URL');
  const data = await res.json();
  return data.url;
}

// Bulk move multiple sightings to a folder (or root if folder_id is null)
export async function bulkMoveSightings(projectId: string, sightingIds: string[], folderId: string | null) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/bulk-move`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ sighting_ids: sightingIds, folder_id: folderId })
  });
  if (!res.ok) throw new Error('Failed to move sightings');
  return res.json();
}

// Copy a sighting to a target folder (same S3 key, new DB record)
export async function copySighting(projectId: string, sightingId: string, folderId?: string | null) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/copy`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ folder_id: folderId })
  });
  if (!res.ok) throw new Error('Failed to copy sighting');
  return res.json();
}

// Tag management for individual sightings
export async function assignTagToSighting(projectId: string, sightingId: string, tagId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/tags`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tag_id: tagId })
  });
  if (!res.ok) throw new Error('Failed to assign tag');
  return res.json();
}

export async function removeTagFromSighting(projectId: string, sightingId: string, tagId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/tags/${tagId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to remove tag');
  return true;
}

// Documents
export async function fetchDocuments(projectId: string, folderId?: string, tagId?: string, sort?: string) {
  const headers = await getAuthHeaders();
  
  const params = new URLSearchParams();
  if (folderId) params.append('folder', folderId);
  if (tagId) params.append('tags', tagId);
  if (sort) params.append('sort', sort);
  
  const qs = params.toString();
  const url = `${getApiUrl()}/projects/${projectId}/documents${qs ? `?${qs}` : ''}`;
  
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('Failed to fetch documents');
  return res.json();
}

export async function uploadDocument(projectId: string, file: File, folderId: string | null) {
  const headers = await getAuthHeaders();
  const formData = new FormData();
  formData.append('file', file);
  if (folderId) formData.append('folder_id', folderId);

  // We must not set Content-Type, fetch sets it automatically with boundary for FormData
  const reqHeaders: Record<string, string> = { ...headers };
  delete reqHeaders['Content-Type'];

  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/upload`, {
    method: 'POST',
    headers: reqHeaders,
    body: formData
  });

  if (!res.ok) {
    const data = await res.json();
    throw new Error(data.error?.message || 'Failed to upload document');
  }
  return res.json();
}

export async function updateDocument(projectId: string, documentId: string, data: { filename?: string, folder_id?: string | null }) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/${documentId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error('Failed to update document');
  return res.json();
}

export async function deleteDocument(projectId: string, documentId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/${documentId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to delete document');
  return true;
}

export async function getDocumentDownloadUrl(projectId: string, documentId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/${documentId}/download`, { headers });
  if (!res.ok) throw new Error('Failed to get download URL');
  const data = await res.json();
  return data.url;
}

export async function assignTagToDocument(projectId: string, documentId: string, tagId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/${documentId}/tags`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ tag_id: tagId })
  });
  if (!res.ok) throw new Error('Failed to assign tag');
  return res.json();
}

export async function removeTagFromDocument(projectId: string, documentId: string, tagId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/documents/${documentId}/tags/${tagId}`, {
    method: 'DELETE',
    headers
  });
  if (!res.ok) throw new Error('Failed to remove tag');
  return true;
}

// Bulk tag sightings across multiple selections
export async function bulkTagSightings(
  projectId: string,
  sightingIds: string[],
  tagIds: string[],
  action: 'add' | 'remove' = 'add'
) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/bulk-tag`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ sighting_ids: sightingIds, tag_ids: tagIds, action })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || err.message || 'Failed to bulk tag sightings');
  }
  return res.json();
}

// Auto-verify high-confidence sightings (with dry-run support)
export async function autoVerifySightings(
  projectId: string,
  minConfidence: number,
  folderId?: string,
  dryRun: boolean = false
) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/auto-verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ min_confidence: minConfidence, folder_id: folderId, dry_run: dryRun })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || err.message || 'Failed to auto-verify sightings');
  }
  return res.json();
}

// Enhanced multi-format Export (XLSX, Darwin Core CSV, GeoJSON, KML)
export async function exportSightings(
  projectId: string,
  folderId?: string,
  tagId?: string,
  status?: string,
  delivery: 'download' | 'save' = 'download',
  cameraId?: string,
  locationStatus?: string,
  format: 'xlsx' | 'dwc' | 'geojson' | 'kml' = 'xlsx',
  minConfidence?: number,
  maxConfidence?: number
) {
  const headers = await getAuthHeaders();
  
  const params = new URLSearchParams();
  if (folderId) params.append('folder', folderId);
  if (tagId) params.append('tags', tagId);
  if (status && status !== 'all') params.append('status', status);
  if (cameraId) params.append('camera_id', cameraId);
  if (locationStatus) params.append('location_status', locationStatus);
  params.append('delivery', delivery);
  params.append('format', format);
  if (minConfidence !== undefined) params.append('min_confidence', String(minConfidence));
  if (maxConfidence !== undefined) params.append('max_confidence', String(maxConfidence));
  
  const qs = params.toString();
  const url = `${getApiUrl()}/projects/${projectId}/sightings/export${qs ? `?${qs}` : ''}`;
  
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Failed to export sightings: ' + text);
  }

  if (delivery === 'save') {
    return res.json();
  } else {
    // Return blob for download
    return res.blob();
  }
}
// --- Camera Management API ---

export interface Camera {
  id: string;
  project_id: string;
  name: string;
  model?: string | null;
  location: { type: string; coordinates: [number, number] } | null;
  install_date: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export async function fetchCameras(projectId: string): Promise<Camera[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras`, { headers });
  if (!res.ok) throw new Error('Failed to fetch cameras');
  const body = await res.json();
  return body.data ?? [];
}

export async function createCamera(
  projectId: string,
  payload: { name: string; location?: { lat: number; lng: number } | null; install_date?: string | null; is_demo?: boolean }
): Promise<Camera> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? 'Failed to create camera');
  }
  const body = await res.json();
  return body.data;
}

export async function updateCamera(
  projectId: string,
  cameraId: string,
  payload: { name?: string; location?: { lat: number; lng: number } | null; install_date?: string | null; is_demo?: boolean }
): Promise<Camera> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/${cameraId}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? 'Failed to update camera');
  }
  const body = await res.json();
  return body.data;
}

export async function deleteCamera(projectId: string, cameraId: string): Promise<void> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/${cameraId}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? 'Failed to delete camera');
  }
}

// --- Phase 5: Map API ---

export interface MapSightingPoint {
  id: string;
  lat: number;
  lng: number;
  status: string;
  species: string | null;
  confidence: number | null;
  thumbnail_key: string | null;
  timestamp: string | null;
  location_source: 'camera' | 'manual' | null;
}

export interface MapSightingsResponse {
  data: MapSightingPoint[];
  noLocationCount: number;
}

export async function fetchMapSightings(
  projectId: string,
  params: {
    bbox: string;
    folder?: string | null;
    tag?: string | null;
    species?: string | null;
    status?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    cameraId?: string | null;
    locationStatus?: string | null;
  }
): Promise<MapSightingsResponse> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams({ bbox: params.bbox });
  if (params.folder) qs.set('folder', params.folder);
  if (params.tag) qs.set('tag', params.tag);
  if (params.species) qs.set('species', params.species);
  if (params.status) qs.set('status', params.status);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.cameraId) qs.set('cameraId', params.cameraId);
  if (params.locationStatus) qs.set('locationStatus', params.locationStatus);

  const res = await fetch(`${getApiUrl()}/projects/${projectId}/map/sightings?${qs}`, { headers });
  if (!res.ok) throw new Error('Failed to fetch map sightings');
  return res.json();
}

export async function fetchMapSightingDetail(projectId: string, sightingId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/map/sightings/${sightingId}`, { headers });
  if (!res.ok) throw new Error('Failed to fetch sighting detail');
  const body = await res.json();
  return body.data;
}

export async function exportMapGeoJSON(
  projectId: string,
  params: {
    bbox?: string | null;
    folder?: string | null;
    tag?: string | null;
    species?: string | null;
    status?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    cameraId?: string | null;
    locationStatus?: string | null;
  }
): Promise<Blob> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params.bbox) qs.set('bbox', params.bbox);
  if (params.folder) qs.set('folder', params.folder);
  if (params.tag) qs.set('tag', params.tag);
  if (params.species) qs.set('species', params.species);
  if (params.status) qs.set('status', params.status);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.cameraId) qs.set('cameraId', params.cameraId);
  if (params.locationStatus) qs.set('locationStatus', params.locationStatus);

  const res = await fetch(`${getApiUrl()}/projects/${projectId}/map/sightings/geojson-export?${qs}`, { headers });
  if (!res.ok) throw new Error('Failed to export GeoJSON');
  return res.blob();
}
