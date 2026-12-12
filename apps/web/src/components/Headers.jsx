import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import Icon from '../lib/icons.jsx'
import BalanceChip from './BalanceChip.jsx'
import Cauri from './Cauri.jsx'
import ThemeToggle from './ThemeToggle.jsx'
import { AccountMenu, authEnabled, useAuthState } from '../lib/auth.jsx'
import { features } from '../lib/features.js'
import { useLibrary } from '../lib/libraryDialog.jsx'
import useIsAdmin from '../lib/useIsAdmin.jsx'
import { RechargeButton } from '../lib/rechargeDialog.jsx'
import useEdgeFade from '../lib/useEdgeFade.js'
import { PROMPT_MAX } from '../lib/promptLink.js'
import { heroMode, sendIdea } from '../lib/landingPrompt.js'
import { SERIES, episodesLabel, playable } from './originals/series.js'
import lockup from '../assets/brand/qreativ-lockup-horizontal-reversed.svg'
import mark from '../assets/brand/qreativ-mark-reversed.svg'
import '../styles/chrome.css'

const ROUTES = { Explorer: '/', Image: '/image', Vidéo: '/video', Audio: '/audio', 'Spot pub': '/spot', Marque: '/brand', Cinéma: '/cinema', Admin: '/admin' } // Bibliothèque : une fenêtre, pas une page

// Seules les pages qui existent figurent dans la navigation.
const FLAG_OF = { Explorer: 'home', Image: 'image', Vidéo: 'video', Audio: 'audio', 'Spot pub': 'spot', Marque: 'brand' } // écrans éteints par drapeau : absents de la navigation
export const NAV = ['Explorer', 'Image', 'Vidéo', 'Cinéma', 'Audio', 'Spot pub', 'Marque', 'Bibliothèque'].filter((l) => !FLAG_OF[l] || features[FLAG_OF[l]])

export function Logo() {
  return (
    <NavLink to="/" className="lg" aria-label="Qreativ, accueil">
      {/* Logo horizontal inversé (la barre est Plum dans les deux thèmes) ; sur écran étroit, la marque seule. */}
      <picture>
        <source media="(max-width: 560px)" srcSet={mark} />
        <img src={lockup} alt="" height="24" />
      </picture>
    </NavLink>
  )
}

