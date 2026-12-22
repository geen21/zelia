# Zelia Deployment Guide

## Orientation : suivi d'un passage jusqu'au bilan enregistré

1. En préproduction, appliquer [migration_orientation_attempts.sql](server/database/migration_orientation_attempts.sql)
   et [migrate_questions_v7.sql](server/database/migrate_questions_v7.sql) **avant** de déployer le serveur puis le client.
   Réappliquer aussi [rpc_search_formations.sql](server/database/rpc_search_formations.sql)
   après la création de `formation_france.code_departement`, afin que les recherches
   catalogue utilisent le code (`26`) aussi bien que le libellé (`Drôme`).
   Conserver la v6 pour les anciens clients et les réponses historiques. Vérifier que
   `GET /api/questionnaire/questions?type=inscription_v7&limit=20` renvoie les questions 800 à 819
   avec cinq réponses chacune, dont « Je ne sais pas » sans score. Cinq questions sont des comparaisons
   explicites ; les quinze questions d’activité restent indépendantes.
   Les RPC de soumission et de réservation utilisent le rôle de service côté API uniquement.
   La migration est additive et réexécutable : pas de recalcul des anciens bilans (`orientation_attempt_id` nul).
2. Tester avec un compte fictif : ouvrir deux onglets pendant la préparation, recharger,
   couper la réponse HTTP après écriture et simuler une panne du fournisseur. Un seul bilan doit
   être écrit ; une reprise ne doit pas remplacer les réponses. Les journaux `ORIENTATION_*`
   permettent de rapprocher les étapes par `attemptId`, sans enregistrer le contenu du questionnaire.
   Essayer aussi un parcours sans intérêt positif : il doit exiger au moins un univers à la dernière étape.

Pour les leads à l'affichage du bilan, appliquer ou **rejouer** [migration_orientation_recommendation_leads.sql](server/database/migration_orientation_recommendation_leads.sql) après les migrations des passages d'orientation et des dashboards partenaires (dont le retrait du téléphone de recontact). Rejouer ensuite [migration_backoffice_user_stats_filters.sql](server/database/migration_backoffice_user_stats_filters.sql) et [migration_backoffice_selection_links.sql](server/database/migration_backoffice_selection_links.sql), après les anciennes migrations de statistiques et de sélections. Puis déployer le serveur et le client ensemble. En recette, vérifier le statut **Actif** sans vote, **Super Actif** après un pouce haut, le détail des offres sélectionnées et likées dans les deux espaces et la visibilité du pouce bas uniquement dans l'administration. Déplier les offres secondaires d'un partenaire ne doit pas créer de lead supplémentaire.

Après ces migrations, appliquer ou **rejouer** [migration_school_recommendation_lead_visibility.sql](server/database/migration_school_recommendation_lead_visibility.sql) avant de déployer le serveur et le client : les dashboards écoles et l'aperçu admin n'affichent alors que les élèves ayant un accord enregistré ou ayant envoyé une demande ou une candidature à l'école. L'accord facultatif pour les écoles recommandées se donne à l'inscription ou depuis le profil et nécessite la version actuelle de [migration_orientation_recommendation_leads.sql](server/database/migration_orientation_recommendation_leads.sql). Déployer l'API qui accepte l'inscription sans accord de partage avant le client. Aucun ancien accord n'est converti. En recette, créer un compte case décochée et un compte case cochée : le premier n'apparaît dans aucun dashboard école, même après un pouce haut ; pour le second, vérifier l'accès direct au dossier sans vote, puis la disparition du lead après retrait de l'accord ou blocage de l'école.
   Pour un profil avec plusieurs univers, vérifier plusieurs formations dans le département
   choisi : les pistes secondaires gardent un score inférieur à 80 et ne reçoivent pas le
   badge de meilleure correspondance. Le bilan doit conserver au moins trois couples
   métier–diplôme validés par les deux passages.
3. En cas de retour arrière, conserver les colonnes, fonctions et protections en base ainsi que
   l'API compatible pendant la transition des clients. Les anciens bilans restent consultables ;
   un ancien client sans identifiant ne peut pas écraser le résultat d’un nouveau passage.

## Stabilisation des URL canoniques des formations apres enrichissement

La restauration des URL historiques est une operation distincte de la
deduplication. Ne pas l'activer pour compenser une baisse du nombre de pages
indexees : verifier d'abord les redirections, les URL choisies par Google et
les clics et impressions des formations dans Search Console.

L'enrichissement des titres ne doit pas migrer les URL deja publiees. La colonne
`formation_france.canonical_slug` fige l'ancienne URL, independamment de `nm`,
`fl`, du nom de l'etablissement et de la ville. Les fiches restent enrichies ;
les anciennes et nouvelles variantes avec le meme id restent accessibles,
mais partagent une seule canonical historique. Aucune suppression d'URL
Search Console, aucun `noindex` et aucun blocage robots ne sont requis.

### Ordre obligatoire : preparation, base, puis activation

1. Sauvegarder la base et conserver le snapshot **avant enrichissement**.
   Le manifeste prepare le 4 novembre contient 127498 anciennes URL et provient
   de la sauvegarde SHA-256
   `6e8790dd053dc54aa8b2e74279fd355bf51915933e0000b1036d7e4987bcb677`.
   Copier uniquement le manifeste dans `server/.generated` sur l'environnement
   qui dispose de la cle de service ; ne pas exposer cette cle au navigateur.
2. Executer [migration_formation_canonical_urls.sql](server/database/migration_formation_canonical_urls.sql)
   dans Supabase, d'abord en staging. Elle ajoute la colonne et une RPC reservee
   au role de service. Les anciennes lignes restent nulles jusqu'au backfill :
   ne pas les figer avec les nouveaux titres. Les nouvelles insertions obtiennent
   ensuite une URL persistante, protegee contre les changements ulterieurs.
3. Depuis `server`, verifier puis appliquer le manifeste historique :

   ```powershell
   node scripts\pin_formation_urls.mjs --input .generated\formation-historical-canonicals-20261104.json
   node scripts\pin_formation_urls.mjs --input .generated\formation-historical-canonicals-20261104.json --expected-sha256 905181e0fad7e35df9432ac5043f331a4b816d50c48e0e23f87a4d8f892eebc7 --journal .generated\formation-canonical-publication.jsonl --apply
   ```

   Le manifeste a le SHA-256 ci-dessus. Il est refuse s'il a change. Chaque lot
   atomique verifie les identifiants source et les URL relues dans la base.
   Une reprise avec un nouveau journal accepte les URL deja correctement figees,
   mais refuse toute autre valeur existante. Ne pas supprimer la protection
   d'immutabilite pour forcer un conflit : examiner sa provenance.
