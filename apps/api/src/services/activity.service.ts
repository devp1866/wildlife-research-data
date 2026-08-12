import { supabase } from '../db/supabase';

export const logActivity = async (
  projectId: string,
  userId: string,
  action: string,
  targetType: string,
  targetId?: string
) => {
  try {
    const { error } = await supabase
      .from('activity_log')
      .insert({
        project_id: projectId,
        user_id: userId,
        action,
        target_type: targetType,
        target_id: targetId
      });

    if (error) {
      console.error('Failed to log activity:', error);
    }
  } catch (err) {
    console.error('Error in logActivity:', err);
  }
};
