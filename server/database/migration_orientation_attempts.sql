-- Deploy before enabling the new orientation client. Legacy results keep NULL identifiers.
BEGIN;

CREATE TABLE IF NOT EXISTS public.orientation_attempts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attempt_id uuid NOT NULL,
  current_attempt boolean NOT NULL DEFAULT true,
  state text NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','generating','saved','failed')),
  lease_id uuid,
  lease_until timestamptz,
  error_code text,
  PRIMARY KEY (user_id, attempt_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS orientation_one_current_attempt
  ON public.orientation_attempts(user_id) WHERE current_attempt;
ALTER TABLE public.orientation_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orientation_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.orientation_attempts TO service_role;

ALTER TABLE public.user_responses ADD COLUMN IF NOT EXISTS orientation_attempt_id uuid;
ALTER TABLE public.user_results ADD COLUMN IF NOT EXISTS orientation_attempt_id uuid,
                              ADD COLUMN IF NOT EXISTS orientation_lease_id uuid;

CREATE OR REPLACE FUNCTION public.submit_orientation_attempt(p_user_id uuid, p_attempt_id uuid, p_answers jsonb)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE previous public.orientation_attempts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 207));
  IF p_attempt_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.orientation_attempts WHERE user_id = p_user_id AND current_attempt) THEN RETURN 'superseded'; END IF;
  ELSE
    SELECT * INTO previous FROM public.orientation_attempts WHERE user_id = p_user_id AND attempt_id = p_attempt_id;
    IF FOUND THEN RETURN CASE WHEN previous.current_attempt THEN previous.state ELSE 'superseded' END; END IF;
    IF jsonb_array_length(p_answers) <> 20 OR
       (SELECT count(DISTINCT r.question_id) FROM jsonb_to_recordset(p_answers) AS r(question_id bigint)) <> 20 THEN
      RAISE EXCEPTION 'Invalid orientation answers';
    END IF;
    UPDATE public.orientation_attempts SET current_attempt = false WHERE user_id = p_user_id AND current_attempt;
    INSERT INTO public.orientation_attempts(user_id,attempt_id) VALUES (p_user_id,p_attempt_id);
  END IF;
  DELETE FROM public.user_responses WHERE user_id = p_user_id AND questionnaire_type = 'inscription';
  INSERT INTO public.user_responses(user_id,question_id,response,questionnaire_type,orientation_attempt_id)
    SELECT p_user_id, r.question_id, r.answer, 'inscription', p_attempt_id
    FROM jsonb_to_recordset(p_answers) AS r(question_id bigint, answer text);
  RETURN 'submitted';
END;
$$;

CREATE OR REPLACE FUNCTION public.orientation_attempt_state(p_user_id uuid, p_attempt_id uuid, p_claim boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE a public.orientation_attempts;
BEGIN
  SELECT * INTO a FROM public.orientation_attempts
    WHERE user_id = p_user_id AND (attempt_id = p_attempt_id OR (p_attempt_id IS NULL AND current_attempt))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'missing'); END IF;
  IF NOT a.current_attempt THEN RETURN jsonb_build_object('status', 'superseded', 'id', a.attempt_id); END IF;
  IF a.state = 'generating' AND a.lease_until <= clock_timestamp() THEN
    UPDATE public.orientation_attempts SET state = 'failed', error_code = 'ORIENTATION_ANALYSIS_TIMEOUT',
      lease_id = NULL, lease_until = NULL WHERE user_id = p_user_id AND attempt_id = a.attempt_id RETURNING * INTO a;
  END IF;
  IF p_claim AND p_attempt_id IS NOT NULL AND a.state IN ('submitted','failed') THEN
    UPDATE public.orientation_attempts SET state = 'generating', error_code = NULL,
      lease_id = gen_random_uuid(), lease_until = clock_timestamp() + interval '70 seconds'
      WHERE user_id = p_user_id AND attempt_id = a.attempt_id RETURNING * INTO a;
    RETURN jsonb_build_object('status','claimed','id',a.attempt_id,'leaseId',a.lease_id);
  END IF;
  RETURN jsonb_build_object('status',a.state,'id',a.attempt_id,'code',a.error_code);
END;
$$;

-- Fence the existing upsert in its own transaction. A late worker (including an
-- old, unscoped client) cannot publish over a newer passage or a renewed lease.
CREATE OR REPLACE FUNCTION public.finish_orientation_attempt() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.questionnaire_type <> 'inscription' THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 207));
  IF NEW.orientation_attempt_id IS NULL AND NOT EXISTS
    (SELECT 1 FROM public.orientation_attempts WHERE user_id = NEW.user_id AND current_attempt) THEN RETURN NULL; END IF;
  UPDATE public.orientation_attempts SET state = 'saved', lease_id = NULL, lease_until = NULL, error_code = NULL
    WHERE user_id = NEW.user_id AND attempt_id = NEW.orientation_attempt_id AND current_attempt
      AND state = 'generating' AND lease_id = NEW.orientation_lease_id AND lease_until > clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Orientation generation superseded'; END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS finish_orientation_attempt ON public.user_results;
CREATE TRIGGER finish_orientation_attempt AFTER INSERT OR UPDATE OF personality_analysis ON public.user_results
  FOR EACH ROW EXECUTE FUNCTION public.finish_orientation_attempt();

REVOKE ALL ON FUNCTION public.submit_orientation_attempt(uuid,uuid,jsonb),
  public.orientation_attempt_state(uuid,uuid,boolean), public.finish_orientation_attempt() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_orientation_attempt(uuid,uuid,jsonb),
  public.orientation_attempt_state(uuid,uuid,boolean), public.finish_orientation_attempt() TO service_role;
COMMIT;
