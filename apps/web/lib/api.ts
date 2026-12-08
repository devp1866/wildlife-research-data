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
  
  let res: Response;
  try {
    res = await fetch(url, { headers });
  } catch {
    res = await fetch(url, { headers });
  }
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
    body: JSON.stringify({ name, parent_id: parent_id || null })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error?.message || err.error || 'Failed to create folder');
  }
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

// On-demand presigned URL for a single sighting's media (cached in Redis)
export async function getMediaUrl(projectId: string, sightingId: string, preferThumbnail: boolean = false): Promise<string> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/media-url`, { headers });
  if (!res.ok) throw new Error('Failed to get media URL');
  const data = await res.json();
  return (preferThumbnail && data.thumbnailUrl) ? data.thumbnailUrl : (data.url || data.thumbnailUrl);
}

// Batch presigned URL resolution for multiple sightings in 1 roundtrip
export async function batchGetMediaUrls(
  projectId: string,
  sightingIds: string[]
): Promise<Record<string, { mediaUrl: string | null; thumbnailUrl: string | null }>> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/batch-media-urls`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ sighting_ids: sightingIds }),
  });
  if (!res.ok) throw new Error('Failed to batch fetch media URLs');
  const data = await res.json();
  return data.urls || {};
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

// Enhanced multi-format Export (XLSX, Darwin Core CSV, GeoJSON, KML, TDWG Camtrap DP 1.0)
export async function exportSightings(
  projectId: string,
  folderId?: string,
  tagId?: string,
  status?: string,
  delivery: 'download' | 'save' = 'download',
  cameraId?: string,
  locationStatus?: string,
  format: 'xlsx' | 'dwc' | 'geojson' | 'kml' | 'camtrap-dp' = 'xlsx',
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
  updated_at?: string;
  last_serviced_at?: string | null;
  battery_install_date?: string | null;
  battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
  sd_card_capacity_gb?: number;
  maintenance_interval_days?: number;
  hardware_notes?: string | null;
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
  payload: {
    name: string;
    location?: { lat: number; lng: number } | null;
    install_date?: string | null;
    is_demo?: boolean;
    battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
    sd_card_capacity_gb?: number;
    maintenance_interval_days?: number;
    hardware_notes?: string | null;
  }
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
  payload: {
    name?: string;
    location?: { lat: number; lng: number } | null;
    install_date?: string | null;
    is_demo?: boolean;
    battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
    sd_card_capacity_gb?: number;
    maintenance_interval_days?: number;
    hardware_notes?: string | null;
  }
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
  conservation_status?: string | null;
  is_obfuscated?: boolean;
  confidence: number | null;
  human_activity?: {
    detected?: boolean;
    type?: 'person' | 'vehicle' | 'both';
    person_count?: number;
    vehicle_count?: number;
    max_confidence?: number;
    triage_status?: 'routine_staff' | 'unverified' | 'flagged' | 'dismissed';
  } | null;
  thumbnail_key: string | null;
  timestamp: string | null;
  location_source: 'camera' | 'manual' | null;
}

export interface MapSightingsResponse {
  data: MapSightingPoint[];
  noLocationCount: number;
}

