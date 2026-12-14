# Zelia V2 Development Guide

## Dashboards et comptes partenaires

Appliquer [migration_partner_dashboards.sql](server/database/migration_partner_dashboards.sql) apres les migrations portail v1/v2, back-office, reglages partenaires et demandes d'inscription ecoles, puis [migration_partner_dashboards_auto_spaces.sql](server/database/migration_partner_dashboards_auto_spaces.sql). Chaque partenaire existant ou futur dispose automatiquement d'un espace unique pour ses formations et campus, y compris les formations archivees. Les correspondances du catalogue national restent a valider manuellement ; un nom ressemblant ne donne aucun droit sur ses eleves.

Les tableaux `/admin/partenaires` et `/admin/ecoles` affichent directement **Voir le dashboard** et **Gerer les acces**. Pour MyDigitalSchool deja partenaire, ne pas recreer une ecole : son espace existe apres migration ; ouvrir **Gerer les acces**, renseigner le contact, l'inviter et valider son acces. La creation manuelle reste reservee aux autres ecoles. La demande publique ne cree toujours pas de compte Auth et rejoint l'espace d'un partenaire deja connu sans lui accorder de connexion. L'apercu partage les ecrans du portail, mais ses API refusent toute mutation.

La creation automatique ne fabrique ni email, ni mot de passe, ni utilisateur Auth. Un espace partenaire sans contact conserve `email = NULL` et affiche **Contact a inviter** ; les autres comptes entreprises continuent d'exiger un email en base. L'email est renseigne lors du rattachement du proprietaire invite. Les formations partenaires sont rattachees par leurs identifiants, avec l'origine systeme `partner` sans inventer d'administrateur validateur. Les espaces existants sont reutilises et leurs proprietaires, statuts et consentements sont conserves. Une ambiguite entre plusieurs espaces homonymes fait echouer explicitement la migration ; il faut verifier les anciens rattachements avant de relancer. Le changement d'ecole d'une formation et le retrait de son lien automatique sont bloques pour eviter un transfert implicite des donnees.

Les invitations utilisent Supabase `generateLink` puis le mailer SMTP existant, configurable avec Resend. Le mot de passe est choisi sur `/espace-ecoles/activation`, jamais par Zelia ou un collegue. Les comptes existants ne sont ni ecrases ni supprimes ; retirer un membre retire uniquement son appartenance. Les echecs SMTP sont visibles et l'invitation peut etre renvoyee. Les emails natifs de recuperation utilisent le SMTP configure dans Supabase Auth, distinct de la configuration serveur.

Les parcours `/espace-ecoles/mot-de-passe-oublie` et `/espace-ecoles/securite` gerent recuperation, changement de mot de passe et TOTP facultatif. Une fois un facteur verifie, toutes les routes privees ecoles exigent une session AAL2. La recuperation du mot de passe ne contourne pas le facteur. Les trois clients Supabase conservent leurs sessions distinctes ; seuls les callbacks ecoles consomment les liens d'activation ecoles.
Les URLs des espaces prives et de l'activation ecole sont exclues des evenements analytics publics. Le chargement direct de ces pages ne demarre pas GTM, pour que les liens d'activation ne transmettent pas leurs jetons via une URL de pageview. Le suivi des pages publiques ecoles reste inchange.

Les leads regroupent les demandes explicites du questionnaire, les fiches nationales et les candidatures partenaires. Un rattachement de catalogue deplace vers une autre ecole ne transfere pas les accords historiques. Un resultat simplement affiche ne cree pas de lead. Les references nationales/partenaires determinent l'origine ; une presence dans les deux catalogues ne requalifie pas l'historique. Les segments naturel seul, sponsorise seul et mixte sont exclusifs. Un eleve identifie est compte une fois par ecole ; les demandes anonymes restent separees par demande et ne donnent jamais acces a un compte par simple correspondance d'email. Les series datent les demandes, pas les inscriptions.

L'historique conserve les demandes explicites et les contacts effectivement reveles, sous reserve de rattachements valides. Les simples affichages sans demande et sans revelation ne sont pas convertis en nouvelles autorisations. Les champs historiques restent accessibles, mais les reponses brutes exigent l'accord versionne `orientation-dossier-v1`. Le dossier detaille et les coordonnees sont envoyes seulement apres revelation autorisee (ou consultation admin tracee). Le profil eleve permet de confirmer/retirer l'accord general et de bloquer une ecole ; un accord donne directement a une ecole reste distinct de l'accord general. Un retrait bloque les lectures/revelations/exports futurs, sans rappeler les fichiers deja telecharges.

