import { useEffect, useRef } from 'react'

/**
 * « Nouvelle vidéo », « Nouvelle image » : `clear` vide le formulaire à chaque changement de `fresh` (un compteur), jamais à son ouverture.
 * Rend `kept()` : la demande est-elle encore celle de ce rendu ? Un fichier lu trop tard ne va pas dans la suivante.
 */
export default function useFresh(fresh, clear) {
  const seen = useRef(fresh)
  useEffect(() => {
    if (seen.current === fresh) return
    seen.current = fresh
    clear()
  }, [fresh]) // eslint-disable-line react-hooks/exhaustive-deps
  return () => seen.current === fresh
}
