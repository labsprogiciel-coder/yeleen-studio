import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PACKS } from '@studio/catalog/packs'
import useDocumentTitle from '../lib/useDocumentTitle.js'
import useHashScroll from '../lib/useHashScroll.js'
import { HomeHeader, SkipLink } from '../components/Headers.jsx'
import SiteFooter from '../components/SiteFooter.jsx'
import Cauri, { Amount } from '../components/Cauri.jsx'
import { useAuthState } from '../lib/auth.jsx'
import { RechargeButton } from '../lib/rechargeDialog.jsx'
import { jetonLabel } from '../lib/jobs.jsx'
import { PREVIEW } from '../lib/templatePreviews.js'
import { operatorsText, topupOperators } from '../lib/topups.js'
import { CENTER, PACK_INFO, PERKS, carouselCards, costRows, faq, fcfa, mosaicColumns, nearestIndex, perCauri, usage, welcomeText } from '../lib/landing.js'
import '../styles/public.css'
import '../styles/home.css'

// Crédit offert à l'inscription : à régler sur WELCOME_JETONS côté API (0 par défaut). Tant qu'il est à 0, la page n'en parle pas.
const WELCOME = Number(import.meta.env?.VITE_WELCOME_CAURIS) || 0
const GIFT = welcomeText(WELCOME)
const PAY = operatorsText(topupOperators(import.meta.env.VITE_TOPUP_COUNTRIES))

const CARDS = carouselCards()
const COLUMNS = mosaicColumns()
const COSTS = costRows()
const FAQ = faq(PAY)
const STEPS = [
  { title: 'Décrivez', poster: 'wf-kling-multi-shot-creator', text: 'Écrivez votre idée en français, ou partez d’un modèle prêt à refaire avec votre photo ou votre produit.' },
  { title: 'Générez', poster: 'wf-weather', text: 'Le studio crée votre image ou votre vidéo au prix affiché avant de lancer, et l’avancement s’affiche pendant l’attente.' },
  { title: 'Partagez', poster: 'wf-photo-to-video', text: 'Téléchargez en haute qualité, ou partagez sur WhatsApp, TikTok et Facebook : vos amis verront l’œuvre !' },
]

// Icônes du champ d'exemple (décoratif) : mode, format d'affiche, format vertical.
const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }
const ImageIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-9 9" /></svg>
const VideoIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3" /></svg>
const PosterIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h5" /><path d="m5 18 4-4 3 3 2-2 5 5" /></svg>
const PortraitIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="7" y="3" width="10" height="18" rx="2" /></svg>

/** Un pack : prix en FCFA, cauris, ce qu'ils permettent de lancer, et l'achat. */
function Pack({ pack, signedIn }) {
  const info = PACK_INFO[pack.id] ?? { name: pack.id, sub: '' }
  const top = Boolean(info.tag)
  const cls = top ? 'cta' : 'cta cta-w'
  const label = <>Recharger<span className="sr-only"> : pack {info.name}</span></>
  return (
    <article className={`price${top ? ' top' : ''}`}>
      <h3 className="pr-name">{info.name}{info.tag && <span className="pr-tag">{info.tag}</span>}</h3>
      <p className="pr-sub">{info.sub}</p>
      <p className="disp pr-fcfa">{fcfa(pack.fcfa)} FCFA</p>
      <p className="pr-amt"><Amount n={pack.jetons} size={18} word /><span>≈ {perCauri(pack)} FCFA le cauri</span></p>
      <p className="pr-use">{usage(pack.jetons)}</p>
      {/* Connecté : la fenêtre de recharge s'ouvre ici. Sinon, connexion d'abord, puis la fenêtre s'ouvre sur le studio. */}
      {signedIn
        ? <RechargeButton pack={pack.id} className={cls}>{label}</RechargeButton>
        : <Link to={`/recharge?pack=${pack.id}`} className={cls}>{label}</Link>}
    </article>
  )
}

export default function Home() {
  useDocumentTitle(null)
  useHashScroll() // arrivée sur /#tarifs, /#faq ou /#modeles depuis une autre page
  const { signedIn } = useAuthState()
  const start = signedIn ? '/cinema' : '/sign-up'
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
    <div className="pg home landing">
      <SkipLink />
      <HomeHeader home variant="landing" />

      <main id="main" tabIndex={-1}>
        <section className={`hx${paused ? ' paused' : ''}`} aria-labelledby="hx-title">
          <div className="wrap hx-main">
            <p className="hx-badge">Studio IA · images, vidéos, son</p>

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

            <h1 id="hx-title" className="disp hx-h1">Tout ce que vous imaginez, en images et en vidéos.</h1>

            <div className="hc-wrap">
              {/* Le mode suit ce que donne le modèle au centre : une copie du sélecteur par carte, montrée pendant son tour. */}
              <div className="hc-mode" aria-hidden="true">
                {CARDS.map((c, i) => (
                  <span key={c.id} className={`hc-modes swap ${step(c, i)}`}>
                    <span className={c.video ? '' : 'on'}><ImageIcon />Image</span>
                    <span className={c.video ? 'on' : ''}><VideoIcon />Vidéo</span>
                  </span>
                ))}
              </div>
              <div className="hc">
                {/* Champ d'exemple : la demande suit la carte du centre. Masqué aux lecteurs d'écran, qui l'entendraient en boucle. */}
                <div className="hc-in" aria-hidden="true">
                  <div className="hx-prs">
                    {CARDS.map((c, i) => <span key={c.id} className={`hx-pr sync ${step(c, i)}`}>{c.prompt}</span>)}
                  </div>
                  <div className="hc-chips"><span><PosterIcon />Affiche</span><span><PortraitIcon />9:16</span></div>
                </div>
                <div className="hc-slot" aria-hidden="true">
                  <b>+</b>
                  <span className="hc-ws">{CARDS.map((c, i) => <span key={c.id} className={`hc-w sync ${step(c, i)}`}>{c.slot}</span>)}</span>
                </div>
                <div className="hc-slot" aria-hidden="true"><b>+</b><span>Avatar</span></div>
                <Link className="cta hc-go" to={start}>
                  Créer
                  {/* Le prix du modèle au centre, le même que dans le studio. */}
                  <small className="hc-costs" aria-hidden="true">
                    {CARDS.map((c, i) => <span key={c.id} className={`hc-cost sync ${step(c, i)}`}><Cauri size={14} />{jetonLabel(c.cost)}</span>)}
                  </small>
                </Link>
              </div>
            </div>
            <p className="hx-note">{GIFT ? `${GIFT} pour vos premières créations. ` : ''}Compte gratuit, sans abonnement.</p>
          </div>
        </section>

        <section id="modeles" className="sec" aria-labelledby="mod-title">
          <div className="wrap sec-in">
            <div className="sh">
              <div className="sh-t">
                <span className="k">Modèles</span>
                <h2 id="mod-title" className="disp">Une vidéo qui marche. Votre visage dedans.</h2>
              </div>
              <p>Plan, modèle et réglages sont déjà faits. Ajoutez votre photo ou votre produit, le prix est sur chaque modèle.</p>
            </div>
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
            <ul className="perks">{PERKS.map((x) => <li key={x}>{x}</li>)}</ul>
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
