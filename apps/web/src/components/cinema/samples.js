import { useEffect, useRef, useState } from 'react'
import { AUDIO_STARTS } from '../../lib/audioModels.js'

/**
 * Extraits à écouter des sons à refaire (lib/audioModels.js) : un fichier `src/assets/audio/<identifiant>.mp3` par tuile, chargé au clic.
 * Une tuile sans fichier n'a pas de bouton d'écoute ; sans aucun fichier, l'onglet Audio garde les modèles vidéo (voir Showcase).
 */
const FILES = import.meta.glob('../../assets/audio/*.mp3', { query: '?url', import: 'default', eager: true })
const URLS = Object.fromEntries(Object.entries(FILES).map(([p, url]) => [p.split('/').pop().replace(/\.mp3$/, ''), url]))

export const sampleOf = (id) => URLS[id] ?? null
export const voiceSample = (voice) => sampleOf(`au-voix-${voice.toLowerCase()}`)
export const HAS_SAMPLES = AUDIO_STARTS.some((m) => sampleOf(m.id))

/**
 * Un seul extrait à la fois : `now` = { id, secs } (`secs` : sa durée, connue une fois lu) ou null ; `toggle(id)` lance ou arrête ; `stop()`.
 * `onFail` : extrait illisible (connexion coupée).
 */
export function useSamples(onFail) {
  const [now, setNow] = useState(null)
  const el = useRef(null)
  const stop = () => {
    const a = el.current
    el.current = null
    if (a) { a.onended = a.onplaying = a.onerror = null; a.pause(); a.removeAttribute('src') }
    setNow(null)
  }
  const toggle = (id) => {
    const same = now?.id === id
    stop()
    if (same) return
    const a = new window.Audio(sampleOf(id))
    const fail = () => { if (el.current === a) { stop(); onFail?.() } }
    el.current = a
    a.onended = stop
    a.onplaying = () => setNow({ id, secs: Number.isFinite(a.duration) ? a.duration : 0 })
    a.onerror = fail
    setNow({ id, secs: 0 })
    a.play().catch(fail)
  }
  useEffect(() => () => { el.current?.pause(); el.current = null }, [])
  return { now, toggle, stop }
}
