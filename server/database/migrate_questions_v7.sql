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

WITH statements (id, content, category, value, activity) AS (
  VALUES
  (800, 'Tu aimes apprendre en essayant toi-même plutôt que de lire ou écouter des explications ?',
   'hands_mind', 'mains', 'Apprendre en pratiquant'),
  (801, 'Tu aimerais aider des personnes en difficulté ?',
   'interest', 'S', 'Aider des personnes en difficulté'),
  (802, 'Tu aimes travailler de ton côté en solo plutôt qu’en équipe ?',
   'solo_team', 'solo', 'Travailler en autonomie'),
  (803, 'Tu aimerais faire des expériences scientifiques ?',
   'interest', 'I', 'Faire des expériences scientifiques'),
  (804, 'Tu aimes inventer ta propre façon de faire ?',
   'creative_structured', 'creatif', 'Inventer une nouvelle méthode'),
  (805, 'Tu aimerais réparer un moteur ?',
   'interest', 'R', 'Réparer un moteur'),
  (806, 'Tu te vois travailler sur le terrain ?',
   'field_office', 'terrain', 'Travailler sur le terrain'),
  (807, 'Tu aimerais programmer une application ?',
   'interest', 'I', 'Programmer une application'),
  (808, 'Tu aimes te lancer sans savoir si ça va marcher ?',
   'risk_safety', 'audace', 'Se lancer malgré l’incertitude'),
  (809, 'Tu aimerais vendre un produit à un client ?',
   'interest', 'E', 'Vendre un produit à un client'),
  (810, 'Tu aimes comprendre la théorie avant de pratiquer ?',
   'hands_mind', 'tete', 'Comprendre la théorie avant de pratiquer'),
  (811, 'Tu aimerais organiser des événements ?',
   'interest', 'C', 'Organiser un événement'),
  (812, 'Tu aimes mener un projet en équipe ?',
   'solo_team', 'equipe', 'Travailler en équipe sur un projet'),
  (813, 'Tu aimerais enseigner une matière à des élèves ?',
   'interest', 'S', 'Enseigner une matière à des élèves'),
  (814, 'Tu aimes suivre des consignes précises ?',
   'creative_structured', 'structure', 'Suivre des consignes précises'),
  (815, 'Tu aimerais créer le visuel d’une affiche ?',
   'interest', 'A', 'Créer le visuel d’une affiche'),
  (816, 'Tu te vois travailler à un poste fixe ?',
   'field_office', 'bureau', 'Travailler à un poste fixe'),
  (817, 'Tu aimerais protéger des espaces naturels ?',
   'interest', 'R', 'Protéger des espaces naturels'),
  (818, 'Tu aimes prévoir les étapes d’un projet ?',
   'risk_safety', 'securite', 'Prévoir les étapes d’un projet'),
  (819, 'Tu aimerais diriger une équipe ?',
   'interest', 'E', 'Diriger une équipe')
), levels (label, level) AS (
  VALUES ('Pas du tout', 0), ('Plutôt pas', 1), ('Plutôt oui', 2), ('Carrément', 3), ('Je ne sais pas', NULL)
)
INSERT INTO public.questions (id, content, category, questionnaire_type, options, interpretations)
SELECT id, content, category, 'inscription_v7',
  (SELECT jsonb_agg(jsonb_build_object(
    'label', label, 'level', level,
    'value', CASE WHEN level IS NOT NULL THEN value END,
    'activity', CASE WHEN level >= 2 THEN activity END
  ) ORDER BY level NULLS LAST) FROM levels),
  (SELECT jsonb_object_agg(label, CASE level
    WHEN 3 THEN 'Envie nette : ' || activity || '.'
    WHEN 2 THEN 'Envie modérée : ' || activity || '.'
    WHEN 1 THEN 'Peu d’envie pour cette activité : ' || activity || '.'
    WHEN 0 THEN 'Pas d’envie pour cette activité : ' || activity || '.'
    ELSE 'Sans avis. Ne déduire ni préférence ni rejet.'
  END) FROM levels)
FROM statements
ON CONFLICT (id) DO UPDATE SET
  content = EXCLUDED.content,
  category = EXCLUDED.category,
  options = EXCLUDED.options,
  interpretations = EXCLUDED.interpretations
WHERE questions.questionnaire_type = EXCLUDED.questionnaire_type;

COMMIT;
