import { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState } from 'react'

/**
 * « Partager » est une fenêtre : le menu d'un résultat (components/SendToMenu.jsx) et la bibliothèque appellent `openShare(asset)`.
 * Son code n'est chargé qu'à la première ouverture.
 */
const ShareDialog = lazy(() => import('../components/ShareDialog.jsx'))

const Ctx = createContext({ openShare: () => {} })
export const useShare = () => useContext(Ctx)

export function ShareDialogProvider({ children }) {
  const [asset, setAsset] = useState(null)
  const openShare = useCallback((a) => setAsset({ ...a }), []) // nouvel objet : rouvrir le même fichier relance la fenêtre
  const close = useCallback(() => setAsset(null), [])
  const value = useMemo(() => ({ openShare }), [openShare])
  return (
    <Ctx.Provider value={value}>
      {children}
      {asset && <Suspense fallback={null}><ShareDialog asset={asset} onClose={close} /></Suspense>}
    </Ctx.Provider>
  )
}