export async function triageHumanActivity(
  projectId: string,
  payload: { sighting_ids: string[]; triage_status: 'routine_staff' | 'flagged' | 'dismissed'; notes?: string }
) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/triage-human`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Failed to triage human activity');
  return res.json();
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

// ============================================================================
// Phase 2: Scientific Camera Trap & Taxonomic Integration API
// ============================================================================

export interface HourlyBin {
  hour: number;
  label?: string;
  count: number;
  density?: number;
  smoothedDensity?: number;
  percentage?: number;
  period?: 'night' | 'dawn' | 'day' | 'dusk';
}

export interface SpeciesDielProfile {
  speciesId?: string;
  species_id?: string;
  commonName?: string;
  common_name?: string;
  scientificName?: string;
  scientific_name?: string;
  conservationStatus?: string | null;
  conservation_status?: string | null;
  totalSightings?: number;
  total_sightings?: number;
  independentSightings?: number;
  independent_sightings?: number;
  hourly_bins?: HourlyBin[];
  hourly?: HourlyBin[];
  dielCategory?: 'Diurnal' | 'Nocturnal' | 'Crepuscular' | 'Cathemeral' | 'Insufficient Data';
  diel_category?: 'Diurnal' | 'Nocturnal' | 'Crepuscular' | 'Cathemeral' | 'Insufficient Data';
  peakHour?: number;
  peak_hour?: number;
  peakHourLabel?: string;
  dayProportion?: number;
  day_proportion?: number;
  nightProportion?: number;
  night_proportion?: number;
  crepuscularProportion?: number;
  crepuscular_proportion?: number;
}

export interface DielAnalysisResult {
  projectId?: string;
  project_id?: string;
  totalSightingsAnalyzed?: number;
  total_sightings_analyzed?: number;
  threshold_used_minutes?: number;
  overallHourly?: HourlyBin[];
  speciesProfiles?: SpeciesDielProfile[];
  species_profiles?: SpeciesDielProfile[];
  topOverlapPairs?: Array<{
    speciesA: string;
    speciesB: string;
    overlapCoefficient: number;
    overlapPercentage: number;
  }>;
}

export async function fetchDielActivity(
  projectId: string,
  speciesIds?: string[],
  independenceThresholdMinutes?: number
): Promise<{ data: DielAnalysisResult }> {
  const headers = await getAuthHeaders();
  const params = new URLSearchParams();
  if (speciesIds && speciesIds.length > 0) {
    params.append('species_ids', speciesIds.join(','));
  }
  if (independenceThresholdMinutes) {
    params.append('threshold_minutes', String(independenceThresholdMinutes));
  }
  const qs = params.toString();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/analytics/diel-activity${qs ? `?${qs}` : ''}`, { headers });
  if (!res.ok) throw new Error('Failed to fetch diel activity analysis');
  return res.json();
}

export interface SequenceProcessingResult {
  message: string;
  processed_sightings: number;
  sequences_created: number;
  independent_events: number;
  burst_reduction_percent: number;
}

export async function recomputeProjectSequences(
  projectId: string,
  burstThresholdSeconds?: number,
  independenceThresholdMinutes?: number
): Promise<{ data: SequenceProcessingResult }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sequences/recompute`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      burst_threshold_seconds: burstThresholdSeconds,
      independence_threshold_minutes: independenceThresholdMinutes
    })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || err.message || 'Failed to recompute sequences');
  }
  return res.json();
}

export async function clearProjectSequences(
  projectId: string
): Promise<{ data: { cleared: number } }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sequences/clear`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || err.message || 'Failed to clear burst sequences');
  }
  return res.json();
}

export interface GbifTaxonomyMatch {
  usageKey?: number;
  scientificName: string;
  canonicalName?: string;
  rank?: string;
  status?: string;
  confidence: number;
  matchType: string;
  kingdom?: string;
  phylum?: string;
  class?: string;
  order?: string;
  family?: string;
  genus?: string;
  iucnCategory?: string;
}

export async function lookupTaxonomy(
  projectId: string,
  name: string
): Promise<{ data: { query: string; gbif_match: GbifTaxonomyMatch; resolved_as: unknown } }> {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams({ name }).toString();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/taxonomy/lookup?${qs}`, { headers });
  if (!res.ok) throw new Error('Failed to lookup taxonomy from GBIF');
  return res.json();
}

export async function batchResolveTaxonomy(projectId: string): Promise<{ data: { resolved_count: number; failures: number; details: unknown[] } }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/taxonomy/batch-resolve`, {
    method: 'POST',
    headers
  });
  if (!res.ok) throw new Error('Failed to batch resolve taxonomy');
  return res.json();
}

// ---------------------------------------------------------------------------
// Phase 3: Camera Station Health & Passive Telemetry
// ---------------------------------------------------------------------------

export interface CameraHealthMetrics {
  camera_id: string;
  camera_name: string;
  battery_percent: number;
  battery_type: 'Lithium' | 'Alkaline' | 'NiMH';
  battery_install_date: string;
  photo_count_since_battery: number;
  sd_card_capacity_gb: number;
  storage_used_gb: number;
  storage_used_percent: number;
  estimated_photos_remaining: number;
  last_serviced_at: string;
  maintenance_interval_days: number;
  days_since_service: number;
  days_until_due: number;
  service_status: 'healthy' | 'due_soon' | 'overdue';
  hardware_notes?: string | null;
}

export interface FleetHealthAlert {
  camera_id: string;
  camera_name: string;
  severity: 'critical' | 'warning';
  type: 'battery' | 'storage' | 'service';
  message: string;
}

export interface FleetHealthOverview {
  total_stations: number;
  healthy_count: number;
  due_soon_count: number;
  overdue_count: number;
  average_battery_percent: number;
  total_storage_used_gb: number;
  total_storage_capacity_gb: number;
  storage_used_percent: number;
  alerts: FleetHealthAlert[];
  stations: CameraHealthMetrics[];
}

