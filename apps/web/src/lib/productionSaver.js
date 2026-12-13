/**
 * Moteur d'enregistrement d'une production (sans React, testé à part) : lib/useProduction.js n'en est que l'habillage.
 *
 * - `load()` : la plus récente du `kind` ; aucune, un brouillon vide (défauts du `kind`) créé seulement à la première modification.
 *   Une copie de secours laissée par la page précédente (voir plus bas) est réappliquée si le serveur n'a pas bougé depuis.
 * - `update(fn)` : `fn(doc)` rend le nouveau { title, data } ; l'envoi part `delay` ms après la dernière modification, avec la
 *   version (`rev`) que l'on modifie. Une seule requête à la fois : ce qui change pendant un envoi part juste après.
 * - 409 `conflict` : la version citée n'est plus la version stockée. Deux cas :
 *   · notre propre écriture (sa réponse s'est perdue, réseau coupé après l'écriture ; ou l'envoi de secours de la fermeture) : le
 *     contenu stocké est l'un de ceux que l'on a envoyés (`sent`). On prend sa version et on renvoie ce qui attend, sans rien perdre
 *     ni rien annoncer ;
 *   · vrai conflit (un autre onglet, un autre appareil) : la version du serveur remplace celle de l'écran, `on.conflict()` l'annonce.
 * - Panne (réseau, refus) : l'état le dit, la modification reste en attente et repart au prochain changement ou à la fermeture ;
 *   jamais de nouvel essai tout seul (pas de requêtes en boucle). Une création restée sans réponse est d'abord cherchée (la plus
 *   récente, si son contenu est l'un des nôtres) avant d'en lancer une autre : pas de doublon.
 * - `hide()` (pagehide, onglet caché) : vide la file en keepalive (l'envoi survit à la page). Si un PATCH est déjà en route, un
 *   second part aussitôt en citant la version qu'il produira (rev + 1) : arrivé après lui, il passe ; avant, il prend un 409 sans
 *   suite. Et tant que tout n'est pas confirmé, une copie de secours locale ({ id, rev, title, data }) est gardée pour la page suivante.
 *
 * `on` : { doc(doc), id(id), save(state, error), load(state), conflict() } ; `save` : 'new' | 'pending' | 'saving' | 'saved' | 'error'.
 * `ops` : { list, get, create, save } (lib/productions.js) ; `backup` : pendingBackup() ; `timers` : { setTimeout, clearTimeout }.
 */
import { normalizeProductionData, normalizeTitle } from './productions.js'

/** Attente après la dernière modification avant d'enregistrer (ms). */
export const SAVE_DELAY = 800
export const PENDING_KEY = 'studio.productions.pending.v1'
const SENT_KEPT = 8 // contenus envoyés dont on attend encore de savoir s'ils sont écrits (reconnaissance de nos propres écritures)

/** Empreinte d'un contenu, après la même normalisation que l'API : deux contenus égaux pour le serveur ont la même. */
export const contentKey = (kind, title, data) => JSON.stringify([normalizeTitle(title), normalizeProductionData(kind, data)])

/**
 * Copie de secours reprise au chargement ? `backup` : { id, rev, title, data } (rev : dernière version confirmée quand elle a été
 * prise, 0 pour un brouillon) ; `latest` : la production la plus récente (ou null). Oui si le serveur n'a pas bougé depuis, sinon
 * de notre seul envoi en route (rev + 1), et que son contenu diffère. Une production plus récente d'ailleurs l'emporte : copie oubliée.
 */
export function shouldRestore(kind, backup, latest) {
  if (!backup) return false
  if (latest && contentKey(kind, latest.title, latest.data) === contentKey(kind, backup.title, backup.data)) return false
  if (!latest) return backup.id == null
  if (backup.id != null && backup.id !== latest.id) return false
  return latest.rev <= (backup.rev ?? 0) + 1
}

