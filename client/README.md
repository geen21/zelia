ZeliaV2 Client (Vite + React)

- L'interface utilise un design system Zelia unique, servi avec les assets locaux de `public/`.
- Les surfaces publiques, l'orientation, l'espace eleve, le portail etablissements et l'admin partagent les memes tokens et primitives.

Choix de formations dans l'orientation
- La question 4/6 propose BTS, BUT, Licence, Bachelor, Master, Ecole specialisee, Alternance et Prepa.
- Ces huit categories ont chacune une precision visible : variantes de BTS, BUT en IUT, licences generales/professionnelles, bachelors bac+3, masters/grade master, domaines des ecoles specialisees et familles de CPGE. L'alternance reste presentee comme une modalite, pas comme un diplome.
- Doctorat et CAP ou bac pro sont masques dans ce selecteur, faute de correspondances dans le catalogue national actuel. Les libelles et traitements historiques restent disponibles pour relire les anciens profils ; aucune donnee existante n'est supprimee.
- Lorsqu'un eleve repasse par cette question, les choix masques d'un ancien brouillon ne comptent plus dans la limite de trois et sont retires du brouillon a la validation de cette etape.

Departements des partenaires
- Dans le back-office, la creation et l'edition d'un partenaire demandent un departement. En multi-campus, chaque ville possede son propre selecteur de departement.
- Pour « Pres de chez moi », les recommandations partenaires utilisent le code du departement du campus, pas la ville de reference du profil. Muret et Toulouse sont donc eligibles pour le 31. Le catalogue general conserve toutes les formations partenaires actives.
- Appliquer `server/database/migration_partner_departments.sql` avant de deployer cette interface ; les etapes et verifications sont detaillees dans [DEPLOYMENT.md](../DEPLOYMENT.md).

