import React, { Suspense, lazy } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import '@phosphor-icons/web/regular'
import './tailwind.css'
import Home from './pages/Home.jsx'
import ZeliaTheme from './components/ZeliaTheme.jsx'
import NotFoundPage from './pages/NotFound.jsx'
import { LoadingState } from './ui/Primitives.jsx'
import { EDITORIAL_SLUGS } from './pages/blog/blogPostCards.js'
import { usePageTracking } from './lib/usePageTracking.js'
import { TOOLBOX_ITEMS } from './lib/levelMapping.js'
import RouteScrollManager from './components/RouteScrollManager.jsx'

const Login = lazy(() => import('./pages/Login.jsx'))
const Register = lazy(() => import('./pages/Register.jsx'))
const Questionnaire = lazy(() => import('./pages/Questionnaire.jsx'))
const Results = lazy(() => import('./pages/Results.jsx'))
const Profile = lazy(() => import('./pages/Profile.jsx'))
const Layout = lazy(() => import('./pages/Layout.jsx'))
const FormationsEcoles = lazy(() => import('./pages/FormationsEcoles.jsx'))
const Emplois = lazy(() => import('./pages/Emplois.jsx'))
const MentionsLegales = lazy(() => import('./pages/MentionsLegales.jsx'))
const ConditionsConfidentialite = lazy(() => import('./pages/ConditionsConfidentialite.jsx'))
const PartnersList = lazy(() => import('./pages/PartnersList.jsx'))
const Lettre = lazy(() => import('./pages/Lettre.jsx'))
const AuthCallback = lazy(() => import('./pages/AuthCallback.jsx'))
const BlogIndex = lazy(() => import('./pages/blog/BlogIndex.jsx'))
const BlogExploreMetiers = lazy(() => import('./pages/blog/BlogExploreMetiers.jsx'))
const BlogQuestionnaire = lazy(() => import('./pages/blog/BlogQuestionnaire.jsx'))
const BlogParents = lazy(() => import('./pages/blog/BlogParents.jsx'))
const BlogMetierFaitPourSoi = lazy(() => import('./pages/blog/BlogMetierFaitPourSoi.jsx'))
const BlogChoisirSesEtudes = lazy(() => import('./pages/blog/BlogChoisirSesEtudes.jsx'))
const BlogEtudeSalaire = lazy(() => import('./pages/blog/BlogEtudeSalaire.jsx'))
const BlogEditorialArticle = lazy(() => import('./pages/blog/BlogEditorialArticle.jsx'))
const MetierPage = lazy(() => import('./pages/metiers/MetierPage.jsx'))
const ConversationalHome = lazy(() => import('./pages/ConversationalHome.jsx'))
const DiscuterZelia = lazy(() => import('./pages/DiscuterZelia.jsx'))
const SchoolPortalHome = lazy(() => import('./pages/school-portal/SchoolPortalHome.jsx'))
const SchoolPortalRegister = lazy(() => import('./pages/school-portal/SchoolPortalRegister.jsx'))
const SchoolPortalLogin = lazy(() => import('./pages/school-portal/SchoolPortalLogin.jsx'))
const SchoolPortalLayout = lazy(() => import('./pages/school-portal/SchoolPortalLayout.jsx'))
const SchoolPortalLeads = lazy(() => import('./pages/school-portal/SchoolPortalLeads.jsx'))
const SchoolPortalStats = lazy(() => import('./pages/school-portal/SchoolPortalStats.jsx'))
const SchoolPortalFormationsManager = lazy(() => import('./pages/school-portal/SchoolPortalFormations.jsx'))
const SchoolPortalCrm = lazy(() => import('./pages/school-portal/SchoolPortalCrm.jsx'))
const SchoolPortalTeam = lazy(() => import('./pages/school-portal/SchoolPortalTeam.jsx'))
const SchoolPortalSecurity = lazy(() => import('./pages/school-portal/SchoolPortalSecurity.jsx'))
const AdminSchoolDashboard = lazy(() => import('./pages/admin/AdminSchoolDashboard.jsx'))
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'))
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin.jsx'))
const adminPage = (name) => lazy(() => import('./pages/admin/AdminPages.jsx').then((module) => ({ default: module[name] })))
const AdminDashboard = adminPage('AdminDashboard')
const AdminUsers = adminPage('AdminUsers')
const AdminSchools = adminPage('AdminSchools')
const AdminSchoolRegistrations = adminPage('AdminSchoolRegistrations')
const AdminParentKitLeads = adminPage('AdminParentKitLeads')
const AdminFormations = adminPage('AdminFormations')
const AdminPartners = adminPage('AdminPartners')
const AdminResults = adminPage('AdminResults')
const AdminOrientationCallbacks = adminPage('AdminOrientationCallbacks')
const AdminFormationRequests = adminPage('AdminFormationRequests')
const AdminAudit = adminPage('AdminAudit')
const AdminEmailAutomations = lazy(() => import('./pages/admin/email/AdminEmailAutomations.jsx'))

