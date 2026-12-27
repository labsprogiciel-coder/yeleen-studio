import { useEffect, useRef, useState } from 'react'
import { imageCost, IMAGE_MODELS } from '@studio/catalog'
import { findTool } from '@studio/catalog/tools'
import Icon from '../../lib/icons.jsx'
import { gradient } from '../../lib/gradients.js'
import { useAssets } from '../../lib/assets.jsx'
import { jetonLabel, jetons, useJobs } from '../../lib/jobs.jsx'
import { useShare } from '../../lib/shareDialog.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { percentText } from '../../lib/progress.js'
import { WORDS, demandLine, redoSpec, shownAgain, sizeBadge } from '../../lib/toolScreen.js'
import { busyProps, useLaunch } from '../../lib/useLaunch.js'
import AssetThumb, { useAssetUrl } from '../AssetThumb.jsx'
import BusySpin from '../BusySpin.jsx'
import SendToMenu, { downloadAsset } from '../SendToMenu.jsx'
import { AssetActions, FailureNotice, RefundNote, stopNotice } from '../generation/shared.jsx'
import '../../styles/generation.css'
import '../../styles/project-kit.css'
import '../../styles/tool-screen.css'

const NO_ASSET = {}
// La dernière suppression, tant qu'elle peut s'annuler. Commune à tous les outils, comme la corbeille de la bibliothèque, qui n'en garde qu'une.
const undo = { current: null }
const artOf = ({ job, asset, key }) => (asset?.art ? gradient(asset.art.index, asset.art.palette) : gradient((job.seeds?.[0] ?? 0) + Number(key.split(':')[1]), job.kind))

/** La vidéo prête : le grand bouton Lecture, puis les commandes du navigateur une fois lancée. */
function Clip({ url, label }) {
  const ref = useRef(null)
  const [on, setOn] = useState(false)
  return (
    <>
      <video ref={ref} src={`${url}${on ? '' : '#t=0.1'}`} controls={on} playsInline preload="metadata" aria-label={label} />
      {!on && (
        <button type="button" className="ot-play" aria-label="Lire la vidéo" onClick={() => { setOn(true); requestAnimationFrame(() => { ref.current?.focus({ preventScroll: true }); ref.current?.play().catch(() => {}) }) }}>
          <Icon name="play" size={24} fill="currentColor" />
        </button>
      )}
    </>
  )
}

/** Le fichier regardé, en grand, dans la scène. */
function Shown({ item, name }) {
  const url = useAssetUrl(item.asset ?? NO_ASSET)
  const real = item.asset?.url || item.asset?.source === 'upload' ? url : null
  if (!real) return <span className="ot-art" role="img" aria-label={name} style={{ background: artOf(item) }} />
  if (item.job.kind === 'video') return <Clip key={real} url={real} label={name} />
  return <img src={real} alt={name} />
}

