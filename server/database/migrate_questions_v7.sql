-- Apply before deploying the client requesting inscription_v7.
-- Keep v6 comparisons and their saved answers under their original ids.
BEGIN;

ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS options JSONB;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.questions
    WHERE id BETWEEN 800 AND 819 AND questionnaire_type IS DISTINCT FROM 'inscription_v7'
  ) THEN
    RAISE EXCEPTION 'Question ids 800-819 are already used by another questionnaire';
  END IF;
END $$;

DO $orientation$
DECLARE
  desired RECORD;
BEGIN
  FOR desired IN
    WITH statements (id, content, category, value, activity, alternative, opposite_activity) AS (
      VALUES
  (800, 'Tu préfères apprendre en pratiquant directement plutôt qu’en étudiant la théorie ?',
   'hands_mind', 'mains', 'Apprendre par la pratique', 'tete', 'Comprendre la théorie avant de pratiquer'),
  (801, 'Tu te verrais travailler dans la santé ou le soin aux personnes ?',
   'interest', 'S', 'Travailler dans la santé ou le soin', NULL, NULL),
  (802, 'Tu aimerais créer des applications, coder ou travailler dans l’informatique ?',
   'interest', 'I', 'Travailler dans l’informatique ou le numérique', NULL, NULL),
  (803, 'Tu aimerais fabriquer, construire ou réparer des objets concrets ?',
   'interest', 'R', 'Fabriquer, construire ou réparer du concret', NULL, NULL),
  (804, 'Tu préfères travailler en équipe sur un projet plutôt que tout seul ?',
   'solo_team', 'equipe', 'Travailler en équipe', 'solo', 'Travailler en autonomie'),
  (805, 'Tu te verrais bien artiste ou dans un métier créatif (design, dessin, musique, mode…) ?',
   'interest', 'A', 'Exercer un métier artistique ou créatif', NULL, NULL),
  (806, 'Tu aimerais négocier, convaincre des clients ou vendre un produit ?',
   'interest', 'E', 'Vendre, négocier ou convaincre des clients', NULL, NULL),
  (807, 'Tu aimerais travailler avec des chiffres, gérer un budget ou faire de la finance ?',
   'interest', 'C', 'Manipuler des chiffres, un budget ou de la finance', NULL, NULL),
  (808, 'Tu préfères inventer ta propre façon de faire plutôt que de suivre une méthode précise ?',
   'creative_structured', 'creatif', 'Inventer sa propre méthode', 'structure', 'Suivre un cadre et des consignes précises'),
  (809, 'Tu aimerais travailler dehors, au contact de la nature ou des animaux ?',
   'interest', 'R', 'Travailler au contact de la nature ou des animaux', NULL, NULL),
  (810, 'Tu aimerais enseigner, former ou transmettre tes connaissances à d’autres ?',
   'interest', 'S', 'Enseigner ou transmettre un savoir', NULL, NULL),
  (811, 'Tu aimerais faire des expériences ou travailler dans les sciences (biologie, physique, recherche…) ?',
   'interest', 'I', 'Travailler dans les sciences ou la recherche', NULL, NULL),
  (812, 'Tu te vois plutôt travailler dans un bureau que bouger sur le terrain ?',
   'field_office', 'bureau', 'Travailler dans un bureau', 'terrain', 'Bouger et travailler sur le terrain'),
  (813, 'Tu aimerais écrire, réaliser des vidéos ou travailler dans les médias et la communication ?',
   'interest', 'A', 'Créer du contenu écrit, vidéo ou travailler dans les médias', NULL, NULL),
  (814, 'Tu aimerais organiser des événements ou coordonner la logistique d’un projet ?',
   'interest', 'C', 'Organiser des événements ou la logistique d’un projet', NULL, NULL),
  (815, 'Tu aimerais diriger une équipe ou monter ta propre entreprise ?',
   'interest', 'E', 'Diriger une équipe ou entreprendre', NULL, NULL),
  (816, 'Tu préfères un métier stable et bien cadré plutôt que de prendre des risques ?',
   'risk_safety', 'securite', 'Évoluer dans un cadre stable et sécurisant', 'audace', 'Prendre des risques et se lancer dans l’inconnu'),
  (817, 'Tu te verrais dans un métier d’écoute et d’accompagnement (psychologie, social, conseil…) ?',
   'interest', 'S', 'Écouter, conseiller ou accompagner des personnes', NULL, NULL),
  (818, 'Tu te verrais travailler dans le droit, la justice ou la sécurité ?',
   'interest', 'E', 'Travailler dans le droit, la justice ou la sécurité', NULL, NULL),
      (819, 'Tu aimerais un métier physique ou lié au sport ?',
       'interest', 'R', 'Exercer un métier physique ou lié au sport', NULL, NULL)
    ), levels (label, level, display_order) AS (
      VALUES
        ('Carrément', 3, 0),
        ('Plutôt oui', 2, 1),
        ('Je ne sais pas', NULL, 2),
        ('Plutôt pas', 1, 3),
        ('Pas du tout', 0, 4)
    )
    SELECT statements.id, statements.content, statements.category,
      (SELECT jsonb_agg(jsonb_build_object(
        'label', label, 'level', level,
        'value', CASE WHEN level IS NOT NULL THEN value END,
        'alternative', CASE WHEN level IS NOT NULL THEN alternative END,
        'activity', CASE
          WHEN level >= 2 THEN activity
          WHEN level IS NOT NULL AND opposite_activity IS NOT NULL THEN opposite_activity
        END
      ) ORDER BY display_order) FROM levels) AS options,
      (SELECT jsonb_object_agg(label, CASE
        WHEN level = 3 THEN 'Envie nette : ' || activity || '.'
        WHEN level = 2 THEN 'Envie modérée : ' || activity || '.'
        WHEN level = 1 AND opposite_activity IS NOT NULL THEN 'Envie modérée : ' || opposite_activity || '.'
        WHEN level = 0 AND opposite_activity IS NOT NULL THEN 'Envie nette : ' || opposite_activity || '.'
        WHEN level = 1 THEN 'Peu d’envie pour cette activité : ' || activity || '.'
        WHEN level = 0 THEN 'Pas d’envie pour cette activité : ' || activity || '.'
        ELSE 'Sans avis. Ne déduire ni préférence ni rejet.'
      END) FROM levels) AS interpretations
    FROM statements
    ORDER BY statements.id
  LOOP
    PERFORM 1 FROM public.questions WHERE id = desired.id FOR UPDATE;

    IF EXISTS (
      SELECT 1
      FROM public.user_responses response
      JOIN public.questions question ON question.id = response.question_id
      WHERE response.question_id = desired.id
        AND (
          (question.content, question.category, question.interpretations)
            IS DISTINCT FROM (desired.content, desired.category, desired.interpretations)
          OR (
            SELECT jsonb_agg(option_value ORDER BY option_value ->> 'label')
            FROM jsonb_array_elements(question.options) existing(option_value)
          ) IS DISTINCT FROM (
            SELECT jsonb_agg(option_value ORDER BY option_value ->> 'label')
            FROM jsonb_array_elements(desired.options) incoming(option_value)
          )
        )
    ) THEN
      RAISE EXCEPTION 'inscription_v7 already has answers; create a new questionnaire version before changing its definitions';
    END IF;

    INSERT INTO public.questions (id, content, category, questionnaire_type, options, interpretations)
    VALUES (desired.id, desired.content, desired.category, 'inscription_v7', desired.options, desired.interpretations)
    ON CONFLICT (id) DO UPDATE SET
      content = EXCLUDED.content,
      category = EXCLUDED.category,
      options = EXCLUDED.options,
      interpretations = EXCLUDED.interpretations
    WHERE questions.questionnaire_type = EXCLUDED.questionnaire_type;
  END LOOP;
END
$orientation$;

COMMIT;