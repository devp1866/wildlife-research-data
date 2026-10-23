import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { resolveTaxonomy, batchResolveDatabaseSpecies } from '../services/taxonomy.service';

/**
 * GET /projects/:projectId/taxonomy/lookup?name=tiger
 * Live GBIF taxonomy lookup with IUCN Red List verification
 */
export const lookupTaxonomy = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { name } = req.query;
    if (!name || typeof name !== 'string') {
      return res.status(400).json({ error: { message: 'Species query param "name" is required' } });
    }

    const taxonomy = await resolveTaxonomy(name);
    res.json({ data: taxonomy });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /projects/:projectId/taxonomy/batch-resolve
 * Scans all species in the database and resolves missing scientific names / IUCN statuses via GBIF
 */
export const batchResolveTaxonomy = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const result = await batchResolveDatabaseSpecies();
    res.json({
      success: true,
      message: `Scanned ${result.scanned} species, enriched ${result.enriched} via GBIF Backbone Taxonomy & IUCN Red List`,
      data: result,
    });
  } catch (err) {
    next(err);
  }
};