function NavLinks() {
  const { pathname } = useLocation()
  const { openLibrary } = useLibrary()
  const { admin } = useIsAdmin() // lien « Admin » seulement pour un compte confirmé par l'API ; la page reste gardée de son côté
  const links = admin ? [...NAV, 'Admin'] : NAV
  // Quand la barre déborde (à toutes les largeurs), seuls les bords derrière lesquels il reste des liens sont estompés (data-fade).
  const [nav, updateFade] = useEdgeFade([links.length])
  // La barre défile : on amène le lien de la page courante dans la zone visible, entier.
  // Positions mesurées par rapport à la barre elle-même (offsetLeft partirait de l'en-tête entier et décalerait le lien).
  useEffect(() => {
    const bar = nav.current
    const el = bar?.querySelector('.nl.on')
    if (bar && el) {
      const r = el.getBoundingClientRect()
      const box = bar.getBoundingClientRect()
      bar.scrollTo({ left: bar.scrollLeft + (r.left - box.left) - (bar.clientWidth - r.width) / 2 })
    }
    updateFade()
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <nav className="nls" ref={nav} onScroll={updateFade} aria-label="Navigation principale">
      {links.map((label) => (label === 'Bibliothèque'
        ? <button key={label} type="button" className="nl" aria-haspopup="dialog" onClick={() => openLibrary()}>{label}</button>
        : (
          <NavLink key={label} to={ROUTES[label]} end={label === 'Explorer'} className={({ isActive }) => `nl${isActive ? ' on' : ''}`}>
            {label}
          </NavLink>
        )))}
    </nav>
  )
}

/**
 * En-tête compact des écrans d'outils (Cinéma, vidéo, image, audio, spot) : la même barre Plum partout.
 * `minimal` (écran d'administration) : réduite au logo, à la navigation et au compte.
 */
export function ShellHeader({ minimal = false }) {
  return (
    <header className="nv">
      <Logo />
      <NavLinks />
      <div className="rt">
        {!minimal && (
          <>
            <BalanceChip />
            <Icon name="search" />
            <ThemeToggle className="pb nv-theme" size={16} />
            <RechargeButton className="pb">Recharger</RechargeButton>
            <a href="#" className="pb">Entreprise</a>
            <a href="#" className="pb">Ressources</a>
          </>
        )}
        <AccountMenu fallback={<span className="av" />} />
      </div>
    </header>
  )
}

/** Connexion et création de compte (Clerk), ou le menu du compte une fois connecté. Sans Clerk (développement), les emplacements d'origine. */
function HomeAccount() {
  const { signedIn } = useAuthState()
  if (!authEnabled) return (<><a href="#" className="pb si">Connexion</a><a href="#" className="lim">Créer un compte</a></>)
  if (signedIn) return <AccountMenu />
  return (<><NavLink to="/sign-in" className="pb si">Connexion</NavLink><NavLink to="/sign-up" className="lim">Créer un compte</NavLink></>)
}

/**
 * Accueil : connexion et « Commencer », ou le studio et le menu du compte une fois connecté. Sans Clerk, la connexion reste un emplacement.
 * Les éléments `ld-swap` laissent la place au champ du menu flottant.
 */
function LandingAccount() {
  const { signedIn } = useAuthState()
  if (authEnabled && signedIn) return (<><Link to="/cinema" className="ld-cta ld-swap">Ouvrir le studio</Link><AccountMenu /></>)
  return (
    <>
      {authEnabled ? <Link to="/sign-in" className="ld-login ld-swap">Se connecter</Link> : <a href="#" className="ld-login ld-swap">Se connecter</a>}
      <Link to={signedIn ? '/cinema' : '/sign-up'} className="ld-cta ld-swap">Commencer</Link>
    </>
  )
}

// :focus-visible inconnu (Safari < 15.4) : matches() lève une erreur. Repli : tout focus compte, car Safari
// ne donne pas le focus à un lien cliqué à la souris (seul le clavier l'y met).
const focusVisible = (el) => { try { return el.matches(':focus-visible') } catch { return true } }
const SECTIONS = [['#modeles', 'Modèles'], ['#comment', 'Comment ça marche'], ['#tarifs', 'Tarifs'], ['#faq', 'Questions']]
// Épisodes que l'on peut regarder, comme la section ; « Bientôt » sinon.
const episodes = (s) => (s.status === 'live' && playable(s).length ? episodesLabel(s) : 'Bientôt')

/**
 * Sections de la page, dans une pastille Plum : une capsule claire glisse sous le lien survolé ou focalisé (position mesurée).
 * « Originals » ouvre la liste des séries au survol et au focus ; Échap ou la sortie la referme.
 * Au toucher (pas de survol), un premier appui sur « Originals » ouvre la liste sans quitter la place, un second mène à la section ;
 * un appui hors de la liste la referme.
 */
function LandingNav() {
  const nav = useRef(null)
  const origin = useRef(null)
  const inside = useRef(false) // pointeur sur la pastille (ou sa liste)
  const shut = useRef(false) // fermée par Échap : le focus rendu au lien ne la rouvre pas
  const wrap = useRef(null)
  const tap = useRef(null) // appui en cours sur « Originals » : type de pointeur, et liste déjà ouverte ou non
  const [ind, setInd] = useState({ x: 0, w: 0, on: false, snap: true })
  const [open, setOpen] = useState(false)

  const place = (el) => {
    const box = nav.current?.getBoundingClientRect()
    if (!box || !el) return
    const r = el.getBoundingClientRect()
    // Première apparition : posée d'un coup, sans glisser depuis l'ancienne place.
    setInd((p) => ({ x: r.left - box.left - nav.current.clientLeft, w: r.width, on: true, snap: !p.on }))
  }
  // Pointeur sorti : la capsule revient au lien focalisé au clavier, sinon disparaît.
  const settle = () => {
    const a = document.activeElement
    const top = nav.current?.contains(a) && focusVisible(a) ? (a.closest('.ld-nlw')?.querySelector('.ld-nl') ?? a) : null
    if (top) place(top)
    else setInd((p) => ({ ...p, on: false }))
  }
  const onBlur = (e) => { if (!nav.current?.contains(e.relatedTarget) && !inside.current) setInd((p) => ({ ...p, on: false })) }
  const hot = { onPointerEnter: (e) => place(e.currentTarget), onFocus: (e) => place(e.currentTarget) }

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      shut.current = true
      setOpen(false)
      if (wrap.current?.contains(document.activeElement)) origin.current?.focus()
    }
    // Appui hors de la liste : fermée (Safari iOS ne donne pas le focus aux liens touchés, la sortie du focus ne suffit pas).
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown) }
  }, [open])

  // Toucher : le premier appui ouvre la liste (sans suivre le lien), le second mène à la section. Souris et clavier : le lien, liste refermée.
  const onOrigin = (e) => {
    const t = tap.current
    tap.current = null
    if (t?.touch && !t.open) {
      e.preventDefault()
      shut.current = false
      setOpen(true)
    } else setOpen(false)
  }

  const pick = (id) => {
    setOpen(false)
    if (id) window.dispatchEvent(new CustomEvent('qreativ:open-serie', { detail: { id } }))
  }

  return (
    <nav className="ld-nav" ref={nav} aria-label="Sections de la page" onBlur={onBlur}
      onPointerEnter={() => { inside.current = true }} onPointerLeave={() => { inside.current = false; settle() }}>
      <span className={`ld-ind${ind.on ? ' on' : ''}${ind.snap ? ' snap' : ''}`} style={{ left: ind.x, width: ind.w }} aria-hidden="true" />
      {/* Survol à la souris seulement (au toucher, l'appui décide). Pointeur sorti : la liste reste si le clavier y est. */}
      <div ref={wrap} className={`ld-nlw${open ? ' open' : ''}`}
        onPointerEnter={(e) => { if (e.pointerType !== 'touch') { shut.current = false; setOpen(true) } }}
        onPointerLeave={(e) => {
          const a = document.activeElement
          if (e.pointerType !== 'touch' && !(e.currentTarget.contains(a) && focusVisible(a))) setOpen(false)
        }}
        onFocus={() => { if (!shut.current) setOpen(true) }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { shut.current = false; setOpen(false) } }}>
        <a ref={origin} className="ld-nl" href="#originals" aria-expanded={open} aria-controls="ld-series"
          onPointerDown={(e) => { tap.current = { touch: e.pointerType === 'touch', open } }} onPointerCancel={() => { tap.current = null }} onClick={onOrigin} {...hot}>Originals</a>
        <div id="ld-series" className="ld-panel">
          <ul aria-label="Séries Originals">
            {SERIES.map((s) => (
              <li key={s.id}>
                <a className="ld-serie" href="#originals" data-serie={s.id} onClick={() => pick(s.id)}>
                  <img src={s.thumb} alt="" width="76" height="52" loading="lazy" />
                  <span><b>{s.title}</b><small>{episodes(s)}</small></span>
                </a>
              </li>
            ))}
          </ul>
          <a className="ld-all" href="#originals" onClick={() => pick()}>Voir les Originals <span aria-hidden="true">→</span></a>
        </div>
      </div>
      {SECTIONS.map(([href, label]) => <a key={href} className="ld-nl" href={href} {...hot}>{label}</a>)}
    </nav>
  )
}

