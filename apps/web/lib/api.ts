import { supabase } from './supabase-client';

const API_URL = 'http://localhost:3001/api';

export async function getAuthHeaders() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');
  
  return {
    'Authorization': `Bearer ${session.access_token}`,
    'Content-Type': 'application/json'
  };
}

export async function fetchProjects() {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects`, { headers });
  if (!res.ok) {
    const text = await res.text();
    console.error('Projects Error:', text);
    throw new Error('Failed to fetch projects: ' + text);
  }
  return res.json();
}

export async function fetchFolders(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects/${projectId}/folders`, { headers });
  if (!res.ok) throw new Error('Failed to fetch folders');
  return res.json();
}

export async function fetchTags(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects/${projectId}/tags`, { headers });
  if (!res.ok) throw new Error('Failed to fetch tags');
  return res.json();
}

export async function fetchSightings(projectId: string, folderId?: string, tagId?: string) {
  const headers = await getAuthHeaders();
  
  const params = new URLSearchParams();
  if (folderId) params.append('folder', folderId);
  if (tagId) params.append('tags', tagId);
  
  const qs = params.toString();
  const url = `${API_URL}/projects/${projectId}/sightings${qs ? `?${qs}` : ''}`;
  
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('Failed to fetch sightings');
  return res.json();
}

export async function createManualSighting(projectId: string, data: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects/${projectId}/sightings`, {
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

export async function fetchNeedsReview(projectId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects/${projectId}/sightings/needs-review`, { headers });
  if (!res.ok) throw new Error('Failed to fetch needs-review sightings');
  return res.json();
}

export async function verifySighting(projectId: string, sightingId: string, correctedSpecies?: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_URL}/projects/${projectId}/sightings/${sightingId}/verify`, {
    method: 'POST',
    headers,
    body: JSON.stringify(correctedSpecies ? { corrected_species: correctedSpecies } : {}),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Failed to verify sighting');
  }
  return res.json();
}

