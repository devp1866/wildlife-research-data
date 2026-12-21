/**
 * sightings.controller.ts — Re-export barrel for split sighting modules.
 * Keeps route and test imports backward compatible while keeping every module < 500 lines.
 */

export * from './sightings/sightings-query.controller';
export * from './sightings/sightings-upload.controller';
export * from './sightings/sightings-legacy-upload.controller';
export * from './sightings/sightings-review.controller';
export * from './sightings/sightings-tags.controller';
export * from './sightings/sightings-ml.controller';
export * from './sightings/sightings-export.controller';
