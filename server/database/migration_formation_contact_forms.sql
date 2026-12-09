BEGIN;

ALTER TABLE public.formation_info_requests
  ADD COLUMN IF NOT EXISTS from_form boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS message text CHECK (length(message) <= 2000),
  ADD COLUMN IF NOT EXISTS recipient_company_id bigint REFERENCES public.companies(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sharing_withdrawn_at timestamptz,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','completed'));
ALTER TABLE public.formation_info_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.formation_info_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT, INSERT ON public.formation_info_requests TO service_role;
CREATE INDEX IF NOT EXISTS formation_info_requests_processing_idx ON public.formation_info_requests(status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS formation_info_requests_recipient_idx ON public.formation_info_requests(user_id, recipient_company_id)
  WHERE from_form AND recipient_company_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.school_capture_formation_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.from_form THEN
    IF NEW.recipient_company_id IS NOT NULL THEN
      -- A form lead is not joined to a student's dossier, even for a signed-in student.
      INSERT INTO public.school_portal_events(event_key,request_id,source,formation_ref,channel,recipient_company_id,occurred_at)
      VALUES('request:'||NEW.id::text,NEW.id,NEW.formation_source,NEW.formation_ref,'direct_request',NEW.recipient_company_id,NEW.created_at)
      ON CONFLICT(event_key) DO NOTHING;
    END IF;
  ELSE
    INSERT INTO public.school_portal_events(event_key,user_id,request_id,source,formation_ref,channel,sharing_version,sharing_granted_at,recipient_company_id,occurred_at)
    SELECT 'request:'||NEW.id::text,NEW.user_id,NEW.id,NEW.formation_source,NEW.formation_ref,'direct_request',
      CASE WHEN NEW.sharing_version='orientation-dossier-v1' THEN NEW.sharing_version END,
      CASE WHEN NEW.sharing_version='orientation-dossier-v1' THEN NEW.created_at END,
      (SELECT company_id FROM public.school_catalog_links l WHERE l.source=NEW.formation_source AND l.formation_ref=NEW.formation_ref),NEW.created_at
    WHERE NEW.formation_source='formation_france' AND EXISTS(SELECT 1 FROM public.formation_france f WHERE f.id::text=NEW.formation_ref)
    ON CONFLICT(event_key) DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS school_capture_request ON public.formation_info_requests;
CREATE TRIGGER school_capture_request AFTER INSERT ON public.formation_info_requests
  FOR EACH ROW EXECUTE FUNCTION public.school_capture_formation_request();

CREATE OR REPLACE FUNCTION public.formation_request_recipient(p_source text,p_ref text,p_user uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id',c.id::text,'name',c.name)
  FROM public.school_catalog_links l JOIN public.companies c ON c.id=l.company_id
  WHERE l.source=p_source AND l.formation_ref=p_ref AND c.approved_at IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM public.school_sharing_blocks b WHERE b.user_id=p_user AND b.company_id=c.id);
$$;

CREATE OR REPLACE FUNCTION public.submit_formation_contact(
  p_source text,p_ref text,p_user uuid,p_first text,p_last text,p_email text,p_message text,p_recipient bigint DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE school text; title text; request_id bigint; recipient bigint;
BEGIN
  IF p_source='formation_france' THEN
    SELECT etab_nom,coalesce(nullif(nm[1],''),nullif(fl[1],''),nmc) INTO school,title
    FROM public.formation_france WHERE id=p_ref::bigint;
  ELSIF p_source='ecoles_partenaires' THEN
    SELECT school_name,formation_name INTO school,title FROM public.ecoles_partenaires
    WHERE id=p_ref::uuid AND is_active FOR SHARE;
  ELSE
    RAISE EXCEPTION 'INVALID_FORMATION_SOURCE' USING ERRCODE='22023';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORMATION_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF p_recipient IS NOT NULL THEN
    IF p_user IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtext('formation-contact-user'), hashtext(p_user::text)); END IF;
    SELECT c.id INTO recipient FROM public.school_catalog_links l JOIN public.companies c ON c.id=l.company_id
    WHERE l.source=p_source AND l.formation_ref=p_ref AND c.id=p_recipient AND c.approved_at IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM public.school_sharing_blocks b WHERE b.user_id=p_user AND b.company_id=c.id)
    FOR SHARE OF l,c;
    IF NOT FOUND THEN RAISE EXCEPTION 'FORMATION_RECIPIENT_CHANGED' USING ERRCODE='23505'; END IF;
  END IF;
  INSERT INTO public.formation_info_requests(user_id,formation_source,formation_ref,school_name,formation_title,
    email,first_name,last_name,from_form,message,recipient_company_id)
  VALUES(p_user,p_source,p_ref,coalesce(school,''),title,lower(p_email),p_first,p_last,true,nullif(p_message,''),recipient)
  ON CONFLICT (formation_ref,email) DO NOTHING RETURNING id INTO request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORMATION_CONTACT_DUPLICATE' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('id',request_id::text,'recipient',recipient::text);
END $$;

CREATE OR REPLACE FUNCTION public.school_withdraw_form_contact()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('formation-contact-user'), hashtext(NEW.user_id::text));
  WITH withdrawn AS (
    UPDATE public.formation_info_requests SET sharing_withdrawn_at=now() WHERE from_form
      AND user_id=NEW.user_id AND recipient_company_id=NEW.company_id AND sharing_withdrawn_at IS NULL
    RETURNING id
  )
  DELETE FROM public.school_portal_events e USING withdrawn r WHERE e.request_id=r.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS school_withdraw_formation_requests ON public.school_sharing_blocks;
CREATE TRIGGER school_withdraw_formation_requests BEFORE INSERT ON public.school_sharing_blocks
  FOR EACH ROW EXECUTE FUNCTION public.school_withdraw_form_contact();

CREATE OR REPLACE FUNCTION public.backoffice_change_formation_request(p_actor uuid,p_id bigint,p_status text,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_status NOT IN ('new','in_progress','completed') OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INVALID_FORMATION_REQUEST_STATUS' USING ERRCODE='22023';
  END IF;
  UPDATE public.formation_info_requests SET status=p_status WHERE id=p_id AND status<>p_status;
  IF NOT FOUND THEN RAISE EXCEPTION 'FORMATION_REQUEST_STATUS_CONFLICT' USING ERRCODE='23505'; END IF;
  INSERT INTO public.backoffice_audit(actor_id,action,resource_type,resource_id,reason,changed_fields)
    VALUES(p_actor,'update','formation_info_request',p_id::text,p_reason,ARRAY['status']);
END $$;

REVOKE ALL ON FUNCTION public.school_capture_formation_request(),public.school_withdraw_form_contact(),
  public.formation_request_recipient(text,text,uuid),public.submit_formation_contact(text,text,uuid,text,text,text,text,bigint),
  public.backoffice_change_formation_request(uuid,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.formation_request_recipient(text,text,uuid),
  public.submit_formation_contact(text,text,uuid,text,text,text,text,bigint),
  public.backoffice_change_formation_request(uuid,bigint,text,text) TO service_role;
COMMIT;
