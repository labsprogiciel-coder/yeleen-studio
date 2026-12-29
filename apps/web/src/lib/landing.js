/**
 * Accueil public : ce que la page montre (modèles d'IA, mosaïque, tarifs, questions), tiré du catalogue. Aucun prix ni aucune
 * promesse écrits à la main : coûts des modèles, packs et opérateurs viennent des mêmes sources que l'API.
 * Sans React ni navigateur (testé par node --test) : les vignettes (PREVIEW, des imports d'images) sont jointes dans la page.
 */
import { IMAGE_MODELS, VIDEO_MODELS } from '@studio/catalog'
import { PACKS } from '@studio/catalog/packs'
import { RECIPES, recipeById, recipeCost } from '@studio/catalog/recipes'

export const fcfa = (n) => n.toLocaleString('fr-FR')
// Même écriture que jetons() de lib/jobs.jsx (un fichier .jsx, que node --test ne lit pas) : « 45,7 », « 5,4 ».
const num = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
export const cauris = (n) => `${num(n)} cauri${n >= 2 ? 's' : ''}`

// Les deux modèles qui donnent une image ; tous les autres donnent une vidéo.
const IMAGE_IDS = ['wf-logo_maker', 'wf-replace-anything']
export const isVideo = (id) => !IMAGE_IDS.includes(id)
export const VIDEOS = RECIPES.filter((r) => isVideo(r.id))

const ref = { video: recipeCost('wf-photo-to-video'), logo: recipeCost('wf-logo_maker') }
/** Ce que vaut un pack, en lancements de vrais modèles (pas en moyennes) ; le plus petit se dit en logos. */
export const usage = (n) => {
  const videos = Math.floor(n / ref.video)
  const logos = Math.floor(n / ref.logo)
  return videos ? `≈ ${fcfa(videos)} vidéo${videos > 1 ? 's' : ''} ou ${fcfa(logos)} logos` : `≈ ${fcfa(logos)} logos ou retouches`
}
/** Le plus petit pack qui paie ce modèle d'un coup (undefined si aucun n'y suffit). */
export const packFor = (cost) => PACKS.find((p) => p.jetons >= cost)
/** Prix d'un cauri dans ce pack, arrondi au franc. */
export const perCauri = (pack) => Math.round(pack.fcfa / pack.jetons)

// Packs de cauris : paiement ponctuel par Mobile Money, sans abonnement. Le prix affiché est celui que l'API encaisse.
// « Meilleur prix » : le cauri y est le moins cher (vérifié par les tests), pas une popularité qu'on ne mesure pas.
export const PACK_INFO = {
  decouverte: { name: 'Découverte', sub: 'Pour essayer un logo ou une retouche' },
  createur: { name: 'Créateur', sub: 'Pour vos vidéos de la semaine' },
  studio: { name: 'Studio', sub: 'Pour créer tous les jours', tag: 'Meilleur prix' },
}
export const PERKS = ['Tous les modèles du studio', 'Cauris sans date d’expiration', 'Remboursés si une génération échoue']

/** Phrase du crédit offert, ou null tant qu'il est à 0 (la page n'en parle pas). */
export const welcomeText = (n) => (n > 0 ? `${cauris(n)} offert${n >= 2 ? 's' : ''} à l’inscription` : null)

/**
 * Visiteur venu de TikTok : `utm_source=tiktok` dans l'adresse, ou dans la première source gardée par ce navigateur (`touch`,
 * lib/share.js). L'accueil lui montre alors la première image pour TikTok (TIKTOK_HERO) : scène animée, depuis le téléphone.
 */
export function fromTiktok(search, touch) {
  let source = null
  try { source = new URLSearchParams(search ?? '').get('utm_source') } catch { /* adresse illisible : la première source décide */ }
  return [source, touch?.source].some((s) => typeof s === 'string' && s.trim().toLowerCase() === 'tiktok')
}
/** Première image pour TikTok : un titre qui dit ce qu'on fait et où, et une phrase (sur téléphone, la barre de création seule). */
export const TIKTOK_HERO = {
  title: 'Créez une scène animée, même depuis votre téléphone.',
  sub: 'Décrivez votre idée en une phrase : le studio en fait une vidéo à poster sur TikTok. Le prix s’affiche avant de lancer.',
}

