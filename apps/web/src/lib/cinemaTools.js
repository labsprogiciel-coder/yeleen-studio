/**
 * Logique pure de la liste des outils de Cinéma (components/cinema/tools.js) : quelles entrées chaque onglet du panneau montre selon
 * les drapeaux. L'onglet Vidéo porte les formats de projet (Série et short drama, Vidéo faceless, Podcast YouTube, Animation) et
 * « Générer une vidéo », l'onglet Outils les autres outils vidéo. Sans React ni import d'asset : testé par `node --test` (test/cinemaTools.test.js).
 */
import { FORMAT_TOOLS, VIDEO_FORMATS } from './videoFormats.js'

/**
 * Formats de projet, par onglet : ceux de lib/videoFormats.js, dans l'ordre de la liste. Un projet n'ouvre pas un
 * formulaire dans le panneau d'outils, il remplace le panneau et la zone principale par le panneau à étapes du kit
 * (components/project/ ; chaque `id` a sa vue dans PROJECT_VIEWS de pages/Cinema.jsx). Montrés à tous, quels que soient les drapeaux.
 */
export const PROJECTS = {
  video: VIDEO_FORMATS.filter((f) => f.project).map((f) => ({ id: f.id, kind: 'project', icon: f.icon, yt: Boolean(f.yt), title: f.title, desc: f.desc })),
}

/** Vrai pour une entrée de la liste qui est un format de projet (pas un outil). */
export const isProject = (t) => t?.kind === 'project'

/**
 * Les entrées affichées de chaque onglet, dans l'ordre des onglets : image, video, audio, outils, recipe. `all` : tous les outils,
 * rangés comme ALL_TOOLS (image, video, audio, recipe) ; `flags` : `{ tools }` (lib/features.js) ; `shown` : les outils montrés tant
 * que `tools` est éteint (l'onglet `recipe` reste complet). L'onglet `video` porte les formats de projet et les outils ouverts depuis
 * leur liste (FORMAT_TOOLS : le retour de l'outil ramène à cet onglet) ; les autres outils vidéo passent dans `outils` tels quels : leur description courte (`brief`) ne sert qu'à la liste (ToolPanel), `desc` reste pour la visite.
 */
export function visibleTools(all, flags = {}, shown = new Set(), projects = PROJECTS) {
  const pick = (list = []) => (flags.tools ? list : list.filter((t) => shown.has(t.id)))
  const listed = (t) => FORMAT_TOOLS.includes(t.id)
  return {
    image: pick(all.image),
    video: [...pick(all.video).filter(listed), ...(projects.video ?? [])],
    audio: pick(all.audio),
    outils: pick(all.video).filter((t) => !listed(t)),
    recipe: all.recipe ?? [],
  }
}

/**
 * Les listes affichées dans le panneau : celles de `lists` (visibleTools), sauf l'onglet Outils réduit aux outils `outils`, dans cet
 * ordre (ceux absents de `lists` sont ignorés), quels que soient les drapeaux. Les autres outils vidéo restent dans `lists` : ils
 * s'ouvrent toujours par leur identifiant (vidéo à refaire, idée de l'accueil, envoi depuis Créations), sans entrée dans la liste.
 */
export function listedTools(lists, outils = []) {
  return { ...lists, outils: outils.map((id) => lists.outils?.find((t) => t.id === id)).filter(Boolean) }
}

/**
 * Une liste d'outils en deux groupes, sans changer l'ordre dans chacun : « Créer » (les ids de `makes` : partir de rien, ou d'une idée)
 * et « Retoucher » (partir d'un fichier). Une liste qui n'a qu'un des deux n'a pas de titre : rien à distinguer.
 */
export function toolGroups(list = [], makes = new Set()) {
  const groups = [
    { id: 'make', title: 'Créer', items: list.filter((t) => makes.has(t.id)) },
    { id: 'edit', title: 'Retoucher', items: list.filter((t) => !makes.has(t.id)) },
  ].filter((g) => g.items.length)
  return groups.length > 1 ? groups : groups.map((g) => ({ ...g, title: undefined }))
}

/** L'entrée `id` dans des listes par onglet (undefined si absente). */
export const toolIn = (lists, id) => Object.values(lists).flat().find((t) => t.id === id)

/** L'onglet qui contient l'entrée `id` (undefined si absente). */
export const tabIn = (lists, id) => Object.keys(lists).find((k) => lists[k].some((t) => t.id === id))