export interface CameraMaintenanceLog {
  id: string;
  camera_id: string;
  project_id: string;
  performed_by: string | null;
  performed_by_name: string | null;
  performed_at: string;
  action_type: 'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection';
  battery_level_before: number | null;
  battery_type: string | null;
  sd_card_status: string | null;
  notes: string | null;
  created_at: string;
}

export async function fetchFleetHealth(projectId: string): Promise<FleetHealthOverview> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/fleet-health`, { headers });
  if (!res.ok) throw new Error('Failed to fetch fleet health telemetry');
  const body = await res.json();
  return body.data;
}

export async function fetchCameraHealth(projectId: string, cameraId: string): Promise<CameraHealthMetrics> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/${cameraId}/health`, { headers });
  if (!res.ok) throw new Error('Failed to fetch camera station health');
  const body = await res.json();
  return body.data;
}

export async function logCameraMaintenance(
  projectId: string,
  cameraId: string,
  payload: {
    action_type: 'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection';
    battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
    battery_level_before?: number;
    sd_card_status?: string;
    notes?: string;
  }
): Promise<{ maintenance_log: CameraMaintenanceLog | null; camera: Camera }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/${cameraId}/maintenance`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? body?.error ?? 'Failed to log maintenance');
  }
  const body = await res.json();
  return body.data;
}

export async function fetchCameraMaintenanceLogs(projectId: string, cameraId: string): Promise<CameraMaintenanceLog[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/cameras/${cameraId}/maintenance-logs`, { headers });
  if (!res.ok) throw new Error('Failed to fetch camera maintenance history');
  const body = await res.json();
  return body.data ?? [];
}

// ---------------------------------------------------------------------------
// Phase 3: Scientific Audit Lineage & ESG Provenance Certificate
// ---------------------------------------------------------------------------

export interface SightingAuditEntry {
  id: string;
  sighting_id: string;
  project_id: string;
  user_id: string | null;
  user_email: string | null;
  action: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  reason: string | null;
  timestamp: string;
}

export interface ProvenanceCertificate {
  certificate_id: string;
  issued_at: string;
  standard: string;
  project: {
    id: string;
    name: string;
    description?: string | null;
    created_at: string;
    bounding_box?: {
      min_lat: number;
      max_lat: number;
      min_lng: number;
      max_lng: number;
    } | null;
  };
  telemetry_summary: {
    camera_stations_count: number;
    total_sightings: number;
    verified_sightings: number;
    verification_rate_percent: number;
    empty_frames_count: number;
    human_activity_screenings: number;
    date_range: {
      earliest_capture: string | null;
      latest_capture: string | null;
    };
  };
  biodiversity_inventory: {
    species_richness: number;
    species_list: Array<{
      scientific_name: string;
      common_name: string;
      conservation_status?: string | null;
      verified_records: number;
    }>;
  };
  scientific_lineage: {
    total_human_audits: number;
    unique_peer_verifiers: number;
    tamper_proof_audit_active: boolean;
  };
  cryptographic_verification: {
    algorithm: 'SHA-256';
    provenance_hash: string;
    canonical_payload_bytes: number;
    verification_instructions: string;
  };
  disclaimer: string;
}

export async function fetchSightingAuditTrail(projectId: string, sightingId: string): Promise<SightingAuditEntry[]> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/${sightingId}/audit-trail`, { headers });
  if (!res.ok) throw new Error('Failed to fetch sighting audit lineage');
  const body = await res.json();
  return body.data ?? [];
}

export async function fetchProvenanceCertificate(projectId: string): Promise<ProvenanceCertificate> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/projects/${projectId}/provenance-certificate`, { headers });
  if (!res.ok) throw new Error('Failed to generate provenance certificate');
  const body = await res.json();
  return body.data;
}

// ---------------------------------------------------------------------------
// GDPR / DPDP Data Subject Rights (Personal Export & Account Deletion)
// ---------------------------------------------------------------------------

export async function exportPersonalData(): Promise<Blob> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/users/me/export`, { headers });
  if (!res.ok) throw new Error('Failed to export personal data');
  return res.blob();
}

export async function deleteMyAccount(confirm: string): Promise<{ success: boolean; message: string }> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${getApiUrl()}/users/me`, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ confirm }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error?.message ?? 'Failed to delete account');
  }
  return res.json();
}



