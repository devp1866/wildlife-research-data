import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, sort } = req.query;

    const selectString = tags 
      ? `*, species ( common_name, scientific_name ), sighting_tags!inner ( tag_id )`
      : `*, species ( common_name, scientific_name ), sighting_tags ( tag_id )`;

    let query = supabase
      .from('sightings')
      .select(selectString)
      .eq('project_id', projectId);

    if (folder) {
      // String 'null' means root folder
      if (folder === 'null') {
        query = query.is('folder_id', null);
      } else {
        query = query.eq('folder_id', folder as string);
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',');
      query = query.in('sighting_tags.tag_id', tagIds);
    }

    // Default sort by timestamp desc
    if (sort === 'date_asc') {
      query = query.order('timestamp', { ascending: true });
    } else if (sort === 'species') {
      // Note: Foreign key sort is complex in PostgREST, we sort by species_id for simplicity or handle it post-query
      query = query.order('species_id', { ascending: true });
    } else {
      query = query.order('timestamp', { ascending: false });
    }

    const { data, error } = await query;
    if (error) throw error;
    
    // Transform to remove the internal sighting_tags relation from output
    const formattedData = data.map(s => {
      const { sighting_tags, ...rest } = s;
      return {
        ...rest,
        tags: sighting_tags.map((st: any) => st.tag_id)
      };
    });

    res.json({ data: formattedData });
  } catch (error) {
    next(error);
  }
};

export const createManualSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { species_id, folder_id, location, timestamp, notes, tags } = req.body;
    
    let locationPoint = null;
    if (location && location.lat && location.lng) {
      locationPoint = `POINT(${location.lng} ${location.lat})`;
    }

    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        species_id: species_id || null,
        folder_id: folder_id || null,
        location: locationPoint,
        timestamp: timestamp || new Date().toISOString(),
        notes,
        status: 'verified' // manual field observations are verified
      })
      .select()
      .single();
      
    if (error) throw error;

    if (tags && Array.isArray(tags) && tags.length > 0) {
      const tagInserts = tags.map(tag_id => ({ sighting_id: sighting.id, tag_id }));
      const { error: tagError } = await supabase.from('sighting_tags').insert(tagInserts);
      if (tagError) throw tagError;
    }

    res.status(201).json({ data: sighting });
  } catch (error) {
    next(error);
  }
};

export const assignTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const { tagId } = req.body;
    
    const { error } = await supabase
      .from('sighting_tags')
      .insert({ sighting_id: sightingId, tag_id: tagId });
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const removeTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId, tagId } = req.params;
    const { error } = await supabase
      .from('sighting_tags')
      .delete()
      .eq('sighting_id', sightingId)
      .eq('tag_id', tagId);
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