4. Verifier que toutes les lignes historiques ont une canonical. Deployer le
   backend et le client avec `FORMATION_CANONICAL_URLS_ENABLED=true` **uniquement
   apres le backfill complet** ; reconstruire avec `npm run build`.
   Le flag est desactive par defaut pour ne pas casser les serveurs qui n'ont
   pas encore la migration. Actif, une canonical manquante produit une erreur
   explicite plutot qu'un retour silencieux aux nouvelles URL.
5. Redemarrer l'API pour vider son cache de sitemaps et de recherches. Verifier
   les caches proxy/CDN : les sitemaps sont caches pendant une heure.
   Tester une ancienne URL et son alias enrichi : meme contenu enrichi,
   `rel=canonical`, `og:url` et JSON-LD vers l'ancienne URL. Les liens internes
   et `/sitemap-formations-1.xml` doivent utiliser cette meme URL.

### Search Console : seulement apres verification en production

1. Ouvrir la propriete `sc-domain:zelia.io` dans un compte autorise.
2. Inspecter une ancienne URL representative, puis **Tester l'URL en direct** :
   acces Google autorise, reponse exploitable et canonical declaree historique.
3. Verifier les sitemaps existants `https://zelia.io/sitemap.xml` et
   `https://zelia.io/sitemap-index.xml`. Soumettre de nouveau l'index des
   formations apres avoir confirme que ses sous-sitemaps listent les canonicales.
   Ne pas supprimer les sitemaps de metiers ou de blog.
4. Demander l'indexation de quelques URL representatives, pas de 127498 pages
   individuellement. Suivre la canonical choisie par Google dans les inspections
   ulterieures ; sa prise en compte depend d'une nouvelle exploration et n'est
   ni immediate ni garantie par une soumission de sitemap.
5. **Valider la correction** uniquement dans le groupe d'erreurs correspondant
   si Search Console en signale un. Le rapport Core Web Vitals traite d'autres
   problemes : ne pas confondre sa validation avec celle des canonicales.

Verification locale : `cd server; npm run verify:sitemap`, puis
`cd client; npm run verify:formations-ui`.
Apres activation des URL historiques, depuis `client`, executer
`node scripts\verify-formation-seo-live.mjs` : ce controle refuse la validation
si l'API, le sitemap et les canonicales rendues ne correspondent pas aux URL
historiques du manifeste. Il ne soumet rien a Search Console.

## Rendu serveur (SSR), deduplication SEO des formations et routage Nginx

