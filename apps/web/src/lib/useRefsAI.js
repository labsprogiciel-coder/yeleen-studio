import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'
import { useJobs } from './jobs.jsx'
import { useAssets } from './assets.jsx'
import {
  REF_COST, afterBusy, applyCast, batchActive, canPropose, cardView, castLines, doneText, enqueue, errorText, imageErrorText, makeProposal,
  nextToSend, proposeBody, proposedText, readyStatus, redo as redoItems, refJob, refsCost, refsRoom, stateText, stopTargets, toLaunch,
  unqueue,
} from './refsAI.js'

const isActive = (j) => j.status === 'IN_QUEUE' || j.status === 'IN_PROGRESS'
// Refus qui durent : le bouton reste éteint avec cette raison jusqu'au prochain chargement de la page.
const LASTING = ['daily_limit', 'daily_failures', 'refs_not_allowed', 'account_blocked']
// Refus « trop de générations en cours » : la carte attend un peu avant de repartir (un job doit d'abord se terminer).
const BUSY_WAIT_MS = 5000
const AWAY = 'Les références en cours arriveront dans Créations.'

/**
 * « Créer les références avec l’IA » : l'état du parcours (voir lib/refsAI.js pour les règles et les textes, testés seuls).
 *
 * 1. `propose()` : POST /enhance (kind 'refs', gratuit) ; la réponse devient la proposition { look, skipped, act, stale, items }.
 * 2. `launch()` : le bouton payant met en file les cartes cochées jamais lancées. La pompe envoie chaque image comme un job `image`
 *    ordinaire (`submit`, débité et remboursable seul), au plus 3 à la fois et jamais au-delà de 6 jobs actifs sur le compte. Une carte
 *    est marquée envoyée dans un `useRef(Set)` avant l'appel : ni le double effet de StrictMode ni deux rendus rapprochés n'envoient
 *    deux fois la même image.
 * 3. Suivi : image prête → jointe (`attach`), ou mise à la place de l'ancienne (`replace`, « Refaire » garde le numéro) ; échec →
 *    remboursement affiché ; « trop de générations » → nouvel essai, 3 au plus ; solde insuffisant → la file s'arrête, rien ne part.
 *
 * `session` : change quand on quitte l'outil ou qu'on ouvre une vidéo à refaire (Cinéma). Les images en cours n'y sont plus jointes :
 * elles arrivent dans Créations (un toast le dit). Changer de modèle ne coupe rien : l'image est jointe, gardée pour un modèle à
 * références si le nouveau n'en prend pas, dans le plafond du modèle courant. Le lot n'appelle jamais `onDone` ni `launched` : au
 * téléphone, ils basculeraient vers Créations et les cartes disparaîtraient.
 *
 * Entrées : `text` / `setText` (le plan, unique pour les modèles à références), `model`, `ratio` (format de la vidéo, lu à l'envoi de
 * chaque image), `attached` / `attach` / `detach` / `replace` / `limits` (lib/useAttachments.js), `limit(text)` → { max, over } (limite
 * du fournisseur pour « Citer dans le plan »), `hasIn` (vidéo à refaire suivie : bouton éteint), `toast`.
 */