// Boîte à outils : les anciens composants restent internes, exposés via des URLs fonctionnelles.
const toolModules = import.meta.glob([
  './pages/niveau/Niveau4.jsx',
  './pages/niveau/Niveau5.jsx',
  './pages/niveau/Niveau17.jsx',
  './pages/niveau/Niveau18.jsx',
  './pages/niveau/Niveau19.jsx',
  './pages/niveau/Niveau24.jsx',
  './pages/niveau/Niveau26.jsx',
  './pages/niveau/Niveau28.jsx',
  './pages/niveau/Niveau29.jsx',
  './pages/niveau/Niveau31.jsx',
  './pages/niveau/Niveau32.jsx',
  './pages/niveau/Niveau33.jsx',
  './pages/niveau/Niveau34.jsx',
  './pages/niveau/Niveau36.jsx',
  './pages/niveau/Niveau37.jsx',
  './pages/niveau/Niveau38.jsx',
  './pages/niveau/Niveau39.jsx'
])

const toolComponents = Object.entries(toolModules).reduce((acc, [path, loader]) => {
  const match = path.match(/Niveau(\d+)\.jsx$/)
  if (!match) return acc
  const level = Number(match[1])
  if (Number.isNaN(level)) return acc
  acc[level] = lazy(() => loader())
  return acc
}, {})

const BoiteAOutils = lazy(() => import('./pages/BoiteAOutils.jsx'))
const OrientationVideos = lazy(() => import('./pages/OrientationVideos.jsx'))
const FormationDetail = lazy(() => import('./pages/FormationDetail.jsx'))
const FormationsDirectory = lazy(() => import('./pages/FormationsDirectory.jsx'))
const FormationPublicPage = lazy(() => import('./pages/FormationPublicPage.jsx'))
const ParentsFormation = lazy(() => import('./pages/ParentsFormation.jsx'))
const Equipe = lazy(() => import('./pages/Equipe.jsx'))

function toAppChildRoutePath(path) {
  return String(path || '').replace(/^\/app\/?/, '')
}

const toolRouteItems = TOOLBOX_ITEMS
  .filter((tool) => Number.isFinite(tool.componentLevel) && tool.path?.startsWith('/app/outils/'))
  .map((tool) => ({ ...tool, routePath: toAppChildRoutePath(tool.path) }))

const LEGACY_FUNCTIONAL_REDIRECTS = new Map([
  [1, '/app'],
  [3, '/app'],
  [7, '/app/emplois'],
  [10, '/app/results'],
  [11, '/app'],
  [12, '/app/emplois'],
  [15, '/app'],
  [20, '/app/results'],
  [21, '/app/formations'],
  [22, '/app/formations'],
  [23, '/app/ecoles-partenaires'],
  [30, '/app/results'],
  [40, '/app/results'],
  [50, '/app/results']
])

const legacyToolRedirects = TOOLBOX_ITEMS.reduce((redirects, tool) => {
  const levels = Array.isArray(tool.legacyLevels) ? tool.legacyLevels : []
  levels.forEach((level) => {
    const numericLevel = Number(level)
    if (Number.isFinite(numericLevel) && tool.path) {
      redirects.set(numericLevel, tool.path)
    }
  })
  return redirects
}, new Map(LEGACY_FUNCTIONAL_REDIRECTS))