/**
 * Barre de création des visiteurs TikTok, sur téléphone : l'exemple montré tant que rien n'est écrit (demande, emplacement d'envoi),
 * avec la sortie et le prix du vrai modèle.
 */
const TIKTOK_EXAMPLE = { id: 'wf-replace-anything', slot: 'Photo', prompt: 'Remplacez le sac sur la table par un sac en cuir rouge' }
export const tiktokExample = () => ({ ...TIKTOK_EXAMPLE, mode: isVideo(TIKTOK_EXAMPLE.id) ? 'video' : 'image', cost: recipeCost(TIKTOK_EXAMPLE.id) })

/** Modèles d'IA de la bande « Avec les derniers modèles » : leur nom vient du catalogue ; un modèle retiré du catalogue disparaît de la bande. */
export const AI_MODEL_IDS = ['nano-banana-pro', 'seedance-2-5', 'kling-4-5', 'krea-3', 'h3-max', 'h3-max-turbo']
export const aiModels = () => AI_MODEL_IDS
  .map((id) => [...IMAGE_MODELS, ...VIDEO_MODELS].find((m) => m.id === id))
  .filter(Boolean)
  .map(({ id, name }) => ({ id, name }))

/** Mosaïque des modèles : quatre colonnes de deux tuiles (une haute, une basse), toutes avec une vignette et leur prix. */
export const MOSAIC = [
  ['wf-photo-to-video', 'wf-fan-cam'],
  ['wf-replace-anything', 'wf-fal-vton'],
  ['wf-weather', 'wf-logo_maker'],
  ['wf-kling-multi-shot-creator', 'wf-city-journey'],
]
export const mosaicColumns = () => MOSAIC.map((col) => col.map((id) => ({ id, name: recipeById(id).name, cost: recipeCost(id) })))

/** « Ce que coûte une création » : du moins cher au plus cher, avec le plus petit pack qui le paie. */
const COST_IDS = ['wf-logo_maker', 'wf-replace-anything', 'wf-fal-vton', 'wf-kling-multi-shot-creator', 'wf-documentary']
export const costRows = () => COST_IDS
  .map((id) => ({ id, name: recipeById(id).name, kind: isVideo(id) ? 'Vidéo' : 'Image', cost: recipeCost(id), pack: packFor(recipeCost(id)) }))
  .sort((a, b) => a.cost - b.cost)

/** Questions fréquentes : chaque réponse repose sur ce que fait l'application (prix, remboursement, paiement), sans promesse en plus. */
export const faq = (pay) => [
  ['Qu’est-ce qu’un cauri ?', 'C’est le crédit du studio. Vous rechargez des cauris en FCFA, et chaque création en consomme un nombre fixe, affiché avant de la lancer.'],
  ['Comment est-ce que je paie ?', `Par Mobile Money, avec ${pay}. Trois packs, de ${fcfa(PACKS[0].fcfa)} à ${fcfa(PACKS.at(-1).fcfa)} FCFA, payés une fois : pas d’abonnement, pas de carte bancaire.`],
  ['Mes cauris expirent-ils ?', 'Non. Vos cauris restent sur votre compte jusqu’à ce que vous les utilisiez.'],
  ['Combien coûte une création ?', `Le prix est affiché avant de lancer, jamais après. Un logo coûte ${cauris(ref.logo)}, une vidéo à partir de ${cauris(Math.min(...VIDEOS.map((r) => recipeCost(r.id))))}.`],
  ['Et si la génération échoue ?', 'Les cauris vous sont rendus. Vous ne payez que ce qui a abouti.'],
  ['Combien de temps faut-il attendre ?', 'Une vidéo peut prendre plusieurs minutes, et un modèle long davantage. L’avancement s’affiche pendant l’attente.'],
  ['Ai-je besoin d’un compte ?', 'Oui, un compte gratuit, sans abonnement. Il suffit pour parcourir le studio ; vous rechargez des cauris au moment de lancer un modèle.'],
]

/**
 * Modèles (vidéos à refaire, `GET /templates`) : la section en montre un premier lot, chaque vidéo à son format, en mosaïque.
 * Fonctions pures : la page charge la liste, retire les vidéos sans prix et pose le prix (`cost`) avant de les appeler.
 */
