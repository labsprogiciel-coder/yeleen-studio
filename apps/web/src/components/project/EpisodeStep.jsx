import { useAssets } from '../../lib/assets.jsx'
import { useShare } from '../../lib/shareDialog.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { logoFor } from '../../lib/modelLogos.js'
import { STILLS_ENGINE } from '@studio/catalog/stills'
import { STILLS, engineOf, videoAsset } from '../../lib/episodeRun.js'
import { downloadAsset } from '../SendToMenu.jsx'

/** Logo d'un modèle proposé : « Images + voix off » prend celui de son modèle d'images (Nano Banana 2). */
export const modelLogo = (m) => logoFor(engineOf(m) === STILLS ? STILLS_ENGINE.image : m.id)

/** Télécharger et partager la vidéo prête d'un épisode (comme un fichier de Ma bibliothèque) ; null sans vidéo. */
export function useEpisodeVideo(e, name) {
  const assets = useAssets()
  const { openShare } = useShare()
  const toast = useToast()
  const asset = videoAsset(e, name)
  if (!asset) return null
  return {
    asset,
    download: () => downloadAsset(assets, asset).catch(() => toast?.('Téléchargement impossible\u00a0: fichier introuvable.')),
    share: () => openShare(asset),
  }
}
