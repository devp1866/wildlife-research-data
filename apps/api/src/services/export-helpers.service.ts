import { supabase } from '../db/supabase';
import { uploadObject } from './storage.service';

export async function saveExportDocument(
  projectId: string,
  userId: string | undefined,
  fileKey: string,
  filename: string,
  mimeType: string,
  buffer: Buffer
): Promise<void> {
  await uploadObject(fileKey, buffer, mimeType);
  let exportFolderId: string | null = null;
  const { data: existingFolder } = await supabase
    .from('folders')
    .select('id')
    .eq('project_id', projectId)
    .ilike('name', 'Export')
    .is('parent_folder_id', null)
    .maybeSingle();

  if (existingFolder) {
    exportFolderId = existingFolder.id;
  } else {
    const { data: newFolder } = await supabase
      .from('folders')
      .insert({
        project_id: projectId,
        name: 'Export',
        parent_folder_id: null,
        created_by: userId || null,
      })
      .select('id')
      .single();
    if (newFolder) exportFolderId = newFolder.id;
  }

  await supabase.from('documents').insert({
    project_id: projectId,
    folder_id: exportFolderId,
    s3_object_key: fileKey,
    filename,
    file_type: mimeType,
    file_size: buffer.length,
    uploaded_by: userId || null,
  });
}