Les listes, statistiques et exports partagent la meme requete SQL et les memes filtres. Le CSV utilise un instantane SQL unique, sans coupure a 1000 ou 5000 lignes et avec protection des cellules interpretables comme formules. Les notifications n'embarquent aucune reponse au questionnaire ; leurs erreurs et relances sont accessibles dans la fiche ecole. Un verrou SQL evite les envois concurrents repetes pour un meme lead ; une interruption SMTP peut toutefois necessiter une verification de delivrabilite avant relance.

### Interface de l'espace ecoles

L'arrivee apres connexion reste `/espace-ecoles/leads`. La navigation laterale regroupe **Leads**, **Statistiques**, **Mes formations**, **Connecteur CRM**, **Equipe** et **Securite** ; sur mobile, elle s'ouvre avec le bouton de navigation. Le connecteur est limite a Grimp en V1 : seul le proprietaire peut enregistrer et activer son jeton, le controle verifie `leads:write`, puis un lead fictif doit etre effectivement cree dans Grimp avant que l'API n'autorise l'activation. L'activation ne traite aucun historique et un lead n'entre dans la file qu'apres sa revelation. Les filtres secondaires sont repliables sur mobile. Les dossiers s'ouvrent dans un panneau lateral, plein ecran sur telephone, sans perdre la recherche ni la page courante. Le panneau regroupe les informations autorisees, le statut et la note interne ; Echap le ferme et rend le focus a son bouton d'ouverture.

Les reglages `/espace-ecoles/securite` utilisent le cadre du portail. L'activation, la recuperation et le defi `/espace-ecoles/securite?challenge=1` restent autonomes : le defi MFA n'appelle pas `/school-portal/me` avant la verification AAL2. Les formulaires d'acces partagent la meme presentation. L'edition des formations personnalisees s'ouvre sur demande dans un panneau. Les ecrans partages avec l'apercu administrateur restent en lecture seule, sans seconde sidebar.

Les styles `sp-` sont limites a l'espace ecoles. Les surcharges `!important` des bordures et espacements de champs neutralisent uniquement les regles globales historiques equivalentes ; ne pas les remplacer par une modification globale du theme. Les icones sont des SVG locaux de `react-icons`, et leurs dimensions ne s'appliquent pas aux graphiques ApexCharts.

Verifications locales sans acces aux donnees distantes :

```powershell
npm --prefix server run verify:school-portal
npm --prefix client run verify:school-portal
```

La verification navigateur utilise Vite sur le port 5187 (voir ci-dessous), ou `BACKOFFICE_TEST_URL`. Auth, SMTP, Grimp et les autres API sont simules. Les tests SQL couvrent RLS, consentement, homonymes, origine mixte, references bigint, plus de 5000 leads, ainsi que la file Grimp, les doublons, le verrou de reconfiguration et les reprises historiques. Le chiffrement AES-GCM et le worker sont verifies sans appel distant. La recette du vrai tenant Grimp et les reglages Supabase/Resend restent a effectuer en staging.

Le controle UI couvre les filtres combines, l'export CSV filtre, la pagination, les notes/statuts, les erreurs, les panneaux au clavier, les formations et membres, les defis MFA avant acces au portail et les etats de compte. Les largeurs verifiees sont 1920, 1440, 1024, 390 et 360 px, avec controle du debordement horizontal, des dimensions des graphiques et des champs tactiles. Definir `SCHOOL_PORTAL_SCREENSHOTS` avec un chemin de dossier local pour conserver les captures de recette ; aucune donnee distante n'est utilisee.

## Sitemaps formations

L'annuaire public non filtre et les fichiers `/sitemap-formations-N.xml` utilisent le meme ensemble d'identifiants canoniques. L'annuaire pagine **apres** deduplication, par annee decroissante puis `id` croissant. Les sitemaps gardent des blocs de 5000 URL tries par `id` et lus par lots de 500. Si une ligne attendue manque, le bloc echoue au lieu de publier un XML tronque. L'index n'annonce pas de `lastmod` calcule a partir de la date de consultation.

