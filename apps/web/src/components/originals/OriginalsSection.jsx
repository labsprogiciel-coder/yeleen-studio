import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuthState } from '../../lib/auth.jsx'
import { startLink } from '../../lib/promptLink.js'
import { track } from '../../lib/posthog.js'
import { SERIES, playable, serieById } from './series.js'
import Showcase from './Showcase.jsx'
import OriginalsViewer from './OriginalsViewer.jsx'
import { ArrowIcon, STARTER } from './shared.jsx'

const MAKING = [
  { src: '/originals/making/planche-guerriere.webp', w: 800, h: 340, alt: 'Planche de personnage : la guerrière, de face, de dos et en gros plan' },
  { src: '/originals/making/planche-eclaireur.webp', w: 800, h: 446, alt: 'Planche de personnage : l’éclaireur, sous plusieurs angles, avec sa machette' },
]
const FINAL = { src: '/originals/making/plan-final.webp', w: 800, h: 450, alt: 'Plan final : la guerrière agenouillée sous l’orage, devant le chef et ses archers' }

/** Élément encore là et visible, qui peut reprendre le focus. La liste de l'en-tête refermée compte comme cachée, même
 *  pendant son fondu de sortie : le focus rendu à l'un de ses liens la rouvrirait. */
const focusable = (el) => Boolean(el?.isConnected && el !== document.body && el.getClientRects().length && !el.closest('.ld-nlw:not(.open) .ld-panel'))

/**
 * Qreativ Originals : les séries faites avec le studio, montrées une à la fois dans une vitrine (Showcase : onglets, scène avec
 * bande-annonce, épisodes), comment on les a faites, et l'appel à créer son épisode. Le bouton « Regarder », une carte d'épisode,
 * ou l'événement `qreativ:open-serie` (detail.id, envoyé par l'en-tête) ouvre la fenêtre de lecture ; l'événement amène aussi la
 * vitrine sur cette série, comme le choix d'une autre série dans la fenêtre.
 */
export default function OriginalsSection() {
  const { signedIn } = useAuthState()
  // Même chemin que la barre de l'accueil : le studio avec l'idée en mode vidéo, ou l'inscription qui y ramène.
  const create = startLink(STARTER, 'video', signedIn)
  const [cur, setCur] = useState(SERIES[0].id) // série montrée par la vitrine
  const [open, setOpen] = useState(null) // { id, n }
  const opener = useRef(null)
  const main = useRef(null) // bouton « Regarder » de la vitrine

  const show = useCallback((id, n, from, via) => {
    const s = serieById(id)
    if (!s) return
    setCur(id)
    const ep = playable(s)[0]
    if (!ep) return
    opener.current = opener.current ?? from // déjà ouverte : garder le premier
    setOpen({ id, n: n ?? ep.n })
    track('originals_open', { serie: id, via })
  }, [])

  useEffect(() => {
    const onEvent = (e) => show(e.detail?.id, null, document.activeElement, 'header')
    window.addEventListener('qreativ:open-serie', onEvent)
    return () => window.removeEventListener('qreativ:open-serie', onEvent)
  }, [show])

  // Fermée : le focus revient à qui l'a ouverte, sinon au bouton « Regarder » de la vitrine, restée sur la dernière série vue
  // (sans faire défiler la page). Un lien de la liste refermée de l'en-tête (cachée), ou une carte d'épisode d'une autre série,
  // refuse le focus : le bouton le reprend.
  const onClosed = useCallback(() => {
    const el = opener.current
    opener.current = null
    if (focusable(el)) el.focus({ preventScroll: true })
    if (!focusable(el) || document.activeElement !== el) main.current?.focus({ preventScroll: true })
  }, [])

  const serie = open && serieById(open.id)
  return (
    <section id="originals" className="og" aria-labelledby="og-title">
      <div className="wrap og-in">
        <div className="og-head">
          <span className="og-k">Qreativ Originals</span>
          <h2 id="og-title" className="disp og-h">Des séries entières, faites avec Qreativ.</h2>
          <p>Pas de tournage, pas d’équipe. Des personnages dessinés une fois, puis des épisodes de 45 secondes, son compris.</p>
        </div>

        <Showcase id={cur} onPick={setCur} busy={Boolean(open)} mainRef={main}
          onOpen={(n, el, via) => show(cur, n, el, via)} />

        <div className="ob-more">
          <div className="ob-mk">
            <div className="ob-mk-t">
              <h3>Comment on l’a fait</h3>
              <ul className="og-facts" role="list"><li>Une planche par personnage</li><li>45 s, son compris</li></ul>
            </div>
            <div className="ob-mk-i">
              {MAKING.map((m) => <img key={m.src} src={m.src} alt={m.alt} width={m.w} height={m.h} loading="lazy" decoding="async" />)}
              <span className="og-arr" aria-hidden="true"><ArrowIcon /></span>
              <img src={FINAL.src} alt={FINAL.alt} width={FINAL.w} height={FINAL.h} loading="lazy" decoding="async" />
            </div>
          </div>
          <div className="ob-cta">
            <h3 className="disp">Votre série, la prochaine ?</h3>
            <p>Écrivez l’idée, Qreativ fait les plans.</p>
            <Link className="cta" to={create}>Créez votre propre épisode</Link>
          </div>
        </div>
      </div>

      {serie && (
        <OriginalsViewer serie={serie} n={open.n} create={create}
          onEpisode={(n) => setOpen((o) => ({ ...o, n }))}
          onSerie={(id) => { setCur(id); setOpen({ id, n: playable(serieById(id))[0].n }) }}
          onClose={() => setOpen(null)} onClosed={onClosed} />
      )}
    </section>
  )
}