- **Une fiche par rentrée** : l'annuaire, ses filtres, le SSR et les sitemaps comptent les triplets `(etab_uai, gta, annee)` avant pagination. À année égale, seul le plus petit `id` est retenu. `GET /api/formations` expose `total` (résultats), `availableYears` (rentrées), et sans filtre `sessionCount` (fiches) et `offerCount` (formations distinctes). Le filtre `rentree=YYYY` recherche dans les données de cette année. Le bilan et les suggestions restent limités à la dernière rentrée connue par établissement et formation.
- **URL stables** : la dernière rentrée conserve `/formations/:slug` avec l'identifiant publié avant l'import 2026 (dernière session jusqu'en 2025 ou, à défaut, première session ultérieure). Chaque rentrée antérieure a sa propre URL indexable `/formations/:slug?rentree=YYYY` et sa propre canonical. Garder `rentree` dans les clés de cache. Une année inexistante renvoie `404` ; une année explicite correspondant à la dernière rentrée redirige en `301` vers l'URL sans paramètre. `GET /api/formations/:id?rentree=YYYY` expose les données historiques avec `archive_year` et `session_years`. Les demandes d'information passent par la fiche principale.
- **Rentrée 2026** : déployer le serveur avec cette règle d'URL **avant** [l'import Parcoursup](server/README.md#import-parcoursup-2026). Ne pas rétablir un serveur qui élit systématiquement l'URL de la dernière rentrée après l'import. Aucun changement du flag d'URL historique. Redémarrer l'API après vérification pour reconstruire les index et les sitemaps ; contrôler les URL existantes et le nouvel index public.
- **Index SQL recommande (idempotent)** : appliquer [migration_formation_seo_dedup.sql](server/database/migration_formation_seo_dedup.sql) dans l'editeur SQL Supabase pour accelerer les resolutions unitaires avant prechauffage du cache en memoire.
- **Rendu HTML serveur (`/formations/:slug`) et erreurs HTTP reelles** : Nginx relaie `/formations/:slug` vers Express (`127.0.0.1:5051`), qui renvoie le HTML complet (`<title>`, `<meta name="description">`, `<link rel="canonical">`, JSON-LD `Course` + `BreadcrumbList`, texte descriptif et liens internes canoniques) en `200`, `301` pour les alias/doublons, `404` reel pour une formation supprimee et `503` + `Retry-After: 60` (sans `noindex`) en cas d'indisponibilite transitoire de la base.
- **Nginx (`nginx-zelia.conf`)** :
  - Deployer le serveur et le client ensemble, puis remplacer le service statique de `/formations` dans le site actif par le proxy Express de l'annuaire et des fiches. Verifier avec `nginx -t` avant rechargement. Pas de changement des slugs, du flag de restauration historique ou de la base pour cette pagination.
  - Sans JavaScript, `/formations` et `/formations?page=2` doivent rendre des liens directs vers deux lots distincts de fiches et une canonical propre a chaque page. `?page=1` redirige vers `/formations`, les pages inexistantes renvoient `404`, et un catalogue indisponible renvoie `503` avec `Retry-After`. `/inscription` redirige vers `/register`.
  - Redirection `301` de `https://www.zelia.io` vers `https://zelia.io`.
  - Service direct en `200` (sans redirection `301` vers un slash final) de `/blog`, `/blog/:slug`, `/orientation`, `/parents`, `/equipe`, `/formations`, `/login`, `/register`, `/legal/mentions-legales`, `/legal/conditions` et `/legal/partenaires`. Cette derniere (liste partenaires liee a l'inscription) doit repondre avec `X-Robots-Tag: noindex` et rester hors sitemap.
  - Retour d'un vrai `404` (`dist/404.html`) sur les chemins inconnus au lieu du repli SPA en `200`.
  - Suivre [la mise a jour du site Nginx actif](#6-configure-nginx). Un `git pull` et un `reload` seuls ne mettent pas a jour le fichier installe.

Dans Search Console, comparer les clics de `/formations/` sur les memes jours de la semaine et filtrer l'indexation sur `https://zelia.io/sitemap-index.xml`. Les alias rediriges et les espaces prives en `noindex` restent hors sitemap. Verifier que les URL avec `rentree` sont presentes dans les sous-sitemaps, accessibles en `200`, avec des donnees et une canonical propres a chaque annee. La publication ne garantit pas l'indexation Google, notamment pour les rentrees au contenu similaire.

## Core Web Vitals : verification apres deploiement

- Reconstruire et deployer le client complet (y compris les nouveaux chunks et CSS).
  `npm run build` conserve automatiquement le catalogue metiers lorsque son
  snapshot est present ; `build:metiers` exige explicitement ce catalogue.
  Le correctif ne demande pas de migration SQL ni de modification du backend.
- Avant livraison, depuis `client`, executer `npm run verify:web-vitals` sur le build.
  Les mesures locales excluent les services externes et la latence reelle des API.
- Apres livraison, tester l'accueil, une fiche formation et le blog avec PageSpeed
  Insights sur mobile et desktop, puis lancer **Valider la correction** dans le
  rapport mobile Search Console. Ne pas lancer cette validation avant deploiement.
- Le rapport consulte le 3 novembre 2026 signale 3286 URL mobiles dans un groupe
  LCP a 3,5 s. Sur desktop, les trois categories sont a zero et aucun probleme
  n'est detecte : l'absence de bonnes URL n'etablit pas une regression, elle peut
  correspondre a un volume insuffisant de mesures CrUX.
- Les donnees terrain reposent sur une fenetre glissante de 28 jours : le retour
  a un statut vert n'est ni immediat ni garanti par les seuls tests locaux.

## Pages metiers : contenu editorial isole

1. Appliquer [migration_metier_pages.sql](server/database/migration_metier_pages.sql),
   puis [migration_metier_catalog_rome.sql](server/database/migration_metier_catalog_rome.sql).
   Tous les nouveaux objets sont dans `seo`, sans ecriture sur les annonces
   de `public.metiers_france`. Ajouter `seo` aux schemas exposes de la Data API
   Supabase pour les scripts serveur ; les roles `anon` et `authenticated` restent
   interdits par les permissions de schema, tables et fonctions.
2. Telecharger le ZIP JSON officiel France Travail dans
   `server/.generated/rome-open-data.zip`, puis executer
   `npm run metiers -- sync-rome`. La cible est une page par fiche ROME presente
   dans la base historique, avec regroupement de ses appellations. La migration
   porte le budget total persistant autorise a 3 USD, appels passes et reprises
   inclus, sans remettre le compteur a zero.
3. Executer `npm run metiers -- export --preview --detailed-only`, puis depuis `client`
   `npm run build:metiers`. Examiner les trois fiches detaillees avec l'utilisateur :
   600–900 mots utiles, FAQ et sources, verdict explique en 1–2 phrases.
   Pour les anciens pilotes courts, utiliser `regenerate --id <id>`.
   Les metiers sans documentation verifiee restent bloques pour la generation longue.
   Une previsualisation est `noindex` et ne genere aucun sitemap metier.
4. Seulement apres validation humaine, executer `approve-sample`, puis
   `quote` pour le devis complet, puis `run-all` pour soumettre et collecter les
   lots Gemini Flash-Lite Batch sous le plafond strict. `status` donne la
   progression ; `collect` permet aussi une recuperation manuelle sans
   resoumission. Ne pas augmenter automatiquement le budget en cas de blocage.
   Voir le [guide serveur](server/README.md#editorial-metier-pages-isolated-seo-schema).
5. Resoudre les titres ambigus et erreurs, puis exporter sans `--preview`.
   L'export final refuse les metiers manquants. Reconstruire avec
   `npm run build:metiers`, qui exige un snapshot valide et inclut les liens
   publics, HTML, JSON et sitemaps correspondants. Ne jamais deployer les
   donnees synthetiques de `verify:metiers`.
   Les builds classiques `npm run build` conservent aussi ce catalogue.
   Si son snapshot manque alors que des pages existent deja, le build echoue
   avant d'effacer les fichiers en place. Ne pas contourner cette protection
   en executant directement `vite build`.
6. Deployer le dossier `dist` complet depuis un repertoire de release, puis
   basculer atomiquement la version servie. Ne pas lancer Vite directement
   dans le repertoire actuellement servi. Conserver la release precedente.
   Installer la configuration Nginx fournie, verifier `nginx -t`, puis recharger.
7. Controler les pages sans JavaScript, les canonical et redirections de slash,
   les 404 de `/metiers/inconnu/` et `/metiers-data/inconnu/index.json`,
   `robots.txt`, les sitemaps metiers et le maintien des sitemaps formations.
   Les dates `lastmod` correspondent au contenu, pas au jour du build.

## Correctif des liens des formations selectionnees

Si les selections affichent **Lien indisponible** alors que leur URL est enregistree, appliquer [migration_backoffice_selection_links.sql](server/database/migration_backoffice_selection_links.sql) apres `migration_backoffice_selections.sql`, puis actualiser le back-office. Ce correctif remplace uniquement la fonction de lecture : il restitue les liens compacts et historiques sans modifier les selections, leur date, leurs filtres ou leurs permissions. Aucun nouveau build client n'est requis pour afficher ces URL deja enregistrees. Deployer aussi le backend pour conserver les liens lors de futures sauvegardes aux anciens formats (`raw.link`, `fiche`, `etab_url`). Une URL absente ou non HTTP(S) reste indiquee comme indisponible.

## Dashboards partenaires : mise en service

1. Sauvegarder la base puis appliquer [migration_partner_dashboards.sql](server/database/migration_partner_dashboards.sql), apres `migration_school_portal.sql`, `migration_school_portal_v2.sql`, les migrations back-office/reglages partenaires et `migration_school_registration_requests.sql`, puis [migration_partner_dashboards_auto_spaces.sql](server/database/migration_partner_dashboards_auto_spaces.sql). La seconde migration cree les espaces de tous les partenaires existants et automatise ceux des futurs partenaires, sans compte Auth ni email fictif. Les formations et campus d'une ecole partagent le meme espace. En cas de conflit entre espaces homonymes, verifier les rattachements existants avant de relancer. Ne pas utiliser `setup.sql` pour mettre a jour une base existante. Appliquer ensuite [migration_school_invitation_links.sql](server/database/migration_school_invitation_links.sql) avant de deployer le backend : les emails d'invitation contiennent un lien Zelia (jeton stocke hache) valable 7 jours jusqu'a l'activation, qui genere un lien Supabase frais au clic ; un renvoi d'invitation invalide le lien precedent.
2. Deployer le backend et le client ensemble apres la migration. Les nouveaux endpoints signalent explicitement une migration absente. Les anciens endpoints de revelation/demandes directes sont remplaces par `/api/school-portal/lead/:key/reveal` et la liste unifiee `/leads`.
3. Dans Resend, verifier le domaine d'envoi et configurer SPF/DKIM. Renseigner cote serveur `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=resend`, `SMTP_PASSWORD=<cle Resend>` et `EMAIL_FROM` sur ce domaine. Aucune cle Resend ou de service Supabase ne doit etre exposee au client.
4. Dans Supabase Auth, configurer egalement le SMTP personnalise Resend pour les emails natifs (notamment la recuperation). Autoriser exactement les URLs d'activation des environnements utilises, par exemple `https://zelia.io/espace-ecoles/activation`, et activer TOTP. Verifier les quotas Auth/Resend et les templates. Conserver les destinations des emails eleves existants : ne pas remplacer tous les redirects par le callback ecoles.
5. Depuis `/admin/partenaires` ou `/admin/ecoles`, utiliser directement **Voir le dashboard** ou **Gerer les acces**. Tous les partenaires ont deja leur espace apres migration. Renseigner l'email du responsable et inviter le proprietaire, puis valider son acces et inviter les membres. Les formations partenaires sont rattachees automatiquement ; verifier manuellement les correspondances du catalogue national. Le retrait d'un membre ne supprime pas son identite Auth ; une suspension globale reste une operation distincte.
6. Avec des comptes de staging uniquement, verifier : deux ecoles isolees, plusieurs campus, reception/renvoi/expiration d'invitation, activation et recuperation, facteur TOTP et refus AAL1, maintien des sessions eleve/admin, dossier historique restreint, confirmation de partage detaille, retrait d'une ecole, CSV et totaux naturel/sponsorise/mixte.
7. En cas de perte du facteur, passer par le support Zelia avec verification d'identite avant toute intervention manuelle Supabase. Un email de recuperation ne doit pas desactiver la MFA. Les fichiers deja exportes doivent faire l'objet d'une demande de retrait aupres de l'ecole si necessaire.

Les suites locales n'envoient aucun email reel et ne verifient ni DNS ni configuration distante. Ne pas annoncer la mise en service sans recette Supabase/Resend. Voir le [guide de developpement](DEVELOPMENT.md#dashboards-et-comptes-partenaires).

## Automatisations email administrateur : production

Si la première migration est déjà appliquée, exécuter uniquement [migration_email_studio.sql](server/database/migration_email_studio.sql) dans sa version actuelle, avant de déployer ensemble serveur et client. Suspendre le worker pendant la transition. La migration conserve les états existants ; contrôler les programmations avant toute reprise. Les anciennes tâches en attente sans copie du modèle prennent sa version disponible lors de cette migration. Un aperçu ne déclenche aucun envoi.

1. Si une cle Brevo a deja circule dans un chat, une capture, un ticket ou un fichier, la revoquer dans Brevo avant toute autre etape. Creer une nouvelle cle reservee au serveur. Ne jamais l'ajouter au code, au client Vite, a Git, aux logs ou a un commentaire.
2. Appliquer [migration_email_automations.sql](server/database/migration_email_automations.sql), puis [migration_email_studio.sql](server/database/migration_email_studio.sql), en preproduction puis en production apres `migration_partner_dashboards.sql`, `migration_remove_partner_recontact_phone.sql` et les migrations back-office. Verifier les trois workflows systeme, les quatre modeles initiaux, les tables `email_runs`/`email_deliveries` et l'absence d'acces `anon`/`authenticated`.
3. Dans le secret serveur configurer `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME=Zelia` et un `BREVO_WEBHOOK_TOKEN` aleatoire long. Verifier SPF, DKIM et DMARC pour le domaine expediteur. Conserver `SMTP_*` pour les emails historiques ; Brevo sert uniquement aux trois nouvelles automatisations.
4. Configurer le webhook Brevo vers `https://zelia.io/api/email/webhooks/brevo/<BREVO_WEBHOOK_TOKEN>`. Ne pas publier le token. Le token est valide avant lecture du body et avant le quota dedie ; Express le masque dans ses logs et le template Nginx desactive l'access log de cette route.
5. Deployer backend et client ensemble avec `npm run build`, puis redemarrer PM2 avec `--update-env`. Le worker email annonce explicitement une configuration ou migration manquante. Sans cle ou migration, il ne considere jamais un email comme envoye.
6. Ouvrir `/admin/automatisations-email`. Les trois scenarios arrivent en pause et n'envoient rien. Dans **Mails**, modifier ou creer les modeles ; dans **Studio**, creer/relier les workflows, choisir declencheur, delai, plage et modele ; controler l'apercu, envoyer le test a l'adresse admin connectee, verifier Brevo, enregistrer puis activer. Les champs restent du texte echappe. Un envoi manuel exige une confirmation separee. Toutes les modifications auditent l'acteur et le motif.
7. Avec des comptes de staging :
   - une inscription cree un seul run de bienvenue ;
   - un like intermediaire ne cree aucun run ;
   - une confirmation cree le recapitulatif, avec deux partenaires distincts si disponibles, et un run ecole pour les seules formations nationales ;
   - une formation modifiee avant echeance annule le rappel obsolete ;
   - une adresse ecole absente/incorrecte apparait `Ignore` avec son motif ;
   - chaque ecole recoit son propre email, sans BCC ni adresse d'un autre etablissement ;
   - un timeout Brevo reste `A verifier` et ne repart jamais automatiquement ; valider dans Brevo puis choisir « Valider comme envoye » ou « Relancer » ;
   - le clic, la desinscription, l'echec et la relance sont visibles dans l'onglet.
8. Ne jamais activer les trois automatisations avant les tests envoyes et lus. En cas d'incident, mettre l'automatisation en pause, annuler ou relancer une livraison depuis l'onglet et corriger le schema/configuration avant reprise. Aucun secret ni email de test ne doit etre expose au navigateur ; le navigateur ne connait que l'etat `configured`.

Verification locale : depuis `server`, `npm run verify:email-automation`; depuis `client`, `npm run verify:palette` et `npm run verify:email-admin-ui` avec le serveur Vite du back-office. Ces controles n'envoient aucun email reel.

## Connecteur Grimp : production

La V1 n'integre que Grimp. L'etablissement gere lui-meme son jeton dans `/espace-ecoles/connecteur` ; aucun jeton partenaire ne doit etre envoye a Zelia ni place dans le code, un ticket ou une variable globale du serveur.

1. Sauvegarder la base et appliquer [migration_school_crm_grimp.sql](server/database/migration_school_crm_grimp.sql) apres les migrations du dashboard partenaire. Verifier que les deux tables et les RPC `school_crm_*` sont presentes.
2. Generer **une seule fois** une cle de 32 octets sur l'environnement serveur avec `openssl rand -base64 32`, puis ajouter `CRM_CONNECTOR_ENCRYPTION_KEY=<valeur>` dans `server/.env` avec les autres secrets. Sauvegarder cette cle dans le gestionnaire de secrets du produit. Ne pas la faire tourner sans une procedure dediee : les jetons Grimp deja chiffres ne seraient plus lisibles.
3. Executer `node scripts/configure_backoffice.mjs --check` depuis `server`. Le controle refuse le deploiement si la migration ou la cle CRM manque.
4. Deployer backend puis client avec `npm run build`, et redemarrer PM2 avec `--update-env`. Le worker Grimp demarre uniquement quand `SUPABASE_SERVICE_ROLE_KEY` et la cle de chiffrement existent.
5. Sur un compte proprietaire de staging puis de production, ouvrir **Connecteur CRM**, creer dans Grimp un jeton personnel limite aux campus voulus et au scope `leads:write`, le saisir dans l'onglet et cliquer **Tester et enregistrer**. Zelia rechiffre le jeton et ne le renvoie plus.
6. Controler le compte, le campus et la formation affiches. Cliquer **Tester l'ecriture dans Grimp** avec une adresse de test controlee par l'etablissement : ce test cree volontairement un lead « Test Zelia a supprimer » sans notification instantanee. L'API refuse l'activation tant que cet appel reel n'a pas reussi. Verifier puis supprimer ce lead dans Grimp. L'activation ne met **aucun** historique en file. Avec une donnee de test, reveler ensuite un nouveau lead Zelia et verifier qu'un unique lead apparait dans Grimp, avec l'origine Zelia. En cas de reprise, `tracking.externalId` doit etre stable et Grimp doit renvoyer `created` ou `duplicate_ignored`.
7. Ne lancer l'import historique qu'apres l'aperçu de periode et la confirmation separee. Les notifications Grimp restent desactivables par lead historique. Verifier sur `/espace-ecoles/connecteur` les etats en attente, transmis et en erreur, puis suspendre ou deconnecter le compte si la destination est incorrecte.

Les tests locaux valident l'API, le SQL, le worker, le chiffrement, l'idempotence et l'interface, mais ne remplacent pas la recette avec le vrai tenant Grimp. Aucune annonce "connecteur actif" tant que l'etape 6 n'a pas ete realisee avec ce tenant.

This document describes how to deploy the Zelia client and server on a Linux host. The instructions assume you have SSH access to the target machine and sudo privileges.

> **Assumptions**
> - Target host: `217.154.162.139`
> - Existing service bound to `0.0.0.0:5050` (do not reuse this address)
> - Node.js 20.x runtime, Git, and Nginx will be installed via package manager
> - The backend runs behind Nginx and listens only on the loopback interface (`127.0.0.1`)

## 1. Prepare the host

```bash
ssh <user>@217.154.162.139
sudo apt update
sudo apt install -y curl git nginx
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs build-essential
sudo npm install -g pm2
```

## 2. Clone the repository

```bash
mkdir -p ~/apps && cd ~/apps
git clone https://github.com/geen21/zelia.git
cd zelia
```

## 3. Configure environment variables

Create a `server/.env` file with the secrets required by the backend:

```bash
cat <<'EOF' > server/.env
PORT=5051
HOST=127.0.0.1
NODE_ENV=production
CLIENT_URL=https://<your-domain-or-ip>
SUPABASE_URL=<supabase-url>
SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<supabase-service-role-key>
BACKOFFICE_JORIS_USER_ID=<uuid-du-compte-joris-controle>
BACKOFFICE_NICOLAS_USER_ID=<uuid-du-compte-nicolas-controle>
JWT_SECRET=<jwt-secret>
STRIPE_SECRET_KEY=<stripe-secret-key>
STRIPE_PUBLISHABLE_KEY=<stripe-publishable-key>
STRIPE_WEBHOOK_SECRET=<stripe-webhook-secret>
STRIPE_PRICE_ID=<stripe-price-id>
CLOUDINARY_URL=<cloudinary-url>
# Optional: fine-grained Cloudinary config if CLOUDINARY_URL is not provided
# CLOUDINARY_CLOUD_NAME=<cloud-name>
# CLOUDINARY_API_KEY=<api-key>
# CLOUDINARY_API_SECRET=<api-secret>
# Email delivery (share route)
# SMTP_HOST=<smtp-host>
# SMTP_PORT=<smtp-port>
# SMTP_SECURE=true
# SMTP_USER=<smtp-user>
# SMTP_PASSWORD=<smtp-password>
# EMAIL_FROM=<friendly-from-address>
# EMAIL_BCC=<comma-separated-bcc>
# Generative AI chat endpoint
# GEMINI_API_KEY=<google-genai-key>
# ZELIA_GEMINI_MODEL=gemini-4-hydrogen  # après validation du projet Gemini en préproduction
# Additional client origins separated by commas if needed
# ADDITIONAL_CLIENT_ORIGINS=https://app.example.com,https://admin.example.com
# ... any other secrets referenced in config/*.js
EOF
```

> **Tip:** Additional Stripe configuration is available via `STRIPE_API_VERSION`, `STRIPE_PRICE_AMOUNT`, `STRIPE_PRICE_CURRENCY`, `STRIPE_PRODUCT_NAME`, `STRIPE_SUCCESS_URL`, and `STRIPE_CANCEL_URL` if you need to override defaults.

### Payment security prerequisites

- On existing databases, manually apply [security_payment_profile_columns.sql](server/database/security_payment_profile_columns.sql) after the base schema. It prevents direct user writes to payment fields, independently of Express. Do not deploy only the API fix.
- Payment routes require `SUPABASE_SERVICE_ROLE_KEY`; never expose this key in client variables.
- Configure a fixed, one-time `STRIPE_PRICE_ID`, or the server-side inline amount/currency/product. Client-selected alternative prices are rejected. Keep the configured price unchanged until outstanding Checkout Sessions settle.
- Configure both Stripe webhook endpoints with their own signing secrets (`STRIPE_WEBHOOK_SECRET` and `STRIPE_PARENT_WEBHOOK_SECRET` for the separate parent account). Missing configuration returns HTTP 503; unsigned events are never accepted.
- Subscribe both endpoints to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`. Delayed payments remain pending until Stripe confirms payment; persistence failures return HTTP 500 so Stripe can retry.
- Before release, run `npm run verify:payments` in the server directory, then exercise a successful and a delayed/failed payment in Stripe test mode. This local command does not query production or apply migrations.

For the client, create `client/.env.production` (values are embedded at build time):

```bash
cat <<'EOF' > client/.env.production
VITE_SUPABASE_URL=<supabase-url>
VITE_SUPABASE_ANON_KEY=<supabase-anon-key>
VITE_API_URL=https://<your-domain-or-ip>/api
EOF
```

## 4. Install dependencies and build

**Avant le premier deploiement de cette version**, suivre la section [Back-office : mise en service](#back-office-mise-en-service). La migration SQL doit preceder le redemarrage du backend : son absence bloque les routes authentifiees existantes.

Backend:

```bash
cd ~/apps/zelia/server
npm install
```

Frontend:

```bash
cd ~/apps/zelia/client
npm install
npm run build
```

Copy the build output to a location that Nginx can serve:

```bash
sudo mkdir -p /var/www/zelia
sudo rsync -a ./dist/ /var/www/zelia/
```

> Run these commands from inside `~/apps/zelia/client` so the relative `./dist/` path resolves correctly.

## 5. Run the backend with PM2

```bash
cd ~/apps/zelia/server
pm2 start server.js --name zelia --update-env
pm2 save
pm2 startup systemd -u $(whoami) --hp $HOME
```

## 6. Configure Nginx

Use [nginx-zelia.conf](nginx-zelia.conf) for the production virtual host instead of a generic SPA fallback. It serves the copy in `/var/www/zelia`, including `/static/` and `/assets/`, proxies formation details and sitemaps to Express, and returns genuine 404s. The template assumes DNS and a certificate covering both `zelia.io` and `www.zelia.io` are already configured.

On an existing VPS, confirm the enabled file and compare it to the template **before** applying changes. Keep local TLS settings, other applications and any site-specific directives. For example, if `/equipe/index.html` works but `/equipe` returns 404, add `equipe` to both public-page `location` expressions in the active HTTPS block.

```bash
cd ~/apps/zelia
sudo readlink -f /etc/nginx/sites-enabled/zelia
sudo diff -u /etc/nginx/sites-available/zelia nginx-zelia.conf
```

If the enabled site points to the file below, back it up outside `sites-enabled`, merge the reviewed changes and test before reloading:

```bash
sudo cp -a /etc/nginx/sites-available/zelia "/etc/nginx/sites-available/zelia.bak-$(date +%Y%m%d%H%M%S)"
sudoedit /etc/nginx/sites-available/zelia
sudo nginx -t && sudo systemctl reload nginx
```

For a new installation only, adapt the domain and certificate paths to the host, then install and enable the reviewed template:

```bash
sudo install -m 0644 nginx-zelia.conf /etc/nginx/sites-available/zelia
sudo ln -s /etc/nginx/sites-available/zelia /etc/nginx/sites-enabled/zelia
sudo nginx -t && sudo systemctl reload nginx
```

## 7. Post-deployment checklist

- Confirm PM2 process is online: `pm2 status`
- Visit `https://<your-domain-or-ip>/` and ensure the SPA loads
- Test the API health check: `curl -H 'Host: <your-domain-or-ip>' http://127.0.0.1:5051/health`
- Without following redirects, check `/equipe` (200 with a self-canonical and a heading), `/equipe/` (301 to `/equipe`), `/sitemap-index.xml` and `/sitemap-metiers-index.xml` (200 XML). A visible React page after a 404 does not count as a successful deployment.
- Compare the unfiltered `/api/formations?limit=1` total with the number of distinct formation URLs in all referenced sitemaps. An obsolete ID must redirect directly to a 200 page with the matching canonical and `BreadcrumbList`.
- Tail the logs if issues arise: `pm2 logs zelia`

## 8. Troubleshooting

- **`502 Bad Gateway` sur toutes les URL `/api/*` alors que `/orientation` reste en `200`** — Nginx répond, mais Express n'écoute pas sur `127.0.0.1:5051`. Se connecter au VPS puis vérifier dans cet ordre : `pm2 status`, `pm2 logs zelia --nostream --lines 100 --raw`, `ss -ltnp | grep ':5051'`, et `curl -i --max-time 5 http://127.0.0.1:5051/health`. Si le processus `zelia` est absent ou en erreur, corriger l'erreur signalée dans les logs, puis exécuter `cd ~/apps/zelia/server && npm ci && pm2 restart zelia --update-env`. Si PM2 ne connaît plus le processus, utiliser `pm2 start server.js --name zelia --update-env && pm2 save`. Ne pas recharger uniquement Nginx : il ne peut pas redémarrer l'amont 5051. Après reprise, le health-check interne doit répondre `200`, puis `/api/questionnaire/questions?type=inscription_v7&limit=20` doit répondre `200`.
- **`Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'cloudinary'`** — ensure you are in `~/apps/zelia/server` and run `npm install`. If the error persists, install it explicitly with `npm install cloudinary` then restart PM2.
- **`rsync: change_dir "dist" failed`** — run the copy command from inside `~/apps/zelia/client` or use the absolute path `sudo rsync -a ~/apps/zelia/client/dist/ /var/www/zelia/`.

## 9. Updating the deployment

Pour une version comprenant des changements SQL, appliquer et valider les migrations requises avant de redemarrer le backend. Pour ce back-office, les etapes ci-dessous sont obligatoires.

```bash
set -e
cd ~/apps/zelia
git pull --ff-only origin main
cd server
npm install
npm run verify:sitemap
cd ../client
npm install
npm run build
node scripts/verify-blog-seo.mjs
sudo rsync -a ./dist/ /var/www/zelia/
pm2 restart zelia
sudo nginx -t
sudo systemctl reload nginx
```

> Apply any changes to the active virtual host as described in [step 6](#6-configure-nginx). Verify the public responses in [step 7](#7-post-deployment-checklist) after every release.

This process keeps the existing `clean-ai` service on port 5050 untouched while running Zelia on the local loopback at port 5051.

## Rendez-vous, demandes et modele IA

1. En préproduction, appliquer [la migration rendez-vous](server/database/migration_orientation_callbacks.sql)
   après le back-office, puis [la migration formulaires](server/database/migration_formation_contact_forms.sql)
   après le portail école et les rattachements partenaires. Utiliser les
   migrations de cette version : la migration de dashboard conserve alors le
   déclencheur privé installé par celle des formulaires.
2. Appliquer ou rejouer [la migration des dashboards partenaires](server/database/migration_partner_dashboards.sql),
   puis [la migration de retrait du téléphone partenaire](server/database/migration_remove_partner_recontact_phone.sql),
   avant le déploiement de l’API et du client. Le téléphone des écoles provient désormais uniquement du champ
   facultatif du profil renseigné à l'inscription.
   Déployer ensemble l'API, le SSR et le client via `npm run build` depuis `client`.
   Dans `/admin/rendez-vous` (**Rendez-vous conseillers**), cliquer sur
   **Publier un créneau**, remplir **Date** et **Heure de Paris**, puis **Enregistrer**.
   Chaque créneau dure 20 minutes et doit être futur et sans chevauchement.
   Vérifier qu’il apparaît avec le statut **Disponible**. Les créneaux réservés,
   annulés, traités ou passés ne sont pas proposés.
   En préproduction, vérifier l’état vide, publier un créneau puis cliquer sur
   **Actualiser les créneaux** dans l’étape conseiller. Recetter **Continuer sans
   rendez-vous**, la réservation, le conflit et l’import `.ics`. Si la liste
   reste vide malgré un créneau **Disponible**, vérifier la réponse authentifiée
   de `GET /api/orientation/callback` sur le même environnement : `200` avec
   `slots: []` indique l’absence de créneau éligible, tandis qu’un `503` est
   une erreur de chargement. Vérifier alors la migration rendez-vous et la base
   Supabase utilisée par l’API. Vérifier la réservation avec un numéro dédié
   fourni à cette étape, sa non-transmission aux écoles et l'absence d'étape
   téléphone après la sélection partenaire. Ouvrir ensuite la fiche du créneau réservé dans
   `/admin/rendez-vous` (filtre **Tous** par défaut) : l’élève, son email et son
   téléphone y figurent, et **Créer l’invitation Google Meet** ouvre Google Agenda
   avec cet email en invité. L’agenda utilise la migration rendez-vous existante, sans
   migration supplémentaire. Sur une fiche
   canonique, tester une demande sans compte et une demande autorisée vers un
   partenaire de recette. Vérifier que les demandes « Zélia seule » ne remontent
   dans aucun portail et que le nouveau segment back-office reste privé.
3. Dans le projet Gemini de préproduction, vérifier la disponibilité du modèle
   `gemini-4-hydrogen` pour `generateContent`. Comparer les réponses Flash et
   Hydrogen sur des profils synthétiques : recommandations, contenu structuré,
   troncature, latence et coût. Activer ensuite `ZELIA_GEMINI_MODEL=gemini-4-hydrogen`
   côté serveur. Pour revenir à Flash, définir `ZELIA_GEMINI_MODEL=gemini-2.5-flash`
   et redémarrer le service avec l'environnement à jour. Le modèle du catalogue
   SEO et les slugs ne dépendent pas de ce réglage.
   Vérifier aussi le mode JSON de `generateContent` avec un profil de recette.
   En cas de `503` sur `/api/analysis/generate-analysis`, lire le champ `code`
   de la réponse réseau et le journal correspondant du service `zelia` : échec
   de lecture des préférences, bilan incomplet, échéance ou fournisseur indisponible.
   Pour `ORIENTATION_ANALYSIS_INCOMPLETE`, vérifier `finishReason`, `fields` et
   `issues` sur chaque tentative. En recette, choisir un seul département et
   vérifier que le bilan s’affiche même si le catalogue n’y a aucune offre.
   Le nouveau format d’analyse et l’écran d’attente se déploient ensemble et ne
   nécessitent pas de migration SQL supplémentaire.

## Back-office mise en service

Cette procedure est manuelle. Le code et les tests locaux ne modifient pas Supabase en production.

1. Sur staging, verifier que les migrations [partenaires](server/database/migration_ecoles_partenaires.sql), [portail v1](server/database/migration_school_portal.sql) et [portail v2](server/database/migration_school_portal_v2.sql) sont deja presentes. Ne pas rejouer les seeds ni recreer les comptes. Verifier les tables, grants et politiques privees effectivement deployes : la liste restrictive de la migration ne couvre que les tables connues.
2. Sauvegarder la base et appliquer [migration_backoffice.sql](server/database/migration_backoffice.sql) dans le SQL Editor Supabase. Verifier tables privees suspension/audit, fonction `backoffice_account_active`, RPC service-only et `ecoles_partenaires.is_active`. Verifier qu'un JWT `authenticated` ne peut pas appeler les RPC admin, lire les tables admin, inserer `companies` ni modifier `approved_at`/`owner_id` ; l'edition des contacts autorises doit continuer a fonctionner.
3. Dans Supabase Auth, relever les UUID des comptes **existants et controles** de `joris.geerdes@21datas.ch` et `nicolas.wiegele@zelia.io`. Verifier l'identite et la maitrise des comptes hors application : l'ancien flux d'inscription auto-confirme les emails, donc une adresse/confirmation seule n'est pas une preuve suffisante. Configurer les deux variables serveur ci-dessus ; pas de selection automatique du premier compte portant une adresse. Ne pas transmettre les mots de passe via une conversation ou les mettre dans la configuration.
4. Retirer `SCHOOL_PORTAL_ADMIN_KEY` de l'environnement. Deployer backend, puis client. Redemarrer le processus avec son environnement actualise. Toute configuration admin incomplete, erreur de controle de suspension ou migration manquante refuse l'acces ; aucune cle de secours ni allowlist email-only.
5. Recetter sur staging : `/api/admin/me` sans JWT = `401`, compte ordinaire = `403`, chacun des deux vrais comptes = acces aux sections. L'ancienne API admin ecoles doit etre inaccessible ; l'ancien chemin client redirige vers `/admin/ecoles`.
6. Avec un compte non-admin de test et son JWT deja emis, suspendre puis verifier API privees et acces Supabase direct/RLS ; connexion/refresh doivent aussi etre bloques. Tester reactivation et echec Auth : l'etat reste bloque tant que la synchronisation est en attente. Verifier qu'un autre compte reste fonctionnel et que les deux administrateurs ne peuvent pas etre suspendus depuis cette interface.
7. Avec une ecole de test, retirer/revalider son acces et verifier leads, export, statistiques, formations et equipe pour proprietaire **et** membre. Un changement de rattachement par le proprietaire doit retirer sa validation. Archiver une formation partenaire, verifier disparition des nouvelles listes/demandes et conservation des anciennes candidatures ; le catalogue national reste en lecture seule.
8. Verifier isolation des sessions et absence de donnees privees dans analytics, captures et logs. Les entrees `/admin` n'initialisent pas GTM et portent `noindex`; une transition depuis une page publique recharge le document. Ajouter aussi chez GTM/Hotjar et tout outil de capture une exclusion explicite des chemins `/admin` et `/espace-ecoles/admin`, y compris en navigation SPA. Ne pas activer de capture DOM/formulaire sur ces chemins. Configurer le proxy pour ne pas conserver les query strings de `/api/admin/*` dans ses logs (le backend les masque deja).
9. Apres recette validee, repeter migration/configuration/deploiement sur production, puis un smoke test en lecture seule avec chacun des deux comptes. L'interface est sur `https://<domaine>/admin/connexion`. Aucun UUID reel ni resultat de recette distante n'est fourni par les tests locaux.

### Configuration automatique des UUID

**Avant de deployer le formulaire d'inscription partenaires / ecoles**, appliquer [migration_school_registration_requests.sql](server/database/migration_school_registration_requests.sql). Elle ajoute une table privee accessible uniquement au serveur, sans modifier les comptes existants. Le script de configuration refuse le deploiement si cette table manque. Recetter `/espace-ecoles/inscription` : aucun mot de passe, confirmation de recontact dans les 2 jours ouvres et aucune connexion/creation de compte automatique. Verifier ensuite la demande dans `/admin/inscriptions-ecoles`, ainsi que le refus de lecture pour les visiteurs et les comptes non-admin. Les recontacts et l'ouverture eventuelle d'un acces restent manuels.

**Avant de deployer la grille commune formations/partenaires**, appliquer [migration_backoffice_partner_results.sql](server/database/migration_backoffice_partner_results.sql) dans Supabase, apres la migration back-office principale. Elle ajoute les reglages d'affichage et met a jour l'edition auditee sans changer les permissions. Le script de configuration arrete le deploiement si ces colonnes manquent. Recetter ensuite `/admin/partenaires` (visibilite, accent, priorite) et l'ecran de recommandations ; les anciennes candidatures et les scores doivent rester inchanges.

**Avant de deployer la creation multi-campus**, appliquer [migration_backoffice_partner_campuses.sql](server/database/migration_backoffice_partner_campuses.sql), apres les migrations principale et reglages partenaires. Le formulaire `/admin/partenaires` cree une meme formation sur plusieurs villes en une seule operation atomique et auditee. Le script de configuration verifie la nouvelle RPC sans creer de fiche. Recetter une creation sur trois villes, l'ajout d'un campus depuis une fiche existante et le refus d'un doublon sans creation partielle. Les fiches existantes et les recommandations restent rattachees a une seule ville chacune.

**Avant de deployer la proximite partenaires par departement**, sauvegarder `ecoles_partenaires` et appliquer [migration_partner_departments.sql](server/database/migration_partner_departments.sql) apres les migrations back-office/reglages/multi-campus. Elle ajoute `department`, son index de recherche locale, les controles de codes et la RPC atomique avec un departement par campus. Elle conserve les identifiants, URLs et dashboards ; ne pas rejouer le seed. Verifier la liste des villes non resolues retournee par la migration et corriger leurs departements dans le back-office. Executer `node scripts/configure_backoffice.mjs --check` depuis `server` avant de deployer ensemble API et client. Recetter Muret et Toulouse pour un profil 31, le rejet des campus hors departement, puis la creation/edition de campus de departements differents. Aucun calcul de distance ni ville de reference ne doit remplacer ce filtre exact.

Si la migration back-office a deja ete appliquee avec l'ancienne adresse mal orthographiee, executer d'abord [migration_backoffice_admin_email.sql](server/database/migration_backoffice_admin_email.sql) dans Supabase. Ce patch corrige uniquement les deux fonctions administratives, conserve leurs privileges et peut etre rejoue. Pour une nouvelle installation, la migration principale contient deja `nicolas.wiegele@zelia.io`.

**Avant de deployer le graphique d'evolution des eleves**, appliquer [migration_backoffice_student_growth.sql](server/database/migration_backoffice_student_growth.sql), apres la migration principale. Elle ajoute une RPC de statistiques reservee au serveur ; le script de configuration refuse le deploiement si elle manque. Recetter `/admin` sur les periodes 30 jours, 90 jours et 1 an, avec les deux administrateurs. Aucun compte ni resultat n'est modifie.

**Pour compter les élèves actifs dès l'affichage du bilan**, appliquer ou rejouer [migration_backoffice_user_stats_filters.sql](server/database/migration_backoffice_user_stats_filters.sql) **après** [migration_orientation_recommendation_leads.sql](server/database/migration_orientation_recommendation_leads.sql). Les recommandations admissibles déjà enregistrées sont prises en compte sans nouveau vote. En recette, vérifier le statut dans `/admin/utilisateurs` et le compteur Actifs du graphique `/admin` avant tout pouce haut. Les filtres par département d'études restent inchangés.

**Avant de deployer la vue prioritaire des formations selectionnees**, appliquer [migration_backoffice_selections.sql](server/database/migration_backoffice_selections.sql), apres la migration principale. Elle utilise les tables existantes `informations_complementaires` et `contact_submitted`, ajoute un index de lecture et des fonctions reservees au serveur. Le script de configuration bloque le deploiement si la RPC manque. Recetter `/admin` puis `/admin/resultats` : dernieres selections, recherche utilisateur/formation/etablissement, filtre partenaires et acces aux analyses. Les recommandations non retenues ne doivent pas etre presentees comme des selections ; aucune sauvegarde utilisateur n'est modifiee par la migration.

**Avant de deployer le suivi des recommandations partenaires**, appliquer [migration_backoffice_recommendations.sql](server/database/migration_backoffice_recommendations.sql). Recetter un parcours interrompu sur l'ecran des formations, sans cliquer sur la suite : les partenaires affiches doivent etre visibles dans `/admin` > Partenaires recommandes et l'onglet Recommandations des resultats, meme s'ils sont decoches. Verifier que la vue des selections n'est pas modifiee et qu'aucune notification ecole n'est declenchee par ce suivi. La nouvelle RPC reste reservee au serveur ; le script de configuration refuse son absence.

Apres avoir applique la migration et confirme la maitrise des deux comptes existants, executer depuis la racine du depot :

```bash
node server/scripts/configure_backoffice.mjs
```

Le script utilise uniquement les credentials Supabase deja presents dans le fichier d'environnement serveur. Il retrouve les deux comptes exacts, verifie leur correspondance Auth et leur statut, puis ajoute les deux UUID dans ce meme fichier. Une configuration existante contradictoire provoque un arret, sans remplacement silencieux. Aucun compte ni mot de passe n'est cree/modifie. L'environnement original est sauvegarde dans `~/.zelia-backoffice-backups/`, avec permissions privees. `--check` verifie les prerequis sans ecriture. Aucun secret n'est affiche.

Commande VPS a executer **apres reussite du SQL dans Supabase** :

```powershell
ssh root@217.154.162.139 "set -e; cd ~/apps/zelia; git stash push -m backoffice-deployment; git pull --ff-only origin main; cd server; npm ci; node scripts/configure_backoffice.mjs; cd ../client; npm ci; npm run build; rsync -a ./dist/ /var/www/zelia/; pm2 restart zelia --update-env; nginx -t; systemctl reload nginx; pm2 status"
```

`set -e` arrete la commande a la premiere erreur : une migration absente/incomplete, un compte manquant ou un conflit UUID empeche le build/deploiement et le redemarrage. Le stash conserve les modifications suivies du VPS ; il n'est pas reapplique automatiquement. Les fichiers d'environnement ignores par Git restent en place. Saisir les credentials SSH uniquement dans le terminal, jamais dans la commande ou une conversation.

Controles automatises depuis la racine : `npm --prefix server run verify:admin`, `npm --prefix client run build`, puis `npm --prefix client run verify:admin-ui` avec le serveur Vite local sur 5187. Voir [le guide de developpement](DEVELOPMENT.md#back-office-local) pour Chromium et les captures desktop/mobile. Une synchronisation Auth en attente apparait explicitement dans la fiche compte ; corriger l'indisponibilite, puis reprendre la suspension/reactivation au meme endroit.
