# Zelia Server

Backend API server for the Zelia application, built with Express.js and Supabase.

## Formation URL stability and Search Console

Historical formation URLs can be restored and frozen in `canonical_slug`
without reverting enriched titles. Follow the [deployment sequence](../DEPLOYMENT.md#stabilisation-des-url-canoniques-des-formations-apres-enrichissement):
SQL migration, guarded historical manifest backfill, then enable
`FORMATION_CANONICAL_URLS_ENABLED=true` and deploy client/API. The flag defaults
to false so an undeployed migration does not break existing catalogue reads.
Do not activate it until every historical row has its pinned URL.
`npm run verify:sitemap` covers the migration, immutable URLs and sitemap
agreement. The client live checker must pass in production before any Search
Console sitemap resubmission or correction validation. An inaccessible Search
Console account or deployment host is not a successful correction.

## Formation catalogue audit notebook

Open [formation_catalog_quality.ipynb](notebooks/formation_catalog_quality.ipynb).
It replaces the historical ten-chunk import with a source-backed audit and repair
preview followed by an explicitly enabled, guarded publication. The original notebook is not modified. Python 3.10+ and the existing
Node server dependencies are used; no additional Python packages are needed.

The notebook reuses the server's Supabase configuration through
[export_formation_catalog.mjs](scripts/export_formation_catalog.mjs). No database
credentials belong in notebook cells or outputs. All network/export flags are
off by default. Start with 200 rows, inspect the exact source matches, then
explicitly request a full audit. A paginated read is not an atomic database
snapshot; future publication must check the original values again.

[formation_catalog.py](scripts/formation_catalog.py) matches existing rows to
Parcoursup by session, `gta` and UAI. Only missing `nm`, `tf`, `fl`, `amg`, `app`,
`int` and `aut` are proposed for enrichment; array/text types, ids and location
remain unchanged. Existing conflicting values and ambiguous matches are
reported instead of silently overwritten. No missing title is invented from
a short code. Reports include source identity, retrieval time and content hash.

Diploma family, qualification level, academic grade and study year are separate
audit fields. A DU is not a PhD, a DN MADE is not a master, CPGE is not a degree,
and RNCP level 7 or a marketing label does not automatically confer master grade.
Uncertain cases remain `needs_review`. Classification metadata stays in the
preview until a compatible publication schema has been validated.

Mon Master previews keep their own source identifiers and unresolved campus
information. Doctoral-school directory entries are not converted into courses
or thesis vacancies. Annual datasets/accreditation dates do not prove current
availability. All complementary rows remain ineligible for automatic publication.

From the repository root:

```powershell
python -m unittest discover -s server\scripts -p test_formation_catalog.py -v
```

For a reproducible offline comparison, first export from `server`:

```powershell
node scripts\export_formation_catalog.mjs --limit 200 --output .generated\formation-snapshot.json
python scripts\formation_catalog.py --snapshot .generated\formation-snapshot.json --source <official-export.json> --output .generated\formation-preview.json
```

The export directory must already exist for the Node command. Both commands
refuse to overwrite an existing output file. Omit `--source` to fetch exact
matching public source records. `--all` on the Node exporter explicitly reads
the whole catalogue. Reports are published atomically so an incomplete JSON file
cannot be mistaken for a validated plan.

After reviewing the **full** plan and backing up every row, the notebook's last
cell may be enabled explicitly, or run the same publisher from `server`:

```powershell
node --max-old-space-size=3072 scripts\publish_formation_repairs.mjs --plan .generated\formation-preview.json --backup .generated\formation-snapshot.json
node --max-old-space-size=3072 scripts\publish_formation_repairs.mjs --plan .generated\formation-preview.json --backup .generated\formation-snapshot.json --journal .generated\formation-publication.jsonl --apply
```

The first command validates only. Publication requires a service-role client,
preserves every id and source key, checks expected original values in each atomic
PATCH, and verifies persisted values. Four workers process small batches and stop
on the first detected error. The whole catalogue is **not** a single transaction:
the journal records partial progress, and rerunning with a new journal checks
already-applied rows before continuing. Keep the complete backup, exact plan
and journals. `--rollback --apply` restores only repaired fields whose published
values and source identities have not changed since; concurrent edits stop it.
No insert, delete, truncate or table recreation is used. A full post-publication
export must verify unchanged ids/other columns and every expected repaired value.

The classification sidecar is an audit, not a new database schema. Conflicting
families, absent sources and unsupported names remain quarantined, rather than
being assigned a guessed level. Existing duplicated ids for the same source
record remain intact so application references do not break. The national
display deduplicates exact session/`gta`/UAI matches across pages without
deleting those historical rows.

## Import Parcoursup 2026

This is separate from the missing-field repair above. Use the ministry's
[Cartographie des formations Parcoursup](https://data.enseignementsup-recherche.gouv.fr/explore/dataset/fr-esr-cartographie_formations_parcoursup/)
(Licence Ouverte 2.0, session 2026). Save the unmodified
[2026 JSON export](https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-cartographie_formations_parcoursup/exports/json?where=annee%3D%272026%27&limit=-1)
under `.generated`. Do not commit the export, database backups or journals.

Deploy the updated server **before** inserting any records. For each `(etab_uai, gta)`,
the URL and contact references stay on the original public ID while the newest
session supplies the course data. An establishment with a different UAI remains
separate. Do not change `FORMATION_CANONICAL_URLS_ENABLED`. From `server`:

```powershell
node --max-old-space-size=3072 scripts\export_formation_catalog.mjs --all --output .generated\before-2026.json
node --max-old-space-size=3072 scripts\import_parcoursup_2026.mjs --source .generated\parcoursup-2026.json --backup .generated\before-2026.json
```

Review the count, checksum and rejected school links before publishing. The
15 December export has 25,793 sessions; the 127,498-row backup gives 3,023 new
offers, 22,770 renewals and 35,665 distinct offers. The public directory lists
132,038 session pages (one per UAI, GTA and intake year), newest first.
The 35,665 latest sessions retain their base URL and the 96,373 earlier
sessions use `?rentree=YYYY` on that same base. Both appear in the sitemap.
`GET /api/formations?rentree=YYYY` filters before pagination; `latest=1` is for
related cards without archives. The orientation ranking still uses only the
latest session of each offer.
Invalid school URLs are omitted, not the official Parcoursup links. Run one
publisher at a time, with no other catalogue writes:

```powershell
node --max-old-space-size=3072 scripts\import_parcoursup_2026.mjs --source .generated\parcoursup-2026.json --backup .generated\before-2026.json --apply --expected-sha256 406dfc2f5e77cb3f9ade0d39d13036359a7aaf2a0c96fdcdb113da8a685344b5 --journal .generated\import-2026.jsonl
node --max-old-space-size=3072 scripts\export_formation_catalog.mjs --all --output .generated\after-2026.json
node --max-old-space-size=3072 scripts\import_parcoursup_2026.mjs --source .generated\parcoursup-2026.json --backup .generated\before-2026.json --verify .generated\after-2026.json
```

The original load supplied IDs explicitly; the database identity sequence may
still point at occupied IDs. This importer assigns IDs above the maximum in
the original backup, ordered by `(etab_uai, gta)`, and uses plain `INSERT` so
collisions stop the batch. It does not alter the sequence. Before using any
other importer that relies on generated IDs, have the database administrator
check the sequence against the current maximum.

Inserts are atomic per batch, not across the full year. If interrupted, keep
the original backup and source and resume with a new journal. An existing
session is skipped only after field verification. Stop on discrepancies;
never delete prior sessions or overwrite a changed record. Restart the API
after verification. Compare the public sitemap and the directory with the
pre-import URLs, including a renamed course and a new campus.

## Profile-based national formation search

The orientation reveal and `/app/formations` share national matching rules but
use different pagination strategies.

`GET /api/catalog/formations/search?matching=orientation` requires authentication.
It reads the student's saved preferences and analysis, just like `/api/ecoles/matched`.
Only the page and page size are needed from the client. The API scores all eligible
programmes **before** slicing the requested page, returning `match_score` and
`match_reason` on each item. At equal scores it favours different programmes
before more campuses. Responses are private, `no-store`.

The server prepares the public programme index once per hourly canonical catalogue
snapshot, in batches of up to four reads of 500 IDs. Concurrent requests share
this load, never a student's ranking. Matching runs once per distinct programme,
then only the requested IDs are fetched for display. An incomplete load fails
explicitly and can be retried; no partial ranking is published.

For the general explorer, `GET /api/catalog/formations/search?matching=profile` accepts `study_levels`
(comma-separated 1, 2, 3, 5, 8), `formation_formats`, `departement`, `q`, and
pagination. Department codes are resolved to exact names: `06` covers the
Alpes-Maritimes, not only its reference city. A local search never silently
becomes nationwide, and multiple selected diploma levels are retained.
Selected diploma families are also respected: a BUT is not silently substituted
for a licence. The Master choice includes national masters and other diplomas
with an explicit academic master grade in `nm`/`fl`; `Bac+5` or RNCP 7 alone
does not establish that grade. Original diploma names are retained.
A level-only goal (for example `Bac+5`) still accepts equivalent diploma families.
CMI records are included in Master results under their original names, using
the same relevance, location, ranking, pagination and selection rules as other
national formations. There is one `items` list and no separate master module.

The constrained table query applies location and diploma-code filters before
pagination; the existing `search_formations_simple` RPC complements it with
descriptive `nm` matches. Hydration includes `fl`, `tf`, `app`, `int` and `aut`.
National inference recognizes sparse `nmc` values such as `L1-Chimie`,
`FI-BAC5` and `DNM-Numérique` (DN MADE, not a master). Older annual copies of a
programme cannot displace its newest returned version.

The general explorer makes at most three national API searches per visit/click, each bounded
to a page plus a continuation sentinel and at most 50 descriptive candidates.
All profiles use the same constrained query and bounded title discovery;
there is no additional master-only search.
Database requests share a 2.5-second deadline per search; the client batch
has a 6-second deadline. Identical concurrent API requests are coalesced and
successful results cached for five minutes. Errors remain visible and are
never cached as successful empty results. No LLM call is used during search.

`analysis.js` recovers the latest persisted orientation preferences when the
request omits them, includes the reference department and human-readable mobility
in the prompt, and persists the resolved preferences with its result. A failure
to read them is explicit instead of producing an unrelated result. Study
prioritisation matches diploma titles, not future qualifications mentioned only
in a description. DU/DIU, PhD, mastère, RNCP, PASS and DN MADE are not silently
interchanged. Model study suggestions remain separate from real catalogue offers;
no extra model calls are added to the national search.
The three model attempts share a 45-second deadline, with a bounded thinking
and output budget; timeouts are retryable errors rather than partial results.

The table currently contains predominantly multi-year post-bac catalogue
entries; its row count is not a count of distinct diplomas or evidence of
doctorate coverage. When no doctorate matches, the UI says so and distinguishes
the licence/master pathway from actual doctorate proposals. It never substitutes
unknown levels or lower diplomas for a doctorate-only request.

Focused checks: `node --test scripts/verify_national_formation_matching.test.mjs scripts/verify_catalog_search.test.mjs`.

## Editorial metier pages (isolated `seo` schema)

The editorial catalogue is not part of the application API. Apply
[migration_metier_pages.sql](database/migration_metier_pages.sql), then
[migration_metier_catalog_rome.sql](database/migration_metier_catalog_rome.sql), and add `seo`
to Supabase Data API **Exposed schemas** for the server scripts. Schema usage,
tables and functions are denied to `anon`/`authenticated`; only `service_role`
can access them. All new objects live in `seo`; `public.metiers_france` is read
only. No old advertisement, employer, contact or application link is published.

Run from `server`:

```powershell
npm run metiers -- sync-rome
npm run metiers -- status
npm run metiers -- budget
```

The approved publication unit is **one official ROME fiche per code represented
in the historical database**, regrouping its appellations. In November 2026 this
means 1,440 pages, not 92,396 advertisement-title variants. `sync-rome` inventories
the whole history, never the recent-ad search window. Raw candidates and old
results are retained privately but excluded from the canonical export.

Download France Travail's complete JSON ZIP into
`server/.generated/rome-open-data.zip` using a GET request:
https://api.francetravail.fr/api-nomenclatureemploi/v1/open-data/json.
The source dataset and Licence Ouverte are documented at
https://www.data.gouv.fr/datasets/repertoire-operationnel-des-metiers-et-des-emplois-rome.
The importer reads the archive's version/date, explicitly detects its
ISO-8859-15 (Latin-9) encoding, rejects missing/duplicate codes, and imports descriptions,
access requirements, skills, working contexts and official appellations.
It does not publish recruitment counts, employers or application links.
If an older import decoded ligatures as fractions (`Œ` as `¼`, `œ` as `½`),
`sync-rome --repair-encoding` checks the legacy checksum against the same archive
and reuses only validated articles whose title and documentary facts are
unchanged after transcoding. It never rewrites generated text or its date;
changed titles and malformed words require generation again.

All represented codes must match the reference before synchronization is
declared complete. `metier_catalog_state` fences interrupted imports. Source
versions are recorded on both rows and generated contents; stale or incomplete
contents cannot be exported as a complete catalogue. Pilot URLs are preserved
where applicable. The comptable pilot is mapped to official M1203 rather than
the misleading M1211 expert-comptable code found in an old advertisement.

The detailed pilot covers infographiste, collaborateur comptable junior and
infirmier en soins generaux. Each page contains 600–900 useful words, five
developed sections, three or four FAQ answers, and official sources. The
OUI/NON explanation remains one or two sentences. Use `regenerate --id <id>`
to replace an existing short pilot page; old contents survive a failed attempt.

Verified pilot notes are in [metierEditorialSources.js](utils/metierEditorialSources.js);
generalized ROME facts are imported by [romeCatalog.js](utils/romeCatalog.js).
The provider receives only official job labels and documentary facts.
Source URLs are attached from server metadata, never invented by the model.
Missing job-specific documentation blocks detailed generation. The nursing
qualification source is RNCP42589, which replaces RNCP39923; future changes
described there must not be presented as already applicable to every cohort.

The pilot uses `gemini-3.1-flash-lite` standard generation, with a durable limit
of ten distinct standard-sample occupation IDs including older attempts.
The complete catalogue uses the actual Gemini Batch API, not
parallel standard requests. No alternate model is selected automatically.
Standard input/output rates are USD 0.25/1.50 per million tokens; Batch rates
are 0.125/0.75. Detailed JSON output is capped at 4096 tokens and thinking is set to MINIMAL;
thinking tokens are included in cost accounting.
Prices: https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite.
The older 2.5 Flash-Lite is not available for this project's generation requests.

After **human validation** of at least three detailed, sourced pages:

```powershell
npm run metiers -- approve-sample
npm run metiers -- quote
npm run metiers -- run-all
npm run metiers -- status
npm run metiers -- budget
npm run metiers -- export
```

The **approved USD 3 total budget includes all earlier calls and retries**,
persists across runs and is reserved atomically before paid requests. The second
migration raises the previous USD 2 cap without resetting accounting.
A quote counts actual input tokens (cached by exact request hash), estimates
output using 1,800 tokens per article and includes a 10% retry margin. This is
not a guaranteed bill: each batch separately reserves its maximum output cost
and stops before exceeding the stored cap. No Search grounding or provider
cache is enabled. Estimates exclude tax, conversion and provider price changes.

`collect` is safe to repeat and reconciles results by occupation ID. An uncertain
submission keeps its reservation and is never resubmitted automatically.
Inspect Google jobs by display name `zelia-metiers-<reservation UUID>`; recover
with `attach --id <reservation UUID> --job batches/<job-id>`, then `collect`.
A failed request without usable token accounting keeps its conservative maximum
cost. Do not clear an uncertain reservation without checking the provider.
`run-all` starts at most three jobs concurrently, with at most 100 pages per
batch and an adaptive smaller batch when less budget is available. It allows
at most three attempts per page/reference/prompt version. Result application is
durable and idempotent; old responses cannot overwrite newer content or errors.
It writes `server/.generated/metier-batch-progress.json`, and exits nonzero if
the catalogue is incomplete after the budget or attempt limit is reached.
To revise one of the existing sample pages explicitly, use
`regenerate --id <occupation-id>`. Its previous content is retained until a
valid replacement is stored, and the extra attempt counts toward USD 3.

Export refuses an incomplete production catalogue and any remaining short-only
content. `export --preview --detailed-only` explicitly allows the non-indexable
detailed sample; neither mode exposes the private inventory,
generation ledger or service key. Test with `npm run verify:metiers` (mocked
provider and local PostgreSQL; no paid calls), plus `npm run verify:rome`
for reference imports, canonical mapping, durable token counting and budgeted batches.

## Features

- **Authentication**: User registration, login, logout, password reset
- **User Management**: Profile management and user data
- **Activities**: CRUD operations for activities
- **Jobs**: Job listings management
- **Formations**: Training/course management
- **Questionnaires**: Questionnaire responses and management
- **Security**: Rate limiting, CORS, helmet security headers
- **Database**: Supabase integration for PostgreSQL

## Setup

1. Install dependencies:
```bash
npm install
```

2. Configure environment variables:
Copy `.env.example` to `.env` and update the values:
```bash
cp .env.example .env
```

3. Update `.env` with your Supabase credentials:
```
SUPABASE_URL=your_supabase_url
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
```

4. Start the development server:
```bash
npm run dev
```

## API Endpoints

### Authentication (`/api/auth`)
- `POST /register` - Register a new user
- `POST /login` - Login user
- `POST /logout` - Logout user
- `POST /refresh` - Refresh authentication token
- `POST /reset-password` - Reset password

### Users (`/api/users`)
- `GET /profile` - Get user profile (authenticated)
- `PUT /profile` - Update user profile (authenticated)
- `GET /me` - Get current user info (authenticated)

#### Quotas API et chargement du profil

Les appels `/api` disposent de deux quotas independants par IP et par periode de 15 minutes : 1 000 lectures (`GET`/`HEAD`) et 100 ecritures/autres methodes. La navigation et le chargement du profil ne consomment donc plus le quota d'ecriture. Les lectures publiques des formations et sitemaps restent exemptees ; les preflights `OPTIONS`, les fichiers statiques et `/health` ne consomment aucun quota. Les limiteurs plus specifiques, notamment les invitations ecoles, restent actifs.

Un depassement renvoie HTTP 429 avec `{ error, code: 'RATE_LIMIT_EXCEEDED' }`, les en-tetes `RateLimit-*` et `Retry-After` (secondes). Le profil affiche alors un message d'attente explicite, sans presenter ce blocage temporaire comme une perte de donnees. Les requetes refusees apparaissent aussi dans les logs HTTP du backend.

Regression sans base de donnees : `node --test scripts/verify_profile_rate_limit.test.mjs`.

### Activities (`/api/activities`)
- `GET /` - Get all activities (with filtering)
- `GET /:id` - Get activity by ID
- `POST /` - Create activity (authenticated)
- `PUT /:id` - Update activity (authenticated)
- `DELETE /:id` - Delete activity (authenticated)

### Jobs (`/api/jobs`)
- `GET /` - Get all job listings (with filtering)
- `GET /:id` - Get job by ID
- `POST /` - Create job listing (authenticated)
- `PUT /:id` - Update job listing (authenticated)
- `DELETE /:id` - Delete job listing (authenticated)

### Formations (`/api/formations`)
- `GET /` - Get all formations (with filtering)
- `GET /:id` - Get formation by ID
- `POST /` - Create formation (authenticated)
- `PUT /:id` - Update formation (authenticated)
- `DELETE /:id` - Delete formation (authenticated)

### Questionnaires (`/api/questionnaires`)
- `GET /:id` - Get questionnaire by ID (authenticated)
- `POST /:id/responses` - Submit questionnaire response (authenticated)
- `GET /:id/responses` - Get user responses for questionnaire (authenticated)
- `GET /user/responses` - Get all user questionnaire responses (authenticated)

#### Questionnaire d'orientation v7

Appliquer [migrate_questions_v7.sql](database/migrate_questions_v7.sql) **avant** de déployer l’API puis le client. La v7 conserve les 20 questions retenues (identifiants 800–819, `inscription_v7`) : cinq comparaisons explicites couvrent les cinq axes de façon de travailler, quinze questions indépendantes couvrent les activités professionnelles des six familles RIASEC.

Le libellé `label` est enregistré. Les quatre niveaux d’accord gardent leur `level` (0–3). Sur les cinq comparaisons, `alternative` désigne précisément l’autre pôle et un désaccord attribue les points à ce pôle : « Pas du tout » ne devient donc jamais une préférence contraire hors de cette comparaison. Sur les quinze activités, l’`alternative` est absente ; seuls « Plutôt oui » et « Carrément » ajoutent une envie. Les codes `R`, `I`, `A`, `S`, `E`, `C` restent internes aux familles RIASEC et ne sont jamais affichés à l’élève. « Je ne sais pas » (`level`, `value`, `activity` à `null`) compte pour la progression sans entrer dans les scores.

En préproduction, vérifier que `GET /api/questionnaire/questions?type=inscription_v7&limit=20` renvoie les 20 identifiants et leurs cinq options. La migration est additive et réexécutable, refuse une collision d’identifiants et interdit de modifier les définitions v7 si des réponses existent déjà. Les réponses et résultats conservent le type `inscription`, avec les identifiants de leur banque. Les réponses v1 à v6 restent lisibles avec leur sens initial ; seul un brouillon `orientation-flow-v7-20` compatible peut reprendre en v7.

Le serveur recalcule le persona sur les cinq comparaisons de travail, indépendamment des quinze intérêts. Dans cette banque mixte, chaque comparaison explicite mesure l’un des cinq axes des deux côtés. Un axe équilibré ne prend pas le pôle du persona. Moins de deux axes au moins modérés, une égalité non départagée ou l’absence de signature compatible avec ses traits déterminants donnent « Profil polyvalent ». Ces préférences ne sont pas des aptitudes mesurées ni un test psychométrique validé. Vérification des banques et de leur interprétation : `node scripts/verify_orientation_questionnaire.mjs`.

#### Recommandations de metiers

Le serveur fournit les activités réellement choisies (`r<id>`, pondérées par leur propre intensité en v7), les univers déclarés (`domaine<n>`) et le projet explicite éventuel (`projet`). En v7, sans intérêt positif, le parcours demande au moins un univers à explorer. Sans repère professionnel, l’API renvoie `422 ORIENTATION_CAREER_DOMAIN_REQUIRED` avant tout appel au modèle. Une matière forte peut conforter une envie, pas justifier seule un métier. Aucune table ne relie un persona, un univers ou un code RIASEC à un métier ou à un diplôme.

1. Gemini rédige le portrait et propose 4 à 6 couples métier–diplôme distincts, chacun relié à des repères précis. Le serveur normalise les titres et attribue les identifiants des couples.
2. Une nouvelle requête reçoit les réponses, les axes, le portrait et les couples, sans les repères attribués par la première. Elle contrôle le portrait, la pertinence de chaque couple et la réalité du parcours vers le métier, puis identifie ses propres repères. Un contrôle manquant ou dupliqué ne valide pas le bilan.

Si trois propositions restent exploitables après normalisation, elles peuvent passer au contrôle sans refaire le brouillon. Si le contrôle en valide trop peu, les couples confirmés restent en mémoire pendant cette requête uniquement. Les compléments passent le même contrôle indépendant ; un nouveau verdict pour le même métier remplace le précédent, même en cas de refus. Aucun bilan n’est enregistré sans portrait validé et au moins trois métiers distincts confirmés.

Le serveur ne retient que les couples approuvés sur les deux critères avec au moins un repère commun. Il reprend le libellé enregistré, jamais un libellé inventé par le modèle. Le projet explicite doit être représenté ; viennent ensuite les pistes les mieux étayées. Les listes dédoublonnées gardent leur lien (`training` côté métier, `jobTitle` côté diplôme, `signalIds` communs). Les formats demandés sont prioritaires parmi les études retenues. Il n’y a pas de remplissage à six. La première ligne de la carte reprend une envie de la première piste validée.

La correspondance nationale et partenaire utilise ces diplômes contrôlés. Les disciplines `fl` sont comparées séparément, sans cumuler les mots de plusieurs filières. Le titre détaillé `nm` peut préciser une spécialité ou remplacer un `fl` générique ou absent. Ni `tf`, ni `aut`, ni une mineure ou un accès santé LAS ne suffisent. Une option de spécialisation contrôlée (par exemple BTS CIEL A ou B) restreint les offres du diplôme ; elle ne peut pas qualifier une autre discipline. Le filtre géographique utilise `code_departement` en priorité et garde le nom du département en secours. Les pistes proches des univers, métiers et diplômes restent visibles sous 80 ; elles ne reçoivent jamais le badge de meilleure correspondance. Une liste finale doit conserver au moins trois couples métier–diplôme validés. La recherche reste paginée, sans parcours intégral de `formation_france` par élève.

Les resultats deja enregistres ne sont pas modifies retroactivement : il faut regenerer le bilan pour appliquer ces regles. Regression locale sans appel au LLM : `node scripts/verify_orientation_recommendation_guard.mjs`. Verification complete de l'orientation : `npm run verify:orientation`.

### Partage des résultats (`/api/share`)
- `POST /results` - Envoie le PDF des résultats d’un élève aux adresses e-mail fournies (authentifié)

## Paiements Stripe (`/api/payments`)

Le backend choisit seul le tarif : `STRIPE_PRICE_ID` doit designer un prix ponctuel fixe. Sans identifiant, `STRIPE_PRICE_AMOUNT` (centimes), `STRIPE_PRICE_CURRENCY` et `STRIPE_PRODUCT_NAME` definissent le tarif inline. Un `priceId` client different est refuse. La verification et les webhooks comparent le total, la devise et l'unique ligne de commande au produit configure avant toute activation. Les anciennes sessions sans metadata `product` restent compatibles avec ces controles ; conserver le tarif configure jusqu'au reglement des sessions en attente.

Les deux parcours, Zelia+ et formation parents, exigent le client Supabase **service-role** pour les ecritures de paiement. Les webhooks exigent leur secret de signature, sans repli non signe : `STRIPE_WEBHOOK_SECRET` et, pour le compte parents, `STRIPE_PARENT_WEBHOOK_SECRET`.

Configurer les deux endpoints Stripe pour recevoir `checkout.session.completed`, `checkout.session.async_payment_succeeded` et `checkout.session.async_payment_failed`. Une session terminee mais non reglee reste en attente. Seul `payment_status = 'paid'` active les droits ; un echec differe marque la commande parents `failed` sans retrograder une commande deja payee. Les notifications repetees ne reappliquent pas l'activation. Une erreur de persistance renvoie HTTP 500 pour permettre la relivraison Stripe.

Avant de deployer sur une base existante, appliquer manuellement [security_payment_profile_columns.sql](database/security_payment_profile_columns.sql), apres [setup.sql](database/setup.sql). Cette migration rejouable retire aux roles publics/utilisateurs les droits d'insertion et de modification des colonnes de paiement, y compris les anciens grants par colonne. Les champs de profil explicitement editables et la RLS de propriete restent disponibles ; les nouvelles colonnes ne deviennent pas automatiquement editables. Les nouvelles bases beneficient des memes permissions dans `setup.sql`.

Regression locale, avec Stripe/Supabase simules et PostgreSQL embarque, sans secrets ni appels distants : `npm run verify:payments`.

## Back-office (`/api/admin`)

L'interface `/admin` conserve Supabase comme stockage/Auth. Elle permet la consultation des utilisateurs, ecoles, formations, partenaires, resultats et du journal, ainsi que des modifications bornees et reversibles. Les resultats et le catalogue national sont en lecture seule. Aucun compte utilisateur/ecole n'est cree ou supprime depuis cette interface.

Seuls les comptes existants et controles de `joris.geerdes@21datas.ch` et `nicolas.wiegele@zelia.io` sont autorises. Configurer **cote serveur uniquement** :

```env
BACKOFFICE_JORIS_USER_ID=<uuid-du-compte-joris-controle>
BACKOFFICE_NICOLAS_USER_ID=<uuid-du-compte-nicolas-controle>
```

Chaque requete verifie le JWT, le statut du compte, puis le couple UUID/email. Une adresse seule, `user_metadata` et l'ancienne cle partagee ne donnent aucun droit. Configuration incomplete ou controle indisponible = refus ferme. Ne jamais mettre une cle `service_role` dans une variable `VITE_*`.

**Prerequis avant demarrage de ce backend** : appliquer manuellement [migration_backoffice.sql](database/migration_backoffice.sql) sur un schema contenant deja les migrations partenaires et portail ecoles v1/v2. La migration ajoute suspension privee, audit atomique, RPC serveur et permissions RLS. Sans sa table de suspension, les routes authentifiees existantes refusent aussi les requetes avec `503`. Voir [la procedure de deploiement](../DEPLOYMENT.md#back-office-mise-en-service).

- Suspension : blocage applicatif/RLS immediat, puis ban Auth. En cas d'echec Auth, l'interface indique une synchronisation en attente ; reprendre la meme action apres correction. Une reactivation ne leve pas le blocage avant la reussite Auth.
- Ecole : validation/retrait via `approved_at`, independamment de l'activation editoriale des formations partenaires.
- Partenaire : archivage reversible d'une formation ou d'un campus ; anciennes candidatures conservees. Formations privees : `is_published`, sans nouvelle publication publique.
- Journal append-only : acteur issu du JWT, motif et champs modifies, sans copie integrale des resultats ni de secrets.
- Anciennes routes `/api/school-portal/admin/*` retirees. `/espace-ecoles/admin` redirige vers `/admin/ecoles`. Supprimer `SCHOOL_PORTAL_ADMIN_KEY` de la configuration.

Verification locale sans donnees de production : `npm run verify:admin` (identite, HTTP, SQL/RLS, pagination au-dela de 1000 lignes, audit et synchronisation Auth simulee). Ces tests ne remplacent pas la recette sur le schema reel de staging.

Apres migration et verification de la maitrise des deux comptes, `node scripts/configure_backoffice.mjs` configure automatiquement leurs UUID depuis Supabase Auth en conservant le reste du fichier d'environnement. Le script refuse une migration manquante ou une configuration contradictoire, sauvegarde l'environnement original avec permissions privees et n'affiche pas les secrets. Utiliser `--check` pour verifier sans ecriture. Voir [la commande VPS](../DEPLOYMENT.md#configuration-automatique-des-uuid).

### Automatisations email admin

Appliquer [migration_email_automations.sql](database/migration_email_automations.sql), puis [migration_email_studio.sql](database/migration_email_studio.sql), apres les migrations du dashboard partenaires, `migration_remove_partner_recontact_phone.sql` et les migrations back-office. La premiere cree l'outbox privee, les runs idempotents, les livraisons, preferences, liens et RPC service. La seconde ouvre le studio : `email_templates`, workflows creables, types de declencheur, envois manuels et liaison des trois automatisations historiques aux quatre modeles initiaux. Toutes restent desactivees. Les roles `anon` et `authenticated` ne peuvent lire aucune table email.

L'onglet `/admin/automatisations-email` est organise comme un studio :

- **Studio** : creer des workflows, choisir un declencheur (`inscription`, `selection`, `ecole` ou `manuel`), le delai, la fenetre et le modele, puis activer/mettre en pause ;
- **Mails** : creer et modifier une bibliotheque de modeles reutilisables, avec apercu cote a cote ;
- **Envois** : consulter les livraisons et creer un envoi manuel confirme ;
- **Desabonnements** : suivre les adresses bloquees.

Les trois scenarios Zelia restent disponibles comme workflows initiaux : bienvenue, recapitulatif avec partenaires et notification ecole nationale. Ils utilisent les memes tables, mais peuvent chacun pointer vers le modele de ton choix.

Les blocs Déclencheur, Attente et Email ouvrent leurs réglages ; Suivi ouvre les envois du flux. Pas de graphe JSON à synchroniser. Les textes V1 sont importés dans les modèles à la première installation. Les aperçus se mettent à jour pendant la saisie, même avant de nommer le modèle.

**Envois → Envois programmés** affiche les tâches avant leur traitement : reprogrammer ou annuler avec motif. Les dates sont saisies dans le fuseau du navigateur et affichées en heure de Paris. La plage du flux reste applicable. Une pause bloque également les départs manuels jusqu’à réactivation, sans rappeler un message déjà remis au transport. L’archivage annule les tâches en attente.

Le modèle est figé à la programmation ; les choix et désinscriptions sont toujours revérifiés. Si le modèle manuel a changé depuis l’aperçu, rouvrir le formulaire. Pour changer le contenu d’un départ manuel déjà programmé, l’annuler et en créer un nouveau.

Chaque modele expose le sujet, le preheader, l'introduction, le libelle du bouton, le titre principal, les badges, les textes de blocs, les notes de fin et le pied d'email. La variable `{{schoolName}}` reste disponible dans le titre des emails ecoles. Les valeurs sont du texte echappe ; aucun HTML arbitraire ni style ne peut etre saisi. L'apercu et le test utilisent exactement les valeurs non enregistrees du formulaire.

Le `PUT` des likes n'envoie rien. Seul le `POST` de confirmation modifie l'outbox dans la meme transaction que la selection. Un run regroupe les etablissements concernes, mais Brevo recoit un message prive par adresse ; il n'y a jamais de BCC. Les etablissements deja rattaches a un espace Zelia ne recoivent pas d'invitation redondante. Un email absent ou invalide est conserve comme cible ignoree et visible dans l'historique.

Le worker est demarre avec Express seulement si la migration, `SUPABASE_SERVICE_ROLE_KEY`, l'expediteur Brevo et le token webhook sont disponibles. Il utilise des verrous `FOR UPDATE SKIP LOCKED`, applique a nouveau la plage Paris aux retards, relance uniquement les erreurs temporaires explicitement repondues par Brevo et revalide la selection ainsi que la desinscription avant l'envoi. Un timeout reseau passe en **A verifier dans Brevo** avant l'appel : il ne sera jamais relance automatiquement et l'administrateur doit soit confirmer l'envoi, soit le relancer apres controle. Les liens de clic et de desinscription sont des jetons opaques stockes en base ; les webhooks de statuts arrivent sous `/api/email/webhooks/brevo/<token>`, avec token verifie avant lecture du corps, quota dedie et journal Nginx desactive sur cette route.

Variables serveur :

```env
BREVO_API_KEY=<secret-rota-si-deja-expose>
BREVO_SENDER_EMAIL=orientation@zelia.io
BREVO_SENDER_NAME=Zélia
BREVO_WEBHOOK_TOKEN=<long-token-aleatoire>
```

Ne jamais exposer la clé Brevo. Les flux sont créés en pause. Changer le délai du flux ne déplace pas les tâches existantes.

Verification locale sans appel Brevo : depuis `server`, `npm run verify:email-automation`. Depuis `client`, `npm run verify:email-admin-ui` avec le serveur Vite habituel du back-office. Ces suites couvrent SQL/RLS, outbox, audit, idempotence, worker, templates, API privee, flux visuel, tableau, test, relance et mobile.

### Resultats formations et partenaires

Appliquer [migration_backoffice_partner_results.sql](database/migration_backoffice_partner_results.sql) apres la migration principale, avant de deployer cette version. Elle ajoute trois champs a `ecoles_partenaires` et conserve les permissions de la fonction d'edition : `show_in_results`, `highlight_in_results` et `results_priority` (entier de 0 a 100). Le script de configuration verifie aussi la presence de ces colonnes.

Dans `/admin/partenaires`, chaque fiche permet de masquer une formation des recommandations, desactiver son accent visuel ou choisir sa priorite parmi les partenaires pertinents. Les mutations restent reservees aux administrateurs et auditees. Une formation masquee reste dans le catalogue partenaire si elle est active ; ses anciennes candidatures ne sont pas supprimees. L'accent desactive conserve la mention Partenaire.

Si la sauvegarde de ces reglages est refusee, verifier que la migration partenaires ci-dessus a bien ete appliquee, et pas uniquement celle du graphique eleves. Elle peut etre rejouee dans le SQL Editor Supabase, apres toute reexecution de la migration principale : celle-ci remet l'ancienne definition de `backoffice_change`, meme si les colonnes partenaires existent encore. Une fonction SQL ancienne qui refuse les nouveaux champs renvoie maintenant un diagnostic de migration explicite ; aucune validation ni ecriture d'audit n'est contournee.

Le bilan attend les deux sources et presente le meilleur score reel en premier (national a egalite). Les cartes nationales et partenaires alternent ensuite, avec au plus trois cartes ecole. Chaque ecole presente son offre la mieux notee et regroupe les autres programmes et campus, chacun selectionnable par son identifiant. `results_priority` departage uniquement les partenaires de meme score.

`GET /api/ecoles/matched` filtre les offres actives et visibles selon les departements et les formats demandes. Pour les bilans controles, si aucun partenaire eligible ne correspond au diplome valide, le calcul partage accepte un lien thematique fort dans le titre du programme (couverture ponderee d'au moins 0,6) avec les etudes, les metiers valides ou les univers choisis. Ces correspondances restent sous 80 %. Ni le domaine general de l'ecole ni une option secondaire ni la priorite ne permettent de qualifier une offre.

L'inscription, le client et l'API partagent les 101 départements de [departments.js](../client/src/lib/departments.js). Pour « Près de chez moi », `orientation_study_department` contient une liste JSON de codes ; le champ département est alors retiré de l'inscription. Pour « N'importe où », aucun département d'études n'est conservé et l'inscription garde son département obligatoire de profil. Les anciennes valeurs simples restent lues. Les partenaires sont filtrés sur les codes exacts avant classement, et la recherche nationale applique la même liste sans rechercher automatiquement hors de ces départements.

Verification geographique sans ecriture en base : depuis `server`, `node --test scripts/verify_partner_matching.test.mjs scripts/verify_partner_results.mjs`. Elle couvre les 101 departements par code et nom, les cas Cadenelle/Marseille et EM Strasbourg, le departement du profil en repli et l'absence de bascule nationale silencieuse.

Dans l'espace eleve, `/app/formations` affiche au contraire un catalogue commun sans plafond de trois partenaires ni deduplication des campus. `GET /api/ecoles/partenaires` lit tous les partenaires actifs par pages de 1000, dans l'ordre stable ecole/ville/id ; une erreur sur une page interrompt explicitement la reponse, sans renvoyer un catalogue partiel comme une reussite. Les formations masquees des recommandations restent consultables si elles sont actives.

`GET /api/ecoles/liste-partenaires`, public, alimente la page `/legal/partenaires` liee a l'inscription : uniquement le nom et les villes des ecoles ayant au moins une offre active, sans contact ni detail d'offre, avec `X-Robots-Tag: noindex`. Archiver toutes les offres d'une ecole dans le back office la retire de la liste.

La page recalcule les correspondances a chaque visite avec le bilan et le profil courants. Les partenaires sont enrichis par `/api/ecoles/matched` ; les autres restent "A explorer" sans pourcentage. La priorite ne change jamais le pourcentage ; dans cette grille elle departage seulement des partenaires de meme score. Ouvrir une fiche ou son formulaire ne cree aucune demande. Le choix explicite d'un departement limite la grille nationale et partenaire, avec une action pour elargir manuellement. Un timeout persistant de la recherche nationale renvoie `503`, et non une liste vide de succes.

### Rendez-vous et demandes sur les fiches

- Les administrateurs publient les créneaux d'appel dans `/admin/rendez-vous` (filtre « Tous » par défaut). Aucun créneau n’est créé automatiquement : les élèves ne voient que les créneaux futurs ouverts. La réservation vérifie le résultat du test et le numéro fourni. Les créneaux sont saisis en heure de Paris et enregistrés en UTC ; une seule réservation future par élève et une seule par créneau. Le `.ics` inclut un rappel de 15 minutes, sans données de contact. L'annulation au back-office n'annule ni l'événement importé ni l'invitation Google Agenda : prévenir le jeune avant d'annuler et supprimer l'invitation envoyée.
- `GET /api/admin/orientation-callbacks` ajoute à chaque créneau réservé le prénom et le nom du profil et l'email du compte Auth (`getUserById`, sans migration), avec une seule lecture de `profiles` et une recherche Auth par élève. La fiche du créneau affiche l'élève, son email et son téléphone ; pour un créneau réservé à venir, **Créer l'invitation Google Meet** ouvre Google Agenda avec l'élève invité sur le créneau de 20 minutes, en heure de Paris. Google Agenda ajoute Meet selon les réglages du compte de l'administrateur ; sinon l'ajouter avant d'envoyer l'invitation.
- `PUT /api/users/orientation-recommendations` enregistre les offres visibles pour le passage courant (`{ attemptId, candidates }`). Pour une école partenaire, seule l'offre de tête (`primaryPartnerOffer: true`) peut créer une recommandation active, à raison d'une par école et par élève. Les offres dépliées restent dans l'historique des affichages sans activer de lead. Une offre rejetée ne peut pas être réactivée par un enregistrement tardif du même bilan. Un simple affichage n'autorise ni la révélation du contact, ni le partage du dossier, ni une notification.
- `PUT /api/users/orientation-selection` enregistre le pouce haut (choix surligné), le retour à l’état neutre et le pouce bas (`recommendationDismissed: true`) avec `school_save_selection`. Le corps `{ candidates }` contient la liste complète avec le même `attemptId` courant et `requestMoreInformation` booléen. Le serveur contrôle les nouvelles références, marque les choix `confirmationPending: true` et conserve les accords existants sans recevoir de téléphone ni accorder de nouveau droit au dossier détaillé.
- `POST /api/users/orientation-selection` confirme directement les choix après « Continuer », sans étape téléphone. La RPC `school_save_orientation_selection` valide les offres partenaires puis enregistre la sélection. Le portail utilise le téléphone facultatif du profil, avec son masquage habituel, et le statut « Souhaite être recontacté » vient de la sélection elle-même.
- `POST /api/orientation/callback` réserve un appel Zélia avec `slotId` et `phone`. Ce numéro de rendez-vous est stocké uniquement dans la réservation par `orientation_book_callback` ; aucune sélection, donnée de profil ou demande école n’est modifiée, et aucune réponse de disponibilité, de réservation ou fichier `.ics` ne le renvoie.
- Les demandes des fiches figurent dans `/admin/demandes-informations`. Elles sont enregistrées dans `formation_info_requests`, distinctes des choix du questionnaire. Avec autorisation, seules les données de contact et le message sont visibles dans le portail de l'établissement validé. Sans elle, aucun événement école ne doit exister, y compris après un rattachement. Le formulaire sans JavaScript envoie à Zélia seulement.
- Vérification locale : `node --test scripts/verify_orientation_callbacks.test.mjs scripts/verify_formation_contact_api.test.mjs`, puis `npm run verify:admin`, `npm run verify:school-portal` et `npm run verify:sitemap`. Voir les [prérequis de déploiement](../DEPLOYMENT.md#rendez-vous-demandes-et-modele-ia).

### Modèle interactif Zélia

`ZELIA_GEMINI_MODEL` sélectionne `gemini-4-hydrogen` ou `gemini-2.5-flash` (valeur par défaut avant recette). Hydrogen utilise `thinkingLevel: low` ; le budget de Flash et les délais existants ne changent pas. Les deux passent par `generateContent`. Aucun basculement silencieux, aucune modification du traitement SEO hors ligne.

- Pour `POST /api/analysis/generate-analysis`, la cible éditoriale est d’environ 300 mots d’analyse hors résumé, répartis en quatre rubriques, sans quota global de mots éliminatoire. Le serveur valide les rubriques et les références des pistes d’études aux réponses ou aux préférences, et ne redemande que les champs invalides. Le nom du persona vient des axes mesurés, pas des domaines recommandés. Le portrait enregistré dans `skills_data.portrait` est renvoyé à l’identique à la génération et à la relecture. Le département filtre les offres du catalogue sans limiter les idées de diplômes à l’offre locale.
- Génération, contrôle et corrections partagent une échéance de 45 s : normalement deux appels, quatre au maximum (trois pour les anciens questionnaires sans repères structurés). Un contrôle incomplet est redemandé sans réécrire le brouillon. Tout portrait ou couple corrigé repasse par le contrôle. Si aucune paire fiable ne reste ou si le contrôle échoue, pas d’écriture partielle. Une réponse tronquée est retentée avec plus de place ; les erreurs 5xx peuvent être retentées, pas un quota 429. Les codes restent distincts (`ORIENTATION_PREFERENCES_UNAVAILABLE`, `ORIENTATION_ANALYSIS_INCOMPLETE`, `ORIENTATION_ANALYSIS_TIMEOUT`, `ORIENTATION_ANALYSIS_UNAVAILABLE`). Le journal n’inclut ni réponses de l’élève ni texte du bilan. Validation locale avec réponses Gemini simulées : `node --test scripts/verify_analysis_preferences.test.mjs`.

Dans le bilan, « Proposer d’autres formations » reprend la liste classee et exclut les offres deja affichees. Seul le catalogue general conserve les recherches par sujet et leur cache serveur de cinq minutes. En repli PostgREST, les valeurs des filtres OR sont entre guillemets et echappees, y compris les parentheses, virgules, guillemets et caracteres de motif presents dans les intitules.

Verification ciblee : depuis `server`, `node --test scripts/verify_partner_matching.test.mjs scripts/verify_catalog_search.test.mjs` couvre aussi la pagination de 2005 partenaires, les titres complexes, le cache et les pannes de recherche. Depuis `client`, `npm run verify:formations-ui` couvre la grille commune avec API simulees.

### Ajouter une formation sur plusieurs campus

Appliquer [migration_backoffice_partner_campuses.sql](database/migration_backoffice_partner_campuses.sql), puis [migration_partner_departments.sql](database/migration_partner_departments.sql), apres les migrations back-office principale et reglages partenaires. La RPC `backoffice_create_partner_campuses_with_departments` est reservee au serveur. Le script de configuration verifie sa presence par une requete volontairement invalide, sans aucune ecriture.

Dans `/admin/partenaires` > **Ajouter**, saisir l'ecole et les informations communes d'une formation une seule fois, puis la ville et le departement de chaque campus (1 a 20). Chaque campus a son propre selecteur de departement : ne pas appliquer un departement commun a des campus dans plusieurs departements. Une fiche distincte par formation et campus est creee, avec son propre identifiant. Chaque fiche reste editable individuellement : departement, lien, contact, visibilite, etc. Pour ajouter des campus a une formation existante, ouvrir sa fiche et utiliser **Ajouter des campus a cette formation** : les informations communes sont pre-remplies, mais les nouvelles localisations doivent etre renseignees.

Exemple illustratif ECV : pour une formation effectivement proposee a Paris, Bordeaux et Nantes, saisir `ECV` une seule fois et les campus Paris/75, Bordeaux/33 et Nantes/44. Le formulaire cree trois fiches du meme programme. Ne pas supposer que chaque programme existe sur tous les campus ; saisir separement les formations dont les campus ou contenus different. Aucune ecole ECV n'est ajoutee automatiquement aux donnees de production.

`POST /api/admin/partners/campuses` accepte les champs communs (sans `city` ni `department`) et `campuses`, un tableau d'objets `{ "city": "Muret", "department": "31" }`. L'ancien tableau `cities` sans departements est refuse. La creation simple et l'edition d'une ville exigent egalement `department`. Les codes sont normalises via la reference partagee des 101 departements (dont `06`, `2A`, `971`). Les doublons ecole/formation/ville/departement sont refuses, y compris les anciennes fiches sans departement. Le lot et son audit restent atomiques ; les dashboards existants sont conserves.

### Proximite des partenaires par departement

`ecoles_partenaires.department` contient le code du departement du campus. Pour `near_home`, `/api/ecoles/matched` resout le departement des dernieres preferences ou du profil, puis filtre par egalite en base **avant** le classement et la pagination. Ainsi Muret et Toulouse peuvent correspondre au 31 ; Nice, Cannes et Valbonne au 06. La ville explicite peut departager des scores, mais une ville de reference ne definit plus l'eligibilite. Aucun elargissement national en l'absence de resultat ; un departement utilisateur inconnu produit une erreur 400. La recherche n'ajoute aucun appel LLM ni geocodage externe.

La migration ne modifie ni identifiants, ni URLs, ni contacts, ni liens de portail. Elle renseigne uniquement les localisations connues. Les villes ambigues restent a verifier (Flers n'est complete automatiquement que pour le Lycee Jean Guehenno identifie). Sa derniere requete liste les lignes non resolues : les corriger dans le back-office avant deploiement. Ces anciennes lignes restent consultables mais ne correspondent pas aux recommandations locales sans departement. Le script `configure_backoffice.mjs --check` refuse un deploiement avec une migration manquante ou des departements non renseignes.

Validation : `node --test scripts/verify_partner_matching.test.mjs scripts/verify_partner_results.mjs scripts/verify_backoffice_api.mjs scripts/verify_backoffice_database.mjs scripts/verify_school_dashboard.test.mjs` puis, depuis `client`, `npm run verify:admin-ui`.

### Recommandations affichees et suivi des partenaires

Appliquer [migration_backoffice_recommendations.sql](database/migration_backoffice_recommendations.sql) apres les migrations back-office. L'ecran d'orientation enregistre automatiquement les formations effectivement affichees dans `informations_complementaires`, sous `orientation_recommendations`, sans attendre le clic de continuation. Les partenaires deja visibles sont enregistres meme pendant le chargement du catalogue national. Un echec de sauvegarde affiche une erreur et un bouton de nouvelle tentative. Cet enregistrement ne cree aucune candidature, demande d'informations ou notification ecole.

Le dashboard `/admin` presente une rubrique **Partenaires recommandes** distincte des formations selectionnees : formation, etablissement, campus/ville, eleve, lien et date. L'onglet **Recommandations** de `/admin/resultats` permet de consulter toutes les formations affichees, filtrer partenaires/catalogue national et rechercher un eleve, une ecole ou une ville. Les partenaires recommandes sont aussi rappeles dans les fiches utilisateurs et analyses, y compris lorsqu'ils ne sont pas retenus. Les demandes et choix conserves restent dans la vue des selections, sans assimilation automatique d'une recommandation a un consentement.

`GET /api/admin/recommendations` accepte `q`, `source` (`all`, `national`, `partner`), `user_id`, `limit` et `offset`. La RPC service-only `backoffice_recommendations` lit le dernier recapitulatif disponible (`orientation_recommendations` ou ancien `orientation_final_selection`) pour chaque utilisateur, sans filtrer les cases cochees. Les metiers sont exclus ; les campus restent distincts ; les doublons sont elimines. Le nom et le lien de l'etablissement sont lus depuis les donnees compactes enregistrees. Une liste vide plus recente remplace l'ancienne liste.

Pour les anciens parcours, seules les formations deja sauvegardees sont recuperables. Les partenaires absents des anciens enregistrements ne sont pas reconstitues a partir du catalogue actuel. Le script de configuration verifie la nouvelle RPC avant deploiement.

### Formations selectionnees

Appliquer [migration_backoffice_selections.sql](database/migration_backoffice_selections.sql) apres la migration principale. La vue d'ensemble montre les dernieres selections, et `/admin/resultats` ouvre la liste des formations retenues ; les analyses restent dans un onglet distinct. Le script de configuration verifie la nouvelle RPC avant deploiement.

`GET /api/admin/selections` accepte `q`, `source` (`all`, `orientation`, `partner`), `user_id`, `limit` (1 a 100) et `offset`. La RPC service-only `backoffice_selections` renvoie `items`, `total` et `totalUsers`, avec pagination et recherche cote SQL. Chaque ligne contient formation, etablissement, ville, utilisateur, origine et date d'enregistrement.

La vue admin des sélections combine le registre des leads d'orientation et le dernier `orientation_final_selection`. Une formation affichée et admissible est **Sélectionnée** ; un pouce haut est **Likée** et un pouce bas **Écartée**. Un ancien choix explicite reste **Retenue**. Les doublons sont éliminés par élève et référence d'offre ; les métiers et les propositions non affichées ne comptent pas. Les demandes `contact_submitted` restent distinctes, y compris pour les partenaires archivés.

Dans le dashboard école et son aperçu admin, les actions du lead distinguent les sélections automatiques (`choiceState: 'selected'`) et les pouces hauts (`choiceState: 'liked'`). La première offre partenaire reste sélectionnée si une autre offre de la même école est likée. Les refus ne sont visibles que dans le back-office (`choice_state: 'dismissed'`). Seuls les pouces hauts surlignent la ligne ; les demandes historiques et le dossier ne prennent pas ce visuel. L'école est rattachée par `school_catalog_links`. Les autorisations et le masquage existants s'appliquent aux choix explicites ; leur notification reste dédupliquée par école et par lead (`school_claim_notification`).

[migration_school_recommendation_lead_visibility.sql](database/migration_school_recommendation_lead_visibility.sql) définit ce que voient les écoles et l'aperçu admin : uniquement les élèves ayant un accord enregistré (écoles recommandées, accord général pour les écoles sollicitées ou accord propre à la demande) ou ayant envoyé une demande ou une candidature à l'école. Une recommandation affichée ou un pouce haut sans accord ne crée aucun lead visible ni notification. L'autorisation spécifique `orientation-recommendations-v1`, enregistrée via `/api/users/school-sharing` après la connexion ou depuis le profil, expose le dossier et les coordonnées aux écoles rattachées à une recommandation admissible. L’inscription exige l’acceptation des conditions, mais pas de partage ; la case facultative déclare aussi un âge d’au moins 15 ans. `directProfileAccess` ne crée pas de révélation et ne déclenche pas d'export CRM. Ni un affichage ni l'ancien accord `orientation-dossier-v1` ne suffisent à accorder ce nouvel accès.

Annuler un pouce haut laisse la recommandation active, sans surbrillance. Un pouce bas retire du dashboard les événements du bilan pour cette offre uniquement. Une autre offre affichée ou une demande indépendante peut maintenir le dossier. Le badge « Actif » est distinct du statut CRM. Les demandes `contact_submitted` ne sont ni créées ni supprimées par ces clics. Un email déjà envoyé ne peut pas être rappelé. Aucun historique des anciens récapitulatifs remplacés n'est reconstitué.

Les vues ouvertes attendent un changement avec `GET /api/admin/selection-activity`, `GET /api/school-portal/leads/activity` ou `GET /api/admin/schools/:companyId/dashboard/leads/activity` pour l'apercu autorise. Avec `?after=<revision>`, la reponse attend jusqu'a 25 s et ne contient que `{ revision }`. Chaque ecole ne recoit que son propre signal. Le client relit les donnees avec ses filtres et ses droits, au changement, au retour sur l'onglet et periodiquement. Les revisions sont en memoire du processus API unique (PM2) ; plusieurs processus exigeraient un canal partage pour garantir l'immediatete. Aucune nouvelle migration n'est requise avec les migrations des bilans, du portail et du back-office deja appliquees.

### Evolution des eleves

Appliquer [migration_backoffice_student_growth.sql](database/migration_backoffice_student_growth.sql) puis [migration_backoffice_user_stats_filters.sql](database/migration_backoffice_user_stats_filters.sql) après [migration_orientation_recommendation_leads.sql](database/migration_orientation_recommendation_leads.sql), avant le déploiement. `GET /api/admin/student-growth` accepte `days` (`30`, `90` ou `365`, `30` par defaut), `department` (code ou nom officiel parmi les 101 departements, optionnel) et `activity` (`all`, `active` ou `inactive`, `all` par defaut), et utilise la RPC service-only `backoffice_student_growth`. `GET /api/admin/users` accepte egalement `department` et `activity` via `backoffice_users`. Le script de configuration verifie leur presence.

Un élève est **actif** dès qu'une recommandation admissible a été affichée et figure encore dans le registre des leads (`school_portal_events`), même sans pouce haut ni école rattachée. Une formation retenue dans le dernier `orientation_final_selection` ou une demande `contact_submitted` comptent aussi. Les offres simplement dépliées et les anciennes traces d'affichage sans événement de lead ne suffisent pas. La reponse de `/student-growth` contient `periodDays`, `department`, `activity`, `totalStudents`, `newStudents`, `activeStudents`, `inactiveStudents`, `newActiveStudents`, `newInactiveStudents` et `points` (`date`, `registrations`, `total`). Chaque jour UTC est present, avec un cumul initial pour les comptes plus anciens. Les proprietaires et membres d'ecoles ainsi que les deux administrateurs sont exclus. Les comptes suspendus sont inclus ; les comptes supprimes et les anciens changements de role ne peuvent pas etre reconstitues. Aucune donnee individuelle ni modification de compte n'est exposee par cette route.

## Database Schema

The server expects the following Supabase tables:

### profiles
```sql
CREATE TABLE profiles (
  id UUID REFERENCES auth.users(id) PRIMARY KEY,
  email TEXT,
  full_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### activities
```sql
CREATE TABLE activities (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### jobs
```sql
CREATE TABLE jobs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),
  title TEXT NOT NULL,
  description TEXT,
  company TEXT,
  location TEXT,
  category TEXT,
  salary_range TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### formations
```sql
CREATE TABLE formations (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id),
  title TEXT NOT NULL,
  description TEXT,
  provider TEXT,
  category TEXT,
  level TEXT,
  duration TEXT,
  price DECIMAL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### questionnaires
```sql
CREATE TABLE questionnaires (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  questions JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### questionnaire_responses
```sql
CREATE TABLE questionnaire_responses (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  questionnaire_id UUID REFERENCES questionnaires(id),
  user_id UUID REFERENCES auth.users(id),
  responses JSONB,
  submitted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

## Development

- `npm run dev` - Start development server with nodemon
- `npm start` - Start production server

## Environment Variables

- `PORT` - Server port (default: 3001)
- `NODE_ENV` - Environment (development/production)
- `SUPABASE_URL` - Supabase project URL
- `SUPABASE_ANON_KEY` - Supabase anonymous key
- `SUPABASE_SERVICE_ROLE_KEY` - Supabase service role key (required for payments and back-office)
- `JWT_SECRET` - JWT secret for token verification
- `CLIENT_URL` - Frontend client URL for CORS
- `SMTP_HOST` - SMTP server hostname for outgoing e-mails
- `SMTP_PORT` - SMTP server port (465 recommandé pour Resend)
- `SMTP_USER` - SMTP username
- `SMTP_PASSWORD` - SMTP password
- `EMAIL_FROM` - Adresse e-mail d’expédition utilisée pour les partages (ex: `Zélia <orientation@zelia.io>`)
- `BREVO_API_KEY` - clé serveur des emails transactionnels automatiques
- `BREVO_SENDER_EMAIL` - adresse expéditrice Brevo validée par SPF/DKIM
- `BREVO_SENDER_NAME` - nom affiché de l’expéditeur
- `BREVO_WEBHOOK_TOKEN` - jeton de route protégeant les webhooks Brevo

## Security Features

- Rate limiting (100 requests per 15 minutes per IP)
- CORS protection
- Helmet security headers
- Request size limits
- Input validation
- Authentication middleware