Sans index de deduplication, la lecture par curseur reste disponible : seule la recherche de l'`id` de depart utilise un offset, puis les lignes completes sont lues par pages de 1000 avec `id > curseur`.

Le compteur et les XML restent en cache pendant une heure. Les requetes simultanees pour le meme compteur ou fichier partagent le travail en cours. Un timeout est retente une seule fois ; un echec persistant reste journalise et renvoie HTTP 500, sans mettre en cache un sitemap incomplet.

Verification locale sans acces a Supabase :

```powershell
npm --prefix server run verify:sitemap
```

Les tests couvrent les blocs profonds, les identifiants non consecutifs et de grande taille, la limite PostgREST de 1000 lignes, le contenu XML, le cache, les acces simultanes et les erreurs. Ils ne mesurent pas les temps d'execution de la base distante.

## Inscriptions partenaires / ecoles

Le formulaire `/espace-ecoles/inscription` enregistre une demande sans mot de passe, sans creation de compte Auth et sans connexion automatique. Il conserve la selection d'un etablissement connu et demande le prenom, le nom et l'email professionnel. La page et la confirmation annoncent un recontact dans les **2 jours ouvres**.

Appliquer [migration_school_registration_requests.sql](server/database/migration_school_registration_requests.sql) avant de deployer. Les demandes sont visibles dans `/admin/inscriptions-ecoles` (menu **Inscriptions ecoles**), avec recherche par etablissement/contact/email et pagination. Seul le backend peut lire ou inserer ces donnees ; le back-office reste reserve aux administrateurs existants. Le suivi de contact se fait manuellement, sans creation automatique d'un acces. Les comptes ecoles existants restent inchanges.

Controles locaux, avec base en memoire et API navigateur simulees (aucune donnee distante) :

```powershell
npm --prefix server run verify:school-registration
npm --prefix client run verify:school-registration
```

Le controle navigateur utilise le serveur Vite local decrit ci-dessous (`BACKOFFICE_TEST_URL` pour changer son adresse).

## Back-office local

La nouvelle interface est disponible sur `/admin/connexion`. Elle utilise une session Supabase distincte dans `sessionStorage`, sans deconnecter les sessions eleve ou ecole. Les deux administrateurs se connectent avec leurs comptes existants ; aucune inscription admin n'est proposee.

Dans Utilisateurs, la fiche affiche les noms des metiers de la derniere analyse d'orientation et les questions avec les reponses enregistrees de l'eleve, pour une verification manuelle en lecture seule. Seul le questionnaire `inscription` est concerne ; aucune IA n'est appelee et aucun resultat n'est modifie. L'absence de reponses ou d'analyse est indiquee explicitement. Aucune migration supplementaire n'est necessaire.

Les formations selectionnees sont prioritaires : dernieres selections sur l'accueil, liste par defaut dans `/admin/resultats` et rappel dans les fiches utilisateurs/analyses. Appliquer [migration_backoffice_selections.sql](server/database/migration_backoffice_selections.sql) pour activer cette vue. La recherche porte sur formation, etablissement, ville et utilisateur ; les demandes partenaires ont un filtre et un statut distincts. Les analyses restent disponibles dans leur onglet, en lecture seule.

Les noms des formations sont cliquables depuis le tableau de bord, les selections, les fiches utilisateurs/analyses et les listes du catalogue et des partenaires. Appliquer [migration_backoffice_selection_links.sql](server/database/migration_backoffice_selection_links.sql) apres la migration des selections : la lecture reconstruit le lien des selections compactes (`link` a la racine) et conserve les anciens formats `detail.link`, `raw.fiche`, `raw.link`, `fiche` et `etab_url`. La sauvegarde preserve aussi les liens des formats historiques. Aucune reponse ou selection existante n'est modifiee et aucune nouvelle analyse n'est necessaire.

