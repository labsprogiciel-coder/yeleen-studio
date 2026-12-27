import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ClerkProvider, SignIn, SignUp, UserButton, useAuth, useClerk, useSignUp, useUser } from '@clerk/clerk-react'
import { setTokenGetter } from './api.js'
import { setSentryUser } from './sentry.js'
import { sendTouch } from './share.js'
import { setAnalyticsUser } from './posthog.js'
import { reportRegistration, signupMetadata, trackLead, withdrawConsent, withdrawOnSignIn } from './metaPixel.js'
import { syncSignupConsent } from './signupConsent.js'
import { onAdsConsent } from './consent.js'
import { displayName } from './accountMenu.js'
import { rememberBoot } from './boot.js'
import { forgetEnglish } from './english.js'
import RouteFallback from '../components/RouteFallback.jsx'

/**
 * Connexion avec Clerk. Sans `VITE_CLERK_PUBLISHABLE_KEY` (développement local), il n'y a pas de garde : l'API locale
 * (ENV=dev sans CLERK_ISSUER) sert alors un compte de démonstration unique. Avec la clé, les écrans de création exigent une
 * session, et chaque appel à l'API porte le jeton de session (l'API vérifie la signature : la garde réelle est côté serveur).
 */
const KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
export const authEnabled = Boolean(KEY)

const Ctx = createContext({ enabled: false, ready: true, signedIn: true })
/** { enabled, ready, signedIn } : sans Clerk, tout le monde est « connecté » (compte de démonstration). */
export const useAuthState = () => useContext(Ctx)

// Charte Qreativ : cartes Paper sur fond Fog, texte Plum, bouton Tangerine (texte Plum), liens Cobalt.
const appearance = {
  variables: {
    colorPrimary: '#FF5A1F', colorTextOnPrimaryBackground: '#3A1456', colorBackground: '#FFFFFF', colorText: '#3A1456', colorTextSecondary: '#4A5068',
    colorInputBackground: '#FFFFFF', colorInputText: '#3A1456', colorNeutral: '#3A1456', colorDanger: '#C4321A', borderRadius: '14px',
    fontFamily: "'Hanken Grotesk', Helvetica, sans-serif",
  },
  elements: {
    card: { boxShadow: '0 10px 28px rgba(58, 20, 86, 0.10)', border: '1px solid #E3E7EF' },
    headerTitle: { fontFamily: "'Bricolage Grotesque', 'Hanken Grotesk', sans-serif", fontWeight: 800 },
    footerActionLink: { color: '#2B3BFF' },
    formButtonPrimary: { fontWeight: 700 },
  },
}

/**
 * Bibliothèque, marque et fichiers importés vivent dans le navigateur : sur un ordinateur partagé, le suivant ne doit pas les voir.
 * À la déconnexion, ou quand le compte change, on efface ces données locales puis on recharge.
 */
function wipeLocal() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('studio.') && !k.startsWith('studio.cinema.promo')).forEach((k) => localStorage.removeItem(k)) } catch { /* ignoré */ }
  try { indexedDB.deleteDatabase('studio-assets') } catch { /* ignoré */ }
  forgetEnglish()
}

