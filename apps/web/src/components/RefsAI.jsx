import { useEffect, useId, useRef } from 'react'
import Icon from '../lib/icons.jsx'
import AssetThumb from './AssetThumb.jsx'
import BusySpin from './BusySpin.jsx'
import { MakeButton, ShortfallBlock } from './GenPanel.jsx'
import { jetonLabel } from '../lib/jobs.jsx'
import { busyProps } from '../lib/useLaunch.js'
import { useBalance } from './BalanceValue.jsx'
import { shortfall } from '../lib/topups.js'
import {
  KIND_LABEL, PROMPT_MAX, REF_COST, canRetry, checkLabel, imageErrorText, launchText, proposalTitle, proposedText, ratioLabel, refRatio, refsCost,
  skippedText, stateText, toLaunch, totalText,
} from '../lib/refsAI.js'

const FLYING = ['queued', 'sending', 'making']

/** Une carte de la proposition : case à cocher, nom, type, rôle, description repliée, format et prix, état et actions. */
function Card({ x, ai }) {
  const id = useId()
  const flying = FLYING.includes(x.state)
  const attached = Boolean(x.token)
  return (
    <li className={`rai-card is-${x.state}`} role="group" aria-labelledby={`${id}-n`} aria-busy={flying || undefined}>
      <div className="rai-head">
        <label className="rai-check">
          <input type="checkbox" checked={x.checked} disabled={x.state !== 'idle'} onChange={() => ai.toggle(x.id)} />
          <span className="sr-only">{checkLabel(x)}</span>
        </label>
        {x.state === 'ready' && x.asset && <span className="rai-thumb"><AssetThumb asset={x.asset} /></span>}
        <div className="rai-id">
          <p className="rai-name"><b id={`${id}-n`}>{x.name}</b> <span className="rai-kind">{KIND_LABEL[x.kind]}</span></p>
          {x.role && <p className="rai-role">{x.role}</p>}
        </div>
        <span className="rai-meta">{ratioLabel(refRatio(x.kind, ai.ratio))}<br />{jetonLabel(REF_COST)}</span>
      </div>
      {x.state !== 'idle' && <p className="rai-state">{flying && <BusySpin />}{stateText(x, { max: ai.max })}</p>}
      {x.state === 'failed' && x.error && <p className="rai-fail">{imageErrorText(x.error, { refund: x.refund })}</p>}
      <details className="rai-desc">
        <summary>Modifier la description</summary>
        <textarea value={x.prompt} maxLength={PROMPT_MAX} rows={5} disabled={flying} aria-label={`Description de l’image de ${x.name}`}
          onChange={(e) => ai.edit(x.id, e.target.value.slice(0, PROMPT_MAX))} />
      </details>
      {(canRetry(x) || x.state === 'ready' || (flying && x.replaces)) && (
        <div className="rai-acts">
          {canRetry(x) && (
            <MakeButton className="rai-act" making={false} disabled={ai.proposing} onMake={() => ai.retry(x.id)} label="Réessayer" cost={REF_COST}
              ariaLabel={`Réessayer l’image de ${x.name} : ${jetonLabel(REF_COST)}`} />
          )}
          {(x.state === 'ready' || (flying && x.replaces)) && (
            <MakeButton className="rai-act" making={flying} makingLabel="Création en cours…" disabled={ai.proposing} onMake={() => ai.redo(x.id)} label="Refaire" cost={REF_COST}
              ariaLabel={flying ? undefined : `Refaire l’image de ${x.name} : ${jetonLabel(REF_COST)}`} />
          )}
          {x.state === 'ready' && attached && <button type="button" className="ep-chip rai-act" onClick={() => ai.remove(x.id)} aria-label={`Retirer ${x.token} (${x.name}) des références`}>Retirer</button>}
          {x.state === 'ready' && !attached && x.asset && <button type="button" className="ep-chip rai-act" onClick={() => ai.join(x.id)} aria-label={`Joindre l’image de ${x.name} aux références`}>Joindre</button>}
        </div>
      )}
    </li>
  )
}

/**
 * « Créer les références avec l’IA », sous « Ajouter des références » (RefsSection) : le bouton gratuit qui lit le plan, puis le bloc
 * de la proposition (cartes, ambiance commune, total, bouton payant, arrêt, citation dans le plan). En ligne dans le panneau, jamais
 * en fenêtre : au téléphone, le panneau occupe déjà l'écran. `ai` : ce que rend lib/useRefsAI.js.
 */
