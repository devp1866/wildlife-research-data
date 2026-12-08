import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { uploadObject, getPresignedDownloadUrl, getObjectBuffer, deleteFile } from '../services/storage.service';
import crypto from 'crypto';
import {
  assertResourceInProject,
  assertValidUuid,
  buildContentDisposition,
  SAFE_DOCUMENT_EXT,
  sanitizeFilename,
  validateMagicBytes,
} from '../utils/security';

const ALLOWED_MIME_TYPES = new Set(Object.keys(SAFE_DOCUMENT_EXT));

export const getDocuments = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, sort } = req.query;

    const selectString = tags 
      ? `*, document_tags!inner ( tag_id )`
      : `*, document_tags ( tag_id )`;

    let query = supabase
      .from('documents')
      .select(selectString)
      .eq('project_id', projectId);

    if (folder) {
      if (folder === 'null') {
        query = query.is('folder_id', null);
      } else {
        assertValidUuid(folder, 'folder');
        query = query.eq('folder_id', folder as string);
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',').filter(Boolean);
      tagIds.forEach(t => assertValidUuid(t, 'tagId'));
      const { data: documentTagsData } = await supabase
        .from('document_tags')
        .select('document_id')
        .in('tag_id', tagIds);
      
      const ids = documentTagsData?.map(dt => dt.document_id) || [];
      if (ids.length > 0) {
        query = query.in('id', ids);
      } else {
        query = query.eq('id', '00000000-0000-0000-0000-000000000000');
      }
    }

    if (sort === 'date_asc') {
      query = query.order('uploaded_at', { ascending: true });
    } else if (sort === 'date_desc' || !sort) {
      query = query.order('uploaded_at', { ascending: false });
    } else if (sort === 'type_asc') {
      query = query.order('file_type', { ascending: true });
    } else if (sort === 'type_desc') {
      query = query.order('file_type', { ascending: false });
    } else if (sort === 'name_asc') {
      query = query.order('filename', { ascending: true });
    } else if (sort === 'name_desc') {
      query = query.order('filename', { ascending: false });
    }

    const { data, error } = await query;
    if (error) throw error;

    const formattedData = data.map(d => {
      const { document_tags, ...rest } = d;
      return {
        ...rest,
        tags: document_tags ? document_tags.map((t: any) => t.tag_id) : []
      };
    });

    res.json(formattedData);
  } catch (error) {
    next(error);
  }
};

export const uploadDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder_id } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: { code: 'NO_FILE', message: 'No file provided' } });
    }

    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return res.status(422).json({ error: { code: 'INVALID_FILE_TYPE', message: 'Unsupported document file type' } });
    }

    if (!validateMagicBytes(file.buffer, file.mimetype, 'document', file.originalname)) {
      return res.status(422).json({
        error: {
          code: 'INVALID_FILE_SIGNATURE',
          message: 'File content does not match its declared document type.',
        },
      });
    }

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }

    const safeExt = SAFE_DOCUMENT_EXT[file.mimetype] || '';
    const safeDisplayName = sanitizeFilename(file.originalname);
    const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}${safeExt}`;

    await uploadObject(fileKey, file.buffer, file.mimetype);

    const { data, error } = await supabase
      .from('documents')
      .insert({
        project_id: projectId,
        folder_id: folder_id || null,
        s3_object_key: fileKey,
        filename: safeDisplayName,
        file_type: file.mimetype,
        file_size: file.size,
        uploaded_by: req.user?.id
      })
      .select()
      .single();

    if (error) throw error;

    res.status(201).json({ ...data, tags: [] });
  } catch (error) {
    next(error);
  }
};

export const getDocumentDownloadUrl = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId } = req.params;
    assertValidUuid(documentId, 'documentId');

    const { data, error } = await supabase
      .from('documents')
      .select('s3_object_key, filename')
      .eq('id', documentId)
      .eq('project_id', projectId)
      .single();

    if (error || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    const url = await getPresignedDownloadUrl(data.s3_object_key, sanitizeFilename(data.filename));
    res.json({ url });
  } catch (error) {
    next(error);
  }
};

export const getDocumentContent = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId } = req.params;
    assertValidUuid(documentId, 'documentId');

    const { data, error } = await supabase
      .from('documents')
      .select('s3_object_key, filename, file_type')
      .eq('id', documentId)
      .eq('project_id', projectId)
      .single();

    if (error || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    const buffer = await getObjectBuffer(data.s3_object_key);
    const safeType = ALLOWED_MIME_TYPES.has(data.file_type) ? data.file_type : 'application/octet-stream';

    res.setHeader('Content-Type', safeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', buildContentDisposition('inline', data.filename));
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const updateDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId } = req.params;
    assertValidUuid(documentId, 'documentId');
    const { filename, folder_id } = req.body;

    const updates: Record<string, unknown> = {};
    if (filename !== undefined) {
      if (typeof filename !== 'string' || !filename.trim()) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Filename cannot be empty' } });
      }
      updates.filename = sanitizeFilename(filename);
    }
    if (folder_id !== undefined) {
      if (folder_id !== null) {
        await assertResourceInProject('folders', folder_id, projectId, 'Folder');
      }
      updates.folder_id = folder_id;
    }

    if (Object.keys(updates).length === 0) {
      return res.json({ success: true });
    }

    const { data, error } = await supabase
      .from('documents')
      .update(updates)
      .eq('id', documentId)
      .eq('project_id', projectId)
      .select()
      .single();

    if (error || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }
    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const deleteDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId } = req.params;
    assertValidUuid(documentId, 'documentId');
    
    const { data, error: fetchError } = await supabase
      .from('documents')
      .select('s3_object_key')
      .eq('id', documentId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', documentId)
      .eq('project_id', projectId);

    if (deleteError) throw deleteError;

    // Delete S3 object after DB record deletion succeeds
    await deleteFile(data.s3_object_key);

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const assignDocumentTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId } = req.params;
    const { tag_id } = req.body;

    await Promise.all([
      assertResourceInProject('documents', documentId, projectId, 'Document'),
      assertResourceInProject('tags', tag_id, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('document_tags')
      .insert({ document_id: documentId, tag_id });

    if (error && error.code !== '23505') throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const removeDocumentTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, documentId, tagId } = req.params;

    await Promise.all([
      assertResourceInProject('documents', documentId, projectId, 'Document'),
      assertResourceInProject('tags', tagId, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('document_tags')
      .delete()
      .match({ document_id: documentId, tag_id: tagId });

    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
