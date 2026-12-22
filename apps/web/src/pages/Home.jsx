import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { PACKS } from '@studio/catalog/packs'
import useDocumentTitle from '../lib/useDocumentTitle.js'
import useHashScroll from '../lib/useHashScroll.js'
import { HomeHeader, SkipLink } from '../components/Headers.jsx'
import SiteFooter from '../components/SiteFooter.jsx'
import OriginalsSection from '../components/originals/OriginalsSection.jsx'
import Cauri, { Amount } from '../components/Cauri.jsx'
import { useAuthState } from '../lib/auth.jsx'
import { RechargeButton } from '../lib/rechargeDialog.jsx'
import { jetonLabel } from '../lib/jobs.jsx'
import { PREVIEW } from '../lib/templatePreviews.js'
import { OPERATORS, operatorsText, topupOperators } from '../lib/topups.js'
import { CENTER, PACK_INFO, PERKS, SKELETON, TIKTOK_HERO, allTemplatesLabel, carouselCards, cauris, costRows, faq, fcfa, fromTiktok, masonry, mosaicColumns, nearestIndex, needLine, perCauri, ratioHeight, templateBatch, usage, welcomeText } from '../lib/landing.js'
import { categoryLabel, loadTemplates, templateCost } from '../lib/templates.js'
import { needsShort } from '../lib/templateRun.js'
import { PROMPT_MAX, cleanPrompt } from '../lib/promptLink.js'
import { sendIdea } from '../lib/landingPrompt.js'
import { firstTouch } from '../lib/share.js'
import '../styles/public.css'
import '../styles/home.css'
import '../styles/originals.css'

// Crédit offert à l'inscription : à régler sur WELCOME_JETONS côté API (0 par défaut). Tant qu'il est à 0, la page n'en parle pas.
const WELCOME = Number(import.meta.env?.VITE_WELCOME_CAURIS) || 0
const GIFT = welcomeText(WELCOME)
const OPS = topupOperators(import.meta.env.VITE_TOPUP_COUNTRIES)
const PAY = operatorsText(OPS)

const CARDS = carouselCards()
const COLUMNS = mosaicColumns()
const COSTS = costRows()
const FAQ = faq(PAY)
const STEPS = [
  { title: 'Décrivez', poster: 'wf-kling-multi-shot-creator', text: 'Écrivez votre idée en français, ou partez d’un modèle prêt à refaire avec votre photo ou votre produit.' },
  { title: 'Générez', poster: 'wf-weather', text: 'Le studio crée votre image ou votre vidéo au prix affiché avant de lancer, et l’avancement s’affiche pendant l’attente.' },
  { title: 'Partagez', poster: 'wf-photo-to-video', text: 'Téléchargez en haute qualité, ou partagez sur WhatsApp, TikTok et Facebook : vos amis verront l’œuvre !' },
]

// Icônes de la barre de création : mode, format d'affiche, format vertical (ces deux derniers décoratifs).
const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }
const ImageIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-9 9" /></svg>
const VideoIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3" /></svg>
const PosterIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h5" /><path d="m5 18 4-4 3 3 2-2 5 5" /></svg>
const PortraitIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="7" y="3" width="10" height="18" rx="2" /></svg>
const MODES = [{ id: 'image', label: 'Image', Icon: ImageIcon }, { id: 'video', label: 'Vidéo', Icon: VideoIcon }]