export const TEMPLATE_BATCH = 12
/** Hauteur d'une vidéo pour une largeur de 1, d'après son format « l:h » (16:9 s'il est « auto » ou inconnu, comme dans Cinéma). */
export const ratioHeight = (ratio) => {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio ?? '')
  return m && Number(m[1]) > 0 && Number(m[2]) > 0 ? Number(m[2]) / Number(m[1]) : 9 / 16
}
const isTall = (t) => ratioHeight(t.ratio) > 1

/** Toute la liste, une catégorie après l'autre (catégories dans l'ordre où la liste les montre, vidéos dans leur ordre). */
export function mixCategories(list) {
  const groups = new Map()
  for (const t of list) {
    const k = t.category ?? ''
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(t)
  }
  const queues = [...groups.values()]
  const out = []
  for (let i = 0; out.length < list.length; i++) for (const q of queues) if (i < q.length) out.push(q[i])
  return out
}

/**
 * Premier lot : `n` vidéos aux catégories mêlées, dont `tall` verticales et les autres en paysage. Un tiers de verticales (4 sur 12)
 * donne des colonnes de même hauteur à 4 colonnes comme à 2 (une verticale et deux paysages par colonne, ou le double) ; s'il manque
 * un format, l'autre complète. Le lot garde l'ordre mêlé.
 */
export function templateBatch(list, n = TEMPLATE_BATCH, tall = Math.round(n / 3)) {
  const mixed = mixCategories(list)
  const talls = mixed.filter(isTall)
  const wides = mixed.filter((t) => !isTall(t))
  const nt = Math.min(talls.length, Math.max(tall, n - wides.length))
  const keep = new Set([...talls.slice(0, nt), ...wides.slice(0, n - nt)])
  return mixed.filter((t) => keep.has(t))
}

/**
 * Mosaïque en `n` colonnes de même hauteur autant que possible : les tuiles les plus hautes d'abord, chacune dans la colonne la plus
 * courte (à égalité, la plus à gauche), l'ordre du lot départageant les tuiles de même format. Hauteur d'une tuile, pour une colonne
 * de largeur 1 : celle de sa vidéo plus `extra` (sa légende et l'espace qui la suit). Dans chaque colonne, verticales et paysages
 * alternent, une colonne sur deux commençant par un paysage, pour que la mosaïque ne se lise pas en rangées.
 */
export function masonry(list, n, extra = 0) {
  const cols = Array.from({ length: Math.max(1, n) }, () => ({ h: 0, items: [] }))
  const order = list.map((t, i) => [t, i]).sort((a, b) => ratioHeight(b[0].ratio) - ratioHeight(a[0].ratio) || a[1] - b[1])
  for (const [t] of order) {
    const c = cols.reduce((a, b) => (b.h < a.h - 1e-9 ? b : a))
    c.items.push(t)
    c.h += ratioHeight(t.ratio) + extra
  }
  return cols.map((c, ci) => {
    const byList = (a, b) => list.indexOf(a) - list.indexOf(b)
    const tall = c.items.filter(isTall).sort(byList)
    const wide = c.items.filter((t) => !isTall(t)).sort(byList)
    const out = []
    let pickTall = ci % 2 === 0
    while (tall.length || wide.length) {
      const from = (pickTall && tall.length) || !wide.length ? tall : wide
      out.push(from.shift())
      pickTall = !pickTall
    }
    return out
  })
}
/** Hauteur de chaque colonne (mêmes unités que `masonry`). */
export const columnHeights = (cols, extra = 0) => cols.map((c) => c.reduce((h, t) => h + ratioHeight(t.ratio) + extra, 0))

/** Bouton de la section Modèles : le nombre réel de modèles publiés. */
export const allTemplatesLabel = (n) => (n >= 2 ? `Voir les ${fcfa(n)} modèles` : 'Voir tous les modèles')
/** Ce qu'il faut apporter, en une ligne courte, ou null quand il n'y a rien à fournir (on n'invente rien). */
export const needLine = (needs) => (Array.isArray(needs) && needs.length ? needs.join(' · ') : null)
/** Tuiles d'attente pendant le chargement, aux proportions du lot (4 verticales, 8 paysages) : la section garde sa hauteur. */
export const SKELETON = Array.from({ length: TEMPLATE_BATCH }, (_, i) => ({ id: `sk${i}`, ratio: i % 3 === 0 ? '9:16' : '16:9' }))