const legacyToolRedirectRoutes = Array.from(legacyToolRedirects.entries()).sort((a, b) => a[0] - b[0])

// Component to handle page tracking (must be inside BrowserRouter)
function PageTracker() {
  usePageTracking()
  return null
}

function LegacyLevelRedirect() {
  const { level } = useParams()
  const target = legacyToolRedirects.get(Number(level)) || '/app'
  return <Navigate to={target} replace />
}

function App() {
  return (
    <HelmetProvider>
      <BrowserRouter>
        <PageTracker />
        <RouteScrollManager />
        <ZeliaTheme>
        <Suspense fallback={<LoadingState label="Chargement de Zélia…" />}>
        <Routes>
    <Route path="/" element={<Home />} />
  <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/avatar" element={<Navigate to="/orientation" replace />} />
        <Route path="/orientation" element={<Questionnaire />} />
        <Route path="/questionnaire" element={<Navigate to="/orientation" replace />} />
        <Route path="/legal/mentions-legales" element={<MentionsLegales />} />
        <Route path="/legal/conditions" element={<ConditionsConfidentialite />} />
        <Route path="/legal/partenaires" element={<PartnersList />} />
    <Route path="/blog" element={<BlogIndex />} />
    <Route path="/metiers/*" element={<MetierPage />} />
    {EDITORIAL_SLUGS.map((slug) => (
      <Route key={slug} path={`/blog/${slug}`} element={<BlogEditorialArticle slug={slug} />} />
    ))}
    <Route path="/blog/ia-remplacer-futur-metier" element={<BlogExploreMetiers />} />
    <Route path="/blog/pourquoi-ecole-ne-t-aide-pas" element={<BlogQuestionnaire />} />
    <Route path="/blog/accompagner-parents" element={<BlogParents />} />
    <Route path="/blog/metier-bien-fait-pour-soi-mode-emploi" element={<BlogMetierFaitPourSoi />} />
    <Route path="/blog/choisir-ses-etudes-sans-pression" element={<BlogChoisirSesEtudes />} />
    <Route path="/blog/etude-salaire-bon-salaire-ados" element={<BlogEtudeSalaire />} />
    <Route path="/formations" element={<Suspense fallback={<div className="fp-page" style={{ minHeight: '100vh' }} role="status" aria-label="Chargement des formations" />}><FormationsDirectory /></Suspense>} />
    <Route path="/formations/:slug" element={<Suspense fallback={<div className="fp-page" style={{ minHeight: '100vh' }} role="status" aria-label="Chargement de la formation" />}><FormationPublicPage /></Suspense>} />
    <Route path="/parents" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><ParentsFormation /></Suspense>} />
    <Route path="/equipe" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><Equipe /></Suspense>} />
    <Route path="/espace-ecoles">
      <Route index element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><SchoolPortalHome /></Suspense>} />
      <Route path="inscription" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><SchoolPortalRegister /></Suspense>} />
      <Route path="connexion" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><SchoolPortalLogin /></Suspense>} />
      <Route path="activation" element={<Suspense fallback={<div>Chargement…</div>}><SchoolPortalSecurity mode="activation" /></Suspense>} />
      <Route path="mot-de-passe-oublie" element={<Suspense fallback={<div>Chargement…</div>}><SchoolPortalSecurity mode="forgot" /></Suspense>} />
      <Route path="admin" element={<Navigate to="/admin/ecoles" replace />} />
      <Route element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><SchoolPortalLayout /></Suspense>}>
        <Route path="leads" element={<SchoolPortalLeads />} />
        <Route path="statistiques" element={<SchoolPortalStats />} />
        <Route path="formations" element={<SchoolPortalFormationsManager />} />
        <Route path="connecteur" element={<SchoolPortalCrm />} />
        <Route path="equipe" element={<SchoolPortalTeam />} />
        <Route path="securite" element={<Suspense fallback={<div role="status">Chargement…</div>}><SchoolPortalSecurity /></Suspense>} />
      </Route>
    </Route>
        <Route path="/admin/connexion" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminLogin /></Suspense>} />
        <Route path="/admin" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminLayout /></Suspense>}>
          <Route index element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminDashboard /></Suspense>} />
          <Route path="utilisateurs" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminUsers /></Suspense>} />
          <Route path="ecoles" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminSchools /></Suspense>} />
          <Route path="ecoles/:companyId/dashboard" element={<Suspense fallback={<div>Chargement…</div>}><AdminSchoolDashboard /></Suspense>}>
            <Route index element={<Navigate to="leads" replace />} />
            <Route path="leads" element={<SchoolPortalLeads />} />
            <Route path="statistiques" element={<SchoolPortalStats />} />
            <Route path="formations" element={<SchoolPortalFormationsManager />} />
            <Route path="equipe" element={<SchoolPortalTeam />} />
          </Route>
          <Route path="inscriptions-ecoles" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminSchoolRegistrations /></Suspense>} />
          <Route path="kit-parents" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminParentKitLeads /></Suspense>} />
          <Route path="formations" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminFormations /></Suspense>} />
          <Route path="automatisations-email" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminEmailAutomations /></Suspense>} />
          <Route path="partenaires" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminPartners /></Suspense>} />
          <Route path="resultats" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminResults /></Suspense>} />
          <Route path="rendez-vous" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminOrientationCallbacks /></Suspense>} />
          <Route path="demandes-informations" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminFormationRequests /></Suspense>} />
          <Route path="journal" element={<Suspense fallback={<div role="status">Chargement…</div>}><AdminAudit /></Suspense>} />
        </Route>
        <Route path="/app" element={<RequireAuth><Layout /></RequireAuth>}>
          <Route index element={<Suspense fallback={<div className="p-6 text-center">Chargement de Zélia…</div>}><ConversationalHome /></Suspense>} />
          <Route path="discuter" element={<Suspense fallback={<div className="p-6 text-center">Chargement de la discussion…</div>}><DiscuterZelia /></Suspense>} />
          <Route path="profile" element={<Profile />} />
          <Route path="results" element={<Results />} />
          <Route path="formations" element={<FormationsEcoles />} />
          <Route path="emplois" element={<Emplois />} />
          <Route path="activites" element={<Navigate to="/app" replace />} />
          <Route path="lettre" element={<Lettre />} />
          <Route path="niveau/:level" element={<LegacyLevelRedirect />} />
          <Route path="outils" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><BoiteAOutils /></Suspense>} />
          <Route path="outils/videos-orientation" element={<Suspense fallback={<div className="p-6 text-center">Chargement des vidéos…</div>}><OrientationVideos /></Suspense>} />
          {toolRouteItems.map((tool) => {
            const Component = toolComponents[tool.componentLevel]
            if (!Component) return null
            return (
              <Route
                key={`tool-${tool.id}`}
                path={tool.routePath}
                element={<Suspense fallback={<div className="p-6 text-center">Chargement de l'outil…</div>}><Component /></Suspense>}
              />
            )
          })}
          {legacyToolRedirectRoutes.map(([level, path]) => (
            <Route key={`legacy-tool-${level}`} path={`outils/${level}`} element={<Navigate to={path} replace />} />
          ))}
          <Route path="outils/:tool" element={<Navigate to="/app/outils" replace />} />
          <Route path="ecoles-partenaires" element={<FormationsEcoles />} />
          <Route path="ecoles-partenaires/:id" element={<Suspense fallback={<div className="p-6 text-center">Chargement…</div>}><FormationDetail /></Suspense>} />
        </Route>
        <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
        </ZeliaTheme>
      </BrowserRouter>
    </HelmetProvider>
  )
}

const rootElement = document.getElementById('root')
if (rootElement.dataset.prerendered === 'true') {
  hydrateRoot(rootElement, <App />)
} else {
  createRoot(rootElement).render(<App />)
}

function RequireAuth({ children }) {
  const token = localStorage.getItem('token') || localStorage.getItem('supabase_auth_token')
  if (!token) return <Navigate to="/login" />
  return children
}