/** Un pack : prix en FCFA, puis le reçu (cauris, prix du cauri, ce qu'ils permettent de lancer), et l'achat. */
function Pack({ pack, signedIn }) {
  const info = PACK_INFO[pack.id] ?? { name: pack.id, sub: '' }
  const top = Boolean(info.tag)
  const cls = top ? 'cta' : 'cta cta-o'
  const label = <>Recharger<span className="sr-only"> : pack {info.name}</span></>
  return (
    <article className={`price${top ? ' top' : ''}`}>
      <div className="pr-head">
        {/* Le badge reste dans le titre (nom accessible « Studio Meilleur prix ») ; posé sur le bord de la carte en CSS */}
        <h3 className="pr-name">{info.name}{info.tag && <span className="pr-tag">{info.tag}</span>}</h3>
        <p className="pr-sub">{info.sub}</p>
      </div>
      <p className="disp pr-fcfa">{fcfa(pack.fcfa)} <span>FCFA</span></p>
      <div className="pr-rc">
        <p className="pr-amt"><Amount n={pack.jetons} size={22} word /><span className="pr-per">≈ {perCauri(pack)} FCFA le cauri</span></p>
        <p className="pr-use"><span>De quoi lancer</span>{usage(pack.jetons)}</p>
      </div>
      {/* Connecté : la fenêtre de recharge s'ouvre ici. Sinon, connexion d'abord, puis la fenêtre s'ouvre sur le studio. */}
      {signedIn
        ? <RechargeButton pack={pack.id} className={cls}>{label}</RechargeButton>
        : <Link to={`/recharge?pack=${pack.id}`} className={cls}>{label}</Link>}
    </article>
  )
}

/** Requêtes média lues au moment du geste (survol, focus) : la lecture suit le réglage du moment. */
const media = (q) => typeof window !== 'undefined' && Boolean(window.matchMedia?.(q).matches)
/** Lecture au survol ou au focus : seulement avec une souris (pas sur un écran tactile), et jamais en mouvement réduit. */
const canPlay = () => media('(hover:hover) and (pointer:fine)') && !media('(prefers-reduced-motion: reduce)')
/** Prix d'un modèle, ou null s'il ne peut pas être calculé (modèle ou outil retiré du catalogue) : la vidéo n'est alors pas montrée. */
const costOf = (t) => { try { const c = templateCost(t); return Number.isFinite(c) ? c : null } catch { return null } }

/** Vidéos à refaire publiées, avec leur prix : undefined pendant le chargement, [] si la liste ne vient pas (la page montre alors la mosaïque fixe). */
function useLandingTemplates() {
  const [list, setList] = useState(undefined)
  useEffect(() => {
    let alive = true
    const done = (l) => { if (alive) setList(l) }
    loadTemplates()
      .then((all) => done((all ?? []).flatMap((t) => { const cost = t?.video ? costOf(t) : null; return cost == null ? [] : [{ ...t, cost }] })))
      .catch(() => done([]))
    return () => { alive = false }
  }, [])
  return list
}

/** Deux colonnes jusqu'à 900 px (comme le reste de la page), quatre au-delà. */
function useMasonryCols() {
  const q = '(max-width:900px)'
  const [narrow, setNarrow] = useState(() => media(q))
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mq = window.matchMedia(q)
    const sync = () => setNarrow(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return narrow ? 2 : 4
}

/**
 * Tuile d'un modèle : la première image de sa vidéo, lue sans le son au survol ou au focus (souris seulement, jamais en mouvement
 * réduit), avec son prix seul à l'écran ; nom, catégorie et ce qu'il faut apporter ne sont lus que par les lecteurs d'écran.
 * La vidéo n'est demandée qu'à l'approche de l'écran (200 px avant) ; avant, un cadre neutre au format de la vidéo.
 */
function VideoTile({ t, to }) {
  const box = useRef(null)
  const vid = useRef(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return undefined }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  const play = () => { const v = vid.current; if (v && canPlay()) v.play().catch(() => {}) }
  const stop = () => { const v = vid.current; if (v && !v.paused) { v.pause(); try { v.currentTime = 0.1 } catch { /* pas encore de données */ } } }
  const cat = categoryLabel(t.category)
  const need = needLine(needsShort(t))
  return (
    <Link ref={box} to={to} className="vt" aria-label={[t.name, cat, need, cauris(t.cost)].filter(Boolean).join(', ')}
      onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop}>
      <span className="vt-v" style={{ aspectRatio: `1 / ${ratioHeight(t.ratio)}` }}>
        {near && <video ref={vid} src={`${t.video}#t=0.1`} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1} />}
        <span className="pill" aria-hidden="true"><Amount n={t.cost} /></span>
      </span>
    </Link>
  )
}

