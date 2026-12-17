BEGIN;

ALTER TABLE public.school_portal_events
  ADD COLUMN IF NOT EXISTS recommendation_only boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS orientation_liked boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.school_recommendation_consents (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  version text NOT NULL CHECK (version='orientation-recommendations-v1'),
  granted_at timestamptz,
  revoked_at timestamptz,
  CHECK (granted_at IS NOT NULL OR revoked_at IS NOT NULL)
);
ALTER TABLE public.school_recommendation_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_recommendation_consents FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.school_recommendation_consents TO service_role;

CREATE OR REPLACE FUNCTION public.school_set_recommendation_sharing(p_user uuid,p_granted boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE recipients jsonb;
BEGIN
  IF p_granted IS NULL THEN RAISE EXCEPTION 'INVALID_RECOMMENDATION_CONSENT'; END IF;
  IF p_granted AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=p_user AND p.age<15) THEN
    RAISE EXCEPTION 'RECOMMENDATION_SHARING_MINIMUM_AGE';
  END IF;
  INSERT INTO public.school_recommendation_consents(user_id,version,granted_at,revoked_at)
  VALUES(p_user,'orientation-recommendations-v1',CASE WHEN p_granted THEN now() END,CASE WHEN NOT p_granted THEN now() END)
  ON CONFLICT(user_id) DO UPDATE SET
    granted_at=CASE WHEN p_granted AND school_recommendation_consents.revoked_at IS NOT NULL THEN excluded.granted_at
      ELSE school_recommendation_consents.granted_at END,
    revoked_at=excluded.revoked_at
  WHERE (school_recommendation_consents.revoked_at IS NULL) IS DISTINCT FROM p_granted;
  IF NOT FOUND THEN RETURN '[]'::jsonb; END IF;

  SELECT coalesce(jsonb_agg(DISTINCT l.company_id),'[]'::jsonb) INTO recipients
  FROM public.school_portal_events e
  JOIN public.school_catalog_links l ON l.source=e.source AND l.formation_ref=e.formation_ref
    AND (e.recipient_company_id IS NULL OR e.recipient_company_id=l.company_id)
  WHERE e.user_id=p_user AND (e.recommendation_only OR e.orientation_liked);
  RETURN recipients;
END $$;

-- Repair impressions recorded before the primary offer was sent separately.
WITH partner_impressions AS MATERIALIZED (
  SELECT e.event_key,e.user_id,l.company_id,e.occurred_at,e.formation_ref,first_offer.ref primary_ref
  FROM public.school_portal_events e
  JOIN public.school_catalog_links l ON l.source=e.source AND l.formation_ref=e.formation_ref
    AND (e.recipient_company_id IS NULL OR e.recipient_company_id=l.company_id)
  LEFT JOIN LATERAL (
    SELECT item->>'rawId' ref
    FROM public.informations_complementaires info
    CROSS JOIN LATERAL jsonb_array_elements(public.school_selection_array(info.answer_text)) WITH ORDINALITY AS offers(item,position)
    JOIN public.school_catalog_links offered ON offered.source=item->>'sourceTable' AND offered.formation_ref=item->>'rawId'
    WHERE info.user_id=e.user_id AND info.question_id='orientation_recommendations' AND info.created_at=e.occurred_at
      AND offered.source='ecoles_partenaires' AND offered.company_id=l.company_id
      AND item->'primaryPartnerOffer' IS DISTINCT FROM 'false'::jsonb
    ORDER BY info.id,position LIMIT 1
  ) first_offer ON true
  WHERE e.recommendation_only AND e.source='ecoles_partenaires'
), first_impressions AS (
  SELECT DISTINCT ON (user_id,company_id) event_key
  FROM partner_impressions
  WHERE primary_ref IS NULL OR primary_ref=formation_ref
  ORDER BY user_id,company_id,occurred_at,event_key
)
DELETE FROM public.school_portal_events e USING partner_impressions p
WHERE e.event_key=p.event_key AND NOT EXISTS(SELECT 1 FROM first_impressions f WHERE f.event_key=e.event_key);

