BEGIN;

CREATE TABLE IF NOT EXISTS public.email_automations (
  id text PRIMARY KEY CHECK (id IN ('welcome', 'selection_recap', 'school_lead_invite')),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT false,
  enabled_at timestamptz,
  delay_minutes integer NOT NULL DEFAULT 30 CHECK (delay_minutes BETWEEN 0 AND 10080),
  send_window_start time NOT NULL DEFAULT time '08:00',
  send_window_end time NOT NULL DEFAULT time '20:00',
  timezone text NOT NULL DEFAULT 'Europe/Paris' CHECK (timezone = 'Europe/Paris'),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 180),
  preheader text NOT NULL DEFAULT '',
  intro_text text NOT NULL DEFAULT '',
  cta_label text NOT NULL DEFAULT '',
  content jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(content) = 'object'),
  last_tested_at timestamptz,
  last_tested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_test_message_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (send_window_start < send_window_end)
);

CREATE TABLE IF NOT EXISTS public.email_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  automation_id text NOT NULL REFERENCES public.email_automations(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  trigger_key text NOT NULL CHECK (length(trigger_key) BETWEEN 1 AND 500),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  selection_hash text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'processing', 'expanded', 'completed', 'skipped', 'failed', 'cancelled')),
  due_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  locked_by text,
  last_error_code text,
  last_error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (automation_id, trigger_key)
);

CREATE TABLE IF NOT EXISTS public.email_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.email_runs(id) ON DELETE CASCADE,
  recipient_type text NOT NULL CHECK (recipient_type IN ('student', 'school')),
  recipient_email text,
  recipient_key text NOT NULL,
  recipient_name text,
  idempotency_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'processing', 'retry', 'sent', 'delivered', 'failed', 'uncertain', 'skipped', 'cancelled')),
  due_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_at timestamptz,
  locked_by text,
  provider_message_id text,
  last_provider_event text,
  last_provider_event_at timestamptz,
  last_error_code text,
  last_error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  completed_at timestamptz,
  UNIQUE (run_id, recipient_type, recipient_key),
  UNIQUE (idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.email_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  delivery_id uuid NOT NULL REFERENCES public.email_deliveries(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  provider_event_id text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_event_id)
);

CREATE TABLE IF NOT EXISTS public.email_preferences (
  email text PRIMARY KEY,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  unsubscribed boolean NOT NULL DEFAULT false,
  unsubscribed_at timestamptz,
  source text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email = lower(trim(email))),
  CHECK (unsubscribed OR unsubscribed_at IS NULL)
);

CREATE TABLE IF NOT EXISTS public.email_tracked_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id uuid NOT NULL REFERENCES public.email_deliveries(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  purpose text NOT NULL,
  label text NOT NULL,
  target_url text NOT NULL,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  click_count integer NOT NULL DEFAULT 0 CHECK (click_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (delivery_id, purpose, label)
);

ALTER TABLE public.email_automations
  ADD COLUMN IF NOT EXISTS content jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'email_automations_content_object'
      AND conrelid = 'public.email_automations'::regclass
  ) THEN
    ALTER TABLE public.email_automations
      ADD CONSTRAINT email_automations_content_object
      CHECK (jsonb_typeof(content) = 'object');
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS email_runs_due_idx
  ON public.email_runs(status, due_at, created_at);
CREATE INDEX IF NOT EXISTS email_runs_user_created_idx
  ON public.email_runs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS email_deliveries_due_idx
  ON public.email_deliveries(status, due_at, created_at);
CREATE INDEX IF NOT EXISTS email_deliveries_run_idx
  ON public.email_deliveries(run_id, created_at);
