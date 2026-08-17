import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { uploadObject, getPresignedDownloadUrl, deleteFile } from '../services/storage.service';
import crypto from 'crypto';
import path from 'path';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // xlsx
  'application/vnd.ms-excel', // xls
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/msword', // doc
  'text/csv', // csv
  'application/csv', // csv (alternative MIME some browsers send)
]);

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
        query = query.eq('folder_id', folder as string);
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',');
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
      return res.status(422).json({ error: { code: 'INVALID_FILE_TYPE', message: `Unsupported file type: ${file.mimetype}` } });
    }

    const ext = path.extname(file.originalname);
    const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}${ext}`;

    await uploadObject(fileKey, file.buffer, file.mimetype);

    const { data, error } = await supabase
      .from('documents')
      .insert({
        project_id: projectId,
        folder_id: folder_id || null,
        s3_object_key: fileKey,
        filename: file.originalname,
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
    const { documentId } = req.params;
    const { data, error } = await supabase
      .from('documents')
      .select('s3_object_key, filename')
      .eq('id', documentId)
      .single();

    if (error || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    // Pass the original filename to getPresignedDownloadUrl so it can set Content-Disposition
    const url = await getPresignedDownloadUrl(data.s3_object_key, data.filename);
    res.json({ url });
  } catch (error) {
    next(error);
  }
};

export const getDocumentContent = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { documentId } = req.params;
    const { data, error } = await supabase
      .from('documents')
      .select('s3_object_key, filename')
      .eq('id', documentId)
      .single();

    if (error || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    const { getObjectBuffer } = require('../services/storage.service');
    const buffer = await getObjectBuffer(data.s3_object_key);
    
    // Set appropriate headers for the browser to read or download
    res.setHeader('Content-Disposition', `inline; filename="${data.filename}"`);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

export const updateDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { documentId } = req.params;
    const { filename, folder_id } = req.body;

    const updates: any = {};
    if (filename !== undefined) updates.filename = filename;
    if (folder_id !== undefined) updates.folder_id = folder_id;

    if (Object.keys(updates).length === 0) {
      return res.json({ success: true });
    }

    const { data, error } = await supabase
      .from('documents')
      .update(updates)
      .eq('id', documentId)
      .select()
      .single();

    if (error) throw error;
    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const deleteDocument = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { documentId } = req.params;
    
    const { data, error: fetchError } = await supabase
      .from('documents')
      .select('s3_object_key')
      .eq('id', documentId)
      .single();

    if (fetchError || !data) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Document not found' } });
    }

    await deleteFile(data.s3_object_key);

    const { error: deleteError } = await supabase
      .from('documents')
      .delete()
      .eq('id', documentId);

    if (deleteError) throw deleteError;

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const assignDocumentTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { documentId } = req.params;
    const { tag_id } = req.body;

    const { error } = await supabase
      .from('document_tags')
      .insert({ document_id: documentId, tag_id });

    if (error && error.code !== '23505') throw error; // Ignore unique constraint violation
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const removeDocumentTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { documentId, tagId } = req.params;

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
