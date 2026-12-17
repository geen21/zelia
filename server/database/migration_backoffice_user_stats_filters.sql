BEGIN;

CREATE INDEX IF NOT EXISTS idx_backoffice_final_selection
  ON public.informations_complementaires(user_id, created_at DESC, id DESC)
  WHERE question_id = 'orientation_final_selection';

CREATE INDEX IF NOT EXISTS idx_backoffice_orientation_department
  ON public.informations_complementaires(user_id, question_id, created_at DESC, id DESC)
  WHERE question_id IN ('orientation_department', 'orientation_department_name');

CREATE INDEX IF NOT EXISTS idx_backoffice_orientation_study_department
  ON public.informations_complementaires(user_id, created_at DESC, id DESC)
  WHERE question_id = 'orientation_study_department';

CREATE INDEX IF NOT EXISTS idx_backoffice_contact_submitted_user
  ON public.contact_submitted(user_id);

CREATE INDEX IF NOT EXISTS idx_backoffice_recommendation_leads_user
  ON public.school_portal_events(user_id)
  WHERE channel = 'questionnaire' AND recommendation_only;

CREATE OR REPLACE FUNCTION public.backoffice_selected_candidates(p_answer text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE payload jsonb;
BEGIN
  BEGIN
    payload := p_answer::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN RETURN '[]'::jsonb;
  END;
  IF jsonb_typeof(payload) = 'object' THEN payload := payload->'candidates'; END IF;
  IF jsonb_typeof(payload) IS DISTINCT FROM 'array' THEN RETURN '[]'::jsonb; END IF;
  RETURN (SELECT coalesce(jsonb_agg(candidate), '[]'::jsonb)
    FROM jsonb_array_elements(payload) AS candidate
    WHERE candidate->>'type' = 'formation' AND candidate->'requestMoreInformation' = 'true'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.backoffice_active_students(p_user_id uuid DEFAULT NULL)
RETURNS TABLE(user_id uuid) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH latest_selections AS (
    SELECT DISTINCT ON (info.user_id) info.user_id, info.answer_text
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_final_selection'
      AND (p_user_id IS NULL OR info.user_id = p_user_id)
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  )
  SELECT ls.user_id
  FROM latest_selections ls
  WHERE jsonb_array_length(public.backoffice_selected_candidates(ls.answer_text)) > 0
  UNION
  SELECT cs.user_id
  FROM public.contact_submitted cs
  JOIN public.ecoles_partenaires ep ON ep.id = cs.formation_id
  WHERE p_user_id IS NULL OR cs.user_id = p_user_id
  UNION
  SELECT e.user_id
  FROM public.school_portal_events e
  WHERE e.channel = 'questionnaire' AND (e.recommendation_only OR e.orientation_liked)
    AND (p_user_id IS NULL OR e.user_id = p_user_id)
$$;

CREATE OR REPLACE FUNCTION public.backoffice_normalize_department(p_value text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH cleaned AS (
    SELECT regexp_replace(
      btrim(translate(
        lower(coalesce(p_value, '')),
        'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ''’-_',
        'aaaaaaceeeeiiiinooooouuuuyy    '
      )),
      '\s+', ' ', 'g'
    ) AS raw_key
  ), normalized AS (
    SELECT CASE WHEN raw_key ~ '^[0-9]$' THEN '0' || raw_key ELSE raw_key END AS key
    FROM cleaned
  ), departments(code, label_key) AS (
    VALUES
      ('01', 'ain'), ('02', 'aisne'), ('03', 'allier'), ('04', 'alpes de haute provence'),
      ('05', 'hautes alpes'), ('06', 'alpes maritimes'), ('07', 'ardeche'), ('08', 'ardennes'),
      ('09', 'ariege'), ('10', 'aube'), ('11', 'aude'), ('12', 'aveyron'),
      ('13', 'bouches du rhone'), ('14', 'calvados'), ('15', 'cantal'), ('16', 'charente'),
      ('17', 'charente maritime'), ('18', 'cher'), ('19', 'correze'), ('2A', 'corse du sud'),
      ('2B', 'haute corse'), ('21', 'cote d or'), ('22', 'cotes d armor'), ('23', 'creuse'),
      ('24', 'dordogne'), ('25', 'doubs'), ('26', 'drome'), ('27', 'eure'),
      ('28', 'eure et loir'), ('29', 'finistere'), ('30', 'gard'), ('31', 'haute garonne'),
      ('32', 'gers'), ('33', 'gironde'), ('34', 'herault'), ('35', 'ille et vilaine'),
      ('36', 'indre'), ('37', 'indre et loire'), ('38', 'isere'), ('39', 'jura'),
      ('40', 'landes'), ('41', 'loir et cher'), ('42', 'loire'), ('43', 'haute loire'),
      ('44', 'loire atlantique'), ('45', 'loiret'), ('46', 'lot'), ('47', 'lot et garonne'),
      ('48', 'lozere'), ('49', 'maine et loire'), ('50', 'manche'), ('51', 'marne'),
      ('52', 'haute marne'), ('53', 'mayenne'), ('54', 'meurthe et moselle'), ('55', 'meuse'),
      ('56', 'morbihan'), ('57', 'moselle'), ('58', 'nievre'), ('59', 'nord'),
      ('60', 'oise'), ('61', 'orne'), ('62', 'pas de calais'), ('63', 'puy de dome'),
      ('64', 'pyrenees atlantiques'), ('65', 'hautes pyrenees'), ('66', 'pyrenees orientales'), ('67', 'bas rhin'),
      ('68', 'haut rhin'), ('69', 'rhone'), ('70', 'haute saone'), ('71', 'saone et loire'),
      ('72', 'sarthe'), ('73', 'savoie'), ('74', 'haute savoie'), ('75', 'paris'),
      ('76', 'seine maritime'), ('77', 'seine et marne'), ('78', 'yvelines'), ('79', 'deux sevres'),
      ('80', 'somme'), ('81', 'tarn'), ('82', 'tarn et garonne'), ('83', 'var'),
      ('84', 'vaucluse'), ('85', 'vendee'), ('86', 'vienne'), ('87', 'haute vienne'),
      ('88', 'vosges'), ('89', 'yonne'), ('90', 'territoire de belfort'), ('91', 'essonne'),
      ('92', 'hauts de seine'), ('93', 'seine saint denis'), ('94', 'val de marne'), ('95', 'val d oise'),
      ('971', 'guadeloupe'), ('972', 'martinique'), ('973', 'guyane'), ('974', 'la reunion'),
      ('974', 'reunion'), ('976', 'mayotte')
  )
  SELECT d.code
  FROM normalized n
  JOIN departments d ON lower(d.code) = n.key OR d.label_key = n.key
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.backoffice_normalize_departments(p_value text)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  codes text[] := ARRAY[]::text[];
  code text;
  part text;
BEGIN
  FOR part IN SELECT regexp_split_to_table(coalesce(p_value, ''), '[,;|]') LOOP
    code := public.backoffice_normalize_department(btrim(part, ' "[]{}'));
    IF code IS NOT NULL AND NOT (code = ANY(codes)) THEN
      codes := array_append(codes, code);
    END IF;
  END LOOP;
  RETURN codes;
END;
$$;

DROP FUNCTION IF EXISTS public.backoffice_student_growth(int);
DROP FUNCTION IF EXISTS public.backoffice_student_growth(int, text, text);

CREATE OR REPLACE FUNCTION public.backoffice_student_growth(
  p_days int DEFAULT 30,
  p_department text DEFAULT '',
  p_activity text DEFAULT 'all'
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  result jsonb;
  v_department text;
  v_activity text;
BEGIN
  IF p_days IS NULL OR p_days NOT IN (30, 90, 365) THEN
    RAISE EXCEPTION 'INVALID_PERIOD' USING ERRCODE = '22023';
  END IF;
  v_activity := coalesce(nullif(btrim(p_activity), ''), 'all');
  IF v_activity NOT IN ('all', 'active', 'inactive') THEN
    RAISE EXCEPTION 'INVALID_ACTIVITY' USING ERRCODE = '22023';
  END IF;
  IF coalesce(btrim(p_department), '') = '' THEN
    v_department := '';
  ELSE
    v_department := public.backoffice_normalize_department(p_department);
    IF v_department IS NULL THEN
      RAISE EXCEPTION 'INVALID_DEPARTMENT' USING ERRCODE = '22023';
    END IF;
  END IF;

  WITH bounds AS (
    SELECT (timezone('UTC', now())::date - (p_days - 1)) AS start_date,
      timezone('UTC', now())::date AS end_date
  ), active_users AS MATERIALIZED (
    SELECT user_id FROM public.backoffice_active_students()
  ), latest_dept_code AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id, info.answer_text
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_department' AND coalesce(btrim(info.answer_text), '') <> ''
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), latest_dept_name AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id, info.answer_text
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_department_name' AND coalesce(btrim(info.answer_text), '') <> ''
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), latest_study_department AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id,
      public.backoffice_normalize_departments(info.answer_text) AS department_codes
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_study_department'
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), scoped_students AS MATERIALIZED (
    SELECT
      (au.created_at AT TIME ZONE 'UTC')::date AS created_date,
      (act.user_id IS NOT NULL) AS is_active_student
    FROM auth.users au
    LEFT JOIN public.profiles p ON p.id = au.id
    LEFT JOIN latest_dept_code dc ON dc.user_id = au.id
    LEFT JOIN latest_dept_name dn ON dn.user_id = au.id
    LEFT JOIN latest_study_department sd ON sd.user_id = au.id
    LEFT JOIN active_users act ON act.user_id = au.id
    CROSS JOIN LATERAL (
      SELECT coalesce(
        nullif(sd.department_codes, ARRAY[]::text[]),
        array_remove(ARRAY[coalesce(
          public.backoffice_normalize_department(p.department),
          public.backoffice_normalize_department(dc.answer_text),
          public.backoffice_normalize_department(dn.answer_text)
        )], NULL::text)
      ) AS department_codes
    ) department_scope
    WHERE au.created_at IS NOT NULL
      AND coalesce(lower(au.email), '') NOT IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
      AND NOT EXISTS (SELECT 1 FROM public.companies company WHERE company.owner_id = au.id)
      AND NOT EXISTS (SELECT 1 FROM public.school_portal_members member WHERE member.user_id = au.id)
      AND (
        v_department = ''
        OR v_department = ANY(department_scope.department_codes)
      )
  ), breakdown AS (
    SELECT
      count(*) FILTER (WHERE created_date <= bounds.end_date AND is_active_student) AS active_students,
      count(*) FILTER (WHERE created_date <= bounds.end_date AND NOT is_active_student) AS inactive_students,
      count(*) FILTER (WHERE created_date BETWEEN bounds.start_date AND bounds.end_date AND is_active_student) AS new_active_students,
      count(*) FILTER (WHERE created_date BETWEEN bounds.start_date AND bounds.end_date AND NOT is_active_student) AS new_inactive_students
    FROM scoped_students, bounds
  ), students AS MATERIALIZED (
    SELECT created_date
    FROM scoped_students
    WHERE v_activity = 'all' OR is_active_student = (v_activity = 'active')
  ), opening AS (
    SELECT count(*) AS total FROM students, bounds WHERE created_date < start_date
  ), daily AS (
    SELECT created_date, count(*) AS registrations FROM students, bounds
    WHERE created_date BETWEEN start_date AND end_date GROUP BY created_date
  ), days AS (
    SELECT day::date AS date FROM bounds,
      generate_series(start_date::timestamp, end_date::timestamp, interval '1 day') AS day
  ), points AS (
    SELECT days.date, coalesce(daily.registrations, 0) AS registrations,
      opening.total + sum(coalesce(daily.registrations, 0)) OVER (ORDER BY days.date) AS total
    FROM days CROSS JOIN opening LEFT JOIN daily ON daily.created_date = days.date
  )
  SELECT jsonb_build_object(
    'periodDays', p_days,
    'department', v_department,
    'activity', v_activity,
    'totalStudents', (SELECT total FROM points ORDER BY date DESC LIMIT 1),
    'newStudents', (SELECT coalesce(sum(registrations), 0) FROM points),
    'activeStudents', (SELECT active_students FROM breakdown),
    'inactiveStudents', (SELECT inactive_students FROM breakdown),
    'newActiveStudents', (SELECT new_active_students FROM breakdown),
    'newInactiveStudents', (SELECT new_inactive_students FROM breakdown),
    'points', (SELECT jsonb_agg(jsonb_build_object('date', to_char(date, 'YYYY-MM-DD'), 'registrations', registrations, 'total', total) ORDER BY date) FROM points)
  ) INTO result;
  RETURN result;
END;
$$;

DROP FUNCTION IF EXISTS public.backoffice_users(text, text, text, int, int, uuid);
DROP FUNCTION IF EXISTS public.backoffice_users(text, text, text, int, int, uuid, text, text);

CREATE OR REPLACE FUNCTION public.backoffice_users(
  p_query text DEFAULT '',
  p_status text DEFAULT 'all',
  p_type text DEFAULT 'all',
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0,
  p_user_id uuid DEFAULT NULL,
  p_department text DEFAULT '',
  p_activity text DEFAULT 'all'
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  result jsonb;
  v_department text;
  v_activity text;
BEGIN
  v_activity := coalesce(nullif(btrim(p_activity), ''), 'all');
  IF v_activity NOT IN ('all', 'active', 'inactive') THEN
    RAISE EXCEPTION 'INVALID_ACTIVITY' USING ERRCODE = '22023';
  END IF;
  IF coalesce(btrim(p_department), '') = '' THEN
    v_department := '';
  ELSE
    v_department := public.backoffice_normalize_department(p_department);
    IF v_department IS NULL THEN
      RAISE EXCEPTION 'INVALID_DEPARTMENT' USING ERRCODE = '22023';
    END IF;
  END IF;

  WITH active_users AS MATERIALIZED (
    SELECT user_id FROM public.backoffice_active_students(p_user_id)
  ), latest_dept_code AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id, info.answer_text
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_department'
      AND coalesce(btrim(info.answer_text), '') <> ''
      AND (p_user_id IS NULL OR info.user_id = p_user_id)
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), latest_dept_name AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id, info.answer_text
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_department_name'
      AND coalesce(btrim(info.answer_text), '') <> ''
      AND (p_user_id IS NULL OR info.user_id = p_user_id)
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), latest_study_department AS MATERIALIZED (
    SELECT DISTINCT ON (info.user_id) info.user_id,
      public.backoffice_normalize_departments(info.answer_text) AS department_codes
    FROM public.informations_complementaires info
    WHERE info.question_id = 'orientation_study_department'
      AND (p_user_id IS NULL OR info.user_id = p_user_id)
    ORDER BY info.user_id, info.created_at DESC, info.id DESC
  ), filtered AS MATERIALIZED (
    SELECT au.id, au.email, au.created_at, au.last_sign_in_at,
      p.first_name, p.last_name, p.department, p.school,
      department_scope.department_codes,
      department_scope.department_codes[1] AS department_code,
      (act.user_id IS NOT NULL) AS is_active_student,
      EXISTS (SELECT 1 FROM public.school_portal_events e
        WHERE e.user_id=au.id AND e.channel='questionnaire' AND e.orientation_liked) AS is_super_active_student,
      coalesce(bs.is_suspended, false) AS is_suspended,
      coalesce(bs.sync_pending, false) AS sync_pending,
      CASE WHEN EXISTS (SELECT 1 FROM public.companies c WHERE c.owner_id = au.id)
        OR EXISTS (SELECT 1 FROM public.school_portal_members sm WHERE sm.user_id = au.id)
        THEN 'school' ELSE 'student' END AS account_type
    FROM auth.users au
    LEFT JOIN public.profiles p ON p.id = au.id
    LEFT JOIN latest_dept_code dc ON dc.user_id = au.id
    LEFT JOIN latest_dept_name dn ON dn.user_id = au.id
    LEFT JOIN latest_study_department sd ON sd.user_id = au.id
    LEFT JOIN active_users act ON act.user_id = au.id
    LEFT JOIN public.backoffice_account_suspensions bs ON bs.user_id = au.id
    CROSS JOIN LATERAL (
      SELECT coalesce(
        nullif(sd.department_codes, ARRAY[]::text[]),
        array_remove(ARRAY[coalesce(
          public.backoffice_normalize_department(p.department),
          public.backoffice_normalize_department(dc.answer_text),
          public.backoffice_normalize_department(dn.answer_text)
        )], NULL::text)
      ) AS department_codes
    ) department_scope
    WHERE (p_user_id IS NULL OR au.id = p_user_id)
      AND (coalesce(p_query, '') = '' OR concat_ws(' ', au.email, p.first_name, p.last_name, p.school) ILIKE '%' || p_query || '%')
      AND (p_status = 'all' OR coalesce(bs.is_suspended, false) = (p_status = 'suspended'))
  ), typed AS MATERIALIZED (
    SELECT *
    FROM filtered
    WHERE (p_type = 'all' OR account_type = p_type)
      AND (v_department = '' OR v_department = ANY(department_codes))
      AND (
        v_activity = 'all'
        OR (
          account_type = 'student'
          AND coalesce(lower(email), '') NOT IN ('joris.geerdes@21datas.ch', 'nicolas.wiegele@zelia.io')
          AND is_active_student = (v_activity = 'active')
        )
      )
  ), page AS (
    SELECT * FROM typed ORDER BY created_at DESC, id
    LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0)
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(to_jsonb(page)) FROM page), '[]'::jsonb),
    'total', (SELECT count(*) FROM typed)
  ) INTO result;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.backoffice_selected_candidates(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backoffice_active_students(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backoffice_normalize_department(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backoffice_normalize_departments(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backoffice_student_growth(int, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.backoffice_users(text, text, text, int, int, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backoffice_student_growth(int, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.backoffice_users(text, text, text, int, int, uuid, text, text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