/** « Refaire » et son prix : une génération payante, un seul envoi par appui. */
function Redo({ spec }) {
  const { submit } = useJobs()
  const toast = useToast()
  const [busy, run] = useLaunch(() => {
    const r = submit(spec)
    if (!r.ok) toast(`Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
    return r.ok
  })
  return (
    <button type="button" {...busyProps(busy)} onClick={() => run()} aria-label={`Refaire (${jetonLabel(spec.cost)})`}>
      {busy ? <BusySpin /> : <Icon name="revert" size={20} />}<span>{busy ? 'Envoi…' : `Refaire ${jetons(spec.cost)}`}</span>
    </button>
  )
}

/**
 * Résultat d'un écran d'outil (Cinéma) : la scène, ses actions, les miniatures et, sur téléphone où il remplace la demande, le rappel de
 * celle-ci et « Télécharger » en bas. `items` : lib/toolScreen.js `screenItems`. `onNew` : une nouvelle demande, vide ; `onDemand(job)` : revoir
 * celle d'une génération. `visible` : la vue est à l'écran. Échec, remboursement et arrêt (avec sa question) : les mêmes pièces que partout (generation/shared.jsx).
 */
export default function ToolResult({ family, items, phone, visible = true, onNew, onDemand }) {
  const words = WORDS[family]
  const lib = useAssets()
  const { dismiss } = useJobs()
  const { openShare } = useShare()
  const toast = useToast()
  const [picked, setPicked] = useState(null)
  const place = useRef(0)
  const strip = useRef(null)
  const scene = useRef(null)
  const inside = useRef(false) // le focus est dans le résultat
  const last = items.at(-1)?.job.id ?? null
  const first = items.find((x) => x.job.id === last)?.key ?? null
  useEffect(() => setPicked(first), [last]) // eslint-disable-line react-hooks/exhaustive-deps -- une génération lancée se montre tout de suite
  // La miniature regardée a disparu : une autre de la même génération (un lot qui échoue n'en garde qu'une), sinon celle qui a pris sa place.
  let at = items.findIndex((x) => x.key === picked)
  if (at < 0 && picked) at = shownAgain(items, picked)
  if (at < 0) at = Math.min(place.current, items.length - 1)
  const item = items[at] ?? null
  useEffect(() => { if (at >= 0) place.current = at }, [at])
  useEffect(() => { // la bande suit la miniature regardée, sans bouger la page
    const box = strip.current
    const el = box?.querySelector('[aria-pressed="true"]')
    if (!el) return
    const next = box.querySelector('.ot-add')
    const right = Math.max(el.offsetLeft + el.offsetWidth, at === items.length - 1 && next ? next.offsetLeft + next.offsetWidth : 0) + 6
    if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth
    else if (el.offsetLeft - 6 < box.scrollLeft) box.scrollLeft = el.offsetLeft - 6
  }, [at, items.length, visible])
  // « Refaire » ou un arrêt retire le bouton qui avait le focus : il va à la scène, plutôt que de se perdre en haut de la page.
  const seen = item ? `${item.key}|${item.state}` : ''
  useEffect(() => {
    const el = document.activeElement
    if (inside.current && (!el || el === document.body)) scene.current?.focus({ preventScroll: true })
  }, [seen])

  if (!item) return <div className={`ot-result is-${family}`}><div className="ot-scene is-empty"><p>{words.empty}</p></div></div>

  const { job, asset, state } = item
  const mine = items.filter((x) => x.job.id === job.id)
  const run = state === 'run'
  const options = job.spec?.live?.modelId === 'upscaler' ? findTool('upscaler')?.inputs.find((f) => f.key === 'target')?.options : []
  const badge = state === 'ok' ? sizeBadge(job, options) : ''
  const model = job.spec?.live?.kind === 'image' ? IMAGE_MODELS.find((m) => m.id === job.spec.live.modelId) : null
  const spec = redoSpec(job, model ? imageCost(model, job.spec.live.resolution, 1) : null)
  const name = job.prompt ? `${words.one} : ${job.prompt}` : words.one
  const download = () => downloadAsset(lib, asset).catch(() => toast('Téléchargement impossible : fichier introuvable.'))
  const remove = () => {
    if (items.length < 2) onDemand(job, { stay: true }) // plus rien à montrer : retour à la demande, sans changer d'outil
    if (!asset) return dismiss(job.id)
    // Comme dans la bibliothèque : le fichier part pour de bon après quelques secondes, le temps d'un « Annuler ». Une seconde suppression
    // rend la première définitive (son « Annuler » n'est plus affiché).
    if (undo.current) { clearTimeout(undo.current.timer); lib.purge([undo.current.id]) }
    const mark = { id: asset.id, timer: setTimeout(() => { lib.purge([asset.id]); if (undo.current === mark) undo.current = null }, 7000) }
    undo.current = mark
    lib.remove([asset.id])
    if (mine.length < 2) dismiss(job.id)
    toast(words.gone, { label: 'Annuler', onClick: () => {
      if (undo.current !== mark) return
      clearTimeout(mark.timer)
      undo.current = null
      lib.restore([asset.id])
      if (mine.length < 2) toast('Remise dans ta bibliothèque.')
    } })
  }
  const notice = run ? stopNotice(job) : null

  return (
    <div className={`ot-result is-${family}`} onFocus={() => { inside.current = true }} onBlur={() => { inside.current = false }}>
      <div ref={scene} tabIndex={-1} className={`ot-scene is-${state}${job.spec?.live?.modelId === 'remove-background' && state === 'ok' ? ' is-cut' : ''}`}>
        {state === 'ok' && <Shown item={item} name={name} />}
        {run && (
          <>
            <span className="pk-ep-run" aria-hidden="true" />
            <div className="ot-wait">
              <strong className="ot-pct" role="progressbar" aria-label={words.busy} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(job.progress)}>{percentText(job.progress)}</strong>
              <b>{mine.length > 1 ? words.many : words.busy}</b>
              <span>{notice ?? (job.live && !job.remoteId ? 'Garde la page ouverte : ta demande part.' : 'Tu peux quitter la page.')}</span>
            </div>
            <AssetActions job={job} className="ot-stop" />
          </>
        )}
        {state === 'fail' && (
          <div className="ot-fail">
            <FailureNotice job={job} />
            {job.status === 'CANCELED' && <b>Création arrêtée</b>}
            <RefundNote job={job} />
            <AssetActions job={job} dir="row" className="inline" onEdit={() => { onDemand(job); requestAnimationFrame(() => document.querySelector('#cx-outils [data-prompt]')?.focus()) }} />
          </div>
        )}
        {badge && <span className="ot-size">{badge}</span>}
      </div>
      <p className="sr-only" role="status">{run ? words.busy : state === 'ok' ? `${words.one} prête` : job.status === 'CANCELED' ? 'Création arrêtée' : ''}</p>

      {state === 'ok' && (
        <div className="ot-acts" role="group" aria-label={`Actions : ${words.one.toLowerCase()}`}>
          {!phone && asset && <button type="button" onClick={download}><Icon name="download" size={20} /><span>Télécharger</span></button>}
          {asset && <button type="button" onClick={() => openShare(asset)}><Icon name="share" size={20} /><span>Partager</span></button>}
          {asset?.kind === 'video' && <SendToMenu asset={asset} className="ot-act" icon="send" label="Réutiliser" />}
          <Redo key={job.id} spec={spec} />
          <button type="button" onClick={remove}><Icon name="trash" size={20} /><span>Supprimer</span></button>
        </div>
      )}

      <section className="ot-strip" aria-label={words.strip}>
        {!phone && <h2>{words.strip}</h2>}
        <div className="ot-ths" ref={strip}>
          {items.map((x, i) => (
            <button key={x.key} type="button" className={`ot-th is-${x.state}`} aria-pressed={i === at} onClick={() => setPicked(x.key)}
              aria-label={`${words.one} ${i + 1}${x.state === 'run' ? ', en création' : x.state === 'fail' ? ', pas créée' : ', prête'}`}>
              {x.asset ? <AssetThumb asset={x.asset} /> : x.state === 'ok' ? <span className="ot-art" style={{ background: artOf(x) }} /> : null}
              {x.state === 'run' && <><span className="ot-th-pct">{percentText(x.job.progress)}</span><span className="pk-ep-run" aria-hidden="true" /></>}
              {x.state === 'ok' && <span className="pk-thumb-ok" aria-hidden="true"><Icon name="check" size={11} /></span>}
              {x.state === 'fail' && <Icon name="alert" size={18} />}
            </button>
          ))}
          <button type="button" className="ot-th ot-add" aria-label={words.add} title={words.add} onClick={onNew}><Icon name="plus" size={20} /></button>
        </div>
      </section>

      {phone && (
        <button type="button" className="ot-demand" onClick={() => onDemand(job)}>
          <span><b>Ta demande</b><small>{demandLine(job, jetons)}</small></span>
          <Icon name="pencil" size={18} />
        </button>
      )}
      {phone && (run || asset) && (
        <div className="ot-foot">
          {run
            ? <button type="button" className="pk-cta pk-cta-run" aria-disabled="true" aria-busy="true"><span>En création…</span><i className="pk-spin" aria-hidden="true" /></button>
            : <button type="button" className="pk-cta" onClick={download}><span>Télécharger</span><Icon name="download" size={20} /></button>}
        </div>
      )}
    </div>
  )
}
