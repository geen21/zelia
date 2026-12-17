BEGIN;

CREATE OR REPLACE FUNCTION public.school_dashboard(p_company bigint,p_filters jsonb DEFAULT '{}',p_limit int DEFAULT 50,p_offset int DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH all_rows AS MATERIALIZED (
    SELECT CASE WHEN u.id IS NOT NULL THEN lead || jsonb_build_object(
      'prenom',coalesce(nullif(p.first_name,''),u.raw_user_meta_data->>'first_name',''),
      'nom',coalesce(nullif(p.last_name,''),u.raw_user_meta_data->>'last_name','')
    ) ELSE lead END row
    FROM public.school_dashboard_rows(p_company) lead
    LEFT JOIN auth.users u ON p_filters->'unmasked'='true'::jsonb AND lead->'canReveal'='false'::jsonb
      AND lead->'directProfileAccess' IS DISTINCT FROM 'true'::jsonb
      AND u.id=(lead->>'user_id')::uuid
    LEFT JOIN public.profiles p ON p.id=u.id
  ), filtered AS MATERIALIZED (
    SELECT row FROM all_rows WHERE
      (coalesce(p_filters->>'leadKey','')='' OR row->>'leadKey'=p_filters->>'leadKey')
      AND (coalesce(p_filters->>'status','')='' OR row->>'status'=p_filters->>'status')
      AND (coalesce(p_filters->>'source','')='' OR row->'channels' ? (p_filters->>'source'))
      AND (coalesce(p_filters->>'origin','')='' OR row->>'origin'=p_filters->>'origin'
        OR (row->>'origin'='mixed' AND p_filters->>'origin' IN ('natural','sponsored')))
      AND (coalesce(p_filters->>'campus','')='' OR EXISTS(SELECT 1 FROM jsonb_array_elements(row->'actions') a WHERE a->>'campus'=p_filters->>'campus'))
      AND (coalesce(p_filters->>'from','')='' OR (row->>'inscrit_le')::timestamptz >= (p_filters->>'from')::date)
      AND (coalesce(p_filters->>'to','')='' OR (row->>'inscrit_le')::timestamptz < (p_filters->>'to')::date+interval '1 day')
      AND (coalesce(p_filters->>'search','')='' OR concat_ws(' ',row->>'prenom',
        CASE WHEN row->'revealed'='true'::jsonb OR row->'directProfileAccess'='true'::jsonb OR p_filters->'unmasked'='true'::jsonb THEN row->>'nom' END,
        CASE WHEN row->'revealed'='true'::jsonb OR row->'directProfileAccess'='true'::jsonb OR p_filters->'unmasked'='true'::jsonb THEN row->>'email' END,
        row->>'formations_choisies_ecole') ILIKE '%'||(p_filters->>'search')||'%')
      AND (coalesce(p_filters->>'niveauVise','')='' OR row->>'niveau_vise'=p_filters->>'niveauVise')
      AND (coalesce(p_filters->>'budget','')='' OR row->>'budget'=p_filters->>'budget')
      AND (coalesce(p_filters->>'departement','')='' OR row->>'departement'=p_filters->>'departement')
      AND (coalesce(p_filters->>'classeActuelle','')='' OR row->>'classe_actuelle'=p_filters->>'classeActuelle')
  ), page AS (SELECT row FROM filtered ORDER BY row->>'inscrit_le' DESC,row->>'leadKey'
    LIMIT CASE WHEN p_limit=-1 THEN NULL ELSE least(greatest(p_limit,1),1000) END OFFSET greatest(p_offset,0)),
  weeks AS (SELECT date_trunc('week',(row->>'inscrit_le')::timestamptz AT TIME ZONE 'UTC') week,count(*) count FROM filtered GROUP BY 1 ORDER BY 1 DESC LIMIT 12),
  formations AS (SELECT a->>'title' name,count(DISTINCT row->>'leadKey') count FROM filtered
    CROSS JOIN LATERAL jsonb_array_elements(row->'actions') a GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 10)
  SELECT jsonb_build_object('leads',coalesce((SELECT jsonb_agg(row) FROM page),'[]'::jsonb),
    'total',(SELECT count(*) FROM filtered),
    'campuses',coalesce((SELECT jsonb_agg(campus ORDER BY campus) FROM (SELECT DISTINCT l.campus FROM public.school_catalog_links l WHERE l.company_id=p_company) c),'[]'::jsonb),
    'byOrigin',jsonb_build_object('natural',(SELECT count(*) FROM filtered WHERE row->>'origin'='natural'),
      'sponsored',(SELECT count(*) FROM filtered WHERE row->>'origin'='sponsored'),
      'mixed',(SELECT count(*) FROM filtered WHERE row->>'origin'='mixed'),'unknown',0),
    'bySource',coalesce((SELECT jsonb_object_agg(channel,n) FROM (SELECT channel,count(*) n FROM filtered
      CROSS JOIN LATERAL jsonb_array_elements_text(row->'channels') channel GROUP BY channel) counts),'{}'::jsonb),
    'byStatus',coalesce((SELECT jsonb_object_agg(status,n) FROM (SELECT row->>'status' status,count(*) n FROM filtered GROUP BY 1) counts),'{}'::jsonb),
    'leadsPerWeek',coalesce((SELECT jsonb_agg(jsonb_build_object('week',week,'count',count) ORDER BY week) FROM weeks),'[]'::jsonb),
    'topFormations',coalesce((SELECT jsonb_agg(jsonb_build_object('name',name,'count',count)) FROM formations),'[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.school_dashboard(bigint,jsonb,int,int) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.school_dashboard(bigint,jsonb,int,int) TO service_role;

COMMIT;
