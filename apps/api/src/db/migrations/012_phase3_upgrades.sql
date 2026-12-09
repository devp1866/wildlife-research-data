-- 012_phase3_upgrades.sql
-- Run in Supabase SQL editor for Phase 3 International Showcase Upgrades
-- Features: Passive Camera Station Lifecycle Health & Immutable Scientific Audit Lineage

-- 1. Camera Station Lifecycle & Passive Telemetry Columns
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS last_serviced_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS battery_install_date TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS battery_type TEXT DEFAULT 'Lithium';
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS sd_card_capacity_gb INTEGER DEFAULT 32;
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS maintenance_interval_days INTEGER DEFAULT 60;
ALTER TABLE public.cameras ADD COLUMN IF NOT EXISTS hardware_notes TEXT;

-- 2. Camera Field Maintenance Logs Table
CREATE TABLE IF NOT EXISTS public.camera_maintenance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  camera_id UUID NOT NULL REFERENCES public.cameras(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  performed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  performed_by_name TEXT,
  performed_at TIMESTAMPTZ DEFAULT now(),
  action_type TEXT NOT NULL, -- 'battery_change', 'sd_swap', 'lens_cleaning', 'relocation', 'general_inspection'
  battery_level_before INTEGER,
  battery_type TEXT,
  sd_card_status TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_camera_maintenance_camera_date 
  ON public.camera_maintenance_logs (camera_id, performed_at DESC);

CREATE INDEX IF NOT EXISTS idx_camera_maintenance_project_date 
  ON public.camera_maintenance_logs (project_id, performed_at DESC);

-- 3. Sighting Scientific Audit Logs Table (Immutable Data Lineage)
CREATE TABLE IF NOT EXISTS public.sighting_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  user_email TEXT,
  action TEXT NOT NULL, -- 'verify_species', 'correct_species', 'staff_triage', 'update_notes', 'update_location', 'rescan_ml'
  previous_state JSONB,
  new_state JSONB,
  reason TEXT,
  timestamp TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sighting_audit_sighting_timestamp 
  ON public.sighting_audit_logs (sighting_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_sighting_audit_project_timestamp 
  ON public.sighting_audit_logs (project_id, timestamp DESC);

-- 4. Enable RLS so direct anon/authenticated PostgREST queries are blocked by default
ALTER TABLE public.camera_maintenance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_audit_logs ENABLE ROW LEVEL SECURITY;
