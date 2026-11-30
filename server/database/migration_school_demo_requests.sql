-- Migration: Demandes de démo écoles (page publique /espace-ecoles)
-- Optionnelle : l'envoi de notification email fonctionne même sans cette table,
-- mais l'appliquer conserve un historique privé des demandes dans Supabase.

BEGIN;

CREATE TABLE IF NOT EXISTS public.school_demo_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_name TEXT NOT NULL,
  contact_first_name TEXT NOT NULL,
  contact_last_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_school_demo_requests_created_at
  ON public.school_demo_requests (created_at DESC, id DESC);

ALTER TABLE public.school_demo_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_demo_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.school_demo_requests TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
