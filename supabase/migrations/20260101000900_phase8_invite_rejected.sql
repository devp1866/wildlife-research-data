-- Phase 8: Add 'rejected' to invitations status enum and fix the constraint
-- This adds the missing 'rejected' status per Architecture.md §3.10

-- Drop the existing constraint and recreate with 'rejected' included
ALTER TABLE public.invitations
  DROP CONSTRAINT IF EXISTS invitations_status_check;

ALTER TABLE public.invitations
  ADD CONSTRAINT invitations_status_check
  CHECK (status IN ('pending', 'accepted', 'rejected', 'expired', 'revoked'));