/**
 * Modèles : un premier lot de vraies vidéos à refaire (catégories mêlées), en mosaïque à leur format, et le lien vers toutes.
 * Pendant le chargement, des cadres d'attente ; si la liste ne vient pas ou est vide, la mosaïque fixe d'avant, sans message d'erreur.
 */
function TemplatesSection({ start }) {
  const list = useLandingTemplates()
  const n = useMasonryCols()
  const extra = n === 2 ? 0.09 : 0.08 // espace sous chaque tuile, en largeurs de colonne
  if (list === undefined) {
    return (
      <>
        <div className="mv" aria-hidden="true">
          {masonry(SKELETON, n, extra).map((col, i) => (
            <div key={i} className="mv-c">{col.map((t) => <span key={t.id} className="vt vt-sk"><span className="vt-v" style={{ aspectRatio: `1 / ${ratioHeight(t.ratio)}` }} /></span>)}</div>
          ))}
        </div>
        <Link className="cta2" to={start}>Voir tous les modèles</Link>
      </>
    )
  }
  if (!list.length) {
    return (
      <>
        <div className="mas">
          {COLUMNS.map((col) => (
            <div key={col[0].id} className="mas-c">
              {col.map((t) => (
                <Link key={t.id} to={start} className="tile">
                  <img src={PREVIEW[t.id].poster} alt="" width="640" height="640" loading="lazy" />
                  <span className="sr-only">{t.name}, </span>
                  <span className="pill"><Amount n={t.cost} /></span>
                </Link>
              ))}
            </div>
          ))}
        </div>
        <Link className="cta2" to={start}>Voir tous les modèles</Link>
      </>
    )
  }
  return (
    <>
      <div className="mv">
        {masonry(templateBatch(list), n, extra).map((col, i) => (
          <div key={i} className="mv-c">{col.map((t) => <VideoTile key={t.id} t={t} to={start} />)}</div>
        ))}
      </div>
      <Link className="cta2" to={start}>{allTemplatesLabel(list.length)}</Link>
    </>
  )
}

