import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { computeSequencesForProject, clearSequencesForProject } from '../services/sequence.service';

/**
 * POST /projects/:projectId/sequences/recompute
 * Recomputes burst sequences and biological encounter independence across all sightings.
 */
export const recomputeSequences = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { burstThresholdSec, independenceThresholdMin } = req.body || {};

    const result = await computeSequencesForProject(projectId, {
      burstThresholdSec: burstThresholdSec ? Number(burstThresholdSec) : undefined,
      independenceThresholdMin: independenceThresholdMin ? Number(independenceThresholdMin) : undefined,
    });

    res.json({
      success: true,
      message: `Processed ${result.totalProcessed} sightings into ${result.totalSequences} burst sequences (${result.independentEncounters} independent encounters)`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /projects/:projectId/sequences/clear
 * Clears/undoes all burst sequence metadata across sightings in the project.
 */
export const clearSequences = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const result = await clearSequencesForProject(projectId);

    res.json({
      success: true,
      message: `Cleared burst sequences from ${result.cleared} sightings`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};
