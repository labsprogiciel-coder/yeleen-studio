import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Routes, Route } from 'react-router-dom'
import { JobsProvider } from './lib/jobs.jsx'
import { AssetsProvider } from './lib/assets.jsx'
import { CatalogProvider } from './lib/catalog.jsx'
import { HandoffProvider } from './lib/handoff.jsx'
import { LibraryDialogProvider } from './lib/libraryDialog.jsx'
import { RechargeDialogProvider, RechargeRoute } from './lib/rechargeDialog.jsx'
import { ShareDialogProvider } from './lib/shareDialog.jsx'
import { SpotsProvider } from './lib/spots.jsx'
import { BrandProvider } from './lib/brand.jsx'
import { ToastProvider } from './lib/toasts.jsx'
import { ThemeProvider } from './lib/theme.jsx'
import { Protected, SignInPage, SignUpPage } from './lib/auth.jsx'
import { features } from './lib/features.js'
import { AdminOnly } from './lib/useIsAdmin.jsx'
import { PanelCrash } from './components/Crash.jsx'
import AdsConsent from './components/AdsConsent.jsx' // mesure publicitaire (Meta) : bandeau d'accord et pages vues, sans effet sans pixel
import RouteFallback from './components/RouteFallback.jsx'
// Écrans éteints par drapeau (lib/features.js) : on revient au studio Cinéma. Les écrans d'outils sont chargés à la demande : l'accueil n'embarque pas leur code.
const Video = lazy(() => import('./pages/Video.jsx'))
const ImageGen = lazy(() => import('./pages/ImageGen.jsx'))
const Audio = lazy(() => import('./pages/Audio.jsx'))
const Spot = lazy(() => import('./pages/Spot.jsx'))
const Brand = lazy(() => import('./pages/Brand.jsx'))
const Cinema = lazy(() => import('./pages/Cinema.jsx'))
// Administration : réservée aux comptes que l'API reconnaît (GET /admin/me) ; son code n'est chargé que pour eux.
const Admin = lazy(() => import('./pages/Admin.jsx'))
// Page d'accueil derrière le drapeau `home` : éteinte, « / » mène au studio Cinéma, protégé, donc à la connexion Clerk pour un visiteur.
const Home = lazy(() => import('./pages/Home.jsx'))
// Conditions générales et confidentialité : publiques, chargées à part (elles embarquent marked).
const Legal = lazy(() => import('./pages/Legal.jsx'))
const start = features.home ? <PanelCrash header="home"><Home /></PanelCrash> : <Navigate to="/cinema" replace />

// Les liens `href="#"` sont des emplacements : ils ne doivent pas ramener la page en haut.
function useDeadLinkGuard() {
  useEffect(() => {
    const onClick = (e) => { if (e.target.closest?.('a[href="#"]')) e.preventDefault() }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}

export default function App() {
  useDeadLinkGuard()
  return (
    <ThemeProvider>
    <ToastProvider>
    <JobsProvider>
    <AssetsProvider>
    <CatalogProvider>
    <BrandProvider>
    <SpotsProvider>
    <HandoffProvider>
    <RechargeDialogProvider>
    <ShareDialogProvider>
    <LibraryDialogProvider>
    <Suspense fallback={<RouteFallback />}>
    <Routes>
      <Route path="/" element={start} />
      <Route path="/video" element={features.video ? <Protected><PanelCrash><Video /></PanelCrash></Protected> : <Navigate to="/cinema" replace />} />
      <Route path="/image" element={features.image ? <Protected><PanelCrash><ImageGen /></PanelCrash></Protected> : <Navigate to="/cinema" replace />} />
      <Route path="/audio" element={features.audio ? <Protected><PanelCrash><Audio /></PanelCrash></Protected> : <Navigate to="/cinema" replace />} />
      <Route path="/spot" element={features.spot ? <Protected><PanelCrash><Spot /></PanelCrash></Protected> : <Navigate to="/cinema" replace />} />
      <Route path="/brand" element={features.brand ? <Protected><PanelCrash><Brand /></PanelCrash></Protected> : <Navigate to="/cinema" replace />} />
      <Route path="/cinema" element={<Protected><PanelCrash><Cinema /></PanelCrash></Protected>} />
      <Route path="/admin" element={<Protected><AdminOnly><PanelCrash><Admin /></PanelCrash></AdminOnly></Protected>} />
      <Route path="/recharge/*" element={<Protected><PanelCrash><RechargeRoute /></PanelCrash></Protected>} />
      <Route path="/terms" element={<PanelCrash header="home"><Legal page="terms" /></PanelCrash>} />
      <Route path="/privacy" element={<PanelCrash header="home"><Legal page="privacy" /></PanelCrash>} />
      <Route path="/sign-in/*" element={<SignInPage />} />
      <Route path="/sign-up/*" element={<SignUpPage />} />
      <Route path="*" element={start} />
    </Routes>
    </Suspense>
    <AdsConsent />
    </LibraryDialogProvider>
    </ShareDialogProvider>
    </RechargeDialogProvider>
    </HandoffProvider>
    </SpotsProvider>
    </BrandProvider>
    </CatalogProvider>
    </AssetsProvider>
    </JobsProvider>
    </ToastProvider>
    </ThemeProvider>
  )
}