export default function RefsAI({ ai }) {
  const id = useId()
  const go = useRef(null)
  const title = useRef(null)
  // Le bouton activé disparaît (lancement remplacé par « Arrêter », « Réessayer », fin du lot) : le focus va sur le titre du bloc
  // (sinon sur le bouton de proposition) plutôt qu'en haut de la page.
  const focused = useRef(null)
  useEffect(() => {
    const el = focused.current
    if (!el || el.isConnected || (document.activeElement && document.activeElement !== document.body)) return
    focused.current = null
    const target = title.current ?? go.current
    target?.focus()
  })
  // Nouvelle proposition : le focus va sur le titre du bloc, qui l'annonce (pas quand le bloc réapparaît, après un changement de modèle).
  const seen = useRef(ai.opened)
  useEffect(() => {
    if (ai.opened === seen.current) return
    seen.current = ai.opened
    title.current?.focus()
  }, [ai.opened])
  const p = ai.proposal
  const close = () => { ai.close(); requestAnimationFrame(() => go.current?.focus()) }
  const why = !ai.check.ok ? ai.check.why : ''
  const items = p?.items ?? []
  const launch = launchText(items)
  const price = refsCost(toLaunch(items))
  const stoppable = items.some((x) => x.state === 'queued' || x.state === 'making')
  // Solde connu et trop court pour le lot : le bloc « Il en manque » remplace le bouton payant.
  const view = useBalance()
  const lack = view.known && price > 0 ? shortfall(view.balance, price) : null
  return (
    <div className="rai" onFocus={(e) => { focused.current = e.target }}>
      <button ref={go} type="button" className="rai-go" disabled={!ai.check.ok && !ai.proposing} {...busyProps(ai.proposing)}
        aria-describedby={why ? `${id}-why` : `${id}-help`} onClick={ai.propose}>
        {ai.proposing ? <BusySpin /> : <Icon name="sparkle" size={16} />}
        {ai.proposing ? 'Lecture du scénario… (jusqu’à une minute)' : 'Créer les références avec l’IA'}
      </button>
      {why && <p className="rai-why" id={`${id}-why`}>{why}</p>}
      <p className="rai-help" id={`${id}-help`}>L’IA repère les personnages, lieux et objets du plan et prépare leurs images.</p>
      {ai.error && <p className="rai-err" role="alert">{ai.error}</p>}
      {/* Zone unique des synthèses (proposition, image prête, fin du lot) : chaque envoi n'y est pas répété. */}
      <p className="sr-only" role="status" aria-live="polite">{ai.status}</p>

      {p && (
        <section className="rai-box" aria-labelledby={`${id}-t`}>
          <h3 className="rai-title" id={`${id}-t`} ref={title} tabIndex={-1}>{proposalTitle(items.length)}</h3>
          {p.stale && <p className="rai-note">Proposée pour une version précédente du plan</p>}
          {skippedText(p.skipped) && <p className="rai-note">{skippedText(p.skipped)}</p>}
          {!items.length && <p className="rai-note">{proposedText(0)}</p>}

          {items.length > 0 && (
            <>
              <ul className="rai-cards">{items.map((x) => <Card key={x.id} x={x} ai={ai} />)}</ul>
              <label className="rai-look">
                <span>Ambiance commune</span>
                <input type="text" value={p.look} maxLength={200} onChange={(e) => ai.setLook(e.target.value)} aria-describedby={`${id}-look`} />
              </label>
              <p className="rai-help" id={`${id}-look`}>Ajoutée à chaque image pour garder la même lumière.</p>
              <p className="rai-rules">Ajouté à chaque image : personnes fictives, sans texte ni logo.</p>

              <div className="rai-foot">
                {ai.inFlight ? (
                  <>
                    <button type="button" className="ep-chip rai-stop" disabled={!stoppable} onClick={ai.stop}>Arrêter les images en attente</button>
                    {!stoppable && <p className="rai-why">Les images déjà en création vont jusqu’au bout.</p>}
                  </>
                ) : (
                  <>
                    {launch.ok && <p className="rai-total">{totalText(toLaunch(items))}</p>}
                    {lack ? (
                      // Solde connu et trop court : rien ne part ; le bloc « Il en manque » et « Recharger », comme Générer.
                      <>
                        <ShortfallBlock price={price} what="créer les images" />
                        <p className="rai-help">Ou décochez des références.</p>
                      </>
                    ) : (
                      <MakeButton className="rai-pay" making={false} disabled={!launch.ok || ai.proposing} onMake={ai.launch} label={launch.ok ? launch.label.replace(/ · .*$/, '') : launch.label}
                        cost={price} ariaLabel={launch.label} />
                    )}
                    {!launch.ok ? <p className="rai-why">{launch.why}</p> : ai.proposing && <p className="rai-why">Attendez la fin de la lecture du scénario.</p>}
                  </>
                )}
                {ai.canCite && <button type="button" className="ep-chip rai-cite" onClick={ai.cite}>Citer ces références dans le plan</button>}
                {!ai.inFlight && <button type="button" className="rai-close" onClick={close}>Fermer</button>}
              </div>
            </>
          )}
          {!items.length && <button type="button" className="rai-close" onClick={close}>Fermer</button>}
        </section>
      )}
    </div>
  )
}
