/**
 * Logique pure de la liste des outils de Cinéma (components/cinema/tools.js) : quels outils chaque onglet montre selon les
 * drapeaux, et les formats de projet (Podcast YouTube, Série courte, Faceless…) placés en tête de leur onglet. Sans React ni import d'asset :
 * testé par `node --test` (test/cinemaTools.test.js).
 */

/**
 * Formats de projet, par onglet : un projet n'ouvre pas un formulaire dans le panneau d'outils, il remplace le panneau et la zone
 * principale par le panneau à étapes du kit (components/project/ ; chaque `id` a sa vue dans PROJECT_VIEWS de pages/Cinema.jsx).
 * Montrés seulement avec le drapeau `projects`.
 */
export const PROJECTS = {
  video: [
    { id: 'podcast', kind: 'project', icon: 'mic', title: 'Podcast YouTube', desc: 'Une émission à deux voix' },
    { id: 'drama', kind: 'project', icon: 'film', title: 'Série courte', desc: 'Un feuilleton en épisodes d’une minute' },
    { id: 'faceless', kind: 'project', icon: 'speak', title: 'Faceless', desc: 'Des vidéos en voix off, sans visage' },
  ],
}

/** Vrai pour une entrée de la liste qui est un format de projet (pas un outil). */
export const isProject = (t) => t?.kind === 'project'

/**
 * Les entrées affichées de chaque onglet. `all` : tous les outils par onglet ; `flags` : `{ tools, projects }` (lib/features.js) ;
 * `shown` : les outils montrés tant que `tools` est éteint (l'onglet `recipe` reste complet). Avec `projects`, les formats de projet
 * de l'onglet passent en tête, quel que soit `tools` (SHOWN ne les filtre pas).
 */
export function visibleTools(all, flags = {}, shown = new Set(), projects = PROJECTS) {
  return Object.fromEntries(Object.entries(all).map(([tab, list]) => {
    const tools = tab === 'recipe' || flags.tools ? list : list.filter((t) => shown.has(t.id))
    const extra = flags.projects ? projects[tab] ?? [] : []
    return [tab, [...extra, ...tools]]
  }))
}

/** L'entrée `id` dans des listes par onglet (undefined si absente). */
export const toolIn = (lists, id) => Object.values(lists).flat().find((t) => t.id === id)

/** L'onglet qui contient l'entrée `id` (undefined si absente). */
export const tabIn = (lists, id) => Object.keys(lists).find((k) => lists[k].some((t) => t.id === id))