export default function Home() {
  useDocumentTitle(null)
  useHashScroll() // arrivée sur /#tarifs, /#faq ou /#modeles depuis une autre page
  const { signedIn } = useAuthState()
  const start = signedIn ? '/cinema' : '/sign-up'
  // Venu de TikTok (adresse ou première source) : première image pour TikTok, lue une fois à l'arrivée.
  const { search } = useLocation()
  const [tk] = useState(() => fromTiktok(search, firstTouch()))
  // Le carrousel tourne sans fin : ce bouton l'arrête (et la demande qui le suit), pour qui ne peut pas survoler.
  const [paused, setPaused] = useState(false)
  // Téléphone : la bande défile au doigt, sans animation ; la demande suit la carte retenue (classe cur), k2 au départ.
  const fanRef = useRef(null)
  const [active, setActive] = useState(CENTER)
  useEffect(() => {
    const fan = fanRef.current
    if (!fan || typeof matchMedia === 'undefined') return
    const mq = matchMedia('(max-width:900px)')
    let raf = 0
    const pick = () => {
      raf = 0
      const r = fan.getBoundingClientRect()
      const centers = [...fan.children].map((el) => { const b = el.getBoundingClientRect(); return b.left + b.width / 2 })
      const left = fan.scrollLeft
      const i = nearestIndex(centers, r.left + r.width / 2, left, fan.scrollWidth - fan.clientWidth - left)
      if (i >= 0) setActive(i)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(pick) }
    const stop = () => { fan.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); raf = 0 }
    const sync = () => {
      stop()
      if (mq.matches) { fan.addEventListener('scroll', onScroll, { passive: true }); pick() } else setActive(CENTER)
    }
    sync()
    mq.addEventListener('change', sync)
    return () => { mq.removeEventListener('change', sync); stop() }
  }, [])
  const step = (c, i) => (i === active ? `${c.step} cur` : c.step)
  // Barre de création : l'idée tapée et le mode choisi partent vers le studio (lib/promptLink.js). Tant que personne n'a choisi
  // ni écrit, le mode suit la carte du centre ; ensuite il reste celui de la personne.
  const navigate = useNavigate()
  const [idea, setIdea] = useState('')
  const [pick, setPick] = useState(null)
  const modeRef = useRef(null)
  const ideaRef = useRef(null)
  // Le mode montré en ce moment : la copie animée visible (CSS seul, rien dans l'état React sur grand écran), sinon la carte retenue.
  const shownMode = () => {
    const copies = [...(modeRef.current?.querySelectorAll('.swap') ?? [])]
    const i = copies.findIndex((el) => Number(getComputedStyle(el).opacity) > 0.5)
    return CARDS[i >= 0 ? i : active].video ? 'video' : 'image'
  }
  const onIdea = (v) => { setIdea(v); if (v && !pick) setPick(shownMode()) }
  const hasIdea = cleanPrompt(idea) !== ''
  // Sans idée, « Créer » reste le lien d'avant (nouvel onglet, copie du lien) ; avec une idée, il envoie le formulaire.
  const go = () => {
    const text = cleanPrompt(idea)
    if (!text) return navigate(start)
    const mode = pick ?? shownMode()
    sendIdea(navigate, text, mode, signedIn) // mesure sans le texte, puis le studio
  }
  const create = (e) => { e.preventDefault(); go() }
  // Le prix du modèle au centre, le même que dans le studio ; caché une fois le mode choisi (il ne dirait plus le bon prix).
  const costs = (
    <small className="hc-costs" aria-hidden="true">
      {CARDS.map((c, i) => <span key={c.id} className={`hc-cost sync ${step(c, i)}`}><Cauri size={14} />{jetonLabel(c.cost)}</span>)}
    </small>
  )
  // Entrée crée, Maj+Entrée va à la ligne ; Entrée dans un champ vide ne fait rien (le bouton, lui, mène au studio).
  // go() direct plutôt que form.requestSubmit(), absent avant Safari 16.
  const onKey = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return // 229 : saisie en cours (Safari)
    e.preventDefault()
    if (hasIdea) go()
  }
  // Sans field-sizing (Firefox, anciens Safari), le champ grandit en JS jusqu'à 120 px, comme la règle CSS.
  useEffect(() => {
    const el = ideaRef.current
    if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [idea])
  // Les étapes s'éclairent une seule fois, à leur arrivée à l'écran : un clignotement sans fin ne se met pas en pause.
  const stepsRef = useRef(null)
  const [lit, setLit] = useState(false)
  useEffect(() => {
    const el = stepsRef.current
    if (!el || typeof IntersectionObserver === 'undefined') { setLit(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setLit(true); io.disconnect() } }, { threshold: 0.4 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div className={`pg home landing${tk ? ' tk' : ''}`}>
      <SkipLink />
      <HomeHeader home variant="landing" />

      <main id="main" tabIndex={-1}>
        <section className={`hx${paused ? ' paused' : ''}`} aria-labelledby="hx-title">
          <div className="wrap hx-main">
            <div className="hx-stage">
              {/* Exemples décoratifs : six vrais modèles, un cran toutes les 4 s, en CSS seul (classes k0 à k5). */}
              {/* tabIndex -1 : une fois défilable (téléphone), Chromium le rendrait focalisable alors qu'il est masqué aux lecteurs d'écran. */}
              <div className="hx-fan" ref={fanRef} aria-hidden="true" tabIndex={-1}>
                {CARDS.map((c, i) => (
                  <figure key={c.id} className={`fc ${step(c, i)}${c.center ? ' c' : ''}`}>
                    <img src={PREVIEW[c.id].poster} alt="" width="640" height="640" {...(c.center ? { fetchpriority: 'high' } : { loading: 'lazy' })} />
                    <span>{c.tag}</span>
                  </figure>
                ))}
              </div>
              <button type="button" className="hx-pause" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
                <span className="sr-only">Mettre en pause l’animation</span>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                  {paused ? <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /> : <path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" />}
                </svg>
              </button>
            </div>

            <h1 id="hx-title" className="disp hx-h1">{tk ? TIKTOK_HERO.title : 'Tout ce que vous imaginez, en images et en vidéos.'}</h1>
            {/* TikTok : une phrase, et sur téléphone le seul bouton d'inscription de la première image (CSS : avant le carrousel). */}
            {tk && <p className="hx-sub">{TIKTOK_HERO.sub}</p>}
            {tk && <Link className="cta hx-cta" to={start}>{signedIn ? 'Ouvrir le studio' : TIKTOK_HERO.cta}</Link>}

            <form className={`hc-wrap${pick ? ' picked' : ''}`} onSubmit={create}>
              {/* Image ou Vidéo : tant que rien n'est choisi, les copies animées montrent le mode de la carte du centre (une par carte,
                  montrée pendant son tour) et les vrais boutons, posés dessus, restent transparents. */}
              <div ref={modeRef} className={`hc-mode${pick ? ' picked' : ''}`} role="radiogroup" aria-label="Type de création" aria-describedby="hc-mode-hint">
                <span id="hc-mode-hint" className="sr-only">Sans choix de votre part, le mode de l’exemple affiché.</span>
                {CARDS.map((c, i) => (
                  <span key={c.id} className={`hc-modes swap ${step(c, i)}`} aria-hidden="true">
                    <span className={c.video ? '' : 'on'}><ImageIcon />Image</span>
                    <span className={c.video ? 'on' : ''}><VideoIcon />Vidéo</span>
                  </span>
                ))}
                <span className="hc-modes hc-pick">
                  {MODES.map(({ id, label, Icon }) => (
                    <label key={id} className={pick === id ? 'on' : ''}>
                      <input type="radio" className="sr-only" name="hc-mode" value={id} checked={pick === id} onChange={() => setPick(id)} />
                      <span className="hc-ml"><Icon />{label}</span>
                    </label>
                  ))}
                </span>
              </div>
              <div className="hc">
                {/* Un clic n'importe où dans la case blanche place le curseur dans le champ. */}
                <div className={`hc-in${idea ? ' filled' : ''}`} onClick={(e) => { if (e.target !== ideaRef.current) ideaRef.current?.focus() }}>
                  <div className="hc-field">
                    <label htmlFor="hc-idea" className="sr-only">Décrivez votre idée</label>
                    <textarea ref={ideaRef} id="hc-idea" className="hc-ta" rows={1} maxLength={PROMPT_MAX} value={idea}
                      onChange={(e) => onIdea(e.target.value)} onKeyDown={onKey} enterKeyHint="go" aria-describedby="hc-keys" />
                    <span id="hc-keys" className="sr-only">Entrée pour créer, Maj+Entrée pour aller à la ligne.</span>
                    {/* Exemples qui suivent la carte du centre, en guise d'indication : cachés dès que l'on écrit (ou que le champ a le
                        focus), masqués aux lecteurs d'écran qui les entendraient en boucle, et transparents aux clics. */}
                    <div className="hx-prs" aria-hidden="true">
                      {CARDS.map((c, i) => <span key={c.id} className={`hx-pr sync ${step(c, i)}`}>{c.prompt}</span>)}
                    </div>
                  </div>
                  <div className="hc-chips" aria-hidden="true"><span><PosterIcon />Affiche</span><span><PortraitIcon />9:16</span></div>
                </div>
                <div className="hc-slot" aria-hidden="true">
                  <b>+</b>
                  <span className="hc-ws">{CARDS.map((c, i) => <span key={c.id} className={`hc-w sync ${step(c, i)}`}>{c.slot}</span>)}</span>
                </div>
                <div className="hc-slot" aria-hidden="true"><b>+</b><span>Avatar</span></div>
                {hasIdea ? <button type="submit" className="cta hc-go">Créer{costs}</button> : <Link className="cta hc-go" to={start}>Créer{costs}</Link>}
              </div>
            </form>
            <p className="hx-note">{GIFT ? `${GIFT} pour vos premières créations. ` : ''}Compte gratuit, sans abonnement.</p>
          </div>
        </section>

        <OriginalsSection />

        <section id="modeles" className="sec" aria-labelledby="mod-title">
          <div className="wrap sec-in">
            <div className="sh">
              <div className="sh-t">
                <span className="k">Modèles</span>
                <h2 id="mod-title" className="disp">Une vidéo qui marche. Votre visage dedans.</h2>
              </div>
              <p>Plan, modèle et réglages sont déjà faits. Ajoutez votre photo ou votre produit, le prix est sur chaque modèle.</p>
            </div>
            <TemplatesSection start={start} />
          </div>
        </section>

        <section id="comment" className="sec sec-white" aria-labelledby="how-title">
          <div className="wrap sec-in">
            <div className="sh">
              <div className="sh-t">
                <span className="k">Comment ça marche</span>
                <h2 id="how-title" className="disp">D’une phrase à une vidéo que vous pouvez poster.</h2>
              </div>
              <p>Pas de logiciel à installer ni de réglages à apprendre : vous apportez l’idée, le studio s’occupe du reste.</p>
            </div>
            <ol ref={stepsRef} className={`steps${lit ? ' lit' : ''}`}>
              {STEPS.map((s, i) => (
                <li key={s.title} className="step">
                  <span className="num" aria-hidden="true">{i + 1}</span>
                  <span className="step-img"><img src={PREVIEW[s.poster].poster} alt="" width="640" height="640" loading="lazy" /></span>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="tarifs" className="sec" aria-labelledby="price-title">
          <div className="wrap sec-in">
            <div className="sh-t sh-narrow">
              <span className="k">Tarifs</span>
              <h2 id="price-title" className="disp">Payez ce que vous créez, rien de plus.</h2>
              <p>Vous rechargez des cauris en FCFA par Mobile Money ({PAY}), puis chaque création coûte un nombre de cauris affiché avant de la lancer. Pas d’abonnement.</p>
            </div>
            <div className="prices">
              {PACKS.map((p) => <Pack key={p.id} pack={p} signedIn={signedIn} />)}
            </div>
            <div className="pay">
              <div className="pay-ops"><span className="pay-k">Payez avec</span><ul>{OPS.map((o) => <li key={o}>{OPERATORS[o] ?? o}</li>)}</ul></div>
              <ul className="perks">{PERKS.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div className="costs">
              <table>
                <caption className="sr-only">Ce que coûte une création, en cauris</caption>
                <thead><tr><th scope="col">Ce que coûte une création</th><th scope="col">en cauris</th></tr></thead>
                <tbody>
                  {COSTS.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.name}<span className="cs-kind"><span className="cs-sep"> · </span>{r.kind}</span></th>
                      <td><span className="cs-cost"><small>{r.pack ? `pack dès ${fcfa(r.pack.fcfa)} FCFA` : 'plusieurs packs'}</small><Amount n={r.cost} /></span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="pfoot">Prix en FCFA, taxes locales non incluses. Le coût de chaque génération est affiché avant de la lancer.</p>
          </div>
        </section>

        <section id="faq" className="sec sec-white" aria-labelledby="faq-title">
          <div className="wrap faq-g">
            <div className="sh-t">
              <span className="k">Questions</span>
              <h2 id="faq-title" className="disp">Avant de commencer</h2>
            </div>
            <div className="faqs">
              {FAQ.map(([q, a], i) => (
                <details key={q} className="faq" open={i === 0}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="inscription" className="end" aria-labelledby="end-title">
          <div className="wrap">
            <div className="end-card">
              <h2 id="end-title" className="disp">Votre idée mérite d’exister. Donnez-lui vie maintenant.</h2>
              <p>{GIFT ? `${GIFT} : de quoi tester vos premières idées.` : 'Compte gratuit, sans abonnement : vous ne payez que ce que vous créez.'}</p>
              <div className="end-box">
                <span className="end-plus" aria-hidden="true">+</span>
                <span className="end-ph" aria-hidden="true">Décrivez votre idée : une affiche, un clip, une pub…</span>
                <Link className="cta end-go" to={start}>Commencer à créer</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter home />
    </div>
  )
}
