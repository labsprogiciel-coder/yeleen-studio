/**
 * « Avec cette vidéo » : ce qu'une vidéo terminée peut devenir dans Cinéma (menu de components/SendToMenu.jsx, cible `cinema.video` de
 * lib/handoff.jsx, reprise par pages/Cinema.jsx). Module pur, sans React ni DOM : testé par `node --test` (test/videoActions.test.js).
 */
import { findTool } from '@studio/catalog/tools'

/**
 * Les cinq actions, dans l'ordre du menu. `tool` : l'outil de Cinéma qui s'ouvre ; `task` : le mode de « Références et montage » ;
 * `frame` : c'est cette image de la vidéo qui est jointe, pas la vidéo.
 */
export const VIDEO_ACTIONS = [
  { id: 'refs', icon: 'layers', title: 'Utiliser comme référence', desc: 'Une nouvelle vidéo, dans le même esprit', tool: 'video-refs', task: 'refs' },
  { id: 'frame', icon: 'img', title: 'Dernière image en référence', desc: 'Même décor, mêmes personnages', tool: 'video-refs', task: 'refs', frame: 'last' },
  { id: 'next', icon: 'extend', title: 'Faire la suite', desc: 'Ça continue après la dernière image', tool: 'video-refs', task: 'next' },
  { id: 'edit', icon: 'wand', title: 'Modifier la vidéo', desc: 'Changer le décor, la lumière, un objet', tool: 'video-refs', task: 'edit' },
  { id: 'swap', icon: 'user', title: 'Remplacer un personnage', desc: 'Une photo prend sa place', tool: 'motion-transfer' },
]
export const videoAction = (id) => VIDEO_ACTIONS.find((a) => a.id === id)

const fr = (n) => String(n).replace('.', ',')

/**
 * Les actions proposées pour une vidéo de `secs` secondes. « Remplacer un personnage » n'accepte que certaines durées (celles de l'outil
 * au catalogue) : en dehors, l'action reste lisible, éteinte, et sa description dit pourquoi. Durée inconnue : proposée, le formulaire
 * mesure le fichier.
 */
export function videoActions({ secs } = {}) {
  return VIDEO_ACTIONS.map((a) => {
    const { minSecs = 0, maxSecs = Infinity } = (a.id === 'swap' && findTool(a.tool)) || {}
    if (!(secs > 0) || (secs >= minSecs && secs <= maxSecs)) return a
    return { ...a, disabled: true, desc: `De ${minSecs} à ${maxSecs} s : celle-ci dure ${fr(secs)} s` }
  })
}

const PLACEHOLDER = {
  next: 'Ce qui se passe ensuite.',
  edit: 'Ce qui doit changer : le décor, la lumière, un objet.',
}
/**
 * L'invite du champ de texte de « Références et montage » selon le mode (`task`). `token` : la pièce que le menu vient de joindre
 * (« Vidéo 1 », « Image 1 »), citée dans l'invite. null : l'invite habituelle.
 */
export const taskPlaceholder = (task, token) => PLACEHOLDER[task] ?? (token ? `La nouvelle scène. @ pour citer ${token}.` : null)
