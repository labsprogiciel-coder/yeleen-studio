import { durationOptions } from '@studio/catalog'

/**
 * Réglages de départ d'un modèle vidéo (`caps`), comme à l'ouverture du panneau : 5 s, 720p, format automatique ou 16:9, son, 25 i/s, ou ce
 * que le modèle a de plus proche. Servent à « Nouvelle vidéo » (lib/useGenSettings.js `reset`). Sans React, testés par test/genDefaults.test.js.
 */
export function genDefaults(caps) {
  const pick = (list, ...wanted) => (Array.isArray(list) && list.length ? wanted.find((v) => list.includes(v)) ?? list[0] : wanted.at(-1))
  const res = caps?.resolutions ? pick(caps.resolutions, '720p', '768p') : '720p'
  const fps = pick(caps?.fps, 25)
  const ratio = pick(caps?.ratios, 'auto', '16:9')
  const secs = caps ? durationOptions(caps, res, fps) : []
  const dur = secs.length ? secs.reduce((a, b) => (Math.abs(b - 5) < Math.abs(a - 5) ? b : a)) : 5
  return { plans: [{ text: '', dur }], res, ratio, sound: true, fps, camera: 'none', refs: {} }
}
