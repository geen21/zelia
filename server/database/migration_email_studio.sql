BEGIN;

ALTER TABLE public.email_automations
  DROP CONSTRAINT IF EXISTS email_automations_id_check;

CREATE TABLE IF NOT EXISTS public.email_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  renderer text NOT NULL CHECK (renderer IN ('welcome', 'selection_recap', 'school_lead_invite', 'simple')),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 180),
  preheader text NOT NULL DEFAULT '',
  intro_text text NOT NULL DEFAULT '',
  cta_label text NOT NULL DEFAULT '',
  content jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(content) = 'object'),
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE OR REPLACE FUNCTION public.email_template_compatible(p_trigger text, p_renderer text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_renderer = 'simple' THEN true
    WHEN p_trigger = 'user_registered' AND p_renderer = 'welcome' THEN true
    WHEN p_trigger = 'selection_confirmed' AND p_renderer = 'selection_recap' THEN true
    WHEN p_trigger = 'school_selection' AND p_renderer = 'school_lead_invite' THEN true
    ELSE false
  END;
$$;

ALTER TABLE public.email_automations
  ADD COLUMN IF NOT EXISTS trigger_type text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.email_templates(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS is_system boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'email_automations_trigger_type'
      AND conrelid = 'public.email_automations'::regclass
  ) THEN
    ALTER TABLE public.email_automations
      ADD CONSTRAINT email_automations_trigger_type
      CHECK (trigger_type IN ('user_registered', 'selection_confirmed', 'school_selection', 'manual'));
  END IF;
END;
$$;

ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.email_templates TO service_role;

INSERT INTO public.email_templates(
  id, name, description, renderer, subject, preheader, intro_text, cta_label, content, updated_by
)
SELECT seed.id::uuid, seed.name, a.description, a.id, a.subject, a.preheader,
       a.intro_text, a.cta_label, a.content, a.updated_by
FROM public.email_automations a JOIN (VALUES
  ('welcome','10000000-0000-4000-8000-000000000001','Bienvenue Zélia'),
  ('selection_recap','10000000-0000-4000-8000-000000000002','Récapitulatif de formations'),
  ('school_lead_invite','10000000-0000-4000-8000-000000000003','Invitation école')
) seed(renderer,id,name) ON a.id=seed.renderer
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.email_templates(
  id, name, description, renderer, subject, preheader, intro_text, cta_label, content
) VALUES
  (
    '10000000-0000-4000-8000-000000000004',
    'Message simple',
    'Modèle libre pour un envoi ponctuel.',
    'simple',
    'Message de Zélia',
    'Une information de l’équipe Zélia.',
    '',
    'Découvrir Zélia',
    '{"badge":"Message Zélia","headline":"Un message pour toi","body":"Écris ici le contenu principal de ton email.","closingText":"À très vite sur Zélia.","unsubscribeText":"Tu ne souhaites plus recevoir ces emails ?","footerNote":"Message envoyé par Zélia."}'::jsonb
  )
ON CONFLICT (id) DO NOTHING;

UPDATE public.email_automations
SET
  trigger_type = CASE id
    WHEN 'welcome' THEN 'user_registered'
    WHEN 'selection_recap' THEN 'selection_confirmed'
    WHEN 'school_lead_invite' THEN 'school_selection'
    ELSE trigger_type
  END,
  template_id = coalesce(template_id, CASE id
    WHEN 'welcome' THEN '10000000-0000-4000-8000-000000000001'::uuid
    WHEN 'selection_recap' THEN '10000000-0000-4000-8000-000000000002'::uuid
    WHEN 'school_lead_invite' THEN '10000000-0000-4000-8000-000000000003'::uuid
    ELSE NULL
  END),
  is_system = true
WHERE id IN ('welcome', 'selection_recap', 'school_lead_invite') AND NOT is_system;

ALTER TABLE public.email_automations ALTER COLUMN subject DROP NOT NULL;
ALTER TABLE public.email_runs ADD COLUMN IF NOT EXISTS template_snapshot jsonb;

CREATE OR REPLACE FUNCTION public.email_freeze_template()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  SELECT to_jsonb(t) INTO STRICT NEW.template_snapshot
  FROM public.email_automations a JOIN public.email_templates t ON t.id=a.template_id
  WHERE a.id=NEW.automation_id AND t.archived_at IS NULL;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS email_freeze_template ON public.email_runs;
CREATE TRIGGER email_freeze_template BEFORE INSERT ON public.email_runs
FOR EACH ROW EXECUTE FUNCTION public.email_freeze_template();
UPDATE public.email_runs r SET template_snapshot=to_jsonb(t)
FROM public.email_automations a JOIN public.email_templates t ON t.id=a.template_id
WHERE r.automation_id=a.id AND r.template_snapshot IS NULL AND r.status IN ('scheduled','processing','expanded');

CREATE OR REPLACE FUNCTION public.email_enqueue_welcome(p_user uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  created_id uuid;
BEGIN
  FOR created_id IN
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
      AND automation.trigger_type = 'user_registered'
      AND automation.enabled
      AND automation.archived_at IS NULL
      AND automation.template_id IS NOT NULL
      AND account.email IS NOT NULL
    ON CONFLICT (automation_id, trigger_key) DO NOTHING
    RETURNING id
  LOOP
  END LOOP;

  IF created_id IS NULL THEN
    SELECT run.id INTO created_id
    FROM public.email_runs run
    JOIN public.email_automations automation ON automation.id = run.automation_id
    WHERE run.trigger_key = 'registration:' || p_user::text
      AND automation.trigger_type = 'user_registered'
    ORDER BY run.created_at DESC
    LIMIT 1;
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
    WHERE automation.trigger_type = 'user_registered'
      AND automation.enabled
      AND automation.archived_at IS NULL
      AND automation.template_id IS NOT NULL
      AND account.email IS NOT NULL
      AND account.raw_app_meta_data->>'registration_channel' = 'student_registration'
      AND NOT EXISTS (SELECT 1 FROM public.email_runs r
        WHERE r.automation_id=automation.id AND r.trigger_key='registration:' || account.id::text)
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
  automation_row public.email_automations%ROWTYPE;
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

  FOR automation_row IN
    SELECT *
    FROM public.email_automations
    WHERE enabled
      AND archived_at IS NULL
      AND template_id IS NOT NULL
      AND trigger_type IN ('selection_confirmed', 'school_selection')
      AND (
        trigger_type = 'selection_confirmed'
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(payload) candidate
          WHERE candidate->>'type' = 'formation'
            AND candidate->'requestMoreInformation' = 'true'::jsonb
            AND candidate->>'sourceTable' = 'formation_france'
        )
      )
  LOOP
    IF automation_row.trigger_type = 'selection_confirmed'
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(payload) candidate
        WHERE candidate->>'type' = 'formation'
          AND candidate->'requestMoreInformation' = 'true'::jsonb
      ) THEN
      CONTINUE;
    END IF;
    INSERT INTO public.email_runs(
      automation_id, user_id, trigger_key, payload, selection_hash, due_at
    ) VALUES(
      automation_row.id,
      p_user,
      'selection:' || p_user::text || ':' || selection_hash,
      jsonb_build_object('selection', payload, 'selectionHash', selection_hash),
      selection_hash,
      public.email_schedule_due(
        now(),
        automation_row.delay_minutes,
        automation_row.send_window_start,
        automation_row.send_window_end,
        automation_row.timezone
      )
    )
    ON CONFLICT (automation_id, trigger_key) DO NOTHING;
  END LOOP;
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
    WHERE automation.archived_at IS NULL
      AND automation.enabled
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
    SET status = 'processing', attempts = attempts + 1, locked_at = now(),
      locked_by = p_worker, updated_at = now(), last_error_code = null, last_error_message = null
    FROM selected
    WHERE run.id = selected.id
    RETURNING run.*
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'run', to_jsonb(claimed),
      'automation', to_jsonb(automation) || jsonb_build_object('template', claimed.template_snapshot)
    ) ORDER BY claimed.due_at, claimed.id
  ), '[]'::jsonb)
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
    WHERE automation.archived_at IS NULL
      AND automation.enabled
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
    SET status = 'processing', attempts = attempts + 1, locked_at = now(),
      locked_by = p_worker, updated_at = now(), last_error_code = null, last_error_message = null
    FROM selected
    WHERE delivery.id = selected.id
    RETURNING delivery.*
  )
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'delivery', to_jsonb(claimed),
      'run', to_jsonb(run),
      'automation', to_jsonb(automation) || jsonb_build_object('template', run.template_snapshot)
    ) ORDER BY claimed.due_at, claimed.id
  ), '[]'::jsonb)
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
    SET due_at = public.email_schedule_due(now(), 0, automation.send_window_start, automation.send_window_end, automation.timezone),
      status = 'scheduled', locked_at = null, locked_by = null, updated_at = now()
    FROM public.email_automations automation
    WHERE run.automation_id = automation.id
      AND automation.archived_at IS NULL
      AND automation.enabled
      AND (
        (run.status = 'scheduled' AND run.due_at <= now())
        OR (run.status = 'processing' AND run.locked_at < now() - interval '10 minutes')
      )
      AND ((now() AT TIME ZONE automation.timezone)::time < automation.send_window_start
        OR (now() AT TIME ZONE automation.timezone)::time > automation.send_window_end)
    RETURNING run.id
  )
  SELECT count(*) INTO run_count FROM moved;

  WITH moved AS (
    UPDATE public.email_deliveries delivery
    SET due_at = public.email_schedule_due(now(), 0, automation.send_window_start, automation.send_window_end, automation.timezone),
      status = CASE WHEN delivery.status = 'retry' THEN 'retry' ELSE 'scheduled' END,
      locked_at = null, locked_by = null, updated_at = now()
    FROM public.email_runs run
    JOIN public.email_automations automation ON automation.id = run.automation_id
    WHERE delivery.run_id = run.id
      AND automation.archived_at IS NULL
      AND automation.enabled
      AND (
        (delivery.status IN ('scheduled', 'retry') AND delivery.due_at <= now())
        OR (delivery.status = 'processing' AND delivery.locked_at < now() - interval '10 minutes')
      )
      AND ((now() AT TIME ZONE automation.timezone)::time < automation.send_window_start
        OR (now() AT TIME ZONE automation.timezone)::time > automation.send_window_end)
    RETURNING delivery.id
  )
  SELECT count(*) INTO delivery_count FROM moved;
  RETURN jsonb_build_object('runs', run_count, 'deliveries', delivery_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_save_template(
  p_actor uuid,
  p_id uuid,
  p_name text,
  p_description text,
  p_renderer text,
  p_subject text,
  p_preheader text,
  p_intro text,
  p_cta text,
  p_content jsonb,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  saved public.email_templates%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000
    OR length(trim(coalesce(p_name, ''))) NOT BETWEEN 1 AND 120
    OR p_renderer NOT IN ('welcome', 'selection_recap', 'school_lead_invite', 'simple')
    OR length(trim(coalesce(p_subject, ''))) NOT BETWEEN 1 AND 180
    OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_EMAIL_TEMPLATE' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.email_templates(
      name, description, renderer, subject, preheader, intro_text, cta_label, content, updated_by
    ) VALUES(
      trim(p_name), coalesce(p_description, ''), p_renderer, trim(p_subject),
      coalesce(p_preheader, ''), coalesce(p_intro, ''), coalesce(p_cta, ''),
      coalesce(p_content, '{}'::jsonb), p_actor
    ) RETURNING * INTO saved;
  ELSE
    IF EXISTS (
      SELECT 1
      FROM public.email_automations automation
      WHERE automation.template_id = p_id
        AND automation.archived_at IS NULL
        AND NOT public.email_template_compatible(automation.trigger_type, p_renderer)
    ) THEN
      RAISE EXCEPTION 'EMAIL_TEMPLATE_TRIGGER_CONFLICT' USING ERRCODE = '22023';
    END IF;
    UPDATE public.email_templates
    SET name = trim(p_name),
      description = coalesce(p_description, ''),
      renderer = p_renderer,
      subject = trim(p_subject),
      preheader = coalesce(p_preheader, ''),
      intro_text = coalesce(p_intro, ''),
      cta_label = coalesce(p_cta, ''),
      content = coalesce(p_content, '{}'::jsonb),
      updated_at = now(),
      updated_by = p_actor
    WHERE id = p_id
    RETURNING * INTO saved;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'EMAIL_TEMPLATE_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor,
    'save:email_template',
    'email_template',
    saved.id::text,
    trim(p_reason),
    ARRAY['name', 'renderer', 'subject', 'content']
  );
  RETURN to_jsonb(saved);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_create_automation(
  p_actor uuid,
  p_name text,
  p_description text,
  p_trigger_type text,
  p_template uuid,
  p_delay_minutes integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  created public.email_automations%ROWTYPE;
  selected_template public.email_templates%ROWTYPE;
  automation_id text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 1 AND 120
    OR p_trigger_type NOT IN ('user_registered', 'selection_confirmed', 'school_selection', 'manual')
    OR p_delay_minutes NOT BETWEEN 0 AND 10080
    OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000
    OR NOT EXISTS (SELECT 1 FROM public.email_templates WHERE id = p_template AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'INVALID_EMAIL_AUTOMATION' USING ERRCODE = '22023';
  END IF;
    SELECT template.* INTO selected_template
    FROM public.email_templates template
    WHERE template.id = p_template AND template.archived_at IS NULL;
    IF NOT public.email_template_compatible(p_trigger_type, selected_template.renderer) THEN
      RAISE EXCEPTION 'EMAIL_TEMPLATE_TRIGGER_CONFLICT' USING ERRCODE = '22023';
    END IF;
  automation_id := 'custom-' || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO public.email_automations(
    id, name, description, enabled, delay_minutes, trigger_type, template_id, is_system,
    updated_by
  ) VALUES(
    automation_id,
    trim(p_name),
    coalesce(p_description, ''),
    false,
    p_delay_minutes,
    p_trigger_type,
    p_template,
    false,
    p_actor
  ) RETURNING * INTO created;
  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor, 'create:email_automation', 'email_automation', automation_id,
    trim(p_reason), ARRAY['name', 'trigger_type', 'template_id']
  );
  RETURN to_jsonb(created);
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
  next_trigger text;
  selected_template public.email_templates%ROWTYPE;
  changed_fields text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_patch) <> 'object' OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_AUTOMATION_PATCH' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_patch) key
    WHERE key NOT IN (
      'name', 'description', 'enabled', 'delay_minutes', 'send_window_start', 'send_window_end',
      'trigger_type', 'template_id'
    )
  ) THEN
    RAISE EXCEPTION 'INVALID_EMAIL_AUTOMATION_FIELD' USING ERRCODE = '22023';
  END IF;
  SELECT automation.* INTO updated
  FROM public.email_automations automation
  WHERE automation.id = p_id AND automation.archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EMAIL_AUTOMATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_patch ? 'template_id'
    AND NOT EXISTS (SELECT 1 FROM public.email_templates WHERE id = (p_patch->>'template_id')::uuid AND archived_at IS NULL) THEN
    RAISE EXCEPTION 'EMAIL_TEMPLATE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  next_trigger := CASE WHEN p_patch ? 'trigger_type' THEN p_patch->>'trigger_type' ELSE updated.trigger_type END;
  IF next_trigger <> updated.trigger_type AND (updated.is_system OR EXISTS (
    SELECT 1 FROM public.email_runs WHERE automation_id=p_id
  )) THEN
    RAISE EXCEPTION 'Créez un nouveau flux pour changer ce déclencheur.' USING ERRCODE='22023';
  END IF;
  SELECT template.* INTO selected_template
  FROM public.email_templates template
  WHERE template.id = CASE WHEN p_patch ? 'template_id' THEN (p_patch->>'template_id')::uuid ELSE updated.template_id END
    AND template.archived_at IS NULL;
  IF selected_template.id IS NULL OR NOT public.email_template_compatible(next_trigger, selected_template.renderer) THEN
    RAISE EXCEPTION 'EMAIL_TEMPLATE_TRIGGER_CONFLICT' USING ERRCODE = '22023';
  END IF;
  UPDATE public.email_automations automation
  SET
    name = CASE WHEN p_patch ? 'name' THEN trim(p_patch->>'name') ELSE automation.name END,
    description = CASE WHEN p_patch ? 'description' THEN coalesce(p_patch->>'description', '') ELSE automation.description END,
    enabled = CASE WHEN p_patch ? 'enabled' THEN (p_patch->>'enabled')::boolean ELSE automation.enabled END,
    enabled_at = CASE WHEN p_patch ? 'enabled' AND (p_patch->>'enabled')::boolean IS TRUE AND automation.enabled IS FALSE THEN now() ELSE automation.enabled_at END,
    delay_minutes = CASE WHEN p_patch ? 'delay_minutes' THEN (p_patch->>'delay_minutes')::integer ELSE automation.delay_minutes END,
    send_window_start = CASE WHEN p_patch ? 'send_window_start' THEN (p_patch->>'send_window_start')::time ELSE automation.send_window_start END,
    send_window_end = CASE WHEN p_patch ? 'send_window_end' THEN (p_patch->>'send_window_end')::time ELSE automation.send_window_end END,
    trigger_type = CASE WHEN p_patch ? 'trigger_type' THEN p_patch->>'trigger_type' ELSE automation.trigger_type END,
    template_id = CASE WHEN p_patch ? 'template_id' THEN (p_patch->>'template_id')::uuid ELSE automation.template_id END,
    updated_at = now(),
    updated_by = p_actor
  WHERE automation.id = p_id
  RETURNING automation.* INTO updated;
  SELECT array_agg(key ORDER BY key) INTO changed_fields FROM jsonb_object_keys(p_patch) key;
  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor, 'update:email_automation', 'email_automation', p_id, trim(p_reason),
    coalesce(changed_fields, ARRAY[]::text[])
  );
  RETURN to_jsonb(updated);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_archive_automation(
  p_actor uuid,
  p_id text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  archived public.email_automations%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_EMAIL_ARCHIVE_REASON' USING ERRCODE = '22023';
  END IF;
  SELECT automation.* INTO archived
  FROM public.email_automations automation
  WHERE automation.id = p_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EMAIL_AUTOMATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF archived.is_system THEN
    RAISE EXCEPTION 'SYSTEM_EMAIL_AUTOMATION_REQUIRED' USING ERRCODE = '22023';
  END IF;
  UPDATE public.email_automations
  SET enabled = false, archived_at = now(), updated_at = now(), updated_by = p_actor
  WHERE id = p_id
  RETURNING * INTO archived;
  UPDATE public.email_runs
  SET status = 'cancelled',
    locked_at = null,
    locked_by = null,
    completed_at = now(),
    last_error_code = 'AUTOMATION_ARCHIVED',
    last_error_message = trim(p_reason),
    updated_at = now()
  WHERE automation_id = p_id
    AND status IN ('scheduled', 'processing');
  UPDATE public.email_deliveries delivery
  SET status = 'cancelled',
    locked_at = null,
    locked_by = null,
    completed_at = now(),
    last_error_code = 'AUTOMATION_ARCHIVED',
    last_error_message = trim(p_reason),
    updated_at = now()
  FROM public.email_runs run
  WHERE delivery.run_id = run.id
    AND run.automation_id = p_id
    AND delivery.status IN ('scheduled', 'retry', 'processing');
  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor, 'archive:email_automation', 'email_automation', p_id, trim(p_reason), ARRAY['archived_at', 'enabled']
  );
  RETURN to_jsonb(archived);
