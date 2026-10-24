-- 014_phase2_realtime_setup.sql
-- Enables Supabase Realtime publication on sightings for instantaneous live updates
-- Run this in the Supabase SQL Editor

-- Enable realtime replication for sightings table
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' 
      AND schemaname = 'public' 
      AND tablename = 'sightings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sightings;
  END IF;
END $$;

-- Set replica identity to FULL so UPDATE events carry both old and new record states
ALTER TABLE public.sightings REPLICA IDENTITY FULL;
