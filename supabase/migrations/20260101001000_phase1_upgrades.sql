-- 010_phase1_upgrades.sql
-- Run in Supabase SQL Editor for Phase 1 International Showcase Upgrades

-- 1. Add Index on species conservation_status for rapid filtering and protection checks
CREATE INDEX IF NOT EXISTS idx_species_conservation_status 
  ON public.species (conservation_status);

-- 2. Add Index on sightings timestamp for high-performance chronological queries
CREATE INDEX IF NOT EXISTS idx_sightings_timestamp 
  ON public.sightings (timestamp DESC);

-- 3. Populate / Update Species with Official Scientific Names & IUCN Red List Statuses
UPDATE public.species SET 
  scientific_name = 'Panthera onca', 
  conservation_status = 'NT',
  updated_at = now() 
WHERE LOWER(common_name) = 'jaguar';

UPDATE public.species SET 
  scientific_name = 'Sus scrofa', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'wild boar';

UPDATE public.species SET 
  scientific_name = 'Odocoileus virginianus', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'white-tailed deer';

UPDATE public.species SET 
  scientific_name = 'Cervus elaphus', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'red deer';

UPDATE public.species SET 
  scientific_name = 'Hyaena hyaena', 
  conservation_status = 'NT',
  updated_at = now() 
WHERE LOWER(common_name) = 'striped hyaena';

UPDATE public.species SET 
  scientific_name = 'Crocuta crocuta', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'spotted hyaena';

UPDATE public.species SET 
  scientific_name = 'Hystrix africaeaustralis', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'cape porcupine';

UPDATE public.species SET 
  scientific_name = 'Hystrix brachyura', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'malayan porcupine';

UPDATE public.species SET 
  scientific_name = 'Taurotragus oryx', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'common eland';

UPDATE public.species SET 
  scientific_name = 'Bos taurus', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'domestic cattle';

UPDATE public.species SET 
  scientific_name = 'Canis lupus familiaris', 
  conservation_status = 'LC',
  updated_at = now() 
WHERE LOWER(common_name) = 'domestic dog';

-- 4. Seed Standard Flagship & Sensitive Species for Research Catalog (idempotent)
INSERT INTO public.species (common_name, scientific_name, conservation_status)
SELECT v.common_name, v.scientific_name, v.conservation_status
FROM (VALUES
  ('tiger', 'Panthera tigris', 'EN'),
  ('snow leopard', 'Panthera uncia', 'VU'),
  ('black rhino', 'Diceros bicornis', 'CR'),
  ('asian elephant', 'Elephas maximus', 'EN'),
  ('sunda pangolin', 'Manis javanica', 'CR'),
  ('leopard', 'Panthera pardus', 'VU'),
  ('lion', 'Panthera leo', 'VU'),
  ('cheetah', 'Acinonyx jubatus', 'VU'),
  ('eastern gorilla', 'Gorilla beringei', 'CR')
) AS v(common_name, scientific_name, conservation_status)
WHERE NOT EXISTS (
  SELECT 1 FROM public.species s WHERE LOWER(s.common_name) = v.common_name
);