END;
$$;

CREATE OR REPLACE FUNCTION public.email_admin_enqueue_manual(
  p_actor uuid,
  p_automation text,
  p_payload jsonb,
  p_due_at timestamptz,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  workflow public.email_automations%ROWTYPE;
  run_id uuid;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = p_actor
      AND lower(email) IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
  ) THEN
    RAISE EXCEPTION 'ADMIN_ACCESS_DENIED' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) NOT BETWEEN 1 AND 1000
    OR jsonb_typeof(p_payload) <> 'object'
    OR nullif(trim(coalesce(p_payload->>'email', '')), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_MANUAL_EMAIL' USING ERRCODE = '22023';
  END IF;
  SELECT automation.* INTO workflow
  FROM public.email_automations automation
  WHERE automation.id = p_automation
    AND automation.trigger_type = 'manual'
    AND automation.archived_at IS NULL
    AND automation.template_id IS NOT NULL
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MANUAL_EMAIL_AUTOMATION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.email_templates t WHERE t.id=workflow.template_id
      AND t.id::text=p_payload->>'templateId' AND t.updated_at=(p_payload->>'version')::timestamptz
      AND t.renderer='simple' FOR SHARE) THEN
    RAISE EXCEPTION 'Le modèle a changé. Rouvrez l’aperçu.' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.email_runs(
    automation_id, trigger_key, payload, due_at
  ) VALUES(
    workflow.id,
    'manual:' || replace(gen_random_uuid()::text, '-', ''),
    p_payload || jsonb_build_object('source', 'admin_manual_send'),
    public.email_schedule_due(coalesce(p_due_at,now()), CASE WHEN p_due_at IS NULL THEN workflow.delay_minutes ELSE 0 END,
      workflow.send_window_start, workflow.send_window_end, workflow.timezone)
  ) RETURNING id INTO run_id;
  INSERT INTO public.backoffice_audit(
    actor_id, action, resource_type, resource_id, reason, changed_fields
  ) VALUES(
    p_actor, 'send:email_automation', 'email_run', run_id::text,
    trim(p_reason), ARRAY['due_at', 'recipient']
  );
  RETURN run_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.email_change_schedule(p_actor uuid,p_run uuid,p_due timestamptz,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 OR p_due <= now() THEN
    RAISE EXCEPTION 'Motif ou date future invalide.' USING ERRCODE='22023';
  END IF;
  UPDATE public.email_runs r SET
    status=CASE WHEN p_due IS NULL THEN 'cancelled' ELSE 'scheduled' END,
    completed_at=CASE WHEN p_due IS NULL THEN now() END,
    due_at=CASE WHEN p_due IS NULL THEN r.due_at ELSE public.email_schedule_due(p_due,0,a.send_window_start,a.send_window_end,a.timezone) END,
    updated_at=now()
  FROM public.email_automations a WHERE a.id=r.automation_id AND r.id=p_run AND r.status='scheduled';
  IF NOT FOUND THEN RAISE EXCEPTION 'EMAIL_STATE_CONFLICT' USING ERRCODE='23505'; END IF;
  INSERT INTO public.backoffice_audit(actor_id,action,resource_type,resource_id,reason,changed_fields)
  VALUES(p_actor,CASE WHEN p_due IS NULL THEN 'cancel:email_run' ELSE 'reschedule:email_run' END,
    'email_run',p_run::text,p_reason,ARRAY['status','due_at']);
END $$;

-- Serialize the last decision to dispatch with pause/archive, before contacting Brevo.
CREATE OR REPLACE FUNCTION public.email_begin_dispatch(p_delivery uuid,p_worker text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE active boolean;
BEGIN
  SELECT a.enabled AND a.archived_at IS NULL AND
    (now() AT TIME ZONE a.timezone)::time BETWEEN a.send_window_start AND a.send_window_end
  INTO STRICT active FROM public.email_automations a
  JOIN public.email_runs r ON r.automation_id=a.id JOIN public.email_deliveries d ON d.run_id=r.id
  WHERE d.id=p_delivery FOR SHARE OF a;
  UPDATE public.email_deliveries SET status=CASE WHEN active THEN 'uncertain' ELSE 'scheduled' END,
    locked_at=null,locked_by=null,updated_at=now(),
    last_error_code=CASE WHEN active THEN 'BREVO_ACCEPTANCE_PENDING' END
  WHERE id=p_delivery AND status='processing' AND locked_by=p_worker;
  RETURN FOUND AND active;
END $$;
REVOKE ALL ON FUNCTION public.email_change_schedule(uuid,uuid,timestamptz,text), public.email_begin_dispatch(uuid,text),
  public.email_freeze_template() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.email_change_schedule(uuid,uuid,timestamptz,text), public.email_begin_dispatch(uuid,text) TO service_role;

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
        'triggerType', automation.trigger_type,
        'templateId', automation.template_id,
        'templateName', template.name,
        'renderer', template.renderer,
        'isSystem', automation.is_system,
        'archivedAt', automation.archived_at,
        'scheduled', (
          SELECT count(*) FROM public.email_runs run
          WHERE run.automation_id = automation.id AND run.status IN ('scheduled', 'processing')
        ) + (
          SELECT count(*) FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id
            AND delivery.status IN ('scheduled', 'retry', 'processing')
        ),
        'sent', (
          SELECT count(*) FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id AND delivery.status IN ('sent', 'delivered')
        ),
        'failed', (
          SELECT count(*) FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id AND delivery.status IN ('failed', 'uncertain')
        ),
        'skipped', (
          SELECT count(*) FROM public.email_deliveries delivery
          JOIN public.email_runs run ON run.id = delivery.run_id
          WHERE run.automation_id = automation.id AND delivery.status = 'skipped'
        )
      ) ORDER BY automation.is_system DESC, CASE automation.trigger_type
        WHEN 'user_registered' THEN 1 WHEN 'selection_confirmed' THEN 2
        WHEN 'school_selection' THEN 3 ELSE 4 END, automation.created_at, automation.id)
      FROM public.email_automations automation
      LEFT JOIN public.email_templates template ON template.id = automation.template_id
      WHERE automation.archived_at IS NULL
    ), '[]'::jsonb),
    'templates', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', template.id, 'name', template.name, 'description', template.description,
        'renderer', template.renderer, 'subject', template.subject, 'updatedAt', template.updated_at
      ) ORDER BY template.name)
      FROM public.email_templates template
      WHERE template.archived_at IS NULL
    ), '[]'::jsonb),
    'metrics', jsonb_build_object(
      'scheduled', (
        SELECT count(*) FROM public.email_runs WHERE status IN ('scheduled', 'processing')
      ) + (
        SELECT count(*) FROM public.email_deliveries WHERE status IN ('scheduled', 'retry', 'processing')
      ),
      'sent', (SELECT count(*) FROM public.email_deliveries WHERE status IN ('sent', 'delivered')),
      'failed', (SELECT count(*) FROM public.email_deliveries WHERE status IN ('failed', 'uncertain')),
      'clicked', (SELECT count(DISTINCT delivery_id) FROM public.email_events WHERE event_type IN ('clicked', 'link_clicked')),
      'unsubscribed', (SELECT count(*) FROM public.email_preferences WHERE unsubscribed)
    )
  );
