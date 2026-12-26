import { useCallback, useEffect, useState } from 'react'

/**
 * Chargement : la forme du contenu, en blocs gris qui respirent (`.sk`, styles/skeleton.css), à la taille de ce qui arrive pour que rien
 * ne bouge. Toujours muet pour les lecteurs d'écran : l'écran qui charge le dit une fois, dans une zone role="status".
 *
 * <Sk h={50} r={12} />  <Sk w="60%" h={12} />
 */
export function Sk({ w, h, r, className = '', style }) {
  return <span className={`sk${className ? ` ${className}` : ''}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />
}

/**
 * Image avec un bloc gris à sa place tant qu'elle n'est pas là, puis un court fondu (aucun si elle est déjà en cache). Son parent est
 * positionné et découpe ce qui dépasse. Image introuvable : le bloc s'efface, le fond du parent reste.
 */
export function SkImg({ className = '', alt = '', ...img }) {
  const [state, setState] = useState('wait') // 'wait' | 'in' (vient d'arriver : fondu) | 'on' (déjà là)
  const ref = useCallback((el) => { if (el?.complete && el.naturalWidth) setState((s) => (s === 'wait' ? 'on' : s)) }, [])
  const on = () => setState((s) => (s === 'wait' ? 'in' : s))
  const cls = [className, state === 'wait' ? 'sk-off' : state === 'in' ? 'sk-in' : ''].filter(Boolean).join(' ')
  return (
    <>
      {state === 'wait' && <Sk className="sk-fill" />}
      <img {...img} ref={ref} alt={alt} className={cls || undefined} onLoad={on} onError={on} />
    </>
  )
}

/**
 * Vidéo muette d'une vignette : le bloc gris derrière elle jusqu'à ses premières données. `onSuspend` : le navigateur a fini de lire ce
 * qu'il voulait (économie de données) ; le bloc ne respire pas sans fin derrière une vidéo qui n'ira pas plus loin.
 */
export function useSkVideo() {
  const [on, setOn] = useState(false)
  const done = () => setOn(true)
  return [!on && <Sk className="sk-fill" />, { onLoadedData: done, onSuspend: done, onError: done }]
}

/** Vrai pendant l'arrivée du contenu, juste après `loading` : de quoi poser le fondu (`sk-in`) une seule fois. */
export function useArrival(loading) {
  const [was, setWas] = useState(loading)
  const [on, setOn] = useState(false)
  if (was !== loading) { setWas(loading); setOn(was && !loading) } // pendant le rendu : pas d'image sans le fondu
  useEffect(() => {
    if (!on) return undefined
    const t = setTimeout(() => setOn(false), 400)
    return () => clearTimeout(t)
  }, [on])
  return on
}