const Sparkle = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z" /><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z" />
  </svg>
)

/** Champ du menu flottant : l'idée part comme depuis la barre de création (mode de la barre, sinon vidéo). Vide : le curseur revient au champ. */
function MiniIdea({ onHold }) {
  const navigate = useNavigate()
  const { signedIn } = useAuthState()
  const [idea, setIdea] = useState('')
  const field = useRef(null)
  const submit = (e) => {
    e.preventDefault()
    if (!sendIdea(navigate, idea, heroMode(), signedIn)) field.current?.focus()
  }
  return (
    <form className="ld-mini" aria-label="Créer depuis le menu" onSubmit={submit}
      onFocus={() => onHold(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onHold(false) }}>
      <Sparkle />
      <input ref={field} type="text" value={idea} onChange={(e) => setIdea(e.target.value)} maxLength={PROMPT_MAX}
        placeholder="Décrivez votre idée…" aria-label="Décrivez votre idée" enterKeyHint="go" autoComplete="off" />
      <button type="submit" className="ld-go">Créer</button>
    </form>
  )
}

/**
 * Défilement de l'accueil : `float` passé 24 px (barre flottante), `past` une fois la barre de création sortie par le haut
 * (cachée sous l'en-tête compris). IntersectionObserver, et mesure à chaque défilement (regroupée par image).
 */