$$;

REVOKE ALL ON FUNCTION
  public.email_template_compatible(text, text),
  public.email_enqueue_welcome(uuid),
  public.email_reconcile_welcome(),
  public.email_enqueue_selection(uuid, text),
  public.email_claim_runs(text, integer),
  public.email_claim_deliveries(text, integer),
  public.email_reschedule_outside_window(),
  public.email_admin_save_template(uuid, uuid, text, text, text, text, text, text, text, jsonb, text),
  public.email_admin_create_automation(uuid, text, text, text, uuid, integer, text),
  public.email_admin_update_automation(uuid, text, jsonb, text),
  public.email_admin_archive_automation(uuid, text, text),
  public.email_admin_enqueue_manual(uuid, text, jsonb, timestamptz, text),
  public.email_admin_overview()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.email_enqueue_welcome(uuid),
  public.email_reconcile_welcome(),
  public.email_enqueue_selection(uuid, text),
  public.email_claim_runs(text, integer),
  public.email_claim_deliveries(text, integer),
  public.email_reschedule_outside_window(),
  public.email_admin_save_template(uuid, uuid, text, text, text, text, text, text, text, jsonb, text),
  public.email_admin_create_automation(uuid, text, text, text, uuid, integer, text),
  public.email_admin_update_automation(uuid, text, jsonb, text),
  public.email_admin_archive_automation(uuid, text, text),
  public.email_admin_enqueue_manual(uuid, text, jsonb, timestamptz, text),
  public.email_admin_overview()
TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