-- An attempt-scoped choice comes from the vote UI, unlike historical selections.
WITH latest AS (
  SELECT DISTINCT ON (user_id) user_id,answer_text
  FROM public.informations_complementaires
  WHERE question_id='orientation_final_selection'
  ORDER BY user_id,created_at DESC,id DESC
), likes AS (
  SELECT s.user_id,item->>'sourceTable' source,item->>'rawId' ref
  FROM latest s CROSS JOIN LATERAL jsonb_array_elements(public.school_selection_array(s.answer_text)) item
  WHERE item->>'type'='formation' AND item->'requestMoreInformation'='true'::jsonb
    AND EXISTS(SELECT 1 FROM public.orientation_attempts a
      WHERE a.user_id=s.user_id AND a.attempt_id::text=item->>'attemptId' AND a.state='saved')
)
UPDATE public.school_portal_events e SET orientation_liked=true FROM likes l
WHERE e.user_id=l.user_id AND e.source=l.source AND e.formation_ref=l.ref
  AND e.channel='questionnaire' AND NOT e.recommendation_only AND NOT e.orientation_liked;

CREATE OR REPLACE FUNCTION public.school_record_orientation_recommendations(p_user uuid, p_attempt uuid, p_candidates jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE recipients jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_user::text));
  PERFORM 1 FROM public.orientation_attempts
  WHERE user_id=p_user AND attempt_id=p_attempt AND current_attempt AND state='saved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORIENTATION_RECOMMENDATIONS_SUPERSEDED'; END IF;

  INSERT INTO public.informations_complementaires(user_id,question_id,question_text,answer_text)
  VALUES(p_user,'orientation_recommendations','Formations recommandées affichées',p_candidates::text);

  WITH latest_selection AS (
    SELECT public.school_selection_array(answer_text) items
    FROM public.informations_complementaires
    WHERE user_id=p_user AND question_id='orientation_final_selection'
    ORDER BY created_at DESC,id DESC LIMIT 1
  ), displayed AS (
    SELECT DISTINCT ON (d.source,coalesce(l.company_id::text,d.ref)) d.source,d.ref,l.company_id
    FROM (
      SELECT item->>'sourceTable' source,item->>'rawId' ref,position
      FROM jsonb_array_elements(p_candidates) WITH ORDINALITY AS offers(item,position)
      WHERE item->>'type'='formation' AND (item->>'sourceTable'='formation_france'
        OR (item->>'sourceTable'='ecoles_partenaires' AND item->'primaryPartnerOffer'='true'::jsonb))
    ) d LEFT JOIN public.school_catalog_links l ON l.source='ecoles_partenaires' AND l.source=d.source AND l.formation_ref=d.ref
    ORDER BY d.source,coalesce(l.company_id::text,d.ref),d.position
  ), recorded AS (
    INSERT INTO public.school_portal_events(event_key,user_id,source,formation_ref,channel,recipient_company_id,occurred_at,recommendation_only)
    SELECT 'recommendation:'||p_user::text||':'||d.source||':'||d.ref,p_user,d.source,d.ref,'questionnaire',l.company_id,now(),true
    FROM displayed d LEFT JOIN public.school_catalog_links l ON l.source=d.source AND l.formation_ref=d.ref
    WHERE CASE d.source
      WHEN 'formation_france' THEN EXISTS(SELECT 1 FROM public.formation_france f WHERE f.id=d.ref::bigint)
      WHEN 'ecoles_partenaires' THEN EXISTS(SELECT 1 FROM public.ecoles_partenaires f
        WHERE f.id=d.ref::uuid AND f.is_active IS TRUE AND f.show_in_results IS TRUE)
      ELSE false END
      AND NOT EXISTS(SELECT 1 FROM latest_selection s CROSS JOIN LATERAL jsonb_array_elements(s.items) choice
        WHERE choice->>'sourceTable'=d.source AND choice->>'rawId'=d.ref
          AND choice->>'attemptId'=p_attempt::text AND choice->'recommendationDismissed'='true'::jsonb)
      AND NOT EXISTS(SELECT 1 FROM public.school_portal_events e
        WHERE e.user_id=p_user AND e.recommendation_only AND e.source='ecoles_partenaires' AND e.recipient_company_id=d.company_id)
    ON CONFLICT (event_key) DO NOTHING
    RETURNING recipient_company_id
  )
  SELECT coalesce(jsonb_agg(DISTINCT r.recipient_company_id),'[]'::jsonb) INTO recipients FROM recorded r
  WHERE r.recipient_company_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.school_sharing_blocks b
    WHERE b.user_id=p_user AND b.company_id=r.recipient_company_id);
  RETURN recipients;
