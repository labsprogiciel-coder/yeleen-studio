/**
 * Écran d'un outil image ou vidéo de Cinéma (panneau de la demande, puis résultat) : les mots, les générations de l'outil, les
 * miniatures. Modules sans React, testés par test/toolScreen.test.js.
 */

import { percentText } from './progress.js'

/** Mots du résultat selon ce que l'outil rend : une image créée d'un texte, une vidéo, une photo retouchée. */
export const WORDS = {
  image: { empty: 'Ton image s’affichera ici.', busy: 'Ton image se prépare', many: 'Tes images se préparent', add: 'Nouvelle image', strip: 'Images', one: 'Image', gone: 'Image supprimée' },
  video: { empty: 'Ta vidéo s’affichera ici.', busy: 'Ta vidéo se prépare', many: 'Ta vidéo se prépare', add: 'Nouvelle vidéo', strip: 'Vidéos', one: 'Vidéo', gone: 'Vidéo supprimée' },
  photo: { empty: 'Ta photo s’affichera ici.', busy: 'Ta photo se prépare', many: 'Tes photos se préparent', add: 'Nouvelle photo', strip: 'Photos', one: 'Photo', gone: 'Photo supprimée' },
}

const VIDEO_SCREENS = ['video-gen', 'video-refs', 'modify-video']

/** Famille de l'écran d'un outil (`image`, `video`, `photo`), ou `null` s'il garde l'écran d'avant (audio, projets, modèles). `output` : ce que rend l'outil du catalogue. */
export function screenFamily(tool, output) {
  if (tool === 'image') return 'image'
  if (VIDEO_SCREENS.includes(tool)) return 'video'
  return output === 'image' ? 'photo' : output === 'video' ? 'video' : null
}

const CTA = {
  'video-gen': 'Générer la vidéo',
  'modify-video': 'Modifier la vidéo',
  editor: 'Modifier l’image',
  'product-photo': 'Créer la photo',
  'remove-background': 'Supprimer l’arrière-plan',
  upscaler: 'Améliorer la photo',
  'photo-restore': 'Restaurer la photo',
  speak: 'Faire parler la photo',
  'video-extend': 'Prolonger la vidéo',
  'video-reframe': 'Recadrer la vidéo',
  'motion-transfer': 'Remplacer le personnage',
  'object-swap': 'Remplacer l’objet',
}

/** Le bouton orange dit ce qu'il fait : « Générer 4 images », « Générer la suite »… `task` : le mode de « Références et montage ». */
export function ctaLabel(tool, { count = 1, task = 'refs' } = {}) {
  if (tool === 'image') return count > 1 ? `Générer ${count} images` : 'Générer l’image'
  if (tool === 'video-refs') return task === 'next' ? 'Générer la suite' : task === 'edit' ? 'Modifier la vidéo' : 'Générer la vidéo'
  return CTA[tool] ?? 'Générer'
}

/** Titre et exemple du champ de texte. */
export function askText(tool, task = 'refs') {
  if (tool === 'image') return { title: 'Décris ton image', placeholder: 'Le sujet, le décor, la lumière.' }
  if (task === 'next') return { title: 'Décris la suite', placeholder: 'Ce qui se passe ensuite.' }
  if (task === 'edit') return { title: 'Décris le changement', placeholder: 'Ce qui doit changer : le décor, la lumière, un objet.' }
  return { title: 'Décris ta scène', placeholder: 'Ce qui se passe, le décor, l’ambiance.' }
}

const active = (j) => j.status === 'IN_QUEUE' || j.status === 'IN_PROGRESS'

/**
 * Générations de l'écran, de la plus ancienne à la plus récente. Un outil du catalogue montre les siennes (`ids` : ses variantes) ;
 * les générateurs, toutes celles de leur type qui ne viennent pas d'un outil.
 */
export function screenJobs(jobs, family, ids = null) {
  const kind = family === 'video' ? 'video' : 'image'
  return jobs.filter((j) => {
    if (j.kind !== kind) return false
    const live = j.spec?.live
    return ids ? live?.kind === 'tool' && ids.includes(live.modelId) : live?.kind !== 'tool'
  })
}

/**
 * Miniatures de la bande : une par image demandée tant que la génération tourne, une par fichier une fois prête, une seule pour un échec
 * ou un arrêt. `byJob(key)` rend les fichiers d'une génération. La clé ne change pas quand l'image se termine : la miniature regardée le reste.
 */
export function screenItems(jobs, byJob) {
  return jobs.flatMap((job) => {
    if (active(job)) return Array.from({ length: Math.max(1, job.count ?? 1) }, (_, i) => ({ key: `${job.id}:${i}`, job, asset: null, state: 'run' }))
    if (job.status !== 'COMPLETED') return [{ key: `${job.id}:0`, job, asset: null, state: 'fail' }]
    const files = byJob(job.key)
    return (files.length ? files : [null]).map((asset, i) => ({ key: `${job.id}:${asset?.origin?.index ?? i}`, job, asset, state: 'ok' }))
  })
}

/** Place d'une miniature de la même génération que celle regardée (`key`), disparue de la bande quand son lot a échoué ou s'est arrêté ; -1 sinon. */
export const shownAgain = (items, key) => items.findIndex((x) => x.state === 'fail' && key.startsWith(`${x.job.id}:`))

/** Lien de l'en-tête, sur la demande : l'avancement de la dernière génération qui tourne (« 64 % »), sinon « 1 prête », « 3 prêtes » ; rien s'il n'y a rien à voir. */
export function screenBadge(items) {
  const run = items.findLast((x) => x.state === 'run')
  if (run) return percentText(run.job.progress ?? 0)
  const n = items.filter((x) => x.state === 'ok').length
  if (n) return `${n} prête${n > 1 ? 's' : ''}`
  return items.length ? 'Voir' : ''
}

/** « Ta demande », en une ligne : le modèle ou l'outil, la qualité, le prix payé, puis le texte. `price` met le nombre en forme. */
export function demandLine(job, price = String) {
  const live = job.spec?.live ?? {}
  const quality = live.resolution ?? live.inputs?.resolution
  const text = (job.prompt ?? '').trim()
  const head = [job.title, quality, `${price(job.cost)} cauris`].filter(Boolean).join(', ')
  return text && text !== job.title ? `${head}. ${text}` : head
}

/**
 * « Refaire » relance l'image regardée, pas le lot : une demande de plusieurs images repart pour une seule, à son prix (`unit`, calculé par
 * l'appelant d'après le catalogue). Le reste (vidéo, outil, image seule) repart tel quel.
 */
export function redoSpec(job, unit) {
  const spec = job.spec
  if (spec.live?.kind !== 'image' || !((spec.count ?? 1) > 1) || unit == null) return spec
  return { ...spec, count: 1, cost: unit, meta: spec.meta?.replace(/^\d+ × /, '1 × '), live: { ...spec.live, count: 1 }, ...(spec.draft && { draft: { ...spec.draft, count: 1 } }) }
}

/** Taille écrite sur une photo agrandie (« HD », « 2K », « 4K ») ; `options` : celles du champ « Taille » de l'outil. */
export function sizeBadge(job, options = []) {
  const live = job.spec?.live
  if (live?.modelId !== 'upscaler') return ''
  return (options.find((o) => o.id === live.inputs?.target) ?? options[0])?.label ?? ''
}
