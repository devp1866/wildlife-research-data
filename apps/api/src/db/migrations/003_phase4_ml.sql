-- Migration 003: Add ML-related fields to sightings table
-- Phase 4: ML Service Integration
-- 
-- Adds columns needed for:
--   - Human verification tracking (verified_by, verified_at)
--   - ML status 'processing' and 'ml_failed' are handled by the existing
--     status enum if it was defined with all values in 002_core_crud.sql.
--     If the enum needs extending, that ALTER is included below.
--
-- Run this in the Supabase SQL editor.

-- Extend the sightings status enum to include all Phase 4 values.
-- Safe to run even if some values already exist (DO $$ handles gracefully).
DO $$
BEGIN
    -- Add 'processing' if missing
    BEGIN
        ALTER TYPE sighting_status ADD VALUE IF NOT EXISTS 'processing';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    -- Add 'ml_failed' if missing
    BEGIN
        ALTER TYPE sighting_status ADD VALUE IF NOT EXISTS 'ml_failed';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    -- Add 'auto_tagged' if missing
    BEGIN
        ALTER TYPE sighting_status ADD VALUE IF NOT EXISTS 'auto_tagged';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    -- Add 'empty' if missing
    BEGIN
        ALTER TYPE sighting_status ADD VALUE IF NOT EXISTS 'empty';
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
END $$;

-- Add verified_by (UUID ref to the user who verified the sighting)
ALTER TABLE public.sightings
    ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Add verified_at (timestamp when the sighting was verified)
ALTER TABLE public.sightings
    ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
