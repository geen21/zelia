-- Grimp CRM connector for school partner spaces.
-- The credential ciphertext and all delivery state are service-role-only.

CREATE TABLE IF NOT EXISTS public.school_crm_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id bigint NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider = 'grimp'),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'ready', 'active', 'paused', 'error', 'disconnected')),
  credential_ciphertext text,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  external_account_id text,
  account_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  write_tested_at timestamptz,
  activated_at timestamptz,
  UNIQUE (company_id, provider)
);
ALTER TABLE public.school_crm_connections
  ADD COLUMN IF NOT EXISTS write_tested_at timestamptz;

CREATE TABLE IF NOT EXISTS public.school_crm_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id bigint NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.school_crm_connections(id) ON DELETE CASCADE,
  lead_key text NOT NULL,
  mode text NOT NULL DEFAULT 'live' CHECK (mode IN ('live', 'backfill')),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'retry', 'delivered', 'failed', 'skipped', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  locked_by text,
  idempotency_key text NOT NULL,
  remote_id text,
  last_error_code text,
  last_error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (connection_id, lead_key),
  UNIQUE (idempotency_key)
);

CREATE INDEX IF NOT EXISTS school_crm_deliveries_ready_idx
  ON public.school_crm_deliveries(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS school_crm_deliveries_company_created_idx
  ON public.school_crm_deliveries(company_id, created_at DESC);

ALTER TABLE public.school_crm_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_crm_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_crm_connections, public.school_crm_deliveries FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.school_crm_idempotency_key(p_company bigint, p_lead_key text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT 'zelia:grimp:' || p_company::text || ':' ||
    md5(p_company::text || ':' || p_lead_key);
$$;

CREATE OR REPLACE FUNCTION public.school_enqueue_crm_reveal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_key text;
BEGIN
  SELECT public.school_crm_idempotency_key(NEW.company_id, NEW.lead_key)
    INTO delivery_key;
  INSERT INTO public.school_crm_deliveries(
    company_id, connection_id, lead_key, mode, idempotency_key
  )
  SELECT NEW.company_id, connection.id, NEW.lead_key, 'live', delivery_key
  FROM public.school_crm_connections connection
  WHERE connection.company_id = NEW.company_id
    AND connection.provider = 'grimp'
    AND connection.status = 'active'
  ON CONFLICT (connection_id, lead_key) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS school_enqueue_crm_reveal ON public.school_lead_reveals;
CREATE TRIGGER school_enqueue_crm_reveal
AFTER INSERT ON public.school_lead_reveals
FOR EACH ROW EXECUTE FUNCTION public.school_enqueue_crm_reveal();

CREATE OR REPLACE FUNCTION public.school_crm_summary(p_company bigint, p_connection uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'queued', count(*) FILTER (WHERE status IN ('queued', 'retry', 'processing')),
    'delivered', count(*) FILTER (WHERE status = 'delivered'),
    'failed', count(*) FILTER (WHERE status = 'failed'),
    'skipped', count(*) FILTER (WHERE status IN ('skipped', 'cancelled')),
    'lastSuccessAt', max(delivered_at),
    'lastAttemptAt', max(updated_at)
  )
  FROM public.school_crm_deliveries
  WHERE company_id = p_company AND connection_id = p_connection;
$$;

CREATE OR REPLACE FUNCTION public.school_crm_save_connection(
  p_company bigint,
  p_provider text,
  p_ciphertext text,
  p_config jsonb,
  p_external_account_id text,
  p_account_label text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  connection_row public.school_crm_connections%ROWTYPE;
  now_value timestamptz := now();
BEGIN
  IF p_provider <> 'grimp' OR nullif(trim(p_ciphertext), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_CRM_CONNECTION' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('school-crm'), hashtext(p_company::text || ':' || p_provider));
  PERFORM delivery.id
  FROM public.school_crm_deliveries delivery
  JOIN public.school_crm_connections connection ON connection.id = delivery.connection_id
  WHERE connection.company_id = p_company
    AND connection.provider = p_provider
    AND delivery.status = 'processing'
  FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION 'CRM_DELIVERY_IN_PROGRESS' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.school_crm_connections(
    company_id, provider, status, credential_ciphertext, config,
    external_account_id, account_label, last_verified_at, activated_at, created_at, updated_at
  ) VALUES(
    p_company, p_provider, 'ready', p_ciphertext, coalesce(p_config, '{}'::jsonb),
    nullif(p_external_account_id, ''), nullif(p_account_label, ''), now_value, null, now_value, now_value
  )
  ON CONFLICT (company_id, provider) DO UPDATE SET
    status = 'ready',
    credential_ciphertext = excluded.credential_ciphertext,
    config = excluded.config,
    external_account_id = excluded.external_account_id,
    account_label = excluded.account_label,
    last_verified_at = excluded.last_verified_at,
    write_tested_at = null,
    activated_at = null,
    updated_at = excluded.updated_at
  RETURNING * INTO connection_row;

  UPDATE public.school_crm_deliveries
  SET status = 'cancelled',
      last_error_code = 'CONNECTION_RECONFIGURED',
      last_error_message = 'Connexion Grimp reconfigurée. Un nouvel envoi est nécessaire.',
      locked_at = null,
      locked_by = null,
      updated_at = now_value
  WHERE connection_id = connection_row.id
    AND status IN ('queued', 'retry');
  RETURN to_jsonb(connection_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.school_crm_disconnect_connection(
  p_company bigint,
  p_connection uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  connection_row public.school_crm_connections%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('school-crm'), hashtext(p_company::text || ':grimp'));
  SELECT * INTO connection_row
  FROM public.school_crm_connections
  WHERE id = p_connection AND company_id = p_company AND provider = 'grimp'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CRM_CONNECTION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  PERFORM delivery.id
  FROM public.school_crm_deliveries delivery
  WHERE delivery.connection_id = connection_row.id AND delivery.status = 'processing'
  FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION 'CRM_DELIVERY_IN_PROGRESS' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.school_crm_deliveries
  SET status = 'cancelled',
      last_error_code = 'CONNECTION_DISCONNECTED',
      last_error_message = 'Connexion Grimp déconnectée avant l’envoi.',
      locked_at = null,
      locked_by = null,
      updated_at = now()
  WHERE connection_id = connection_row.id AND status IN ('queued', 'retry');
  UPDATE public.school_crm_connections
  SET status = 'disconnected',
      credential_ciphertext = null,
      write_tested_at = null,
      activated_at = null,
      updated_at = now()
  WHERE id = connection_row.id
  RETURNING * INTO connection_row;
  RETURN to_jsonb(connection_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.school_crm_backfill_preview(
  p_company bigint,
  p_connection uuid,
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'INVALID_CRM_BACKFILL_PERIOD' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.school_crm_connections
    WHERE id = p_connection AND company_id = p_company AND provider = 'grimp'
  ) THEN
    RAISE EXCEPTION 'CRM_CONNECTION_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  WITH eligible AS (
    SELECT DISTINCT visible.lead->>'leadKey' AS lead_key
    FROM public.school_dashboard_rows(p_company) visible(lead)
    JOIN public.school_lead_reveals reveal
      ON reveal.company_id = p_company
     AND reveal.lead_key = visible.lead->>'leadKey'
    WHERE (visible.lead->>'inscrit_le')::timestamptz::date BETWEEN p_from AND p_to
  )
  SELECT jsonb_build_object(
    'eligible', count(*),
    'newLeads', count(*) FILTER (WHERE delivery.id IS NULL),
    'alreadyQueued', count(*) FILTER (WHERE delivery.id IS NOT NULL),
    'from', p_from,
    'to', p_to
  )
  INTO result
  FROM eligible
  LEFT JOIN public.school_crm_deliveries delivery
    ON delivery.connection_id = p_connection
   AND delivery.lead_key = eligible.lead_key;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.school_crm_enqueue_backfill(
  p_company bigint,
  p_connection uuid,
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  inserted integer;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN
    RAISE EXCEPTION 'INVALID_CRM_BACKFILL_PERIOD' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.school_crm_connections
    WHERE id = p_connection AND company_id = p_company
      AND provider = 'grimp' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'CRM_CONNECTION_NOT_ACTIVE' USING ERRCODE = 'P0002';
  END IF;

  WITH eligible AS (
    SELECT DISTINCT visible.lead->>'leadKey' AS lead_key
    FROM public.school_dashboard_rows(p_company) visible(lead)
    JOIN public.school_lead_reveals reveal
      ON reveal.company_id = p_company
     AND reveal.lead_key = visible.lead->>'leadKey'
    WHERE (visible.lead->>'inscrit_le')::timestamptz::date BETWEEN p_from AND p_to
  ),
  created AS (
    INSERT INTO public.school_crm_deliveries(
      company_id, connection_id, lead_key, mode, idempotency_key
    )
    SELECT p_company, p_connection, eligible.lead_key, 'backfill',
      public.school_crm_idempotency_key(p_company, eligible.lead_key)
    FROM eligible
    ON CONFLICT (connection_id, lead_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO inserted FROM created;

  RETURN jsonb_build_object(
    'queued', inserted,
    'from', p_from,
    'to', p_to
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.school_claim_crm_deliveries(
  p_worker text,
  p_limit integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result jsonb;
BEGIN
  IF nullif(trim(p_worker), '') IS NULL OR length(p_worker) > 120 THEN
    RAISE EXCEPTION 'INVALID_CRM_WORKER' USING ERRCODE = '22023';
  END IF;
  WITH selected AS (
    SELECT id
    FROM public.school_crm_deliveries
    WHERE (status IN ('queued', 'retry') AND next_attempt_at <= now())
       OR (status = 'processing' AND locked_at < now() - interval '10 minutes')
    ORDER BY created_at, id
    FOR UPDATE SKIP LOCKED
    LIMIT least(greatest(p_limit, 1), 25)
  ),
  claimed AS (
    UPDATE public.school_crm_deliveries delivery
    SET status = 'processing',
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
  SELECT coalesce(jsonb_agg(to_jsonb(claimed)), '[]'::jsonb) INTO result
  FROM claimed;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.school_crm_idempotency_key(bigint, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.school_crm_summary(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_crm_save_connection(bigint, text, text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_crm_disconnect_connection(bigint, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_crm_backfill_preview(bigint, uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_crm_enqueue_backfill(bigint, uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.school_claim_crm_deliveries(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.school_crm_summary(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_crm_save_connection(bigint, text, text, jsonb, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_crm_disconnect_connection(bigint, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_crm_backfill_preview(bigint, uuid, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_crm_enqueue_backfill(bigint, uuid, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.school_claim_crm_deliveries(text, integer) TO service_role;