/** Copie de secours dans le navigateur (une par `kind`), try/catch partout : stockage refusé, elle n'existe simplement pas. */
export function pendingBackup(storage = browserStorage()) {
  const all = () => { try { const v = JSON.parse(storage?.getItem(PENDING_KEY) ?? 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} } }
  const put = (v) => { try { if (Object.keys(v).length) storage?.setItem(PENDING_KEY, JSON.stringify(v)); else storage?.removeItem(PENDING_KEY) } catch { /* plein ou refusé */ } }
  return {
    read: (kind) => { const b = all()[kind]; return b && typeof b === 'object' && Number.isSafeInteger(b.rev) ? b : null },
    keep: (kind, b) => put({ ...all(), [kind]: b }),
    drop: (kind) => { const v = all(); if (Object.hasOwn(v, kind)) { delete v[kind]; put(v) } },
  }
}
function browserStorage() {
  try { return globalThis.localStorage ?? null } catch { return null }
}

export function productionSaver(kind, { ops, backup = pendingBackup(), delay = SAVE_DELAY, timers = globalThis, on = {} } = {}) {
  const s = {
    id: null, rev: 0, doc: { title: '', data: normalizeProductionData(kind) }, seq: 0, saved: 0, timer: null,
    inflight: null, inflightRev: null, inflightSeq: 0, again: false, loaded: false, loadSeq: 0, sent: new Map(), spare: 0,
    spareReq: null, createLost: false,
  }
  const tell = (name, ...a) => on[name]?.(...a)
  const status = (state, err = null) => tell('save', state, err)
  const settle = () => status(s.saved === s.seq ? 'saved' : 'pending')
  const stopTimer = () => { timers.clearTimeout(s.timer); s.timer = null }
  const remember = (title, data, seq) => {
    const k = contentKey(kind, title, data)
    s.sent.delete(k)
    s.sent.set(k, seq)
    if (s.sent.size > SENT_KEPT) s.sent.delete(s.sent.keys().next().value)
  }
  // Une version confirmée (réponse, ou notre écriture reconnue dans un conflit) : la révision ne recule jamais pour un même id.
  const took = (p, seq) => {
    if (p.id !== s.id || p.rev >= s.rev) { s.id = p.id; s.rev = p.rev }
    s.saved = Math.max(s.saved, seq)
    tell('id', s.id)
    if (s.saved === s.seq) backup.drop(kind)
  }
  // Version du serveur à l'écran (chargement, vrai conflit) : tout ce qui attendait est remplacé.
  const adopt = (p) => {
    s.id = p.id
    s.rev = p.rev
    s.doc = { title: normalizeTitle(p.title), data: normalizeProductionData(kind, p.data) }
    s.saved = s.seq
    s.sent.clear()
    stopTimer()
    tell('doc', s.doc)
    tell('id', p.id)
  }
  const schedule = () => { stopTimer(); s.timer = timers.setTimeout(() => { s.timer = null; flush() }, delay) }

  // Envoi de secours à la fermeture, pendant qu'un PATCH est en route : il cite la version que ce PATCH produira.
  const spare = () => {
    if (s.inflightRev == null || s.seq === s.inflightSeq || s.spare === s.seq) return
    const seq = s.spare = s.seq
    const { title, data } = s.doc
    remember(title, data, seq)
    let req
    try { req = ops.save(s.id, { rev: s.inflightRev + 1, title, data }, { keepalive: true }) } catch (e) { req = Promise.reject(e) }
    s.spareReq = req.then((p) => { took(p, seq); if (!s.inflight) settle() }, () => { /* arrivé avant l'autre, ou perdu : l'envoi normal suit */ })
      .finally(() => { s.spareReq = null })
  }
  // Création dont la réponse s'est perdue : la production existe peut-être déjà. Avant d'en créer une autre, la plus récente est
  // relue ; si son contenu est l'un des nôtres, c'est la nôtre (on la reprend, pas de doublon).
  const recover = async () => {
    const [last] = await ops.list(kind)
    const p = last ? await ops.get(last.id) : null
    const own = p ? s.sent.get(contentKey(kind, p.title, p.data)) : null
    if (own != null) took(p, own)
    s.createLost = false
  }
  // Ce qui attend repart : après le secours de la fermeture s'il est encore en route (il porte peut-être déjà la dernière frappe).
  const resume = () => {
    if (s.saved === s.seq || s.timer || s.inflight) return
    if (s.spareReq) s.spareReq.then(resume)
    else flush()
  }

  function flush({ keepalive = false } = {}) {
    stopTimer()
    if (s.inflight) { s.again = true; if (keepalive) spare(); return s.inflight } // repart à la fin de l'envoi en cours
    if (!s.loaded || s.saved === s.seq) return Promise.resolve()
    const seq = s.seq
    const { title, data } = s.doc
    remember(title, data, seq)
    status('saving')
    // Aucune attente avant l'appel : à la fermeture de la page, la requête (ou l'écriture locale) part tout de suite.
    const send = () => {
      if (s.saved >= seq) return { id: s.id, rev: s.rev } // la création retrouvée porte déjà ce contenu
      return s.id ? ops.save(s.id, { rev: s.rev, title, data }, { keepalive }) : ops.create(kind, { title, data })
    }
    const patch = s.id != null
    let req
    try { req = !patch && s.createLost ? recover().then(send) : Promise.resolve(send()) } catch (e) { req = Promise.reject(e) }
    s.inflightRev = patch ? s.rev : null
    s.inflightSeq = seq
    s.inflight = req.then((p) => {
      took(p, seq)
      settle()
    }, (e) => {
      const code = e?.status ?? 0
      const p = e?.body?.production
      if (code === 409 && e.body?.error === 'conflict' && p) {
        const own = s.sent.get(contentKey(kind, p.title, p.data))
        if (own != null) { took(p, own); s.again = true; settle() } // notre écriture, sa réponse perdue : on reprend à sa version
        else { adopt(p); status('saved'); tell('conflict') }
      } else if (code === 404 && s.id) {
        // Supprimée ailleurs : la modification en attente la recrée (une seule fois, à la suite).
        s.id = null
        s.rev = 0
        s.again = true
      } else {
        if (!patch && code === 0) s.createLost = true
        status('error', code === 0 ? 'unreachable' : e?.body?.error ?? `http_${code}`)
      }
    }).finally(() => {
      s.inflight = null
      s.inflightRev = null
      if (s.again) { s.again = false; resume() }
    })
    return s.inflight
  }

  function update(fn) {
    if (!s.loaded) return
    const next = fn(s.doc)
    if (!next || next === s.doc) return
    s.doc = next
    s.seq++
    tell('doc', next)
    if (!s.inflight) status('pending')
    schedule()
  }

  async function load() {
    const mine = ++s.loadSeq // seul le dernier chargement compte (double montage en développement, « Réessayer »)
    tell('load', 'loading')
    try {
      const [last] = await ops.list(kind)
      const p = last ? await ops.get(last.id) : null
      if (mine !== s.loadSeq) return
      if (p) adopt(p)
      const b = backup.read(kind)
      s.loaded = true
      if (shouldRestore(kind, b, p)) {
        // Modifications de la page précédente jamais confirmées : reprises par-dessus, puis enregistrées comme une frappe.
        s.doc = { title: normalizeTitle(b.title), data: normalizeProductionData(kind, b.data) }
        s.seq++
        tell('doc', s.doc)
        status('pending')
        schedule()
      } else {
        if (b) backup.drop(kind)
        status(p ? 'saved' : 'new')
      }
      tell('load', 'ready')
    } catch {
      if (mine === s.loadSeq) tell('load', 'failed')
    }
  }

  /** Fermeture de la page ou onglet caché : envoi keepalive, et copie de secours tant que tout n'est pas confirmé. */
  function hide() {
    if (!s.loaded) return
    flush({ keepalive: true })
    if (s.saved !== s.seq) backup.keep(kind, { id: s.id, rev: s.rev, title: s.doc.title, data: s.doc.data })
  }

  /** Démontage : les chargements en cours sont oubliés, ce qui attend part quand même. */
  function stop() {
    s.loadSeq++
    return flush()
  }

  return { load, update, flush, hide, stop, doc: () => s.doc, state: s }
}