END $$;

CREATE OR REPLACE FUNCTION public.school_capture_selection(p_user uuid,p_text text,p_date timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE candidates jsonb := public.school_selection_array(p_text);
BEGIN
  DELETE FROM public.school_portal_events e WHERE user_id=p_user AND channel='questionnaire' AND (
    (NOT e.recommendation_only AND NOT EXISTS(
      SELECT 1 FROM jsonb_array_elements(candidates) candidate
      WHERE candidate->>'type'='formation' AND candidate->'requestMoreInformation'='true'::jsonb
        AND candidate->>'sourceTable'=e.source
        AND coalesce(nullif(candidate->>'rawId',''),split_part(candidate->>'id',':',2))=e.formation_ref))
    OR (e.recommendation_only AND EXISTS(
      SELECT 1 FROM jsonb_array_elements(candidates) candidate
      WHERE candidate->>'type'='formation' AND candidate->'recommendationDismissed'='true'::jsonb
        AND candidate->>'sourceTable'=e.source AND candidate->>'rawId'=e.formation_ref)));

  INSERT INTO public.school_portal_events(event_key,user_id,source,formation_ref,channel,sharing_version,sharing_granted_at,recipient_company_id,occurred_at,orientation_liked)
  SELECT DISTINCT ON (source,ref) 'selection:'||p_user::text||':'||source||':'||ref,p_user,source,ref,'questionnaire',
    CASE WHEN item->>'sharingVersion'='orientation-dossier-v1' THEN 'orientation-dossier-v1' END,
    CASE WHEN item->>'sharingVersion'='orientation-dossier-v1' THEN p_date END,
    (SELECT company_id FROM public.school_catalog_links l WHERE l.source=selected.source AND l.formation_ref=selected.ref),p_date,
    EXISTS(SELECT 1 FROM public.orientation_attempts a
      WHERE a.user_id=p_user AND a.attempt_id::text=item->>'attemptId' AND a.state='saved')
  FROM (
    SELECT item,item->>'sourceTable' source,coalesce(nullif(item->>'rawId',''),split_part(item->>'id',':',2)) ref
    FROM jsonb_array_elements(candidates) item
    WHERE item->>'type'='formation' AND item->'requestMoreInformation'='true'::jsonb
  ) selected
  WHERE (source='formation_france' AND EXISTS(SELECT 1 FROM public.formation_france f WHERE f.id::text=ref))
    OR (source='ecoles_partenaires' AND EXISTS(SELECT 1 FROM public.ecoles_partenaires f WHERE f.id::text=ref))
  ORDER BY source,ref
  ON CONFLICT (event_key) DO UPDATE SET sharing_version=excluded.sharing_version,orientation_liked=excluded.orientation_liked,
    sharing_granted_at=CASE WHEN school_portal_events.sharing_version=excluded.sharing_version THEN school_portal_events.sharing_granted_at ELSE excluded.sharing_granted_at END;
END $$;

CREATE OR REPLACE FUNCTION public.school_dashboard_rows(p_company bigint)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH events AS (
    -- One questionnaire action per offer, preferring the explicit choice to the impression.
    SELECT DISTINCT ON (CASE WHEN e.channel='questionnaire' THEN e.user_id::text||':'||e.source||':'||e.formation_ref ELSE e.event_key END)
      e.*,l.campus,min(e.occurred_at) OVER w first_date,bool_or(e.recommendation_only) OVER w was_recommended
    FROM public.school_portal_events e
    JOIN public.school_catalog_links l ON l.source=e.source AND l.formation_ref=e.formation_ref AND l.company_id=p_company
      AND (e.recipient_company_id IS NULL OR e.recipient_company_id=p_company)
    WHERE NOT EXISTS(SELECT 1 FROM public.school_sharing_blocks b WHERE b.user_id=e.user_id AND b.company_id=p_company)
      AND (e.channel<>'legacy_contact' OR EXISTS(SELECT 1 FROM public.profiles profile
        WHERE profile.id=e.user_id AND profile.contact_preference IS TRUE))
    WINDOW w AS (PARTITION BY CASE WHEN e.channel='questionnaire' THEN e.user_id::text||':'||e.source||':'||e.formation_ref ELSE e.event_key END)
    ORDER BY CASE WHEN e.channel='questionnaire' THEN e.user_id::text||':'||e.source||':'||e.formation_ref ELSE e.event_key END,
      e.recommendation_only
  ), primary_partner_impressions AS (
    SELECT DISTINCT ON (user_id) event_key
    FROM events e
    WHERE e.recommendation_only AND e.source='ecoles_partenaires'
    ORDER BY user_id,first_date,event_key
  ), grouped AS (
    SELECT CASE WHEN e.user_id IS NOT NULL THEN 'user:'||e.user_id::text ELSE 'request:'||e.request_id::text END lead_key,
      e.user_id,min(e.first_date) created_at,
      bool_or(e.channel IN ('questionnaire','legacy_contact') AND NOT e.recommendation_only) questionnaire,
      bool_or(NOT e.recommendation_only) contact_allowed,
      bool_or(e.was_recommended OR e.orientation_liked) has_recommendation,
      coalesce(bool_or(e.sharing_version='orientation-dossier-v1'),false) detailed_request,
      bool_or(e.source='formation_france') natural,bool_or(e.source='ecoles_partenaires') sponsored,
      array_agg(DISTINCT e.channel) channels,
      bool_or(e.orientation_liked) highlighted,
      bool_or(e.channel='questionnaire' AND e.source='ecoles_partenaires' AND NOT e.recommendation_only) wants_partner_recontact,
      jsonb_agg(jsonb_build_object('source',e.source,'reference',e.formation_ref,'channel',e.channel,'campus',e.campus,
        'choiceState',CASE WHEN e.orientation_liked THEN 'liked' WHEN e.recommendation_only THEN 'selected' END,
        'date',e.first_date,'title',coalesce(f.nmc,p.formation_name,'Formation indisponible'),
        'link',coalesce(f.etab_url,f.fiche,p.link)) ORDER BY e.first_date,e.event_key) actions,
      max(r.email) guest_email,max(r.first_name) guest_first,max(r.last_name) guest_last
    FROM events e
    LEFT JOIN public.formation_france f ON e.source='formation_france' AND f.id::text=e.formation_ref
    LEFT JOIN public.ecoles_partenaires p ON e.source='ecoles_partenaires' AND p.id::text=e.formation_ref
    LEFT JOIN public.formation_info_requests r ON r.id=e.request_id
    WHERE NOT e.recommendation_only OR e.source<>'ecoles_partenaires'
      OR e.event_key IN (SELECT event_key FROM primary_partner_impressions)
    GROUP BY 1,e.user_id
  ), info AS (
    SELECT g.*,g.has_recommendation AND EXISTS(SELECT 1 FROM public.school_recommendation_consents c
      WHERE c.user_id=g.user_id AND c.granted_at IS NOT NULL AND c.revoked_at IS NULL)
      AND NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=g.user_id AND p.age<15) direct_access,
      g.user_id IS NOT NULL AND g.contact_allowed AND (g.detailed_request OR EXISTS(
      SELECT 1 FROM public.school_sharing_consents c WHERE c.user_id=g.user_id AND c.revoked_at IS NULL)) detailed_allowed,
      coalesce((SELECT jsonb_object_agg(i.question_id,i.answer_text) FROM (
        SELECT DISTINCT ON (question_id) question_id,answer_text FROM public.informations_complementaires
        WHERE user_id=g.user_id AND question_id LIKE 'orientation_%'
          AND question_id NOT IN ('orientation_final_selection','orientation_recommendations')
        ORDER BY question_id,created_at DESC,id DESC
      ) i),'{}'::jsonb) extra
    FROM grouped g
  )
  SELECT jsonb_build_object(
    'leadKey',g.lead_key,'user_id',g.user_id,
    'prenom',CASE WHEN g.contact_allowed OR g.direct_access THEN coalesce(nullif(p.first_name,''),u.raw_user_meta_data->>'first_name',g.guest_first,'') ELSE '' END,
    'nom',CASE WHEN g.contact_allowed OR g.direct_access THEN coalesce(nullif(p.last_name,''),u.raw_user_meta_data->>'last_name',g.guest_last,'') ELSE '' END,
    'email',CASE WHEN g.contact_allowed OR g.direct_access THEN coalesce(u.email,g.guest_email,'') ELSE '' END,
    'telephone',CASE WHEN g.contact_allowed OR g.direct_access THEN coalesce(nullif(to_jsonb(p)->>'phone_number',''),nullif(u.raw_user_meta_data->>'phone_number',''),'') ELSE '' END,
    'canReveal',g.contact_allowed,'isHighlighted',g.highlighted,'wantsPartnerRecontact',g.wants_partner_recontact,
    'source',CASE WHEN cardinality(g.channels)=1 THEN g.channels[1] ELSE 'multiple' END,
    'channels',to_jsonb(g.channels),'origin',CASE WHEN g.natural AND g.sponsored THEN 'mixed' WHEN g.natural THEN 'natural' ELSE 'sponsored' END,
    'actions',g.actions,'inscrit_le',g.created_at,'status',coalesce(s.status,'nouveau'),'note',coalesce(s.note,''),
    'revealed',g.contact_allowed AND EXISTS(SELECT 1 FROM public.school_lead_reveals rv WHERE rv.company_id=p_company AND rv.lead_key=g.lead_key),
    'detailedAllowed',g.detailed_allowed OR g.direct_access,'directProfileAccess',g.direct_access,
    'genre',CASE WHEN g.questionnaire THEN p.gender ELSE '' END,
    'age',CASE WHEN g.questionnaire OR g.direct_access THEN p.age END,
    'departement',CASE WHEN g.questionnaire OR g.direct_access THEN coalesce(g.extra->>'orientation_department_name',p.department) ELSE '' END,
    'classe_actuelle',CASE WHEN g.questionnaire OR g.detailed_allowed OR g.direct_access THEN coalesce(g.extra->>'orientation_school_level','') ELSE '' END,
    'niveau_vise',CASE WHEN g.questionnaire OR g.direct_access THEN g.extra->>'orientation_target_level' ELSE '' END,
    'budget',CASE WHEN g.questionnaire OR g.direct_access THEN g.extra->>'orientation_budget' ELSE '' END,
    'moyenne',CASE WHEN g.questionnaire OR g.direct_access THEN g.extra->>'orientation_grade_confidence' ELSE '' END,
    'preference_geo',CASE WHEN g.questionnaire OR g.direct_access THEN g.extra->>'orientation_study_location' ELSE '' END,
    'matieres_fortes',CASE WHEN g.questionnaire OR g.direct_access THEN g.extra->>'orientation_strong_subjects' ELSE '' END,
    'formations_choisies_ecole',(SELECT string_agg(DISTINCT a->>'title',' / ' ORDER BY a->>'title') FROM jsonb_array_elements(g.actions) a),
    'nb_demandes_infos_ecole',jsonb_array_length(g.actions))
  FROM info g LEFT JOIN public.profiles p ON p.id=g.user_id LEFT JOIN auth.users u ON u.id=g.user_id
  LEFT JOIN public.school_lead_status s ON s.company_id=p_company AND s.lead_key=g.lead_key;
$$;

REVOKE ALL ON FUNCTION public.school_record_orientation_recommendations(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.school_record_orientation_recommendations(uuid,uuid,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.school_set_recommendation_sharing(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.school_set_recommendation_sharing(uuid,boolean) TO service_role;

COMMIT;
