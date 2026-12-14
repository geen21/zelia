-- The optional registration phone is the only phone sent to selected partners.
BEGIN;

DROP FUNCTION IF EXISTS public.school_orientation_recontact_phone(uuid);
DROP FUNCTION IF EXISTS public.school_save_orientation_selection(uuid,text,text,text);

CREATE OR REPLACE FUNCTION public.school_save_orientation_selection(p_user uuid,p_text text,p_question text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE partner_refs text[];
BEGIN
  SELECT array_agg(DISTINCT coalesce(nullif(item->>'rawId',''),split_part(item->>'id',':',2)))
  INTO partner_refs FROM jsonb_array_elements(public.school_selection_array(p_text)) item
  WHERE item->>'type'='formation' AND item->>'sourceTable'='ecoles_partenaires'
    AND item->'requestMoreInformation'='true'::jsonb;
  IF cardinality(coalesce(partner_refs,ARRAY[]::text[])) > 0
    AND EXISTS(SELECT 1 FROM unnest(partner_refs) AS selected(ref) WHERE NOT EXISTS(
      SELECT 1 FROM public.ecoles_partenaires p
      WHERE p.id::text=selected.ref AND p.is_active IS TRUE AND p.show_in_results IS TRUE
    )) THEN
    RAISE EXCEPTION 'PARTNER_RECONTACT_OFFER_UNAVAILABLE' USING ERRCODE='P0002';
  END IF;
  PERFORM public.school_save_selection(p_user,p_text,p_question);
END $$;

CREATE OR REPLACE FUNCTION public.school_dashboard_rows(p_company bigint)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH grouped AS (
    SELECT CASE WHEN e.user_id IS NOT NULL THEN 'user:'||e.user_id::text ELSE 'request:'||e.request_id::text END lead_key,
      e.user_id, min(e.occurred_at) created_at,
      bool_or(e.channel IN ('questionnaire','legacy_contact')) questionnaire,
      coalesce(bool_or(e.sharing_version='orientation-dossier-v1'),false) detailed_request,
      bool_or(e.source='formation_france') natural, bool_or(e.source='ecoles_partenaires') sponsored,
      array_agg(DISTINCT e.channel) channels,
      bool_or(e.channel='questionnaire' AND e.source='ecoles_partenaires') wants_partner_recontact,
      jsonb_agg(jsonb_build_object('source',e.source,'reference',e.formation_ref,'channel',e.channel,'campus',l.campus,
        'date',e.occurred_at,'title',coalesce(f.nmc,p.formation_name,'Formation indisponible'),
        'link',coalesce(f.etab_url,f.fiche,p.link))) actions,
      max(r.email) guest_email,max(r.first_name) guest_first,max(r.last_name) guest_last
    FROM public.school_portal_events e
    JOIN public.school_catalog_links l ON l.source=e.source AND l.formation_ref=e.formation_ref AND l.company_id=p_company
      AND (e.recipient_company_id IS NULL OR e.recipient_company_id=p_company)
    LEFT JOIN public.formation_france f ON e.source='formation_france' AND f.id::text=e.formation_ref
    LEFT JOIN public.ecoles_partenaires p ON e.source='ecoles_partenaires' AND p.id::text=e.formation_ref
    LEFT JOIN public.formation_info_requests r ON r.id=e.request_id
    WHERE NOT EXISTS(SELECT 1 FROM public.school_sharing_blocks b WHERE b.user_id=e.user_id AND b.company_id=p_company)
      AND (e.channel<>'legacy_contact' OR EXISTS(SELECT 1 FROM public.profiles profile
        WHERE profile.id=e.user_id AND profile.contact_preference IS TRUE))
    GROUP BY 1,e.user_id
  ), info AS (
    SELECT g.*,
      coalesce((SELECT jsonb_object_agg(i.question_id,i.answer_text) FROM (
        SELECT DISTINCT ON (question_id) question_id,answer_text FROM public.informations_complementaires
        WHERE user_id=g.user_id AND question_id LIKE 'orientation_%'
          AND question_id NOT IN ('orientation_final_selection','orientation_recommendations')
        ORDER BY question_id,created_at DESC,id DESC
      ) i),'{}'::jsonb) extra
    FROM grouped g
  )
  SELECT jsonb_build_object(
    'leadKey',g.lead_key,'user_id',g.user_id,'prenom',coalesce(nullif(p.first_name,''),u.raw_user_meta_data->>'first_name',g.guest_first,''),
    'nom',coalesce(nullif(p.last_name,''),u.raw_user_meta_data->>'last_name',g.guest_last,''),'email',coalesce(u.email,g.guest_email,''),
    'telephone',coalesce(nullif(to_jsonb(p)->>'phone_number',''),nullif(u.raw_user_meta_data->>'phone_number',''),''),
    'wantsPartnerRecontact',g.wants_partner_recontact,
    'source',CASE WHEN cardinality(g.channels)=1 THEN g.channels[1] ELSE 'multiple' END,
    'channels',to_jsonb(g.channels),'origin',CASE WHEN g.natural AND g.sponsored THEN 'mixed' WHEN g.natural THEN 'natural' ELSE 'sponsored' END,
    'actions',g.actions,'inscrit_le',g.created_at,'status',coalesce(s.status,'nouveau'),'note',coalesce(s.note,''),
    'revealed',EXISTS(SELECT 1 FROM public.school_lead_reveals rv WHERE rv.company_id=p_company AND rv.lead_key=g.lead_key),
    'detailedAllowed',g.user_id IS NOT NULL AND (g.detailed_request OR EXISTS(
      SELECT 1 FROM public.school_sharing_consents c WHERE c.user_id=g.user_id AND c.revoked_at IS NULL)),
    'genre',CASE WHEN g.questionnaire THEN p.gender ELSE '' END,'age',CASE WHEN g.questionnaire THEN p.age END,
    'departement',CASE WHEN g.questionnaire THEN coalesce(g.extra->>'orientation_department_name',p.department) ELSE '' END,
    'classe_actuelle',CASE WHEN g.questionnaire OR (g.user_id IS NOT NULL AND (g.detailed_request OR EXISTS(
      SELECT 1 FROM public.school_sharing_consents c WHERE c.user_id=g.user_id AND c.revoked_at IS NULL)))
      THEN coalesce(g.extra->>'orientation_school_level','') ELSE '' END,
    'niveau_vise',CASE WHEN g.questionnaire THEN g.extra->>'orientation_target_level' ELSE '' END,
    'budget',CASE WHEN g.questionnaire THEN g.extra->>'orientation_budget' ELSE '' END,
    'moyenne',CASE WHEN g.questionnaire THEN g.extra->>'orientation_grade_confidence' ELSE '' END,
    'preference_geo',CASE WHEN g.questionnaire THEN g.extra->>'orientation_study_location' ELSE '' END,
    'matieres_fortes',CASE WHEN g.questionnaire THEN g.extra->>'orientation_strong_subjects' ELSE '' END,
    'formations_choisies_ecole',(SELECT string_agg(a->>'title',' / ') FROM jsonb_array_elements(g.actions) a),
    'nb_demandes_infos_ecole',jsonb_array_length(g.actions))
  FROM info g LEFT JOIN public.profiles p ON p.id=g.user_id LEFT JOIN auth.users u ON u.id=g.user_id
  LEFT JOIN public.school_lead_status s ON s.company_id=p_company AND s.lead_key=g.lead_key;
$$;

ALTER TABLE public.school_portal_events DROP COLUMN IF EXISTS partner_recontact_phone;

REVOKE ALL ON FUNCTION public.school_save_orientation_selection(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.school_save_orientation_selection(uuid,text,text) TO service_role;

COMMIT;