function useLandingScroll() {
  const [float, setFloat] = useState(false)
  const [past, setPast] = useState(false)
  useEffect(() => {
    const form = document.querySelector('form.hc-wrap')
    const io = form && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => setPast(!e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: '-76px 0px 0px 0px' })
      : null
    if (io) io.observe(form)
    let raf = 0
    const read = () => {
      raf = 0
      setFloat(window.scrollY > 24)
      // Toujours mesuré : un saut d'ancre entre deux positions hors de la barre ne réveille pas l'observateur.
      if (form) setPast(form.getBoundingClientRect().bottom < 76)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(read) }
    read()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); io?.disconnect() }
  }, [])
  return { float, past }
}

/**
 * En-tête de l'accueil, transparent sur la première image puis barre flottante au défilement ; une fois la barre de création
 * passée, un champ compact remplace « Se connecter » et « Commencer » (le menu du compte reste). Sous 900 px, sans la navigation.
 */
function LandingHeader() {
  const { float, past } = useLandingScroll()
  const [hold, setHold] = useState(false) // le champ garde sa place tant qu'il a le focus
  const mini = (float && past) || hold
  return (
    <header className={`ld-head${float ? ' float' : ''}${mini ? ' mini' : ''}`}>
      <div className="ld-bar">
        <Link to="/" className="ld-logo" aria-label="Qreativ, accueil">
          {/* La marque seule quand la place manque (petite tablette, champ du menu sur téléphone) */}
          <img className="ld-lock" src={lockup} alt="" width="126" height="26" />
          <img className="ld-mark" src={mark} alt="" width="28" height="28" />
        </Link>
        <LandingNav />
        <div className="ld-acct">
          <MiniIdea onHold={setHold} />
          <LandingAccount />
        </div>
      </div>
    </header>
  )
}

/** En-tête de la page d'accueil. La navigation (Explorer, Cinéma, Bibliothèque) mène à des écrans réservés : elle n'est montrée qu'une fois connecté. */
/**
 * En-tête public. `home` : posé par l'accueil, « Tarifs » reste sur place ; ailleurs (/terms, /privacy), il y ramène, à la bonne section.
 * `variant="landing"` : l'en-tête transparent de l'accueil (styles dans home.css).
 */
export function HomeHeader({ home = false, variant }) {
  const { signedIn } = useAuthState()
  if (variant === 'landing') return <LandingHeader />
  return (
    <header className="nv">
      <Logo />
      {signedIn && <NavLinks />}
      <div className="rt">
        {/* Sans page d'accueil (drapeau `home` éteint), « / » mène au studio : pas de lien « Tarifs ». */}
        {home ? <a href="#tarifs" className="pb"><Cauri size={16} />Tarifs</a> : features.home && <Link to="/#tarifs" className="pb"><Cauri size={16} />Tarifs</Link>}
        <HomeAccount />
      </div>
    </header>
  )
}

/** Lien d'évitement : premier élément focalisable, mène au contenu principal (`id="main"`, ou `to` quand un autre panneau est seul à l'écran). */
export function SkipLink({ to = 'main' }) {
  return <a className="skip" href={`#${to}`}>Aller au contenu</a>
}
