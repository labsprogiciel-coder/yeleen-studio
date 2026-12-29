import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { PACKS } from '@studio/catalog/packs'
import useDocumentTitle from '../lib/useDocumentTitle.js'
import useHashScroll from '../lib/useHashScroll.js'
import { HomeHeader, SkipLink } from '../components/Headers.jsx'
import SiteFooter from '../components/SiteFooter.jsx'
import CreateBar from '../components/landing/CreateBar.jsx'
import SectionHead from '../components/landing/SectionHead.jsx'
import OriginalsSection from '../components/originals/OriginalsSection.jsx'
import { SERIES, episodesLabel } from '../components/originals/series.js'
import ModelLogo from '../components/ModelLogo.jsx'
import { OPERATOR_LOGOS } from '../components/OperatorLogos.jsx'
import { Amount } from '../components/Cauri.jsx'
import { useAuthState } from '../lib/auth.jsx'
import { RechargeButton } from '../lib/rechargeDialog.jsx'
import { logoFor } from '../lib/modelLogos.js'
import { PREVIEW } from '../lib/templatePreviews.js'
import { OPERATORS, operatorsText, topupOperators } from '../lib/topups.js'
import { PACK_INFO, PERKS, SKELETON, TIKTOK_HERO, aiModels, allTemplatesLabel, cauris, costRows, faq, fcfa, fromTiktok, masonry, mosaicColumns, needLine, perCauri, ratioHeight, templateBatch, usage, welcomeText } from '../lib/landing.js'
import { categoryLabel, loadTemplates, templateCost } from '../lib/templates.js'
import { needsShort } from '../lib/templateRun.js'
import { firstTouch } from '../lib/share.js'
import '../styles/menu.css' // logos des modèles (.ml)
import '../styles/public.css'
import '../styles/home.css'

// Crédit offert à l'inscription : à régler sur WELCOME_JETONS côté API (0 par défaut). Tant qu'il est à 0, la page n'en parle pas.
const WELCOME = Number(import.meta.env?.VITE_WELCOME_CAURIS) || 0
const GIFT = welcomeText(WELCOME)
const OPS = topupOperators(import.meta.env.VITE_TOPUP_COUNTRIES)
const PAY = operatorsText(OPS)