CREATE INDEX IF NOT EXISTS email_deliveries_provider_idx
  ON public.email_deliveries(provider_message_id)
  WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_events_delivery_idx
  ON public.email_events(delivery_id, occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS email_tracked_links_delivery_idx
  ON public.email_tracked_links(delivery_id, purpose);

ALTER TABLE public.email_automations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_tracked_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_automations, public.email_runs, public.email_deliveries,
  public.email_events, public.email_preferences, public.email_tracked_links
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.email_automations, public.email_runs,
  public.email_deliveries, public.email_events, public.email_preferences,
  public.email_tracked_links TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.email_events_id_seq TO service_role;

INSERT INTO public.email_automations (
  id, name, description, delay_minutes, subject, preheader, intro_text, cta_label
) VALUES
  (
    'welcome',
    'Bienvenue après inscription',
    'Remercie chaque nouvel utilisateur inscrit sur Zélia.',
    30,
    'Bienvenue sur Zélia 👋',
    'Ton espace d’orientation Zélia est prêt.',
    'Merci de nous avoir rejoint. Ton espace est prêt pour t’aider à transformer tes envies en pistes concrètes.',
    'Découvrir mon espace Zélia'
  ),
  (
    'selection_recap',
    'Formations sélectionnées',
    'Rappelle les formations confirmées et ajoute deux partenaires recommandés.',
    60,
    'Tes formations retenues sur Zélia',
    'Retrouve les formations que tu as sélectionnées et nos pistes partenaires.',
    'Tu peux retrouver ici les formations qui t’intéressent, avec deux pistes partenaires adaptées à ton profil.',
    'Revoir mes formations'
  ),
  (
    'school_lead_invite',
    'Nouveau lead potentiel pour une école',
    'Informe une école du catalogue national qu’un élève s’intéresse à ses formations.',
    15,
    'Un futur étudiant s’intéresse à votre établissement',
    'Un élève a sélectionné une formation de votre établissement sur Zélia.',
    'Un élève a retenu une ou plusieurs formations de votre établissement sur Zélia. Ouvrez votre espace écoles pour suivre ce nouveau lead.',
    'Créer mon espace écoles'
  )
ON CONFLICT (id) DO NOTHING;

UPDATE public.email_automations
SET content = jsonb_build_object(
  'badge', 'Mon espace Zélia',
  'headline', 'Bienvenue sur Zélia.',
  'cardText', 'Tes réponses, ton bilan et tes formations sont regroupés dans le même espace. Tu peux avancer à ton rythme et revenir quand tu le souhaites.',
  'closingText', '',
  'unsubscribeText', 'Tu ne souhaites plus recevoir les emails automatiques Zélia ?',
  'footerNote', 'Vous recevez cet email suite à la création de votre espace Zélia.'
)
WHERE id = 'welcome' AND content = '{}'::jsonb;

UPDATE public.email_automations
SET content = jsonb_build_object(
  'badge', 'Tes choix',
  'headline', 'Tes formations sont bien retenues.',
  'selectionsHeading', 'Tes formations retenues',
  'partnersHeading', 'Deux pistes partenaires pour toi',
  'singlePartnerHeading', 'Une autre piste partenaire',
  'linkLabel', 'Voir la formation',
  'closingText', 'Tu peux modifier tes choix dans ton espace.',
  'unsubscribeText', 'Pour ne plus recevoir ces emails :',
  'footerNote', 'Vous recevez cet email suite à la confirmation de vos formations sur Zélia.'
)
WHERE id = 'selection_recap' AND content = '{}'::jsonb;

UPDATE public.email_automations
SET content = jsonb_build_object(
  'badge', 'Nouveau signal d’intérêt',
  'headline', 'Un élève s’intéresse à {{schoolName}}',
  'privacyText', 'Pour protéger la confidentialité, les coordonnées du jeune ne sont pas incluses dans cet email. Elles sont accessibles uniquement depuis l’espace écoles après validation de votre accès.',
  'unsubscribeText', 'Cet établissement ne souhaite plus recevoir ces notifications ?',
  'footerNote', 'Notification envoyée par Zélia au contact public de votre établissement.'
)
WHERE id = 'school_lead_invite' AND content = '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.email_schedule_due(
  p_trigger_at timestamptz,
  p_delay_minutes integer,
  p_window_start time,
  p_window_end time,
  p_timezone text
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  candidate timestamptz := coalesce(p_trigger_at, now()) + make_interval(mins => p_delay_minutes);
  local_candidate timestamp;
BEGIN
  IF p_delay_minutes IS NULL OR p_delay_minutes < 0 OR p_delay_minutes > 10080 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_DELAY' USING ERRCODE = '22023';
  END IF;
  IF p_timezone <> 'Europe/Paris' OR p_window_start >= p_window_end THEN
    RAISE EXCEPTION 'INVALID_EMAIL_WINDOW' USING ERRCODE = '22023';
  END IF;

  local_candidate := candidate AT TIME ZONE p_timezone;
  IF local_candidate::time < p_window_start THEN
    local_candidate := local_candidate::date + p_window_start;
  ELSIF local_candidate::time > p_window_end THEN
    local_candidate := (local_candidate::date + 1) + p_window_start;
  END IF;
  RETURN local_candidate AT TIME ZONE p_timezone;
END;
$$;

CREATE OR REPLACE FUNCTION public.email_enqueue_welcome(p_user uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  created_id uuid;
BEGIN
  INSERT INTO public.email_runs(
    automation_id, user_id, trigger_key, payload, due_at
  )
  SELECT
    automation.id,
    account.id,
    'registration:' || account.id::text,
    jsonb_build_object(
      'email', account.email,
      'firstName', coalesce(nullif(profile.first_name, ''), account.raw_user_meta_data->>'first_name', ''),
      'registeredAt', account.created_at
    ),
    public.email_schedule_due(
      account.created_at,
      automation.delay_minutes,
      automation.send_window_start,
      automation.send_window_end,
      automation.timezone
    )
  FROM auth.users account
  LEFT JOIN public.profiles profile ON profile.id = account.id
  CROSS JOIN public.email_automations automation
  WHERE account.id = p_user
    AND automation.id = 'welcome'
    AND automation.enabled
    AND account.email IS NOT NULL
  ON CONFLICT (automation_id, trigger_key) DO NOTHING
  RETURNING id INTO created_id;

  IF created_id IS NULL THEN
    SELECT id INTO created_id
    FROM public.email_runs
    WHERE automation_id = 'welcome'
      AND trigger_key = 'registration:' || p_user::text;
  END IF;
  RETURN created_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.email_reconcile_welcome()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted integer;
BEGIN
  WITH created AS (
    INSERT INTO public.email_runs(
      automation_id, user_id, trigger_key, payload, due_at
    )
    SELECT
      automation.id,
      account.id,
      'registration:' || account.id::text,
      jsonb_build_object(
        'email', account.email,
        'firstName', coalesce(nullif(profile.first_name, ''), account.raw_user_meta_data->>'first_name', ''),
        'registeredAt', account.created_at
      ),
      public.email_schedule_due(
        account.created_at,
        automation.delay_minutes,
        automation.send_window_start,
        automation.send_window_end,
        automation.timezone
      )
    FROM public.email_automations automation
    JOIN auth.users account ON account.created_at >= coalesce(automation.enabled_at, automation.updated_at)
    LEFT JOIN public.profiles profile ON profile.id = account.id
    WHERE automation.id = 'welcome'
      AND automation.enabled
      AND account.email IS NOT NULL
      AND account.raw_app_meta_data->>'registration_channel' = 'student_registration'
    ON CONFLICT (automation_id, trigger_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO inserted FROM created;
  RETURN jsonb_build_object('created', inserted);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_enqueue_selection(p_user uuid, p_text text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  payload jsonb;
  selection_hash text;
BEGIN
  BEGIN
    payload := p_text::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN;
  END;
  IF jsonb_typeof(payload) = 'object' THEN
    payload := payload->'candidates';
  END IF;
  IF jsonb_typeof(payload) IS DISTINCT FROM 'array' THEN
    RETURN;
  END IF;

  SELECT md5(coalesce(string_agg(key, '|' ORDER BY key), ''))
  INTO selection_hash
  FROM (
    SELECT DISTINCT concat_ws(
      ':',
      candidate->>'sourceTable',
      coalesce(
        nullif(candidate->>'rawId', ''),
        nullif(regexp_replace(candidate->>'id', '^(formation|partner)-', ''), ''),
        candidate->>'id'
      )
    ) AS key
    FROM jsonb_array_elements(payload) candidate
    WHERE candidate->>'type' = 'formation'
      AND candidate->'requestMoreInformation' = 'true'::jsonb
  ) selected;
  INSERT INTO public.email_runs(
    automation_id, user_id, trigger_key, payload, selection_hash, due_at
  )
  SELECT
    automation.id,
    p_user,
    'selection:' || p_user::text || ':' || selection_hash,
    jsonb_build_object('selection', payload, 'selectionHash', selection_hash),
    selection_hash,
    public.email_schedule_due(
      now(),
      automation.delay_minutes,
      automation.send_window_start,
      automation.send_window_end,
      automation.timezone
    )
  FROM public.email_automations automation
  WHERE automation.id = 'selection_recap'
    AND automation.enabled
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(payload) candidate
      WHERE candidate->>'type' = 'formation'
        AND candidate->'requestMoreInformation' = 'true'::jsonb
    )
  ON CONFLICT (automation_id, trigger_key) DO UPDATE SET
    payload = EXCLUDED.payload,
    selection_hash = EXCLUDED.selection_hash,
    due_at = EXCLUDED.due_at,
    updated_at = now()
  WHERE email_runs.status = 'scheduled';

  INSERT INTO public.email_runs(
    automation_id, user_id, trigger_key, payload, selection_hash, due_at
  )
  SELECT
    automation.id,
    p_user,
    'selection:' || p_user::text || ':' || selection_hash,
    jsonb_build_object('selection', payload, 'selectionHash', selection_hash),
    selection_hash,
    public.email_schedule_due(
      now(),
      automation.delay_minutes,
      automation.send_window_start,
      automation.send_window_end,
      automation.timezone
    )
  FROM public.email_automations automation
  WHERE automation.id = 'school_lead_invite'
    AND automation.enabled
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements(payload) candidate
      WHERE candidate->>'type' = 'formation'
        AND candidate->'requestMoreInformation' = 'true'::jsonb
        AND candidate->>'sourceTable' = 'formation_france'
    )
  ON CONFLICT (automation_id, trigger_key) DO UPDATE SET
    payload = EXCLUDED.payload,
    selection_hash = EXCLUDED.selection_hash,
    due_at = EXCLUDED.due_at,
    updated_at = now()
  WHERE email_runs.status = 'scheduled';
END;
$$;

CREATE OR REPLACE FUNCTION public.school_save_orientation_selection(
  p_user uuid,
  p_text text,
  p_question text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  partner_refs text[];
BEGIN
  SELECT array_agg(DISTINCT coalesce(
    nullif(item->>'rawId', ''),
    split_part(item->>'id', ':', 2)
  ))
  INTO partner_refs
  FROM jsonb_array_elements(public.school_selection_array(p_text)) item
  WHERE item->>'type' = 'formation'
    AND item->>'sourceTable' = 'ecoles_partenaires'
    AND item->'requestMoreInformation' = 'true'::jsonb;

  IF cardinality(coalesce(partner_refs, ARRAY[]::text[])) > 0
    AND EXISTS (
      SELECT 1
      FROM unnest(partner_refs) selected(ref)
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.ecoles_partenaires partner
        WHERE partner.id::text = selected.ref
          AND partner.is_active IS TRUE
          AND partner.show_in_results IS TRUE
      )
    ) THEN
    RAISE EXCEPTION 'PARTNER_RECONTACT_OFFER_UNAVAILABLE' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.school_save_selection(p_user, p_text, p_question);
  PERFORM public.email_enqueue_selection(p_user, p_text);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_claim_runs(p_worker text, p_limit integer DEFAULT 8)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF nullif(trim(p_worker), '') IS NULL OR length(p_worker) > 160 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_WORKER' USING ERRCODE = '22023';
  END IF;

  WITH selected AS (
    SELECT run.id
    FROM public.email_runs run
    JOIN public.email_automations automation ON automation.id = run.automation_id
    WHERE automation.enabled
      AND (
        (run.status = 'scheduled' AND run.due_at <= now())
        OR (run.status = 'processing' AND run.locked_at < now() - interval '10 minutes')
      )
    ORDER BY run.due_at, run.created_at, run.id
    FOR UPDATE SKIP LOCKED
    LIMIT least(greatest(p_limit, 1), 20)
  ),
  claimed AS (
    UPDATE public.email_runs run
    SET
      status = 'processing',
      attempts = attempts + 1,
      locked_at = now(),
      locked_by = p_worker,
      updated_at = now(),
      last_error_code = null,
      last_error_message = null
    FROM selected
    WHERE run.id = selected.id
    RETURNING run.*
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'run', to_jsonb(claimed),
    'automation', to_jsonb(automation)
  ) ORDER BY claimed.due_at, claimed.id), '[]'::jsonb)
  INTO result
  FROM claimed
  JOIN public.email_automations automation ON automation.id = claimed.automation_id;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.email_claim_deliveries(p_worker text, p_limit integer DEFAULT 6)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF nullif(trim(p_worker), '') IS NULL OR length(p_worker) > 160 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_WORKER' USING ERRCODE = '22023';
  END IF;

  WITH selected AS (
    SELECT delivery.id
    FROM public.email_deliveries delivery
    JOIN public.email_runs run ON run.id = delivery.run_id
    JOIN public.email_automations automation ON automation.id = run.automation_id
    WHERE automation.enabled
      AND (
        (delivery.status IN ('scheduled', 'retry') AND delivery.due_at <= now())
        OR (delivery.status = 'processing' AND delivery.locked_at < now() - interval '10 minutes')
      )
    ORDER BY delivery.due_at, delivery.created_at, delivery.id
    FOR UPDATE SKIP LOCKED
    LIMIT least(greatest(p_limit, 1), 20)
  ),
  claimed AS (
    UPDATE public.email_deliveries delivery
    SET
      status = 'processing',
      attempts = attempts + 1,
      locked_at = now(),
      locked_by = p_worker,
      updated_at = now(),
      last_error_code = null,
      last_error_message = null
    FROM selected
    WHERE delivery.id = selected.id
    RETURNING delivery.*
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'delivery', to_jsonb(claimed),
    'run', to_jsonb(run),
    'automation', to_jsonb(automation)
  ) ORDER BY claimed.due_at, claimed.id), '[]'::jsonb)
  INTO result
  FROM claimed
  JOIN public.email_runs run ON run.id = claimed.run_id
  JOIN public.email_automations automation ON automation.id = run.automation_id;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.email_reschedule_outside_window()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  run_count integer := 0;
  delivery_count integer := 0;