Le lien web enregistre (fiche de formation ou site de l'etablissement) s'ouvre dans un nouvel onglet, sans quitter le back-office. La mention « Lien indisponible » reste reservee aux selections sans lien HTTP(S) exploitable. Aucun lien n'est invente. La migration suffit pour restaurer la lecture des liens deja enregistres ; deployer le backend mis a jour pour la sauvegarde des autres formats historiques.

Pour le pilotage de la grille commune de recommandations, appliquer aussi [migration_backoffice_partner_results.sql](server/database/migration_backoffice_partner_results.sql). Les trois reglages sont dans chaque fiche `/admin/partenaires` : affichage dans les recommandations, accent visuel et priorite (0 a 100). Le controle pur du melange peut etre execute sans navigateur : `node client/scripts/verify-backoffice.mjs --results-only`.

La case d'affichage rend une formation active eligible aux recommandations, sans forcer une correspondance avec tous les profils. Le calcul est partage entre le national et les partenaires (`client/src/lib/formationRelevance.js`, reutilise par `GET /api/ecoles/matched` via `client/src/lib/partnerRelevance.js`). Pour un bilan controle, la famille et la specialite du diplome valide sont comparees aux filieres `fl` prises separement ou au titre de l'offre. Une option, une mineure ou une voie d'acces secondaire ne suffisent pas. Un partenaire sans correspondance thematique ou hors du niveau vise n'est jamais affiche, meme prioritaire ou situe dans la ville de l'eleve. La priorite du back-office ajoute au plus 5 points au classement entre partenaires pertinents (100 = +5) : elle departage des correspondances proches sans modifier le score affiche. Le parcours affiche au maximum 3 formations partenaires, apres exclusion des formations archivees ou masquees et dedoublonnage, avec un seul campus par formation d'une meme ecole (celui de la ville de l'eleve en premier). L'API conserve tous les candidats compatibles, sans coupure prematuree a 12, pour appliquer la limite de 3 apres le classement et le filtre « pres de chez moi ». Le catalogue general reste distinct des recommandations personnalisees.

Les sigles de diplomes reconnus (par exemple BTS SIO) sont developpes dans les intitules des formations comme dans les recommandations d'etudes de l'analyse. Le matching reste donc possible si une seule des deux sources utilise le sigle. Les tests de pertinence et d'integration partenaires couvrent ce cas, ainsi que la parite des scores avec les formations nationales.

La vue d'ensemble affiche le cumul des inscriptions eleves sur 30 jours, 90 jours ou 365 jours, avec les nouvelles inscriptions de la periode. Appliquer [migration_backoffice_student_growth.sql](server/database/migration_backoffice_student_growth.sql) pour activer cette statistique. Les comptes proprietaires/membres d'ecoles et les deux administrateurs sont exclus ; les comptes suspendus restent des inscriptions. La serie est calculee en SQL par jour UTC, sans limite de pagination. Elle est reconstruite a partir des comptes Auth encore presents et de leurs roles actuels : les suppressions et anciens changements de role ne constituent pas un historique conserve.

Avant un usage reel, suivre [la mise en service](DEPLOYMENT.md#back-office-mise-en-service) : migrations portail/partenaires presentes, application manuelle de [migration_backoffice.sql](server/database/migration_backoffice.sql), puis configuration serveur des deux `BACKOFFICE_*_USER_ID`. Ne pas reinitialiser une base existante avec le script de setup ci-dessous. Sans migration, les routes privees repondent `503` par securite.

Depuis la racine du workspace :

```powershell
npm --prefix server run verify:admin
npm --prefix client run build
node client/node_modules/@playwright/test/cli.js install chromium
```

Demarrer les serveurs dans deux terminaux :

```powershell
npm --prefix server run dev
npm --prefix client run dev -- --host 127.0.0.1 --port 5187 --strictPort
```

Puis verifier les parcours avec les API simulees :

```powershell
npm --prefix client run verify:admin-ui
```

Ouvrir `http://127.0.0.1:5187/admin/connexion`. Le port 5187 est autorise par CORS uniquement en developpement ; `VITE_API_URL` doit cibler l'API locale. Pour un autre serveur client, definir `BACKOFFICE_TEST_URL` et configurer son origine cote backend. Les captures des tests sont dans le dossier temporaire `zelia-backoffice-tests`. Les tests navigateur/SQL n'utilisent pas les vrais comptes ni les donnees distantes.

Les controles automatises couvrent les refus d'acces, les formulaires et confirmations, les sessions isolees, la pagination, les permissions RLS, ainsi que l'absence de suivi sur une entree directe `/admin`. Le graphique est verifie en SQL (cumul initial, jours vides, exclusions, calendrier UTC) et en navigateur (trace, periodes, etats vide/erreur, desktop/mobile). Les selections sont testees en SQL (dernier recapitulatif, indicateurs booleens, dedoublonnage, JSON invalide, partenaires archives, plus de 1000 lignes) et en navigateur (recherche, origine, utilisateur, pagination, details en lecture seule, etats vide/erreur, desktop/mobile). La migration distante et les connexions des deux comptes reels restent a valider manuellement en staging.

## Parcours orientation

Le parcours conserve les questions et informations complementaires, puis le formulaire pour les nouveaux comptes, puis les resultats. Les questions ont une presentation sans badge decoratif. Le compteur et la barre restent visibles sur mobile : 0 % avant la premiere reponse, 100 % apres la derniere, avec retour et reprise sauvegardee. Cette progression ne mesure pas la duree du calcul.

Les choix Oui/Non de secours des questions sans options sont normalises des le chargement. L'affichage et la validation de reprise utilisent ainsi les memes choix : apres inscription, les reponses deja donnees permettent de lancer l'analyse sans revenir a une question intermediaire. Une reponse absente ou incompatible demande toujours une correction.

Pendant la transition entre deux questions, seule la premiere reponse est acceptee : doubles touches, clics, swipes et clavier ne peuvent pas sauter une question ni ecraser le choix enregistre. Un retour arriere annule la transition en attente ; un geste tactile annule ne valide aucune reponse. La verification navigateur couvre un parcours Android/Chrome simule avec touches rapides sur les 20 questions, puis inscription et affichage des resultats.

Pendant le calcul du profil et la recherche des formations, une barre indeterminee accompagne un cerveau SVG local et des messages courts ("Gimgembre", "Ca charbonne"). Aucun pourcentage fictif ni attente artificielle : l'affichage suit les operations reelles. Le mouvement reduit desactive les animations et la rotation des messages ; le libelle d'etat reste accessible. Un echec du calcul permet de reessayer sans refaire les questions.

Le formulaire d'inscription propose un champ téléphone facultatif enregistré dans `profiles.phone_number` lorsqu'il est renseigné, ainsi que deux cases non pre-cochees : une acceptation obligatoire des conditions et du partage avec les seules ecoles sollicitees, et une option email facultative independante. Les indicateurs conditions/partage restent distincts dans les donnees, avec l'accord serveur versionne existant. Un echec d'enregistrement de cet accord ne termine pas l'inscription ; une nouvelle tentative reutilise le compte deja cree. Aucun nouvel accord n'est impose aux comptes existants et le retrait depuis le profil reste disponible. L'affichage d'une recommandation ne constitue pas une transmission automatique.

Avant mise en production, faire valider juridiquement le regroupement obligatoire des conditions et du partage, notamment pour le public mineur et le caractere libre du consentement. Les textes juridiques actuels decrivent un accord distinct : leur adaptation attend cette validation, sans nouvelle affirmation de conformite RGPD.

Les CTA « Decouvre tes formations » et « Decouvre tes metiers » affichent une fleche vers la droite. Le second reste fixe en bas de l'ecran pendant le chargement et la consultation des formations ; un espace reserve permet de consulter le dernier resultat sans le masquer.

Dans le bilan, « Ça m’intéresse » et « Validé » enregistrent chaque like et retrait par `PUT /api/users/orientation-selection`, sans attendre « Continuer ». Aucun choix par defaut. Le premier like active l'eleve dans l'administration et cree le lead pour l'ecole rattachee, avec ses droits habituels et une notification dedupliquee. Les tableaux de bord ouverts relisent leurs donnees sur signal authentifie. Retirer une offre retire son activite, sans effacer les autres choix ni les demandes independantes. Ces clics n'appellent pas `/ecoles/submit` et ne creent pas de `contact_submitted`. La confirmation par `POST` reste distincte et demande le numero de rappel uniquement pour les partenaires retenus. La sauvegarde et la lecture dans le back-office conservent tous les choix, meme au-dela de 20 elements.

La mention « La ou tu peux exceller » distingue une seule formation affichee : celle au meilleur score de correspondance, partenaires compris, a partir de 80. En cas d'egalite, la premiere dans l'ordre d'affichage est retenue. Pour les nouveaux bilans, seules les correspondances completes et ciblees, soutenues par plusieurs reperes dont une activite ou par le projet explicite, peuvent atteindre ce seuil. Les formations plus proches d'un univers ou d'un metier restent visibles comme pistes secondaires sous 80, plutot que de vider la liste. Ce score n'est ni une probabilite de reussite ni un score de recherche textuelle.

Le parcours ne remplace plus des recommandations vides par le catalogue non personnalise. Le filtre local utilise `code_departement` (ex. `26`) avant le libelle de secours. Les univers choisis produisent des vagues de recherche distinctes ; les pistes secondaires restent sous 80. Les partenaires ne s'affichent qu'une fois la recherche dans le catalogue national terminee : ils sont inseres apres chaque groupe de trois formations nationales et ne precedent jamais les resultats nationaux. Une erreur de chargement des partenaires est affichee avec un bouton de nouvel essai, sans proposer de formations dont la compatibilite n'a pas ete calculee. Le test d'integration local `node server/scripts/verify_partner_results.mjs` couvre la creation via le back-office, les filtres et priorites, plus de 12 correspondances, la pagination du catalogue et la sauvegarde de plus de 20 choix, sans donnees distantes.

Le test v7 conserve cinq comparaisons explicites sur les facons de travailler et quinze activites independantes. Le desaccord ne favorise l'autre cote que sur les cinq comparaisons. « Je ne sais pas » valide une etape sans entrer dans les scores. Sans reponse positive sur les quinze activites, demander au moins un univers avant l'analyse.

Le persona depend des axes de travail, pas des interets professionnels. Gemini propose un portrait et 4 a 6 couples metier-diplome puis les relit dans une requete distincte, sans connaitre les justifications des couples. `server/utils/orientationRecommendationGuard.js` ne conserve que les couples approuves dont les deux passes citent au moins un meme choix. Un bilan est refuse si moins de trois pistes restent ; aucune piste est ajoutee sans controle pour remplir la liste. Cette relecture ne constitue pas une certification par un referentiel externe. Les analyses deja enregistrees ne sont pas regenerees.

Avec Vite sur le port 5187 (ou `ORIENTATION_TEST_URL` pour une autre origine), lancer `npm --prefix client run verify:orientation-ui`. Les API et l'authentification sont simulees : progression a 320/390/1440 px, clavier/swipe, retour/reprise, parcours questions-formulaire-resultats, deux cases, mails facultatifs, preuve de partage et reprise apres erreur d'enregistrement sont controles. L'attente couvre rotation, mouvement reduit et nouvelle tentative ; les comptes existants restent accessibles sans nouvel accord. Les regressions couvrent aussi fleches, chargement differe, barre fixe, dernier resultat accessible, selections et navigation, avec un cas sans resultat. Les captures sont dans le dossier temporaire `zelia-orientation-tests`. Le garde-fou des recommandations reste verifiable avec `npm --prefix server run verify:orientation`.

## Backend Setup Complete ✅

Your Express.js backend server has been successfully created with the following features:

### 🚀 Backend Features
- **Express.js Server** running on port 3001
- **Supabase Integration** for database and authentication
- **RESTful API** with comprehensive endpoints
- **Security Middleware** (CORS, Helmet, Rate Limiting)
- **Authentication System** with JWT tokens
- **Error Handling** and request validation

### 📁 Backend Structure
```
server/
├── config/
│   └── supabase.js          # Supabase client configuration
├── middleware/
│   └── auth.js              # Authentication middleware
├── routes/
│   ├── auth.js              # Authentication endpoints
│   ├── users.js             # User management
│   ├── activities.js        # Activities CRUD
│   ├── jobs.js              # Job listings CRUD
│   ├── formations.js        # Formations CRUD
│   └── questionnaires.js    # Questionnaire system
├── database/
│   └── setup.sql            # Database schema setup
├── server.js                # Main server file
├── package.json             # Dependencies and scripts
└── .env                     # Environment variables
```

### 🔗 API Endpoints Available

#### Authentication (`/api/auth`)
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - User login
- `POST /api/auth/logout` - User logout
- `POST /api/auth/refresh` - Refresh tokens
- `POST /api/auth/reset-password` - Password reset

#### Users (`/api/users`)
- `GET /api/users/profile` - Get user profile
- `PUT /api/users/profile` - Update profile
- `GET /api/users/me` - Current user info

#### Activities (`/api/activities`)
- `GET /api/activities` - List all activities
- `GET /api/activities/:id` - Get specific activity
- `POST /api/activities` - Create activity (auth required)
- `PUT /api/activities/:id` - Update activity (auth required)
- `DELETE /api/activities/:id` - Delete activity (auth required)

#### Jobs (`/api/jobs`)
- `GET /api/jobs` - List job postings
- `GET /api/jobs/:id` - Get specific job
- `POST /api/jobs` - Create job (auth required)
- `PUT /api/jobs/:id` - Update job (auth required)
- `DELETE /api/jobs/:id` - Delete job (auth required)

#### Formations (`/api/formations`)
- `GET /api/formations` - List formations
- `GET /api/formations/:id` - Get specific formation
- `POST /api/formations` - Create formation (auth required)
- `PUT /api/formations/:id` - Update formation (auth required)
- `DELETE /api/formations/:id` - Delete formation (auth required)

## 🔧 Next Steps

### 1. Database Setup (Required)
**Important**: You need to run the database setup script in your Supabase dashboard:

1. Go to [Supabase Dashboard](https://app.supabase.com)
2. Open your project
3. Go to **SQL Editor**
4. Copy and paste the contents of `server/database/setup.sql`
5. Click **Run** to create all tables and policies

### 2. Frontend Integration
Your client already has the API utilities set up:
- `client/src/lib/api.js` - API client functions
- Updated `Login.jsx` to use the new backend
- Example `ActivitiesExample.jsx` component

### 3. Environment Variables
Make sure you have the correct `.env` files:

**Client** (`client/.env`):
```env
VITE_SUPABASE_URL=https://ofhklmyaioxznrqiolad.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9maGtsbXlhaW94em5ycWlvbGFkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTcwMTY4NjYsImV4cCI6MjA3MjU5Mjg2Nn0.idw8ArFNe8wgM2iELJkVLxjrW1yPDJ81tiqvXzo6JM8
VITE_API_URL=http://localhost:3001/api
```

**Server** (`server/.env`) - ✅ Already configured

### 4. Start Development
```bash
# Terminal 1 - Start backend
cd server
npm run dev

# Terminal 2 - Start frontend  
cd client
npm run dev
```

Or use VS Code tasks:
- Press `Ctrl+Shift+P`
- Type "Tasks: Run Task"
- Select "Start Both Client and Server"

## 📊 Testing the API

The server is currently running and accessible at:
- **API Base**: http://localhost:3001/api
- **Documentation**: http://localhost:3001/api
- **Health Check**: http://localhost:3001/health

### Test Authentication Flow
```javascript
// Example API usage from frontend
import { authAPI } from './lib/api'

// Register user
const userData = {
  email: 'test@example.com',
  password: 'password123',
  userData: { full_name: 'Test User' }
}
const result = await authAPI.register(userData)
```

## 🔒 Security Features
- **Rate Limiting**: 100 requests per 15 minutes per IP
- **CORS Protection**: Configured for localhost development
- **Input Validation**: Request body validation
- **Authentication**: JWT-based with Supabase
- **Row Level Security**: Database-level access control

## 🐛 Troubleshooting

### Common Issues
1. **Server won't start**: Check `.env` file exists in server folder
2. **Database errors**: Make sure you ran the SQL setup script
3. **CORS errors**: Verify `CLIENT_URL` in server `.env`
4. **Auth errors**: Check Supabase credentials

### Debug Mode
Set `NODE_ENV=development` in server `.env` for detailed error messages.

## 📝 Development Workflow

1. **Backend Changes**: Server restarts automatically with nodemon
2. **Frontend Changes**: Vite hot reload updates automatically  
3. **Database Changes**: Update `setup.sql` and re-run in Supabase
4. **API Testing**: Use the browser at http://localhost:3001/api

## 🚀 Production Deployment

When ready for production:
1. Set `NODE_ENV=production` in server environment
2. Update CORS origins for production domains
3. Use strong JWT secrets
4. Enable HTTPS
5. Set up proper hosting (Vercel, Railway, etc.)

Your backend is now fully functional and ready for development! 🎉
