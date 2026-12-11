-- Apply before deploying the client requesting inscription_v6. See orientation_decisions_v6.md.
BEGIN;

ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS options JSONB;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.questions
    WHERE id BETWEEN 700 AND 719 AND questionnaire_type IS DISTINCT FROM 'inscription_v6'
  ) THEN
    RAISE EXCEPTION 'Question ids 700-719 are already used by another questionnaire';
  END IF;
END $$;

WITH decisions (id, content, category, value, alternative, activity, other_activity) AS (
  VALUES
  (700, 'Tu préfères apprendre en essayant plutôt qu’en lisant ?',
   'hands_mind', 'mains', 'tete', 'Apprendre en essayant par soi-même', 'Apprendre en lisant et en étudiant'),
  (701, 'Tu préfères le social à la mécanique ?',
   'interest', 'S', 'R', 'Travailler dans le social et l’accompagnement', 'Travailler dans la mécanique et la réparation'),
  (702, 'Tu préfères travailler seul plutôt qu’en groupe ?',
   'solo_team', 'solo', 'equipe', 'Travailler seul à son rythme', 'Travailler en groupe'),
  (703, 'Tu préfères les sciences au commerce ?',
   'interest', 'I', 'E', 'Explorer les sciences et la recherche', 'Découvrir le commerce et la vente'),
  (704, 'Tu préfères improviser plutôt que suivre un plan ?',
   'creative_structured', 'creatif', 'structure', 'Improviser et adapter en cours de route', 'Suivre un plan établi'),
  (705, 'Tu préfères la création à la gestion ?',
   'interest', 'A', 'C', 'Imaginer et créer des projets', 'Gérer et administrer un projet'),
  (706, 'Tu te vois plus sur le terrain qu’au bureau ?',
   'field_office', 'terrain', 'bureau', 'Travailler sur le terrain', 'Travailler au bureau'),
  (707, 'Tu préfères la nature au numérique ?',
   'interest', 'R', 'I', 'Travailler en lien avec la nature', 'Travailler dans le numérique'),
  (708, 'Tu préfères te lancer vite plutôt que tout prévoir ?',
   'risk_safety', 'audace', 'securite', 'Se lancer vite et ajuster ensuite', 'Tout prévoir avant de commencer'),
  (709, 'Tu te vois plus diriger une équipe qu’enseigner ?',
   'interest', 'E', 'S', 'Diriger une équipe et prendre des décisions', 'Enseigner et transmettre'),
  (710, 'Tu préfères concevoir un objet plutôt que le fabriquer ?',
   'hands_mind', 'tete', 'mains', 'Concevoir un objet et réfléchir à son fonctionnement', 'Fabriquer un objet de ses mains'),
  (711, 'Tu préfères organiser un événement plutôt que l’animer ?',
   'interest', 'C', 'S', 'Organiser et coordonner un événement', 'Animer un événement auprès du public'),
  (712, 'Tu préfères décider à plusieurs plutôt que seul ?',
   'solo_team', 'equipe', 'solo', 'Prendre des décisions à plusieurs', 'Décider seul de sa direction'),
  (713, 'Tu préfères la logique à la création artistique ?',
   'interest', 'I', 'A', 'Utiliser la logique et le raisonnement', 'Créer et s’exprimer de façon artistique'),
  (714, 'Tu préfères des consignes claires à la carte blanche ?',
   'creative_structured', 'structure', 'creatif', 'Suivre des consignes claires', 'Avoir carte blanche sur un projet'),
  (715, 'Tu préfères créer un visuel plutôt que vendre un produit ?',
   'interest', 'A', 'E', 'Créer un visuel ou un design', 'Vendre et promouvoir un produit'),
  (716, 'Tu préfères un poste fixe aux déplacements ?',
   'field_office', 'bureau', 'terrain', 'Travailler à un poste fixe', 'Se déplacer régulièrement d’un lieu à l’autre'),
  (717, 'Tu te vois plus construire que gérer la logistique ?',
   'interest', 'R', 'C', 'Construire et réaliser concrètement', 'Gérer la logistique et la coordination'),
  (718, 'Tu préfères la stabilité à l’imprévu ?',
   'risk_safety', 'securite', 'audace', 'Avoir un cadre stable et prévisible', 'Composer avec l’imprévu et la nouveauté'),
  (719, 'Tu préfères le relationnel à l’analyse ?',
   'interest', 'S', 'I', 'Privilégier le relationnel et l’accompagnement', 'Analyser et étudier des sujets en profondeur')
), levels (label, level) AS (
  VALUES ('Pas du tout', 0), ('Plutôt pas', 1), ('Plutôt oui', 2), ('Carrément', 3)
)
INSERT INTO public.questions (id, content, category, questionnaire_type, options, interpretations)
SELECT id, content, category, 'inscription_v6',
  (SELECT jsonb_agg(jsonb_build_object(
    'label', label, 'value', value, 'alternative', alternative, 'level', level,
    'activity', CASE WHEN level >= 2 THEN activity ELSE other_activity END
  ) ORDER BY level) FROM levels),
  (SELECT jsonb_object_agg(label,
    CASE WHEN level IN (0, 3) THEN 'Préférence nette' ELSE 'Préférence légère' END
      || ' dans cette comparaison pour : '
      || CASE WHEN level >= 2 THEN activity ELSE other_activity END
      || '. Alternative moins choisie : '
      || CASE WHEN level >= 2 THEN other_activity ELSE activity END
      || '. Ce choix est relatif, pas un rejet absolu ni une aptitude mesurée.'
  ) FROM levels)
FROM decisions
ON CONFLICT (id) DO UPDATE SET
  content = EXCLUDED.content,
  category = EXCLUDED.category,
  options = EXCLUDED.options,
  interpretations = EXCLUDED.interpretations
WHERE questions.questionnaire_type = EXCLUDED.questionnaire_type;

COMMIT;