BEGIN
  WITH moved AS (
    UPDATE public.email_runs run
    SET
      due_at = public.email_schedule_due(
        now(),
        0,
        automation.send_window_start,
        automation.send_window_end,
        automation.timezone
      ),
      status = 'scheduled',
      locked_at = null,
      locked_by = null,
      updated_at = now()
    FROM public.email_automations automation
    WHERE run.automation_id = automation.id
      AND automation.enabled
      AND (
        (run.status = 'scheduled' AND run.due_at <= now())
        OR (run.status = 'processing' AND run.locked_at < now() - interval '10 minutes')
      )
      AND (
        (now() AT TIME ZONE automation.timezone)::time < automation.send_window_start
        OR (now() AT TIME ZONE automation.timezone)::time > automation.send_window_end
      )
    RETURNING run.id
  )
  SELECT count(*) INTO run_count FROM moved;

  WITH moved AS (
    UPDATE public.email_deliveries delivery
    SET
      due_at = public.email_schedule_due(
        now(),
        0,
        automation.send_window_start,
        automation.send_window_end,
        automation.timezone
      ),
      status = CASE WHEN delivery.status = 'retry' THEN 'retry' ELSE 'scheduled' END,
      locked_at = null,
      locked_by = null,
      updated_at = now()
    FROM public.email_runs run
    JOIN public.email_automations automation ON automation.id = run.automation_id
    WHERE delivery.run_id = run.id
      AND automation.enabled
      AND (
        (delivery.status IN ('scheduled', 'retry') AND delivery.due_at <= now())
        OR (delivery.status = 'processing' AND delivery.locked_at < now() - interval '10 minutes')
      )
      AND (
        (now() AT TIME ZONE automation.timezone)::time < automation.send_window_start
        OR (now() AT TIME ZONE automation.timezone)::time > automation.send_window_end
      )
    RETURNING delivery.id
  )
  SELECT count(*) INTO delivery_count FROM moved;

  RETURN jsonb_build_object('runs', run_count, 'deliveries', delivery_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_update_automation(
  p_actor uuid,
  p_id text,
  p_patch jsonb,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  updated public.email_automations%ROWTYPE;
  changed_fields text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_patch) <> 'object' OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_AUTOMATION_PATCH' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_patch) key
    WHERE key NOT IN (
      'enabled', 'delay_minutes', 'send_window_start', 'send_window_end',
      'subject', 'preheader', 'intro_text', 'cta_label', 'content'
    )
  ) THEN
    RAISE EXCEPTION 'INVALID_EMAIL_AUTOMATION_FIELD' USING ERRCODE = '22023';
  END IF;
  IF p_patch ? 'content' AND jsonb_typeof(p_patch->'content') <> 'object' THEN
    RAISE EXCEPTION 'INVALID_EMAIL_CONTENT' USING ERRCODE = '22023';
  END IF;

  SELECT automation.* INTO updated
  FROM public.email_automations automation
  WHERE automation.id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EMAIL_AUTOMATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.email_automations automation
  SET
    enabled = CASE WHEN p_patch ? 'enabled' THEN (p_patch->>'enabled')::boolean ELSE automation.enabled END,
    enabled_at = CASE
      WHEN p_patch ? 'enabled' AND (p_patch->>'enabled')::boolean IS TRUE AND automation.enabled IS FALSE THEN now()
      ELSE automation.enabled_at
    END,
    delay_minutes = CASE WHEN p_patch ? 'delay_minutes' THEN (p_patch->>'delay_minutes')::integer ELSE automation.delay_minutes END,
    send_window_start = CASE WHEN p_patch ? 'send_window_start' THEN (p_patch->>'send_window_start')::time ELSE automation.send_window_start END,
    send_window_end = CASE WHEN p_patch ? 'send_window_end' THEN (p_patch->>'send_window_end')::time ELSE automation.send_window_end END,
    subject = CASE WHEN p_patch ? 'subject' THEN trim(p_patch->>'subject') ELSE automation.subject END,
    preheader = CASE WHEN p_patch ? 'preheader' THEN trim(p_patch->>'preheader') ELSE automation.preheader END,
    intro_text = CASE WHEN p_patch ? 'intro_text' THEN trim(p_patch->>'intro_text') ELSE automation.intro_text END,
    cta_label = CASE WHEN p_patch ? 'cta_label' THEN trim(p_patch->>'cta_label') ELSE automation.cta_label END,
    content = CASE WHEN p_patch ? 'content' THEN automation.content || (p_patch->'content') ELSE automation.content END,
    updated_at = now(),
    updated_by = p_actor
  WHERE automation.id = p_id
  RETURNING automation.* INTO updated;

  SELECT array_agg(key ORDER BY key) INTO changed_fields
  FROM jsonb_object_keys(p_patch) key;

  UPDATE public.email_runs run
  SET due_at = public.email_schedule_due(
    run.created_at,
    updated.delay_minutes,
    updated.send_window_start,
    updated.send_window_end,
    updated.timezone
  ), updated_at = now()
  WHERE run.automation_id = p_id
    AND run.status = 'scheduled';

  UPDATE public.email_deliveries delivery
  SET due_at = public.email_schedule_due(
    run.created_at,
    updated.delay_minutes,
    updated.send_window_start,
    updated.send_window_end,
    updated.timezone
  ), updated_at = now()
  FROM public.email_runs run
  WHERE delivery.run_id = run.id
    AND run.automation_id = p_id
    AND delivery.status IN ('scheduled', 'retry');

  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor,
    'update:email_automation',
    'email_automation',
    p_id,
    trim(p_reason),
    coalesce(changed_fields, ARRAY[]::text[])
  );
  RETURN to_jsonb(updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_delivery_action(
  p_actor uuid,
  p_delivery uuid,
  p_action text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  updated public.email_deliveries%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_ACTION_REASON' USING ERRCODE = '22023';
  END IF;

  SELECT delivery.* INTO updated
  FROM public.email_deliveries delivery
  WHERE delivery.id = p_delivery
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EMAIL_DELIVERY_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF p_action = 'retry' THEN
    IF updated.status NOT IN ('failed', 'uncertain', 'skipped', 'cancelled') THEN
      RAISE EXCEPTION 'EMAIL_DELIVERY_STATE_CONFLICT' USING ERRCODE = '23505';
    END IF;
    UPDATE public.email_deliveries
    SET
      status = 'scheduled',
      due_at = now(),
      attempts = 0,
      locked_at = null,
      locked_by = null,
      completed_at = null,
      last_error_code = null,
      last_error_message = null,
      updated_at = now()
    WHERE id = p_delivery
    RETURNING * INTO updated;
  ELSIF p_action = 'cancel' THEN
    IF updated.status NOT IN ('scheduled', 'retry') THEN
      RAISE EXCEPTION 'EMAIL_DELIVERY_STATE_CONFLICT' USING ERRCODE = '23505';
    END IF;
    UPDATE public.email_deliveries
    SET
      status = 'cancelled',
      locked_at = null,
      locked_by = null,
      completed_at = now(),
      last_error_code = 'CANCELLED_BY_ADMIN',
      last_error_message = trim(p_reason),
      updated_at = now()
    WHERE id = p_delivery
    RETURNING * INTO updated;
  ELSIF p_action = 'resolve' THEN
    IF updated.status <> 'uncertain' THEN
      RAISE EXCEPTION 'EMAIL_DELIVERY_STATE_CONFLICT' USING ERRCODE = '23505';
    END IF;
    UPDATE public.email_deliveries
    SET
      status = 'sent',
      sent_at = coalesce(sent_at, now()),
      completed_at = now(),
      last_provider_event = 'admin_reconciled',
      last_provider_event_at = now(),
      locked_at = null,
      locked_by = null,
      last_error_code = null,
      last_error_message = null,
      updated_at = now()
    WHERE id = p_delivery
    RETURNING * INTO updated;
    INSERT INTO public.email_events(delivery_id, event_type, payload, occurred_at)
    VALUES(
      p_delivery,
      'admin_reconciled',
      jsonb_build_object('reason', trim(p_reason), 'actorId', p_actor),
      now()
    );
  ELSE
    RAISE EXCEPTION 'INVALID_EMAIL_DELIVERY_ACTION' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor,
    p_action || ':email_delivery',
    'email_delivery',
    p_delivery::text,
    trim(p_reason),
    ARRAY['status']
  );
  IF p_action <> 'retry' THEN
    UPDATE public.email_runs run
    SET
      status = CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.email_deliveries delivery
          WHERE delivery.run_id = updated.run_id
            AND delivery.status IN ('scheduled', 'processing', 'retry')
        ) THEN 'expanded'
        WHEN EXISTS (
          SELECT 1
          FROM public.email_deliveries delivery
          WHERE delivery.run_id = updated.run_id
            AND delivery.status IN ('failed', 'uncertain')
        ) THEN 'failed'
        WHEN EXISTS (
          SELECT 1
          FROM public.email_deliveries delivery
          WHERE delivery.run_id = updated.run_id
            AND delivery.status IN ('sent', 'delivered')
        ) THEN 'completed'
        ELSE 'skipped'
      END,
      completed_at = CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.email_deliveries delivery
          WHERE delivery.run_id = updated.run_id
            AND delivery.status IN ('scheduled', 'processing', 'retry')
        ) THEN null
        ELSE now()
      END,
      updated_at = now()
    WHERE run.id = updated.run_id;
  END IF;
  RETURN to_jsonb(updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_record_tracked_click(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tracked public.email_tracked_links%ROWTYPE;
BEGIN
  IF nullif(trim(p_token), '') IS NULL OR length(p_token) > 200 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_LINK_TOKEN' USING ERRCODE = '22023';
  END IF;

  SELECT link.* INTO tracked
  FROM public.email_tracked_links link
  WHERE link.token = p_token
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN null;
  END IF;

  UPDATE public.email_tracked_links
  SET
    first_clicked_at = coalesce(first_clicked_at, now()),
    last_clicked_at = now(),
    click_count = click_count + 1
  WHERE id = tracked.id;

  INSERT INTO public.email_events(
    delivery_id, event_type, payload, occurred_at
  ) VALUES(
    tracked.delivery_id,
    'link_clicked',
    jsonb_build_object('purpose', tracked.purpose, 'label', tracked.label),
    now()
  );

  RETURN jsonb_build_object(
    'deliveryId', tracked.delivery_id,
    'targetUrl', tracked.target_url,
    'purpose', tracked.purpose
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.email_record_unsubscribe(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tracked public.email_tracked_links%ROWTYPE;
  recipient public.email_deliveries%ROWTYPE;
BEGIN
  IF nullif(trim(p_token), '') IS NULL OR length(p_token) > 200 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_LINK_TOKEN' USING ERRCODE = '22023';
  END IF;

  SELECT link.* INTO tracked
  FROM public.email_tracked_links link
  WHERE link.token = p_token
    AND link.purpose = 'unsubscribe'
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN null;
  END IF;

  SELECT delivery.* INTO recipient
  FROM public.email_deliveries delivery
  WHERE delivery.id = tracked.delivery_id;
  IF recipient.recipient_email IS NULL THEN
    RETURN null;
  END IF;

  INSERT INTO public.email_preferences(
    email, unsubscribed, unsubscribed_at, source, updated_at
  ) VALUES(
    lower(trim(recipient.recipient_email)),
    true,
    now(),
    'email_link',
    now()
  )
  ON CONFLICT (email) DO UPDATE SET
    unsubscribed = true,
    unsubscribed_at = coalesce(public.email_preferences.unsubscribed_at, now()),
    source = excluded.source,
    updated_at = now();

  UPDATE public.email_tracked_links
  SET
    first_clicked_at = coalesce(first_clicked_at, now()),
    last_clicked_at = now(),
    click_count = click_count + 1
  WHERE id = tracked.id;

  INSERT INTO public.email_events(
    delivery_id, event_type, payload, occurred_at
  ) VALUES(
    tracked.delivery_id,
    'unsubscribed',
    jsonb_build_object('source', 'email_link'),
    now()
  );

  RETURN jsonb_build_object(
    'deliveryId', recipient.id,
    'email', recipient.recipient_email,
    'targetUrl', tracked.target_url
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'automations', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', automation.id,
        'name', automation.name,
        'description', automation.description,
        'enabled', automation.enabled,
        'delayMinutes', automation.delay_minutes,
        'sendWindowStart', to_char(automation.send_window_start, 'HH24:MI'),
        'sendWindowEnd', to_char(automation.send_window_end, 'HH24:MI'),
        'timezone', automation.timezone,
        'subject', automation.subject,
        'preheader', automation.preheader,
        'introText', automation.intro_text,
        'ctaLabel', automation.cta_label,
        'content', automation.content,
        'lastTestedAt', automation.last_tested_at,
        'lastTestMessageId', automation.last_test_message_id,
        'scheduled', (
          SELECT count(*)
          FROM public.email_runs run
          WHERE run.automation_id = automation.id
            AND run.status IN ('scheduled', 'processing')
        ) + (
          SELECT count(*)
          FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id
            AND delivery.status IN ('scheduled', 'retry', 'processing')
        ),
        'sent', (
          SELECT count(*)
          FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id
            AND delivery.status IN ('sent', 'delivered')
        ),
        'failed', (
          SELECT count(*)
          FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id
            AND delivery.status IN ('failed', 'uncertain')
        ),
        'skipped', (
          SELECT count(*)
          FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id
            AND delivery.status = 'skipped'
        )
      ) ORDER BY CASE automation.id
        WHEN 'welcome' THEN 1
        WHEN 'selection_recap' THEN 2
        ELSE 3
      END)
      FROM public.email_automations automation
    ), '[]'::jsonb),
    'metrics', jsonb_build_object(
      'scheduled', (
        SELECT count(*) FROM public.email_runs WHERE status IN ('scheduled', 'processing')
      ) + (
        SELECT count(*) FROM public.email_deliveries WHERE status IN ('scheduled', 'retry', 'processing')
      ),
      'sent', (
        SELECT count(*) FROM public.email_deliveries WHERE status IN ('sent', 'delivered')
      ),
      'failed', (
        SELECT count(*) FROM public.email_deliveries WHERE status IN ('failed', 'uncertain')
      ),
      'clicked', (
        SELECT count(DISTINCT delivery_id)
        FROM public.email_events
        WHERE event_type IN ('clicked', 'link_clicked')
      ),
      'unsubscribed', (
        SELECT count(*) FROM public.email_preferences WHERE unsubscribed
      )
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.email_admin_deliveries(
  p_query text DEFAULT '',
  p_status text DEFAULT 'all',
  p_automation text DEFAULT 'all',
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH filtered AS MATERIALIZED (
    SELECT
      delivery.*,
      run.trigger_key,
      run.selection_hash,
      run.user_id,
      run.created_at AS run_created_at,
      automation.id AS automation_id,
      automation.name AS automation_name,
      profile.first_name,
      profile.last_name,
      (
        SELECT count(DISTINCT event.delivery_id)
        FROM public.email_events event
        WHERE event.delivery_id = delivery.id
          AND event.event_type IN ('clicked', 'link_clicked')
      ) AS click_count
    FROM public.email_deliveries delivery
    JOIN public.email_runs run ON run.id = delivery.run_id
    JOIN public.email_automations automation ON automation.id = run.automation_id
    LEFT JOIN public.profiles profile ON profile.id = run.user_id
    WHERE (p_status = 'all' OR delivery.status = p_status)
      AND (p_automation = 'all' OR automation.id = p_automation)
      AND (
        coalesce(p_query, '') = ''
        OR concat_ws(
          ' ',
          delivery.recipient_email,
          delivery.recipient_name,
          delivery.recipient_key,
          automation.name,
          profile.first_name,
          profile.last_name
        ) ILIKE '%' || p_query || '%'
      )
  ),
  page AS (
    SELECT *
    FROM filtered
    ORDER BY created_at DESC, id
    LIMIT least(greatest(p_limit, 1), 100)
    OFFSET greatest(p_offset, 0)
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(to_jsonb(page)) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM filtered)
  );
$$;

CREATE OR REPLACE FUNCTION public.email_admin_delivery(p_delivery uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'delivery', (
      SELECT to_jsonb(delivery)
      FROM public.email_deliveries delivery
      WHERE delivery.id = p_delivery
    ),
    'run', (
      SELECT to_jsonb(run)
      FROM public.email_runs run
      JOIN public.email_deliveries delivery ON delivery.run_id = run.id
      WHERE delivery.id = p_delivery
    ),
    'events', coalesce((
      SELECT jsonb_agg(to_jsonb(event) ORDER BY event.occurred_at DESC, event.id DESC)
      FROM public.email_events event
      WHERE event.delivery_id = p_delivery
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION
  public.email_schedule_due(timestamptz, integer, time, time, text),
  public.email_enqueue_welcome(uuid),
  public.email_reconcile_welcome(),
  public.email_enqueue_selection(uuid, text),
  public.email_claim_runs(text, integer),
  public.email_claim_deliveries(text, integer),
  public.email_reschedule_outside_window(),
  public.email_admin_update_automation(uuid, text, jsonb, text),
  public.email_admin_delivery_action(uuid, uuid, text, text),
  public.email_record_tracked_click(text),
  public.email_record_unsubscribe(text),
  public.email_admin_overview(),
  public.email_admin_deliveries(text, text, text, integer, integer),
  public.email_admin_delivery(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.email_enqueue_welcome(uuid),
  public.email_reconcile_welcome(),
  public.email_enqueue_selection(uuid, text),
  public.email_claim_runs(text, integer),
  public.email_claim_deliveries(text, integer),
  public.email_reschedule_outside_window(),
  public.email_admin_update_automation(uuid, text, jsonb, text),
  public.email_admin_delivery_action(uuid, uuid, text, text),
  public.email_record_tracked_click(text),
  public.email_record_unsubscribe(text),
  public.email_admin_overview(),
  public.email_admin_deliveries(text, text, text, integer, integer),
  public.email_admin_delivery(uuid)
TO service_role;

GRANT EXECUTE ON FUNCTION public.email_schedule_due(timestamptz, integer, time, time, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.school_save_orientation_selection(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_save_orientation_selection(uuid, text, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