Run
1. Install: npm install
2. Dev server: npm run dev (proxy /api to http://localhost:8000)

Analytics
- Le suivi conserve le conteneur GTM existant et couvre les pages vues, l'orientation v5, l'authentification, les formations, l'espace eleve et l'offre parents.
- Le contrat des evenements et le parametrage GTM/GA4 a publier sont decrits dans [ANALYTICS_ORIENTATION.md](./ANALYTICS_ORIENTATION.md). Les changements de code ne publient pas le conteneur distant.
- `npm run verify:analytics` teste les charges utiles et les parcours avec son propre serveur Vite et des services simules, sans envoyer d'evenements a Google.

Liens sortants
- Toutes les navigations HTTP(S) externes utilisent `src/lib/outboundUrl.js` : `withZeliaUtm(href)` ajoute `utm_source=zelia` et, en l'absence de medium, `utm_medium=referral`. Une source existante est remplacee ; les autres parametres de campagne, la requete et le fragment sont conserves.
- Appliquer ce helper au rendu des `href`, aux `window.open` et aux redirections externes, pas aux donnees stockees ni aux appels API, images, scripts ou lecteurs integres. Il est partage par le rendu React et les prerendus blog/metiers.
- Les routes relatives, l'origine courante, `zelia.io` et ses sous-domaines, `mailto:`, `tel:`, `blob:` et `data:` restent inchanges, notamment les liens de partage Zelia.
- `npm run verify:outbound-urls` verifie l'attribution et la conservation des destinations ; les controles formations, backoffice et SEO couvrent aussi les liens rendus.

Performance des pages publiques
- Tailwind est compile par PostCSS, sans script CDN ni compilation dans le navigateur. La version 3 conserve les regles du Play CDN historique ; le theme est dans `tailwind.config.js`. Les classes doivent etre ecrites en entier dans les sources pour etre detectees au build.
- Les routes autres que la landing sont chargees a la demande : les graphiques, outils et ecrans connectes ne font plus partie du JavaScript initial des pages publiques. La verification de session de la landing charge aussi Supabase a la demande.
- L'accueil, `/equipe` et les pages de blog prerendus sont hydrates sans remplacer leur contenu initial. GTM reste charge une seule fois par le HTML, avec les exclusions existantes pour les portails prives et jetons d'authentification.
- Apres `npm run build`, lancer `npm run verify:web-vitals`. Le controle demarre et ferme sa propre preview ; aucun serveur externe n'est requis. Il teste la landing, une fiche formation et le blog en 390/1440 px, cache froid, reseau a 1,6 Mbit/s et latence 40 ms, CPU ralenti x4 sur mobile.
- Budgets : LCP median de trois visites <= 2,5 s, CLS <= 0,1, JavaScript charge < 180 Kio gzip. Le controle verifie aussi l'hydratation, l'absence de CDN Tailwind et de double GTM. Les API et services externes sont simules/bloques : ce test de regression ne remplace ni PageSpeed en production ni les donnees terrain CrUX.

Socle UX commun
- `src/components/ZeliaTheme.jsx` et `src/ui/SurfaceShell.jsx` choisissent un shell contextualise parmi `public`, `auth`, `orientation`, `student`, `partner` et `admin`. Toutes les surfaces recoivent la racine `.zelia-ui` et les tokens communs ; seul le shell public affiche header/footer publics.
- Bricolage Grotesque est la police unique du site (`--ui-font` et `--ui-font-body`) sur toutes les surfaces, titres, textes, contrôles et graphiques compris. La police variable est servie localement avec sa [licence OFL](./public/static/fonts/BricolageGrotesque-OFL.txt). Les tokens `--ui-*` centralisent la palette (encre, creme, violet, lilas, citron, rose et sable), les gouttieres, les echelles de titres et les ombres. Les ombres decoratives restent diffuses et legeres (`--ui-shadow`, `--ui-shadow-hover`, `--ui-button-shadow`) ; ne pas reintroduire d'offset noir dur. `tailwind.config.js` remappe les utilitaires historiques (`gray`, `black`, `blue`, `purple`, `green`, etc.) vers cette palette pour que les anciens gabarits ne reinjectent pas le theme Tailwind par defaut. Conserver uniquement les couleurs semantiques et celles propres aux personas.
- `src/styles/tokens.css`, `base.css`, `components.css` et `motion.css` sont la source des decisions UI. Le JavaScript partage `Container`, `Button`, `Card`, `Badge`, `PageIntro`, `Field`, `Feedback`, `State` et `LoadingState` via `src/ui/Primitives.jsx`.
- A partir de 1024 px, la gouttiere commune est de 5 % sur toutes les pages larges. `/parents`, l'accueil, Blog, Metiers, Formations, l'espace eleve, les outils, le portail ecole et l'admin n'ont plus de plafond global a 1200 px. Seuls la prose, les formulaires, le questionnaire et les medias gardent une largeur de lecture explicite.
- Pour une nouvelle surface, reutiliser `ui-container`, `ui-page-intro`, `ui-badge`, `zelia-card` (ou `zelia-card--flush`), `zelia-button` et les variantes `zelia-button--lime` / `zelia-button--secondary`. Conserver les couleurs semantiques et les etats selectionnes, soumis, desactives ou en erreur.
- Les champs textuels ont une taille de texte de 16 px. Les actions communes visent au moins 48 px et les autres cibles interactives 44 px. Les styles historiques Bootstrap/Aximo ne sont plus injectes a l'execution.
- Les pages publiques partagent `PublicHeader` et `PublicFooter` via `SurfaceShell`. Authentification/orientation, espace eleve, portail et admin conservent chacun une navigation dediee. Les prerendus blog/metiers et le SSR des formations utilisent les memes classes visuelles.
- Le cadre public reserve au moins une hauteur d'ecran avant le footer, y compris pendant le chargement differe ou les appels API. Conserver cette reservation pour eviter un saut de mise en page au premier affichage.
- `scripts/fixtures/assert-shared-ux.mjs` controle les styles calcules, dimensions tactiles, cartes, typographie, shell, debordements, absence de CSS legacy et hierarchie des couvertures Blog. `npm run verify:unified-ui` parcourt toutes les familles de shell de 320 a 1920 px. `npm run verify:palette` interdit les anciens hex et couleurs Tailwind arbitraires dans les sources.
- `npm run verify:tools-ui` couvre aussi les gabarits tableau de bord, resultats, discussion, emplois et fiche partenaire, avec API simulees. `npm run verify:school-portal`, `npm run verify:school-registration` et `npm run verify:admin-ui` controlent les espaces exclus.
- `npm run verify:dashboard-ui` controle l'accueil connecte apres le test a 320/360/390/439/640/641/768/1023/1024/1440/1920/2560 px : largeur desktop de 90 % centree, raccourcis lisibles, absence de debordement dans les cartes et bouton de discussion masque jusqu'a 640 px. `DASHBOARD_TEST_URL` permet de viser Vite ou la preview de production. Les regles communes ne doivent pas ecraser les dimensions propres aux raccourcis ni le masquage responsive du CTA decoratif.
- Les 11 activites de l'accueil apres le test se terminent par un retour vers `/app`, jamais vers les resultats ou la boite a outils. Les scores et documents restent consultables avant l'action finale ; le guide Parcoursup propose aussi un retour en bas de page. Avec Vite sur le port 5187, `node scripts/verify-tools-ui.mjs --dashboard-games` verifie ces parcours depuis l'accueil sur desktop et mobile, avec sauvegardes simulees.

Navigation publique partagee
- `src/components/PublicHeader.jsx` est rendu une seule fois par `SurfaceShell`. A partir de 981 px, toutes les destinations publiques et le CTA sont affiches sur une barre horizontale, y compris sur l'accueil. Le hamburger reste reserve aux largeurs inferieures ; son ouverture, son echappement et le retour du focus sont accessibles au clavier. Sur l'accueil, le CTA compact reste libelle « Commencer ».
- Le lien Metiers reste conditionne par `VITE_METIER_PAGES_ENABLED`. Les portails connectes conservent leur navigation dediee.
- Le bouton parents "Je m'inscris" reste disponible dans le hero, en dehors du menu commun.
- Avec Vite sur le port 5187 : `npm run verify:public-nav`. `PUBLIC_NAV_TEST_URL` permet de choisir un autre serveur. Le controle compare le menu et le footer sur douze pages et neuf largeurs (2560/1920/1440/1024/981/980/768/390/320 px), teste le clavier, la navigation sans rechargement et la sortie du theme vers l'espace ecole. Les API et services externes sont simules.

Landing publique (/)
- `src/pages/Home.css` reserve les compositions propres a l'accueil (mascotte encadree de formations illustratives, bandes encre/violet/citron, comparaison, quiz, choix de contact et reorientation). L'action mobile apparait une fois le hero depasse et se retire avant le dernier appel a commencer et le footer. Les animations decoratives respectent le mouvement reduit.
- Utiliser `ZELIA_MASCOT_SRC` de `src/lib/brandAssets.js` pour les interventions de la mascotte (`public/assets/images/avatar-zelia.png`). Le hero charge uniquement son derive WebP si le navigateur le prend en charge ; conserver les deux variantes synchronisees si le visuel change. Les avatars personnels et d'experts restent distincts. L'accueil montre un profil d'exemple avec le meme `PersonaRevealCard` que le bilan, charge a l'approche de la section et sans avatar externe.
- Le menu, l'apercu editorial et le pied de page donnent acces au blog. Les trois derniers articles proviennent de `src/pages/blog/posts.js`, tries par date decroissante comme la liste du blog, sans modifier le catalogue. Leurs couvertures reutilisent `BlogCover`. `RouteScrollManager` remet les navigations client `PUSH`/`REPLACE` en haut de page afin qu'un article clique depuis la landing s'ouvre sur son titre ; les ancres et les navigations `POP` conservent leur comportement.
- Les parcours orientation, parents, ecoles et connexion, le partage et les redirections des utilisateurs connectes sont conserves. Les metadonnees d'accueil sont partagees entre React et `scripts/prerender-seo.js`.

Verification de la landing (depuis client, avec Vite sur le port 5187)
1. `npm run dev -- --host 127.0.0.1 --port 5187 --strictPort`
2. `npm run verify:landing-ui`

`LANDING_TEST_URL` permet de choisir un autre serveur Vite. Le controle couvre les largeurs 2560/1920/1440/1000/768/390/320 px, le contraste des textes et actions, le menu horizontal sur ordinateur, le hamburger mobile au clavier, la carte de profil, l'action fixe mobile, l'arrivee en haut des articles, la FAQ, le partage et les redirections de connexion. Les destinations hors blog et les services externes sont simules : aucun partage, paiement ou contact reel n'est effectue. Les captures sont enregistrees dans un dossier temporaire indique en sortie.

Pages metiers (/metiers/)
- Catalogue editorial independant, conserve dans le schema Supabase `seo`, pas dans `public`.
- Une page par fiche metier officielle ROME representee dans les donnees historiques ; ses appellations sont regroupees sur la meme page, sans publier les variantes d'annonces comme des metiers differents.
- Fiches detaillees : 600–900 mots utiles, cinq sections developpees, FAQ et sources officielles ; verdict OUI/NON explique en 1–2 phrases, sommaire et CTA vers /orientation.
- Aucun lien de candidature issu des anciennes annonces et aucun appel Gemini a la visite.
- Depuis client, apres l'export serveur : `npm run build` conserve automatiquement le catalogue. `npm run build:metiers` permet aussi d'exiger explicitement sa presence. Le snapshot par defaut est `server/.generated/metiers.json` ; `METIER_SNAPSHOT_PATH` ou `-- --snapshot <chemin>` permettent d'en choisir un autre.
- Le build inclut le HTML complet, les JSON par page, les liens d'annuaire, le SEO et les sitemaps. La navigation publique "Metiers" est activee lorsque le catalogue est present.
- Un export `--preview --detailed-only` produit les fiches detaillees pilotes en `noindex`, sans sitemap metier. Un catalogue de production incomplet ou contenant encore des fiches courtes fait echouer l'export.
- Sans snapshot ni catalogue deja construit, `npm run build` conserve le fonctionnement historique. Si des pages metiers existent mais que leur snapshot a disparu ou est invalide, le build echoue avant d'effacer la version precedente, au lieu de supprimer silencieusement les fiches.
- En developpement, Vite sert les JSON depuis le meme snapshot valide, sans API distante ni generation IA ; les changements du fichier sont pris en compte au prochain chargement. En preview, seuls les fichiers du build sont servis : une donnee absente renvoie une vraie 404 JSON, jamais la page d'accueil HTML.
- `npm run verify:metier-serving` teste ces garanties sur de vrais serveurs Vite et verifie la conservation du catalogue lors d'un build classique.
- `npm run verify:metiers` construit uniquement des donnees synthetiques locales via le build classique, puis teste les vrais serveurs Vite preview/dev, HTML sans JS, SEO, navigation React, reponses HTML erronees, erreurs/reessai et largeurs 1440/768/390/320 px. Ne jamais deployer ce build de test ; reconstruire ensuite depuis l'export reel.
- Pour verifier le vrai echantillon et conserver son build : `npm run verify:metiers -- --snapshot ..\server\.generated\metiers.json`. La previsualisation doit rester non indexable et sans sitemap metier.
- Ajouter `--skip-build` pour verifier les fichiers deja construits contre ce meme snapshot. Les serveurs de test utilisent des ports attribues par Node, sans occuper le port 5173 d'un serveur de developpement existant.

Orientation (/orientation)
- Les CTA publics « Commencer », « Me découvrir » et « Faire mon test » ouvrent `/orientation?nouveau=1`. Ce départ efface uniquement le brouillon de questionnaire courant, retire l'ancien marqueur d'authentification et commence à la question 1. Une redirection vers l'inscription exige désormais un passage explicite après les 20 questions et les préférences.
- Les cinq axes de travail servent à choisir le persona, jamais le secteur. Une égalité ou des réponses insuffisamment marquées donnent un « Profil polyvalent » plutôt que des traits supposés. Un désaccord ne favorise un autre pôle que dans les cinq comparaisons qui l’annoncent explicitement ; jamais sur une question d’activité.
- Pour les nouveaux bilans, l’API demande 4 à 6 couples puis en conserve au moins 3 après contrôle séparé. Si la liste est trop courte, l’API garde les couples confirmés et fait vérifier les nouvelles propositions avant de compléter le bilan. La carte métier indique le choix qui la justifie et le diplôme associé, sans pourcentage inventé. Les offres nationales et partenaires reprennent ce choix dans « En lien avec ». `node scripts\verify-orientation-ui.mjs --result=reviewed` vérifie aussi la relecture après sauvegarde.
- La carte du bilan conserve le nom et l’avatar du persona, mais son accroche, ses points d’appui et ses pistes d’études viennent du bilan de l’élève. Les puces génériques du persona sont réservées à l’exemple de l’accueil. Les formations, l’analyse ouverte (environ 300 mots) et les métiers suivent la carte. À partir de 1024 px, le bilan utilise les gouttières communes de 5 % et répartit les sections sur plusieurs colonnes. Sur mobile, l’indice de défilement se retire après le premier mouvement. Les anciens bilans restent lisibles sans régénération ni ajout de puces inventées.
- Pendant la génération, la mascotte, ses autocollants et ses conseils accompagnent une barre indéterminée. Les rebonds et les étoiles se calment avant cinq secondes, sans bouton pause. L’illustration et la barre restent statiques si le mouvement est réduit. Si le serveur confirme une analyse incomplète pendant la préparation initiale, le client reste sur l’écran d’attente et relance une fois le même passage. Un échec persistant ou d’un autre type affiche le message et l’action « Réessayer » sur toute la largeur de la carte. Relancer la préparation après l’enregistrement des réponses ne les renvoie pas et ne modifie pas l’avatar. `node scripts\verify-orientation-ui.mjs --loading-only` vérifie ces cas, y compris après l’inscription.
- Le bilan attend les deux sources et affiche le meilleur score en premier (national à égalité), puis alterne les sources. Un partenaire pertinent apparaît donc dans les deux premières cartes. Le badge « Partenaire » reste distinct de « Là où tu peux exceller », réservé au meilleur score à partir de 80 %. Jusqu’à trois écoles partenaires sont visibles ; leurs autres programmes et campus sont dépliables.
- La recherche nationale `matching=orientation` classe tous les programmes éligibles avant de paginer. Les deux sources utilisent les départements enregistrés, sans élargissement automatique. Si aucun diplôme partenaire ne correspond directement, un programme lié aux métiers, études ou univers choisis peut être proposé sur la base de son intitulé. Ces pistes secondaires restent sous 80 %.
- Le tutoriel du pouce haut est non interactif. Les recommandations nationales affichées et la première offre d'une école partenaire activent le lead sans présélection ni notification. Déplier d'autres offres partenaires ne les active pas. Le pouce haut sauvegarde la formation dans le profil et surligne le lead dans la liste ; le pouce bas retire la formation et le lead associé au bilan. Les votes sont enregistrés dans l’ordre des clics. En cas d’échec, le bilan rétablit les derniers choix enregistrés et propose « Réessayer ».
- « Continuer » attend les écritures en cours puis confirme les choix sans demander de téléphone. Les partenaires choisis voient « Souhaite être recontacté » ; le téléphone facultatif du profil reste soumis aux autorisations habituelles. La réservation d’un appel avec Zélia est indépendante.
- « Proposer d’autres formations » utilise les mêmes critères et exclut les offres déjà affichées ; les choix conservés se présentent dans les mêmes cartes que les nouvelles suggestions et restent modifiables.
- Actualiser le bilan restaure l’analyse et les choix du même passage depuis le serveur, même avant « Continuer ». Une sélection non confirmée ne permet pas de sauter l’étape de contact.
- Les listes, dossiers et statistiques ouverts de l’administration et du portail école se mettent à jour sans rechargement manuel. Le badge « Actif » est indépendant du statut de suivi de l’école. Chaque espace utilise sa propre session et partage une seule requête d’attente entre ses vues.
- Dans la question de mobilite, un departement facultatif distinct du domicile filtre les offres sur tout le departement. Les villes des libelles ne sont que des reperes.
- Après confirmation, l’étape indépendante `/orientation?etape=conseiller` remplace le bilan, avec ou sans choix partenaire. Le retour au bilan garde les choix ; recharger l’étape dans le même onglet ne relance pas l’analyse. Si aucun numéro n’est réutilisable, il est demandé uniquement après le choix d’un créneau et sert à cet appel, sans être transmis aux écoles. Sans disponibilité, l’élève peut actualiser, écrire à Zélia ou choisir « Continuer sans rendez-vous ». Le fichier `.ics` conserve son rappel. Avec Vite sur le port 5187 : `node scripts\verify-orientation-ui.mjs --followup-only` et `node scripts\verify-orientation-ui.mjs --result=no-partner-match` vérifient les deux parcours.
- À la fin du bilan, « Est-ce que ça te correspond, ça t’a plu ? » propose seulement Oui ou Non. Après Non, le motif « Pourquoi ? » est obligatoire avant l’enregistrement. La fiche utilisateur du back-office affiche l’avis, son motif et sa date.
- La v7 présente exactement les 20 questions retenues : 5 comparaisons explicites de façon de travailler et 15 activités indépendantes. Plusieurs activités peuvent coexister. Sur les cinq comparaisons seulement, un désaccord favorise l’autre côté annoncé dans la question.
- Les touches 1 à 5 suivent l’affichage : Carrément / Plutôt oui / Je ne sais pas / Plutôt pas / Pas du tout. Le choix central est enregistré pour la progression et la reprise, mais ne pèse pas sur le profil. Les flèches et les swipes gardent les deux extrêmes de l’échelle. Les libellés s’animent sans déplacer les boutons. `node scripts\verify-orientation-ui.mjs --questionnaire-only` vérifie aussi le mouvement réduit.
- Les six etapes de preferences apres le test gardent le meme alignement en haut et le meme espacement sous l'en-tete que les questions, sans centrage vertical variable. L'en-tete conserve sa hauteur quand le bouton retour apparait ; `verify:orientation-ui` controle ces dimensions sur desktop et mobile.
- Les six étapes utilisent les mêmes cartes à icône. « Près de chez moi » affiche le sélecteur multi-départements avec la même UX ; « N'importe où » conserve le département dans le formulaire d'inscription. « Changer de ville » n'est plus proposé. Sur mobile, les choix de mobilité prennent toute la largeur. Les cartes font au moins 48 px et leurs descriptions restent visibles. La page peut défiler sur les petits écrans et revient en haut à la question suivante. `--questionnaire-only` vérifie l’accès aux actions à 320 × 568 px et 390 × 844 px.
- Si aucune des 15 activités ne reçoit « Carrément » ou « Plutôt oui », l’élève doit choisir au moins un univers à explorer à la dernière étape, y compris après une reprise. Sinon cette sélection reste facultative. Les préférences ne mesurent pas les aptitudes.
- Après les réponses 5, 10 et 15, Zélia apparaît dans un médaillon 3D animé (`OrientationMilestoneReward.jsx`, perspective CSS multi-plans et mouvement fluide) **avec** la question suivante, accompagné d’une phrase personnalisée d’après les réponses déjà données. La phrase est annoncée poliment sans prendre le focus et reste jusqu’au choix suivant, même si l’animation est désactivée. Ni retour, ni correction, ni reprise ne rejouent un palier. Aucun clic, délai, envoi d’une réponse ou service Google n’est nécessaire au palier.
- `src/lib/orientationMilestones.js` reprend les libellés réellement approuvés : un style et une activité à 5/20, les envies récentes à 10/20, un axe confirmé et un intérêt à 15/20. À défaut, le message indique simplement la progression.
- Les phrases livrées ont été rédigées et relues localement, sans génération Google. Pour préparer d’autres propositions hors parcours : reprendre **uniquement** le [brief fictif fixe](scripts/editorial/orientation-milestones.prompt.txt) dans Gemini 3.1 Flash-Lite, relire chaque proposition et modifier manuellement les constantes. Ne jamais coller de réponses, de bilans ou de données de comptes. Le brief et le modèle ne sont pas chargés par le client.
- Avant de déployer l’API puis le client, appliquer [migrate_questions_v7.sql](../server/database/migrate_questions_v7.sql). Les données enregistrées en v1 à v6 sont préservées ; un brouillon antérieur ne reprend pas en v7. Vérifier les 20 questions en préproduction avec un profil fictif. Avec Vite sur le port 5187, `node scripts\verify-orientation-ui.mjs --milestones-only` couvre les trois paliers hors ligne sur mobile, leur non-répétition et le mouvement réduit.
- Avec Vite sur le port 5187 : `npm run verify:personas` puis `npm run verify:orientation-ui`. Les API sont simulees : aucune generation IA reelle.

Page parents (/parents)
- Presentation de la formation d'une heure, situations du quotidien, programme et groupe WhatsApp.
- Mise en page editoriale inspiree du blog et de l'accueil : introduction et video cote a cote sur desktop, navigation par ancres, programme en cinq cartes et inscription avec recapitulatif du parcours. Les cartes s'empilent sur mobile. Le format annonce une heure, dont quinze minutes de questions.
- Les sections et le hero partagent un cadre centre de 1200 px maximum, sans etirer les colonnes sur les tres grands ecrans. Cette page conserve les gouttieres communes, avec un rythme vertical de 64 px sur ordinateur/tablette et 44 px sur mobile.
- Les styles de la page sont limites a `ParentsFormation.css`, sans dependance au gabarit du questionnaire. Les cartes, boutons et champs reutilisent le socle UX commun.
- Video YouTube responsive : https://www.youtube.com/watch?v=__cJzw_RYnM.
- Trois appels a l'inscription affichent le tarif fourni par l'API de paiement, comme le formulaire Stripe.
- Garantie affichee : 100% satisfait ou rembourse sous 14 jours. Le choix du creneau Calendly reste accessible uniquement apres confirmation du paiement.
- Au retour du paiement, l'inscription est affichee directement sous le menu, apres chargement des polices et mise a jour du tarif. Les CTA conservent leur defilement doux, sauf si l'utilisateur prefere les mouvements reduits.

Verification locale (depuis le dossier client, dans deux terminaux)
Prerequis : dependances installees et Chromium disponible via `node node_modules\@playwright\test\cli.js install chromium`.

1. npm run dev -- --host 127.0.0.1 --port 5191 --strictPort
2. npm run verify:parents-ui

Le controle Playwright simule les API, Stripe, YouTube et Calendly : aucun paiement ni rendez-vous reel n'est cree.
Il couvre les textes, les trois CTA, les ancres, les espacements, les alignements, les colonnes desktop et l'empilement mobile aux largeurs 3840/2560/1920/1440/1024/1000/768/390/320 px, le formulaire et les retours de paiement.
Pour tester un autre serveur local, definir PARENTS_TEST_URL. La lecture reelle de la video et la reservation Calendly restent a verifier manuellement.

Page profil (/app/profile)
- Identite et raccourcis, informations modifiables, CV et diplome, visuel Zelia et autorisations de partage.
- Palette Zelia vert citron/rose, cartes responsives et controles accessibles au clavier.
- Le diplome utilise une carte compacte ; sa source PDF reste au format original, hors ecran.
- L'accord general et le blocage de chaque ecole restent independants.

Verification du profil (depuis le dossier client, dans deux terminaux)
1. npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
2. npm run verify:profile-ui

Le controle simule les API et les documents : aucune donnee reelle n'est modifiee.
Il couvre les largeurs 1440/1000/768/390/320 px, l'edition et son annulation, les erreurs/reessais,
les autorisations, les etats du CV et les telechargements du visuel et du diplome PDF.
Pour cibler un autre serveur, definir PROFILE_TEST_URL.

Regression du blocage HTTP 429 : `node scripts/verify-profile-rate-limit.mjs` avec le meme serveur Vite. Le controle couvre le message d'attente et `Retry-After`, les erreurs du profil et du bilan, puis la recuperation apres reessai sans bilan existant.

Formations et ecoles (/app/formations)
- Une seule grille rassemble les formations nationales et toutes les formations partenaires actives, avec leurs campus. La couleur et le libelle distinguent les partenaires.
- Dans chaque groupe (correspondances puis pistes a explorer), trois formations nationales alternent avec un partenaire, tant que les deux sources sont disponibles. Les scores restent inchanges et aucun partenaire n'est retire de la liste.
- La decouverte nationale utilise les intitules du bilan et leurs mots thematiques (acronymes developpes, termes de diplome retires). Chaque visite ou clic lance au plus trois requetes successives de 24 formations, avec arret anticipe des que 24 correspondances sont reunies. Les sujets et pages restants attendent le bouton "Chercher d'autres formations nationales", sans chargement automatique de tout le catalogue ni elargissement de la localisation.
- La premiere grille attend la fin du premier lot national et le chargement des partenaires et de leurs scores : les partenaires ne s'affichent pas seuls pendant la recherche nationale. Les cartes deja chargees restent visibles lors de la pagination. Une recherche remplacee est annulee et ne lance plus de pages.
- Les correspondances sont recalculees a chaque visite depuis le bilan enregistre et les dernieres preferences, sans regenerer le bilan IA ni reutiliser les anciennes selections comme signaux.
- Pour les bilans contrôlés, le classement compare le diplôme lié à un métier retenu avec chaque filière principale (`fl`) ou, à défaut, le titre. Une option, une mineure ou l’accès santé d’une licence ne changent pas sa discipline. Un portail pluridisciplinaire ou une piste appuyée par un seul repère hors projet explicite ne peut pas obtenir le badge de meilleure correspondance.
- Le pourcentage utilise le meme calcul thematique et les memes regles de niveau que le test. Il ne represente pas une probabilite d'admission. Sans correspondance, la carte indique "A explorer", sans score invente.
- L'en-tete reste compact, sans sous-titre ; l'explication des pourcentages se deplie a la demande. Sans bilan, le catalogue national reste consultable avec les partenaires, sans pourcentage.
- La recherche libre et le filtre de ville agissent dans la meme grille. Aucun filtre de ville n'est impose aux partenaires. Une preference "pres de chez moi" limite la recherche nationale, avec elargissement explicite possible.
- Les anciennes URL /app/ecoles-partenaires, ?tab=formations et #formation-ID restent utilisables. Explorer une fiche ne transmet aucune donnee ; les demandes d'informations conservent leur notice de partage et leurs etats d'envoi.
- Les erreurs de bilan, catalogue, partenaires et demandes sont visibles et reessayables independamment des resultats disponibles.

Verification formations (depuis client)
1. npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
2. npm run verify:formations-ui

FORMATIONS_TEST_URL permet de choisir un autre serveur. Les API sont simulees et aucun contact reel n'est cree. Le controle utilise le CDN Tailwind deja requis par l'application et bloque les autres services externes. Il couvre les scores partages, les campus, le recalcul, les liens, le formulaire accessible sans compte sur les fiches nationales et son partage facultatif sur les fiches partenaires, la pagination, les erreurs partielles et les largeurs 1440/390/320 px. Le scenario principal exige 18 formations nationales et 6 partenaires dans les 24 premieres cartes, y compris lorsque la recherche exacte et la premiere page SQL ne contiennent aucune formation pertinente.

Blog (/blog)
- Les cinq articles du lot du 3 novembre 2026 sont dans `src/pages/blog/editorialPosts.js` : textes, tableaux, graphiques, FAQ, sources et liens internes.
- Les routes et la liste du blog utilisent ces memes donnees via `posts.js`. Les titres restent en casse naturelle, sans transformation CSS en majuscules.
- Sur ordinateur, le hero alterne le titre et la couverture chiffree sur deux colonnes. Le corps conserve une colonne de lecture plafonnee, une colonne laterale de sommaire/CTA et aucune grande carte autour de la prose. Sur tablette/mobile, le contenu passe sur une colonne et propose un sommaire repliable avant l'article.
- Les resumes, encadres parents, tableaux, graphiques, FAQ, liens internes et articles lies possedent leurs propres espacements et dimensions. Les ancres de section gardent une marge sous le header fixe.
- `npm run build` genere le HTML complet du blog et de ces cinq articles, avec les metadonnees partagees, les schemas BlogPosting, BreadcrumbList et FAQPage. Les anciens articles conservent leur prerendu de metadonnees.
- Ajouter les prochaines URLs dans `public/sitemap.xml`. Le controle SEO verifie leur presence.
- Les couvertures actuelles sont des reperes chiffres mis en page, sans image distante. Les illustrations de la Bande et les URLs TikTok restent a fournir. Renseigner `image` pour le partage social, et `videoUrl` pour afficher le lien vers la video correspondant a `videoTitle`.
- Les informations et annonces reprennent le lot editorial fourni, date du 3 novembre 2026. Revalider les sources officielles avant diffusion, notamment si un calendrier ou une mesure evolue.

Verification du blog (depuis le dossier client)
1. `npm run build`
2. `node scripts/verify-blog-seo.mjs`
3. Avec le serveur Vite disponible sur le port 5187 : `node scripts/verify-blog-ui.mjs`.

Le controle UI couvre les cinq articles, les grilles du hero et du corps, l'absence de carte autour de la prose, le sommaire mobile, le decalage des ancres, les graphiques, les FAQ, les liens internes, la casse des titres et les largeurs 1440/390/320 px.
Pour tester un autre serveur, definir `BLOG_TEST_URL`.
Pour verifier le build via `npm run preview`, definir aussi `BLOG_TEST_STATIC=1` : le controle utilise les repertoires prerendus avec leur slash final (comme les index servis par Nginx) et teste la lecture sans JavaScript.

Boite a outils et jeux (/app/outils)
- Les outils partagent le cadre ToolExperience : titre, objectif, retour aux outils et styles limites a ces pages.
- Les quiz statistiques et les mises en situation utilisent les memes composants de progression, de reponse et de feedback.
- Les classements restent utilisables au glisser-deposer, au clavier et avec des boutons monter/descendre.
- Chaque outil garde son enregistrement explicite : aucun bouton du layout ne remplace ou ne court-circuite une sauvegarde.
- Les anciennes URLs /app/niveau/:id redirigent toujours vers les outils fonctionnels correspondants.

Verification locale des outils
1. npm run dev -- --host 127.0.0.1 --port 5187 --strictPort
2. npm run verify:tools-ui

Le controle simule les API, l'authentification et les images, sans generation IA ni sauvegarde reelle. Tailwind et les styles sont compiles par Vite ; le script n'a pas besoin d'un runtime CDN.
Il couvre tous les outils actifs, les jeux complets, les erreurs/reessais d'enregistrement et les largeurs 1440/390/320 px.
Pour cibler un autre serveur Vite local, definir TOOLS_TEST_URL. Les autorisations micro, les exports PDF et la lecture YouTube restent a verifier manuellement.

Connexion (/login)
- Carte responsive dans la palette Zelia, connexion Google ou email, affichage/masquage du mot de passe et erreurs annoncees aux lecteurs d'ecran.
- Les redirections `after`, le callback Google et la reprise du bilan existant restent geres par `authFlow.js`.
- Les styles de `Login.css` sont limités aux écrans d’authentification et ne dépendent pas du CDN Tailwind. L’inscription reprend le logo noir des pages publiques. Les champs restent compacts (44 px de haut sur les petits écrans) et passent en une seule colonne pleine largeur jusqu’à 600 px. Les mentions d’accord restent visibles et la page peut défiler si nécessaire.
- La mention légale de l'inscription renvoie aussi vers la liste partenaires (`/legal/partenaires`), alimentée par la base et jamais indexée (`noindex`).

Verification de la connexion
1. Avec le serveur Vite local sur le port 5187 : `npm run verify:login-ui`.
2. Pour un autre serveur, definir LOGIN_TEST_URL.

Les appels d'authentification et les pages de destination sont simules : aucun compte reel n'est connecte.
Le controle couvre 1440/390/320 px, le clavier, les champs obligatoires, les erreurs/reessais email et Google, la conservation des reponses et les redirections.
