-- Migration: Lead magnet "Le kit de l'allié orientation" (page /parents)
-- Run manually in the Supabase SQL editor.
-- RLS enabled with NO anon/authenticated policies: service_role only.

BEGIN;

CREATE TABLE IF NOT EXISTS public.parent_kit_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  marketing_consent BOOLEAN NOT NULL DEFAULT false,
  consent_text TEXT,
  source TEXT NOT NULL DEFAULT 'parents_page',
  download_count INTEGER NOT NULL DEFAULT 1,
  email_sent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_kit_leads_email_lower
  ON public.parent_kit_leads (lower(email));

CREATE INDEX IF NOT EXISTS idx_parent_kit_leads_created_at
  ON public.parent_kit_leads (created_at DESC, id DESC);

ALTER TABLE public.parent_kit_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.parent_kit_leads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.parent_kit_leads TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
