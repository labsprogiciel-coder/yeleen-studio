import { useEffect, useLayoutEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuthState } from '../lib/auth.jsx'
import { BOOT_PATHS, holdBoot, settleBoot } from '../lib/boot.js'

/** Garde la forme du studio à l'écran tant que ce composant est là, sur ses adresses. Dès l'affichage (layout) : pas de trou entre deux attentes. */
export function useBootHold() {
  const { pathname } = useLocation()
  const { enabled, signedIn } = useAuthState()
  const studio = BOOT_PATHS.test(pathname)
  const inside = !enabled || signedIn
  useLayoutEffect(() => (studio ? holdBoot(inside) : undefined), [studio, inside])
}

/** Écran pas encore là (connexion ou code en route) : le fond seul ou, pour le studio, sa forme (lib/boot.js). */
export default function RouteFallback() {
  useBootHold()
  return <div className="route-fallback" />
}

/** À côté de l'application (main.jsx) : la forme du studio s'efface dès le premier affichage si rien ne la retient. */
export function BootEnd() {
  useEffect(settleBoot, [])
  return null
}