/** Donne à l'API le moyen d'obtenir un jeton frais, et publie l'état de la connexion. */
function Bridge({ children }) {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth()
  const last = useRef(undefined) // dernier compte vu : undefined tant que Clerk n'a pas répondu
  useEffect(() => {
    if (!isLoaded) return
    if (last.current && last.current !== userId) { wipeLocal(); location.replace('/'); return }
    last.current = userId ?? null
    setSentryUser(userId)
    setAnalyticsUser(userId)
  }, [isLoaded, userId])
  useEffect(() => {
    setTokenGetter(isSignedIn ? () => getToken() : null)
    if (isSignedIn) sendTouch() // première source du compte, une fois (voir lib/share.js)
    return () => setTokenGetter(null)
  }, [isSignedIn, getToken])
  // Mesure publicitaire (Meta) : un choix fait après la saisie de l'e-mail (lien pas encore ouvert), ici ou dans un autre onglet,
  // corrige l'accord rangé dans la tentative d'inscription de Clerk, que relit le webhook `user.created` (voir lib/signupConsent.js).
  const clerk = useClerk()
  useEffect(() => syncSignupConsent(clerk), [clerk])
  // Mesure publicitaire (Meta), avec l'accord seulement : inscription signalée une fois par compte, aussi quand l'accord arrive après
  // la connexion ; « Refuser » efface aussi, côté API, ce qui était gardé pour les recharges en cours (voir lib/metaPixel.js). Un choix
  // fait dans un autre onglet (`remote`) y a déjà été transmis. Connecté dans un navigateur qui a refusé : le refus est redit à l'API,
  // qui annule l'inscription que le webhook de Clerk a mise en attente (le refus n'avait peut-être pas atteint Clerk).
  useEffect(() => {
    if (!isSignedIn || !userId) return undefined
    reportRegistration(userId)
    const stop = withdrawOnSignIn(userId)
    const off = onAdsConsent((e) => {
      if (e.type !== 'change' || e.remote) return
      if (e.choice === 'granted') reportRegistration(userId)
      else withdrawConsent()
    })
    return () => { stop(); off() }
  }, [isSignedIn, userId])
  const value = useMemo(() => ({ enabled: true, ready: isLoaded, signedIn: Boolean(isSignedIn) }), [isLoaded, isSignedIn])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/**
 * Les textes français de Clerk pèsent 55 ko (minifiés) : on les charge à part, juste après le premier rendu, au lieu de les mettre dans le paquet
 * d'entrée que tout visiteur télécharge. Clerk applique une langue qui change après coup (`localization` est réactif) : le temps du chargement,
 * ses fenêtres sont en anglais, et personne ne les voit si vite (elles attendent que Clerk lui-même arrive de son CDN). Le chemin `/fr-FR`
 * n'embarque que le français : importer le paquet entier ajouterait les 300 langues.
 */
function useFrench() {
  const [loc, setLoc] = useState(null)
  useEffect(() => {
    if (!authEnabled) return undefined
    let alive = true
    import('@clerk/localizations/fr-FR').then((m) => { if (alive) setLoc(m.frFR) }).catch(() => { /* l'anglais de Clerk reste */ })
    return () => { alive = false }
  }, [])
  return loc
}

export function AuthProvider({ children }) {
  const navigate = useNavigate()
  const localization = useFrench()
  if (!authEnabled) return children
  return (
    <ClerkProvider
      publishableKey={KEY}
      localization={localization ?? undefined}
      appearance={appearance}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      afterSignOutUrl="/sign-in"
      signInFallbackRedirectUrl="/cinema"
      signUpFallbackRedirectUrl="/cinema"
    >
      <Bridge>{children}</Bridge>
    </ClerkProvider>
  )
}

/** Réserve un écran aux utilisateurs connectés ; sinon, page de connexion puis retour ici. */
export function Protected({ children }) {
  const { enabled, ready, signedIn } = useAuthState()
  const { pathname, search } = useLocation()
  const inside = !enabled || signedIn
  useEffect(() => { if (inside || ready) rememberBoot(inside) }, [inside, ready])
  if (inside) return children
  if (!ready) return <RouteFallback />
  return <Navigate to={`/sign-in?redirect_url=${encodeURIComponent(pathname + search)}`} replace />
}

/**
 * Pages de connexion et d'inscription : la porte d'entrée tant que la page d'accueil est éteinte (drapeau `home`). Fond Fog
 * et le formulaire Clerk seul, centré (le logo est déjà dans la carte Clerk). Après connexion : le studio (ou la page demandée).
 */
function AuthGate({ children }) {
  return (
    <main className="auth-gate">
      {children}
      <SignupSignals />
    </main>
  )
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/**
 * Mesure publicitaire (Meta) : `unsafeMetadata` des formulaires de Clerk (voir signupMetadata, lib/metaPixel.js), gardé avec le compte
 * créé et relu par le webhook `user.created` de l'API. Relu quand l'accord change, et toutes les 3 s tant que le formulaire est
 * ouvert : le cookie `_fbp` n'existe qu'une fois le script du pixel arrivé, souvent après l'ouverture de la page.
 */
function useSignupMetadata() {
  const [meta, setMeta] = useState(signupMetadata)
  useEffect(() => {
    const refresh = () => setMeta((prev) => { const next = signupMetadata(); return sameJson(prev, next) ? prev : next })
    const off = onAdsConsent((e) => { if (e.type === 'change') refresh() })
    const timer = setInterval(refresh, 3000)
    return () => { off(); clearInterval(timer) }
  }, [])
  return meta
}

const EMAIL_STRATEGIES = ['email_link', 'email_code']
/**
 * Mesure publicitaire (Meta), avec l'accord : `Lead` quand Clerk a envoyé à un nouveau compte le lien (ou le code) de vérification de
 * son e-mail. Il montre combien s'arrêtent avant d'ouvrir le lien (valable 10 minutes). Rattrapé si l'accord arrive après la saisie.
 */
function SignupSignals() {
  const { signUp } = useSignUp()
  const id = signUp?.id ?? null
  const check = signUp?.verifications?.emailAddress
  const sent = Boolean(id && signUp?.emailAddress && check && ['unverified', 'verified'].includes(check.status) && EMAIL_STRATEGIES.includes(check.strategy))
  useEffect(() => {
    if (!sent) return undefined
    trackLead(id)
    return onAdsConsent((e) => { if (e.type === 'change' && e.choice === 'granted') trackLead(id) })
  }, [sent, id])
  return null
}

function SignInForm() {
  const unsafeMetadata = useSignupMetadata() // un e-mail inconnu peut devenir une inscription depuis la connexion
  return <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" unsafeMetadata={unsafeMetadata} />
}
function SignUpForm() {
  const unsafeMetadata = useSignupMetadata()
  return <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" unsafeMetadata={unsafeMetadata} />
}
export const SignInPage = () => (authEnabled ? <AuthGate><SignInForm /></AuthGate> : <Navigate to="/cinema" replace />)
export const SignUpPage = () => (authEnabled ? <AuthGate><SignUpForm /></AuthGate> : <Navigate to="/cinema" replace />)

/** Menu du compte de Clerk (déconnexion…), ou l'avatar de démonstration sans Clerk : en-têtes des pages hors studio Cinéma. */
export function AccountMenu({ fallback = null }) {
  const { enabled, signedIn } = useAuthState()
  if (!(enabled && signedIn)) return fallback
  return <UserButton afterSignOutUrl="/sign-in" appearance={{ elements: { avatarBox: { width: 28, height: 28 } } }} />
}

/**
 * Le compte connecté, pour le menu du compte du studio Cinéma (components/cinema/AccountPopover.jsx) :
 * { demo, name, email, imageUrl, manage, signOut }. Sans Clerk : le compte de démonstration, sans gestion ni déconnexion.
 * `authEnabled` ne change pas pendant la vie de la page : le choix du hook est fixe, l'ordre des hooks aussi.
 */
function useClerkAccount() {
  const { user } = useUser()
  const clerk = useClerk()
  const email = user?.primaryEmailAddress?.emailAddress ?? ''
  return {
    demo: false,
    name: displayName({ fullName: user?.fullName, firstName: user?.firstName, lastName: user?.lastName, username: user?.username, email }),
    email,
    imageUrl: user?.hasImage ? user.imageUrl : null,
    manage: () => clerk.openUserProfile(),
    signOut: () => clerk.signOut({ redirectUrl: '/sign-in' }),
  }
}
const DEMO = { demo: true, name: 'Compte de démonstration', email: '', imageUrl: null, manage: null, signOut: null }
const useDemoAccount = () => DEMO
export const useAccount = authEnabled ? useClerkAccount : useDemoAccount