export default function useRefsAI({ text, setText, model, ratio, attached, attach, detach, replace, limits, limit, hasIn = false, session, toast }) {
  const caps = model?.caps
  const { jobs, submit, cancel, dismiss, balance } = useJobs()
  const { pool } = useAssets()
  const [proposal, setProposal] = useState(null)
  const [proposing, setProposing] = useState(false)
  const [error, setError] = useState('')
  const [lasting, setLasting] = useState('') // raison durable du bouton éteint (limite du jour, compte non ouvert)
  const [status, setStatus] = useState('') // zone `status` du bloc : les synthèses seulement
  const [opened, setOpened] = useState(0) // chaque nouvelle proposition : le bloc met le focus sur son titre
  const [tick, setTick] = useState(0) // réveil de la pompe après une attente (« trop de générations »)

  // Session : compteur avancé pendant le rendu, pour que la proposition se marque tout de suite « version précédente ».
  const sess = useRef({ value: session, n: 0 })
  if (sess.current.value !== session) sess.current = { value: session, n: sess.current.n + 1 }
  const act = sess.current.n

  const latest = useRef({})
  latest.current = { text, model, ratio, attached, limits, hasIn, proposal, toast, act }
  const asking = useRef(false) // proposition en cours : un second appui ne relance rien (une proposition, un quota)
  const sending = useRef(new Set()) // cartes envoyées dont l'état n'est pas encore rendu
  const arrived = useRef(new Set()) // jobs déjà joints (ou écartés) à l'arrivée
  const announce = useRef([]) // cartes prêtes à annoncer, une fois leur numéro connu : [{ id, tries }]
  const seq = useRef(0)

  const patchItems = (fn) => setProposal((p) => p && { ...p, items: fn(p.items) })
  const items = proposal?.items ?? []
  const inFlight = batchActive(items)

  // Session changée (outil quitté, vidéo à refaire ouverte) : ce qui n'est pas parti ne part plus ; ce qui est parti arrive dans Créations.
  const prevSession = useRef(session)
  useEffect(() => {
    if (prevSession.current === session) return
    prevSession.current = session
    if (!batchActive(latest.current.proposal?.items)) return
    patchItems(unqueue)
    toast?.(AWAY)
  }, [session]) // eslint-disable-line react-hooks/exhaustive-deps
  // Panneau fermé (Générateur de vidéos) : les jobs continuent, les images arrivent dans Créations.
  useEffect(() => () => { if (batchActive(latest.current.proposal?.items)) latest.current.toast?.(AWAY) }, [])

  const room = caps?.references ? refsRoom(caps, attached, limits) : 0
  const max = limits?.images ?? caps?.references?.images ?? 0
  const check = lasting ? { ok: false, why: lasting } : canPropose({ text, caps, attached, busy: inFlight, hasIn, limits })

  const propose = async () => {
    if (asking.current || !check.ok) return
    asking.current = true
    setProposing(true); setError('')
    const sent = String(text ?? '').trim()
    const a = act
    const modelId = model.id
    let res
    try {
      res = await api.enhance(proposeBody({ text, model, ratio, attached }))
    } catch (e) {
      const msg = errorText(e, { length: sent.length })
      // Refus qui dure (limite du jour…) : la raison s'écrit sous le bouton éteint, et la zone `status` l'annonce une fois.
      if (LASTING.includes(e?.body?.error)) { setLasting(msg); setStatus(msg) } else setError(msg)
      return
    } finally {
      asking.current = false
      setProposing(false)
    }
    const now = latest.current
    // Garde : un lot parti pendant la lecture (le bouton payant est éteint pendant ce temps) ne doit pas perdre son suivi.
    if (batchActive(now.proposal?.items)) { setError('Attendez la fin des images en cours.'); return }
    const n = ++seq.current
    const p = makeProposal(res, { act: a, text: sent })
    p.items = p.items.map((x, i) => ({ ...x, id: `ref-${n}-${i}` }))
    p.modelId = modelId
    // Revenue après un changement d'outil, de modèle ou de texte : montrée avec la mention, rien n'est lancé tout seul.
    p.stale = now.act !== a || String(now.text ?? '').trim() !== sent || now.model?.id !== modelId
    setProposal(p)
    setStatus(proposedText(p.items.length))
    setOpened((k) => k + 1)
  }

  // Avant un lancement payant : le solde connu doit couvrir le prix (sinon le bloc montre « Il en manque » et rien ne part).
  const affordable = (price) => {
    if (balance != null && price > balance) { setError(imageErrorText('insufficient', { missing: Math.round((price - balance) * 10) / 10 })); return false }
    return true
  }

  const launch = () => {
    if (asking.current) return false // lecture en cours : la proposition va être remplacée
    const p = latest.current.proposal
    const list = p ? toLaunch(p.items) : []
    if (!list.length || !affordable(refsCost(list))) return false
    setError('')
    patchItems((xs) => enqueue(xs, list.map((x) => x.id)))
    setStatus(`${list.length} image${list.length > 1 ? 's' : ''} en création.`)
    return true
  }

  // Pompe de la file : envoie ce que `nextToSend` permet. `submit` est synchrone (le moteur enregistre le job tout de suite) ; la
  // carte est marquée dans `sending` avant l'appel, et l'état « en création » arrive au rendu suivant.
  useEffect(() => {
    const p = proposal
    if (!p) return
    for (const id of sending.current) if (p.items.find((x) => x.id === id)?.state !== 'queued') sending.current.delete(id)
    const now = Date.now()
    const waits = p.items.filter((x) => x.state === 'queued' && x.retryAt > now)
    // Une carte qui attend après un refus « trop de générations » n'est ni envoyée ni comptée.
    const view = p.items.map((x) => (sending.current.has(x.id) ? { ...x, state: 'sending' } : waits.includes(x) ? { ...x, state: 'idle' } : x))
    const next = nextToSend(view, jobs.filter(isActive).length)
    let timer
    if (waits.length) timer = setTimeout(() => setTick((t) => t + 1), Math.max(250, Math.min(...waits.map((x) => x.retryAt)) - now))
    if (!next.length) return () => clearTimeout(timer)
    const sent = new Map()
    let refused = null
    for (const item of next) {
      sending.current.add(item.id)
      const r = submit(refJob(item, { look: p.look, videoRatio: latest.current.ratio }))
      if (!r.ok) { refused = r; break }
      sent.set(item.id, r.job)
    }
    const a = latest.current.act
    setProposal((cur) => {
      if (!cur) return cur
      const xs = cur.items.map((x) => {
        const job = sent.get(x.id)
        return job && x.state === 'queued' ? { ...x, state: 'making', jobId: job.id, key: job.key, act: a, retryAt: undefined } : x
      })
      return { ...cur, items: refused ? unqueue(xs) : xs }
    })
    // Solde local trop court : la file s'arrête, les cartes en attente redeviennent à lancer (le bloc « Il en manque » s'affiche).
    if (refused) setError(imageErrorText('insufficient', { missing: refused.missing }))
    return () => clearTimeout(timer)
  }, [proposal, jobs, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  // Arrivée d'une image : jointe, mise à la place de l'ancienne (« Refaire »), ou laissée dans Créations (plafond, autre session).
  const arrive = (x, asset, extra) => {
    const cur = latest.current
    const done = { ...x, state: 'ready', assetId: asset.id, replaces: undefined, held: undefined }
    if (x.act !== cur.act) return { item: { ...done, held: 'away' } }
    if (x.replaces && cur.attached.some((a) => a.id === x.replaces)) { replace(x.replaces, asset); return { item: done } }
    const c = cur.model?.caps
    if (!c?.references) { attach([asset]); return { item: { ...done, held: 'kept' }, added: 1 } }
    if (refsRoom(c, cur.attached, cur.limits) - extra <= 0) return { item: { ...done, held: 'full' } }
    attach([asset])
    return { item: { ...done, held: cur.hasIn ? 'hidden' : undefined }, added: 1, announce: true }
  }

  // Suivi des jobs du lot : prêt, échoué, annulé, refusé faute de place.
  useEffect(() => {
    const p = proposal
    if (!p) return
    const next = new Map()
    let added = 0
    let broke = false
    const notes = []
    for (const x of p.items) {
      if (x.state !== 'making' || !x.jobId) continue
      const asset = x.key && pool.find((a) => a.id === `${x.key}-0`)
      if (asset) {
        if (arrived.current.has(x.jobId)) continue
        arrived.current.add(x.jobId)
        const r = arrive(x, asset, added)
        added += r.added ?? 0
        next.set(x.id, r.item)
        if (r.announce) announce.current.push({ id: x.id, tries: 0 })
        else notes.push(`${x.name} : ${stateText(r.item, { max })}`)
        continue
      }
      const job = jobs.find((j) => j.id === x.jobId)
      if (!job) continue
      if (job.status === 'FAILED') {
        if (job.failure === 'busy') {
          const r = afterBusy(x)
          next.set(x.id, r.state === 'queued' ? { ...r, retryAt: Date.now() + BUSY_WAIT_MS } : r)
          // La carte repart d'elle-même : le job refusé quitte Créations, où « Réessayer » ferait payer une seconde image.
          if (r.state === 'queued') dismiss(job.id)
          if (r.state === 'failed') notes.push(`${x.name} : ${imageErrorText('busy')}`)
        } else if (job.failure === 'insufficient') {
          broke = true // le serveur a refusé, rien n'est débité : la carte redevient à lancer
          next.set(x.id, { ...x, state: 'idle', jobId: undefined, key: undefined })
        } else {
          const item = { ...x, state: 'failed', error: job.failure, refund: job.refund ?? 0 }
          next.set(x.id, item)
          notes.push(`${x.name} : ${stateText(item)}.`)
        }
      } else if (job.status === 'CANCELED' && !job.cancelPending) {
        next.set(x.id, { ...x, state: 'canceled', refund: job.refund ?? 0 })
      }
    }
    if (!next.size) return
    setProposal((cur) => {
      if (!cur) return cur
      const xs = cur.items.map((x) => (next.has(x.id) && x.jobId === p.items.find((y) => y.id === x.id)?.jobId ? next.get(x.id) : x))
      return { ...cur, items: broke ? unqueue(xs) : xs }
    })
    if (broke) setError(imageErrorText('insufficient'))
    if (notes.length) setStatus(notes.join(' '))
  }, [proposal, jobs, pool]) // eslint-disable-line react-hooks/exhaustive-deps

  // Annonces : « Image 2 sur 4 prête : Awa, jointe comme Image 6. », une fois le numéro connu ; « 4 références prêtes et jointes. » à la fin.
  const tokenOf = (x) => (x.assetId ? attached.find((a) => a.asset?.id === x.assetId)?.token : undefined)
  const wasActive = useRef(false)
  useEffect(() => {
    const p = proposal
    if (!p) { wasActive.current = false; return }
    const launched = p.items.filter((x) => x.state !== 'idle')
    const ready = p.items.filter((x) => x.state === 'ready')
    if (announce.current.length) {
      const waiting = []
      let last = ''
      for (const a of announce.current) {
        const x = p.items.find((y) => y.id === a.id)
        if (!x) continue
        const token = tokenOf(x)
        if (!token && a.tries < 2) { waiting.push({ ...a, tries: a.tries + 1 }); continue }
        last = readyStatus(ready.indexOf(x) + 1, launched.length, { ...x, token })
      }
      announce.current = waiting
      if (last) setStatus(last)
    }
    const flying = batchActive(p.items)
    if (wasActive.current && !flying && ready.length && !announce.current.length) {
      const joined = ready.filter((x) => !x.held && tokenOf(x))
      setStatus(joined.length === launched.length ? doneText(joined.length) : `Lot terminé : ${ready.length} image${ready.length > 1 ? 's' : ''} prête${ready.length > 1 ? 's' : ''} sur ${launched.length}.`)
    }
    wasActive.current = flying
  })

  const setItem = (id, patch) => patchItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)))

  /** « Arrêter les images en attente » : la file locale (rien n'est payé), et les jobs encore IN_QUEUE chez le fournisseur. */
  const stop = () => {
    const p = latest.current.proposal
    if (!p) return
    const { drop, cancel: ids } = stopTargets(p.items, jobs)
    if (drop.length) patchItems((xs) => xs.map((x) => (drop.includes(x.id) && x.state === 'queued' ? { ...x, state: 'canceled', refund: 0 } : x)))
    ids.forEach((id) => cancel(id, { queued: true })) // déjà commencée chez le fournisseur : le serveur la laisse aller au bout
    setStatus(drop.length || ids.length ? 'Images en attente arrêtées.' : 'Les images en création vont jusqu’au bout.')
  }

  /** « Réessayer » une carte en échec ou annulée : payant, comme le lot. */
  const retry = (id) => {
    if (asking.current || !affordable(REF_COST)) return false
    setError('')
    patchItems((xs) => enqueue(xs, [id]))
    return true
  }

  /** « Refaire » une carte prête : la nouvelle image prendra la place (et le numéro) de l'ancienne, qui reste dans Créations. */
  const redo = (id) => {
    const x = latest.current.proposal?.items.find((y) => y.id === id)
    if (asking.current || !x || x.state !== 'ready' || !affordable(REF_COST)) return false
    const att = latest.current.attached.find((a) => a.asset?.id === x.assetId)
    setError('')
    patchItems((xs) => redoItems(xs, id, att?.id))
    return true
  }

  /** « Retirer » : l'image n'est plus jointe (elle reste dans Créations) ; « Joindre » la remet si la place le permet. */
  const remove = (id) => {
    const x = items.find((y) => y.id === id)
    const att = x && attached.find((a) => a.asset?.id === x.assetId)
    if (att) detach(att.id)
  }
  const join = (id) => {
    const x = items.find((y) => y.id === id)
    const asset = x?.assetId && pool.find((a) => a.id === x.assetId)
    if (!asset) return
    if (caps?.references && room <= 0) return setError(`Limite atteinte : ${max} images.`)
    attach([asset])
    setItem(id, { held: undefined }) // jointe : ce que la carte en dit se lit dans la situation (voir `view`)
  }

  /** « Citer ces références dans le plan » : une ligne par image jointe, en tête du plan ; « Annuler » si personne n'y a touché. */
  const lines = hasIn ? [] : castLines(items, attached)
  const cite = () => {
    if (!lines.length) return
    const r = applyCast(text, lines, limit)
    if (r.error) return setError(r.error)
    setError('')
    if (!r.added) return toast?.('Ces références sont déjà citées dans le plan.')
    setText(r.text)
    toast?.('Références citées dans le plan.', { label: 'Annuler', onClick: () => { const before = r.undo(latest.current.text); if (before != null) setText(before) } })
  }

  const close = () => { setProposal(null); setError(''); setStatus('') }

  // Ce que le bloc affiche : chaque carte avec son numéro, son état dans la situation du moment (`cardView`) et sa vignette.
  const view = items.map((x) => ({
    ...cardView(x, { token: x.state === 'ready' ? tokenOf(x) : undefined, hasIn, references: Boolean(caps?.references) }),
    asset: x.assetId ? pool.find((a) => a.id === x.assetId) : undefined,
  }))

  return {
    proposal: proposal && { ...proposal, items: view, stale: proposal.stale || proposal.act !== act },
    check, proposing, propose, opened,
    error, status, max, room, ratio,
    inFlight, launch, stop, retry, redo, remove, join,
    toggle: (id) => patchItems((xs) => xs.map((x) => (x.id === id && x.state === 'idle' ? { ...x, checked: !x.checked } : x))),
    edit: (id, prompt) => setItem(id, { prompt }),
    setLook: (look) => setProposal((p) => p && { ...p, look }),
    canCite: lines.length > 0, cite, close,
  }
}
