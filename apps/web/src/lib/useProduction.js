import { useCallback, useEffect, useRef, useState } from 'react'
import { createProduction, getProduction, listProductions, saveProduction } from './productions.js'
import { SAVE_DELAY, productionSaver } from './productionSaver.js'

export { SAVE_DELAY }
/** Annonce d'un vrai conflit : une autre fenêtre ou un autre appareil a enregistré entre-temps. */
export const CONFLICT_TEXT = 'Modifié ailleurs : version la plus récente rechargée.'
const OPS = { list: listProductions, get: getProduction, create: createProduction, save: saveProduction }

/**
 * Dernière production d'un `kind` du compte, modifiable et enregistrée toute seule. Les règles (brouillon, envoi différé, conflits,
 * réponses perdues, fermeture de la page, copie de secours) sont dans lib/productionSaver.js ; ici, l'état React et les événements.
 *
 * Rend { load: 'loading' | 'ready' | 'failed', retry, doc: { title, data }, update, flush, sync, id,
 *        save: 'new' | 'pending' | 'saving' | 'saved' | 'error', error: null | 'unreachable' | code de l'API,
 *        outcome: null | { state: 'saved' | 'error', error } }.
 * `save` suit chaque étape (« Enregistrement… ») ; `outcome` est la dernière issue connue (un envoi réussi ou raté, ou la version
 * chargée) : il ne bouge pas pendant la frappe ni pendant un envoi, de quoi annoncer l'état aux lecteurs d'écran sans les tromper.
 * `conflicts()` : combien de fois la version d'un autre appareil a remplacé celle de l'écran (à comparer avant et après `sync`).
 * `sync()` : enregistre tout de suite et rend l'id de la production une fois tout confirmé (null sinon), avant une action du serveur.
 */
export default function useProduction(kind, { delay = SAVE_DELAY, onConflict, ops = OPS } = {}) {
  const alive = useRef(false)
  const conflict = useRef(onConflict)
  conflict.current = onConflict
  const sets = useRef({})
  const r = useRef(null)
  if (!r.current) {
    const live = (name) => (...a) => { if (alive.current) sets.current[name]?.(...a) }
    r.current = productionSaver(kind, {
      ops, delay,
      on: { doc: live('doc'), id: live('id'), save: live('save'), load: live('load'), conflict: () => { if (alive.current) conflict.current?.() } },
    })
  }
  const saver = r.current
  const [doc, setDoc] = useState(saver.doc)
  const [load, setLoad] = useState('loading')
  const [save, setSave] = useState('new')
  const [error, setError] = useState(null)
  const [outcome, setOutcome] = useState(null)
  const [id, setId] = useState(null)
  sets.current = {
    doc: setDoc, id: setId, load: setLoad,
    save: (state, err) => {
      setSave(state)
      setError(err)
      if (state === 'saved' || state === 'error') setOutcome((o) => (o?.state === state && o.error === err ? o : { state, error: err }))
      else if (state === 'new') setOutcome(null)
    },
  }

  const update = useCallback((fn) => saver.update(fn), [saver])
  const flush = useCallback((o) => saver.flush(o), [saver])
  const sync = useCallback(() => saver.sync(), [saver])
  const conflicts = useCallback(() => saver.state.conflicts, [saver])
  const retry = useCallback(() => saver.load(), [saver])

  useEffect(() => {
    alive.current = true
    if (!saver.state.loaded) saver.load()
    const onHide = () => saver.hide()
    const onVisibility = () => { if (document.visibilityState === 'hidden') onHide() }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
      alive.current = false
      saver.stop() // démontage (retour aux outils, changement de page) : ce qui attend part quand même
    }
  }, [saver])

  return { load, retry, doc, update, flush, sync, conflicts, save, error, outcome, id }
}
