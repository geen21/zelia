BEGIN;

CREATE TABLE IF NOT EXISTS public.orientation_callback_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'booked', 'completed', 'cancelled')),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text,
  booked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NULL AND phone IS NULL AND booked_at IS NULL AND status IN ('open', 'cancelled'))
    OR (user_id IS NOT NULL AND phone IS NOT NULL AND booked_at IS NOT NULL AND status <> 'open'))
);
ALTER TABLE public.orientation_callback_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orientation_callback_slots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.orientation_callback_slots TO service_role;
CREATE INDEX IF NOT EXISTS orientation_callback_date_idx ON public.orientation_callback_slots(status, starts_at, id);
CREATE INDEX IF NOT EXISTS orientation_callback_user_idx ON public.orientation_callback_slots(user_id, starts_at);

CREATE OR REPLACE FUNCTION public.orientation_book_callback(p_user uuid, p_slot uuid, p_phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE slot public.orientation_callback_slots;
BEGIN
  IF p_user IS NULL OR p_phone IS NULL OR length(p_phone) > 32 OR p_phone !~ '^[+0-9 ().-]+$'
    OR length(regexp_replace(p_phone, '[^0-9]', '', 'g')) NOT BETWEEN 6 AND 20 THEN
    RAISE EXCEPTION 'INVALID_CALLBACK_PHONE' USING ERRCODE='22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_results WHERE user_id=p_user AND questionnaire_type='inscription') THEN
    RAISE EXCEPTION 'ORIENTATION_RESULT_REQUIRED' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('orientation-callback-user'), hashtext(p_user::text));
  SELECT * INTO slot FROM public.orientation_callback_slots
    WHERE user_id=p_user AND status='booked' AND starts_at>now() ORDER BY starts_at LIMIT 1 FOR UPDATE;
  IF FOUND AND slot.id<>p_slot THEN
    RAISE EXCEPTION 'CALLBACK_ALREADY_BOOKED' USING ERRCODE='23505';
  END IF;
  IF NOT FOUND THEN
    UPDATE public.orientation_callback_slots SET status='booked', user_id=p_user, phone=p_phone, booked_at=now()
      WHERE id=p_slot AND status='open' AND starts_at>now() RETURNING * INTO slot;
    IF NOT FOUND THEN RAISE EXCEPTION 'CALLBACK_SLOT_UNAVAILABLE' USING ERRCODE='23505'; END IF;
  END IF;
  RETURN jsonb_build_object('id',slot.id,'starts_at',slot.starts_at);
END $$;

CREATE OR REPLACE FUNCTION public.backoffice_publish_callback(p_actor uuid, p_local timestamp)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE start_at timestamptz := p_local AT TIME ZONE 'Europe/Paris'; slot_id uuid;
BEGIN
  IF start_at IS NULL OR start_at <= now()
    OR (start_at AT TIME ZONE 'Europe/Paris') <> p_local
    OR ((start_at - interval '1 hour') AT TIME ZONE 'Europe/Paris') = p_local
    OR ((start_at + interval '1 hour') AT TIME ZONE 'Europe/Paris') = p_local THEN
    RAISE EXCEPTION 'INVALID_CALLBACK_LOCAL_TIME' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('orientation-callback-schedule'));
  IF EXISTS (SELECT 1 FROM public.orientation_callback_slots WHERE status<>'cancelled'
    AND starts_at>start_at-interval '20 minutes' AND starts_at<start_at+interval '20 minutes') THEN
    RAISE EXCEPTION 'CALLBACK_SLOT_OVERLAP' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.orientation_callback_slots(starts_at) VALUES(start_at) RETURNING id INTO slot_id;
  INSERT INTO public.backoffice_audit(actor_id,action,resource_type,resource_id,changed_fields)
    VALUES(p_actor,'create','orientation_callback',slot_id::text,ARRAY['starts_at']);
  RETURN slot_id;
END $$;

CREATE OR REPLACE FUNCTION public.backoffice_change_callback(p_actor uuid, p_id uuid, p_expected_status text, p_status text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_expected_status NOT IN ('open','booked') OR p_status NOT IN ('completed','cancelled') OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_CALLBACK_STATUS' USING ERRCODE='22023';
  END IF;
  UPDATE public.orientation_callback_slots SET status=p_status WHERE id=p_id AND status=p_expected_status
    AND ((p_status='cancelled' AND status IN ('open','booked'))
      OR (p_status='completed' AND status='booked' AND starts_at<=now()));
  IF NOT FOUND THEN RAISE EXCEPTION 'CALLBACK_STATUS_CONFLICT' USING ERRCODE='23505'; END IF;
  INSERT INTO public.backoffice_audit(actor_id,action,resource_type,resource_id,reason,changed_fields)
    VALUES(p_actor,p_status,'orientation_callback',p_id::text,p_reason,ARRAY['status']);
END $$;

REVOKE ALL ON FUNCTION public.orientation_book_callback(uuid,uuid,text),
  public.backoffice_publish_callback(uuid,timestamp), public.backoffice_change_callback(uuid,uuid,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.orientation_book_callback(uuid,uuid,text),
  public.backoffice_publish_callback(uuid,timestamp), public.backoffice_change_callback(uuid,uuid,text,text,text)
  TO service_role;
COMMIT;
