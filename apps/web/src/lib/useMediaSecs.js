// lib/useMediaSecs.js
import { useEffect, useState } from 'react'
/** Durée réelle (au dixième) d'un fichier ou d'une adresse : null tant qu'elle n'est pas lue, NaN si le navigateur ne sait pas la lire. */
export default function useMediaSecs(src, kind = 'audio') {
  const [read, setRead] = useState({ src: null, secs: null })
  useEffect(() => {
    if (!src) return undefined
    const own = typeof src === 'string' ? null : URL.createObjectURL(src)
    const el = document.createElement(kind)
    el.preload = 'metadata'
    el.onloadedmetadata = () => setRead({ src, secs: Math.round(el.duration * 10) / 10 })
    el.onerror = () => setRead({ src, secs: NaN })
    el.src = own ?? src
    return () => { el.onerror = null; el.removeAttribute('src'); if (own) URL.revokeObjectURL(own) }
  }, [src, kind])
  return src && read.src === src ? read.secs : null // jamais la durée du fichier précédent
}