const AI_MODELS = aiModels()
const COLUMNS = mosaicColumns()
const COSTS = costRows()
const FAQ = faq(PAY)
// Ce que l'on peut faire dans le studio : chaque ligne s'allume à son tour, une seule fois, et la dernière reste allumée.
const JOBS = ['Créer une affiche', 'Animer une photo', 'Ajouter le son', 'Monter un clip', 'Tourner la pub d’un client', 'Réaliser une série']
const READY = ['wf-weather', 'wf-photo-to-video', 'wf-city-journey', 'wf-documentary']
const USAGES = [
  { title: 'Pubs pour vos clients', text: 'Du brief au fichier final. Pas de studio, pas d’équipe.', img: 'wf-fal-vton' },
  { title: 'Affiches et visuels', text: 'Pour un événement, un produit ou une miniature.', img: 'wf-replace-anything' },
  { title: 'Clips', text: 'Dix secondes avec le son, prêtes à poster.', img: 'wf-kling-multi-shot-creator' },
]
// Où publier : icônes dessinées pour ce bloc (celles du pied de page sont les comptes de Qreativ, voir lib/contact.js).
const line = { viewBox: '0 0 24 24', width: 28, height: 28, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', focusable: false }
const NETWORKS = [
  ['TikTok', <><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path d="M14 3c.4 2.6 2.2 4.3 5 4.5" /></>],
  ['Facebook', <path d="M14.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.6 1.6-1.6h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.3H9v3h2.5V21" />],
  ['WhatsApp', <><path d="M4 20l1.2-3.6A8 8 0 1 1 8 19.2z" /><path d="M9 9.2c.2 2.4 2.4 4.6 4.8 4.8l1.2-1.2 1.8.8c-.2 1-1 1.6-2 1.6A6 6 0 0 1 8 9.2c0-1 .6-1.8 1.6-2l.8 1.8z" /></>],
  ['YouTube', <><rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10 9.2v5.6l4.8-2.8z" fill="currentColor" stroke="none" /></>],
]

/** Un pack : prix en FCFA, puis le reçu (cauris, prix du cauri, ce qu'ils permettent de lancer), et l'achat. */
function Pack({ pack, signedIn }) {
  const info = PACK_INFO[pack.id] ?? { name: pack.id, sub: '' }
  const top = Boolean(info.tag)
  const cls = top ? 'cta' : 'cta2'
  const label = <>Recharger<span className="sr-only"> : pack {info.name}</span></>
  return (
    <article className={`price${top ? ' top' : ''}`}>
      <div className="pr-head">
        {/* Le badge reste dans le titre (nom accessible « Studio Meilleur prix ») */}
        <h3 className="pr-name">{info.name} {info.tag && <span className="pr-tag">{info.tag}</span>}</h3>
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
 * Modèles : un premier lot de vraies vidéos à refaire (catégories mêlées), en mosaïque à leur format, et le bouton vers toutes, dans l'en-tête.
 * Pendant le chargement, des cadres d'attente ; si la liste ne vient pas ou est vide, la mosaïque fixe d'avant, sans message d'erreur.
 */
function TemplatesSection({ list, start }) {
  const n = useMasonryCols()
  const extra = n === 2 ? 0.09 : 0.08 // espace sous chaque tuile, en largeurs de colonne
  if (list === undefined) {
    return (
      <div className="mv" aria-hidden="true">
        {masonry(SKELETON, n, extra).map((col, i) => (
          <div key={i} className="mv-c">{col.map((t) => <span key={t.id} className="vt vt-sk"><span className="vt-v" style={{ aspectRatio: `1 / ${ratioHeight(t.ratio)}` }} /></span>)}</div>
        ))}
      </div>
    )
  }
  if (!list.length) {
    return (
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
    )
  }
  return (
    <div className="mv">
      {masonry(templateBatch(list), n, extra).map((col, i) => (
        <div key={i} className="mv-c">{col.map((t) => <VideoTile key={t.id} t={t} to={start} />)}</div>
      ))}
    </div>
  )
}

/** Bande des modèles d'IA : elle défile seule et en boucle (liste doublée, voir home.css). Survol : pause ; clic ou toucher : arrêt ou reprise. */
function ModelStrip() {
  const [still, setStill] = useState(false)
  const flip = () => setStill((v) => !v)
  return (
    <div className={'ms-b' + (still ? ' still' : '')} onClick={flip}>
      <div className="ms-r">
        {[false, true].map((copy) => (
          <ul key={copy ? 'copie' : 'liste'} className="ms-t" aria-label={copy ? undefined : 'Modèles d’IA disponibles'} aria-hidden={copy || undefined}>
            {AI_MODELS.map((m) => <li key={m.id}><ModelLogo logo={logoFor(m.id)} size={32} />{m.name}</li>)}
          </ul>
        ))}
      </div>
      <button type="button" className="ms-p" onClick={(e) => { e.stopPropagation(); flip() }}>{still ? 'Relancer le défilement' : 'Arrêter le défilement'}</button>
    </div>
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
  const templates = useLandingTemplates()
  const hot = SERIES[0]
  // La série annoncée revient au centre du carrousel, sans se lancer.
  const showHot = () => window.dispatchEvent(new CustomEvent('qreativ:open-serie', { detail: { id: hot.id, play: false } }))

  return (
    <div className={`pg home landing${tk ? ' tk' : ''}`}>
      <SkipLink />
      <HomeHeader home variant="landing" />

      <main id="main" tabIndex={-1}>
        <section id="top" className="hx" aria-labelledby="hx-title">
          {/* Venu de TikTok : l'image est cachée sur téléphone, où `lazy` évite de la télécharger. */}
          <img className="hx-bg" src={hot.poster} alt="" width="1280" height="720" {...(tk ? { loading: 'lazy' } : { fetchpriority: 'high' })} />
          <div className="wrap hx-m">
            <div className="hx-x">
              <p className="hx-n">Nouveau : {hot.title}, {episodesLabel(hot)}. <a href="#originals" onClick={showHot}>Voir la série</a></p>
              <h1 id="hx-title" className="disp hx-h1">{tk ? TIKTOK_HERO.title : 'Le studio IA des créateurs indépendants.'}</h1>
              <p className="hx-s">{tk ? TIKTOK_HERO.sub : 'Pour les créateurs de contenu et les petits studios. Vous décrivez le plan en français, le studio le réalise, et le prix s’affiche avant de créer.'}</p>
              <div className="hx-acts">
                <Link className="cta" to={start}>Commencer à créer</Link>
                <a className="cta2 inv" href="#modeles">Voir les modèles</a>
              </div>
            </div>
            <ul className="jobs" aria-label="Ce que vous pouvez faire">{JOBS.map((j) => <li key={j}>{j}</li>)}</ul>
            {tk && <CreateBar start={start} signedIn={signedIn} />}
          </div>
          <ul className="wrap facts">
            <li>Paiement par Mobile Money, en FCFA</li>
            <li>Prix affiché avant chaque création</li>
            <li>{GIFT ?? 'Compte gratuit, sans abonnement'}</li>
          </ul>
        </section>

        <section id="ia" className="sec" aria-labelledby="ia-title">
          <div className="wrap ms-h">
            <h2 id="ia-title" className="disp">Avec les derniers modèles</h2>
            <p>Les meilleurs modèles d’image et de vidéo au même endroit, sans abonnement à chacun.</p>
          </div>
          <ModelStrip />
        </section>

        <OriginalsSection />

        <section id="outils" className="sec" aria-labelledby="tools-title">
          <div className="wrap">
            <SectionHead id="tools-title" title={<>Commencez simple.<br />Passez à la série quand vous êtes prêt.</>} sub="D’un seul visuel à une série complète, à votre rythme.">
              <Link className="cta" to={start}>Commencer à créer</Link>
            </SectionHead>
            <div className="bn">
              <div className="bb b1">
                <h3 className="disp">Des modèles prêts à refaire</h3>
                <p>Plan, modèle d’IA et réglages sont déjà faits. Ajoutez votre photo ou le produit de votre client.</p>
                <div className="b1-g">{READY.map((id) => <img key={id} src={PREVIEW[id].poster} alt="" width="640" height="640" loading="lazy" decoding="async" />)}</div>
              </div>
              <div className="bb b2">
                <div>
                  <h3 className="disp">Des personnages qui restent les mêmes</h3>
                  <p>Une planche par personnage, faite une fois. Citez-la dans chaque plan : le visage ne change pas d’un épisode à l’autre.</p>
                </div>
                <div className="b2-i">
                  <img src="/originals/making/planche-guerriere.webp" alt="Planche de personnage : la guerrière, de face, de dos et en gros plan" width="800" height="340" loading="lazy" decoding="async" />
                  <img src="/originals/making/planche-eclaireur.webp" alt="Planche de personnage : l’éclaireur, sous plusieurs angles, avec sa machette" width="800" height="446" loading="lazy" decoding="async" />
                </div>
              </div>
              <div className="bb b3">
                <h3 className="disp">Prêt à publier</h3>
                <p>Vos vidéos sortent avec le son, prêtes à partager là où votre public regarde.</p>
                <div className="av" role="img" aria-label={NETWORKS.map(([name]) => name).join(', ')}>{NETWORKS.map(([name, d]) => <span key={name}><svg {...line}>{d}</svg></span>)}</div>
              </div>
              <div className="bb b4">
                <h3 className="disp">Payé en Mobile Money</h3>
                <p>En FCFA, sans carte bancaire. Vous rechargez des cauris, puis vous créez.</p>
                <div className="av" role="img" aria-label={PAY}>{OPS.filter((o) => OPERATOR_LOGOS[o]).map((o) => <span key={o}>{OPERATOR_LOGOS[o]}</span>)}</div>
              </div>
            </div>
          </div>
        </section>

        <section id="usages" className="sec" aria-labelledby="use-title">
          <div className="wrap">
            <SectionHead id="use-title" title="De la pub d’un client à votre propre série" sub="Ce que vous pouvez créer dans le studio, sans tournage ni équipe." />
            <div className="uc">
              {USAGES.map((u) => (
                <Link key={u.title} to={start}>
                  <img src={PREVIEW[u.img].poster} alt="" width="640" height="640" loading="lazy" decoding="async" />
                  <span><b className="disp">{u.title}</b><em>{u.text}</em></span>
                </Link>
              ))}
              <a className="w" href="#originals">
                <img src="/originals/making/plan-final.webp" alt="" width="800" height="450" loading="lazy" decoding="async" />
                <span><b className="disp">Séries</b><em>Des personnages, des épisodes, une histoire qui tient d’un plan à l’autre.</em></span>
              </a>
            </div>
          </div>
        </section>

        <section id="modeles" className="sec" aria-labelledby="mod-title">
          <div className="wrap">
            <SectionHead id="mod-title" title="Partez d’un modèle qui marche" sub="Plan, modèle et réglages sont déjà faits. Ajoutez votre photo ou le produit de votre client ; le prix est sur chaque modèle.">
              <Link className="cta-d" to={start}>{allTemplatesLabel(templates?.length ?? 0)} <span aria-hidden="true">→</span></Link>
            </SectionHead>
            <TemplatesSection list={templates} start={start} />
          </div>
        </section>

        <section id="tarifs" className="sec" aria-labelledby="price-title">
          <div className="wrap">
            <SectionHead id="price-title" title="Payez ce que vous créez" sub="Vous rechargez des cauris en FCFA par Mobile Money. Chaque création coûte un nombre de cauris affiché avant de générer.">
              <Link className="cta" to={start}>Commencer à créer</Link>
            </SectionHead>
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

        <section id="faq" className="sec" aria-labelledby="faq-title">
          <div className="wrap">
            <SectionHead id="faq-title" title="Avant de commencer" />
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

        <section id="inscription" className="cb" aria-labelledby="end-title">
          <img src={hot.poster} alt="" width="1280" height="720" loading="lazy" decoding="async" />
          <div className="cb-x">
            <h2 id="end-title" className="disp">Votre prochaine création commence par une phrase.</h2>
            <p>{GIFT ?? 'Compte gratuit, sans abonnement'}. Le prix s’affiche avant chaque création.</p>
            <Link className="cta" to={start}>Commencer à créer <span aria-hidden="true">→</span></Link>
          </div>
        </section>
      </main>

      <SiteFooter home />
    </div>
  )
}
