/**
 * « Départ express » des formats racontés (animation, vidéo faceless) : un épisode à la fois, sur trois onglets (Idée, Script,
 * Résultat). Règles et textes du parcours, sans React ni DOM (testés sous `node --test`) ; l'écran est components/project/NarratedEditor.jsx.
 *
 * Un conte est une entrée de la saison de la production, `{ id, title, summary }` (voir lib/facelessData.js `narratedShape`) :
 * l'idée est son `summary`, le titre peut rester vide (l'IA en propose un avec l'idée ou avec le script). La page crée les contes
 * elle-même, par l'enregistrement ordinaire de la production, toujours avec un identifiant explicite jamais repris (`taleId`).
 * Tant que rien n'y est tapé, un nouveau conte n'est qu'un brouillon de la page (son id n'est pas encore dans la saison).
 * Un conte est « commencé » dès qu'il a un titre, une idée, un script ou une génération : les listes et les compteurs ne montrent
 * que ceux-là, sans compléter jusqu'au nombre du format (`format.episodes` n'est plus lu par ces écrans).
 */
import { isReady, isRunning, isStillsRun, episodeWords, runDuration, settledText } from './episodeRun.js'

export const TALES_MAX = 20 // entrées de la saison, comme l'API
export const IDEA_MAX = 220 // caractères de l'idée (`summary`)
export const TALE_TITLE_MAX = 70

const list = (season) => (Array.isArray(season) ? season : [])
const str = (v) => (typeof v === 'string' ? v : '')

/**
 * Identifiant d'un nouveau conte : « t » puis l'horloge `clock` (millisecondes) en base 36, jamais repris : s'il est déjà dans
 * `season`, l'horloge avance d'un cran jusqu'à un identifiant libre. Lettres et chiffres seulement, 24 caractères au plus.
 */
export function taleId(clock, season = []) {
  const taken = new Set(list(season).map((e) => e?.id))
  let t = Math.max(0, Math.trunc(Number(clock)) || 0)
  let id = `t${t.toString(36)}`
  while (taken.has(id)) { t += 1; id = `t${t.toString(36)}` }
  return id.slice(0, 24)
}

/** L'idée telle qu'elle s'enregistre : les retours à la ligne deviennent des espaces (l'API les retire), `max` caractères au plus. */
export const cleanIdea = (text, max = IDEA_MAX) => [...str(text).replace(/\s*[\r\n]+\s*/g, ' ')].slice(0, max).join('')
/** Titre proposé par l'IA : une ligne, sans espaces autour, `max` caractères au plus ; '' s'il n'est pas utilisable. */
export const cleanTitle = (text, max = TALE_TITLE_MAX) => [...str(text).replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim()
/** « 64 / 220 », « 5 840 / 15 000 » : compteur d'un champ. */
export const counterText = (n, max) => `${Number(n).toLocaleString('fr-FR')} / ${Number(max).toLocaleString('fr-FR')}`

/**
 * La saison avec le conte `id` modifié par `patch` ({ title?, summary? }), ajouté en fin de saison s'il n'y est pas encore (le
 * brouillon devient un conte à la première frappe). Saison pleine (`TALES_MAX`) : rien n'est ajouté, la saison est rendue telle quelle.
 */
export function upsertTale(season, id, patch = {}) {
  const all = list(season)
  if (typeof id !== 'string' || !id) return all
  if (all.some((e) => e.id === id)) return all.map((e) => (e.id === id ? { ...e, ...patch } : e))
  if (all.length >= TALES_MAX) return all
  return [...all, { id, title: '', summary: '', ...patch }]
}

/**
 * La saison peut recevoir ce conte : il y est déjà, ou il reste de la place (`TALES_MAX`). Sinon `upsertTale` ne ferait rien : ni
 * idée tapée, ni idée proposée ne seraient enregistrées.
 */
export const canHoldTale = (season, id) => list(season).some((e) => e.id === id) || list(season).length < TALES_MAX
/**
 * Le conte ouvert est un brouillon (`currentTale`) dans une saison pleine : rien n'y peut être tapé ni proposé. Les chemins du
 * parcours n'y mènent pas (`nextTale`, `newTale`, `startTale`) ; seule une saison remplacée ailleurs (conflit d'enregistrement) le peut.
 */
export const isFullDraft = (tales, cur) => Boolean(cur?.draft) && (tales ?? []).length >= TALES_MAX

/**
 * Titre proposé par l'IA avec le script : posé seulement si le conte n'en a pas et n'a encore aucune génération (`run` : le changer
 * après périmerait la vidéo). Rend la saison (la même si rien ne change).
 */
export function applyTitle(season, id, title, { run = false } = {}) {
  const all = list(season)
  const t = cleanTitle(title)
  const cur = all.find((e) => e.id === id)
  if (!t || !cur || run || str(cur.title).trim()) return all
  return all.map((e) => (e.id === id ? { ...e, title: t } : e))
}

/** États d'un conte, du moins au plus avancé ; `stale` : vidéo prête d'une version précédente (« À régénérer »). */
export const TALE_STATUSES = ['idea', 'written', 'busy', 'ready', 'failed', 'stale']

/**
 * État d'un conte d'après son épisode sur le serveur (`e`, lib/useEpisodes.js `byId`) et son script (`script` : le texte du champ,
 * sinon celui du serveur) : `busy` (génération en cours), `stale` (vidéo prête que le serveur dit périmée), `ready`, `failed`,
 * `written` (un script, jamais généré), `idea` sinon.
 */
export function taleStatus(e = null, script = '') {
  if (isRunning(e)) return 'busy'
  if (isReady(e)) return e.stale ? 'stale' : 'ready'
  if (e?.status === 'failed') return 'failed'
  return str(script).trim() ? 'written' : 'idea'
}

/** Libellé de la pastille : « Idée », « Écrit », « En cours », « Prêt », « Échec », « À régénérer » (accordé : « Écrite », « Prête »). */
export function statusText(status, kind = 'conte') {
  const e = episodeWords(kind).e
  return { idea: 'Idée', written: `Écrit${e}`, busy: 'En cours', ready: `Prêt${e}`, failed: 'Échec', stale: 'À régénérer' }[status] ?? 'Idée'
}
/** Ce que StatusPill et EpisodeGrid attendent pour cet état : { status, tone?, statusLabel }. */
export function statusPill(status, kind = 'conte') {
  const label = statusText(status, kind)
  if (status === 'stale') return { status: 'ready', tone: 'stale', statusLabel: label }
  return { status: status === 'idea' ? 'todo' : status, statusLabel: label }
}

/** Nom affiché : le titre, sinon « Épisode N » (« Vidéo N »), N étant le rang du conte dans la saison. */
export const taleName = (kind, title, n) => str(title).trim() || `${episodeWords(kind).Cap} ${n}`
/** « Épisode 3 · Kacou Ananzè », ou « Épisode 3 » seul sans titre : jamais « Épisode 3 · Épisode 3 ». */
export const taleLabel = (kind, title, n) => [`${episodeWords(kind).Cap} ${n}`, str(title).trim()].filter(Boolean).join(' · ')

/**
 * Les contes de la saison, dans l'ordre, avec leur rang et leur état : [{ id, n, title, summary, script, status, started, e }].
 * `byId` : épisodes du serveur ; `scripts` : scripts en cours de saisie ({ id: { text } }, lib/useEpisodes.js). `started` : le conte
 * a un titre, une idée, un script ou une génération.
 */
export function taleList(season, byId = {}, scripts = {}) {
  return list(season).map((s, i) => {
    const e = byId?.[s.id] ?? null
    const script = str(scripts?.[s.id]?.text ?? e?.script)
    const title = str(s.title).trim()
    const summary = str(s.summary)
    const ran = Boolean(e) && (Boolean(e.run) || (e.status != null && e.status !== 'idle'))
    const files = list(s.files) // fichiers joints (vidéo faceless seulement)
    return { id: s.id, n: i + 1, title, summary, ...(files.length ? { files } : {}), script, status: taleStatus(e, script), started: Boolean(title || summary.trim() || files.length || script.trim() || ran), e }
  })
}
/** Les contes commencés seulement (listes, compteurs, grille de la scène). */
export const startedTales = (tales) => (tales ?? []).filter((t) => t.started)
/** Ceux de la scène quand elle a sa tuile « + » (vidéo faceless) : les commencés et celui qui est ouvert, même vide (sauf saison pleine). */
export function stageTales(tales, cur) {
  const all = tales ?? []
  const shown = all.filter((t) => t.started || t.id === cur?.id)
  return cur?.draft && !isFullDraft(all, cur) ? [...shown, cur] : shown
}
/**
 * Le sélecteur de conte se montre sur l'onglet Idée dès qu'un AUTRE conte est commencé : deux contes commencés, ou un conte neuf
 * ouvert à côté d'un conte commencé. Il ne dépend donc pas de ce qu'on tape dans le conte ouvert : la première lettre d'une idée
 * ne fait pas apparaître une ligne au-dessus du champ, et le conte précédent reste à un geste.
 */
export const hasOtherTale = (tales, cur) => startedTales(tales).some((t) => t.id !== cur?.id)
/**
 * Les onglets montrés : « Résultat » (clé `edit`) seulement quand ce conte a une génération (`run` : en cours, prête ou en échec), ou
 * s'il est déjà ouvert (lancement accepté, relecture en attente) : l'onglet ouvert ne disparaît jamais.
 */
export const taleSteps = (steps, { step, run } = {}) => steps.filter((s) => s.key !== 'edit' || Boolean(run) || step === 'edit')
/** Le conte a de quoi faire écrire son script : une idée, ou au moins un titre (sans l'un ni l'autre, l'API refuse : `episode_empty`). */
export const hasIdea = (t) => Boolean(str(t?.title).trim() || str(t?.summary).trim())
/** Une vidéo existe pour ce conte (« Prêt », « À régénérer » compris). */
export const hasVideo = (t) => t?.status === 'ready' || t?.status === 'stale'

/**
 * Le conte affiché : celui de la saison, ou le brouillon de la page (`id` pas encore dans la saison : rang suivant, tout vide).
 * `scripts`, `byId` : comme `taleList`, pour un brouillon dont le script ou l'épisode existerait déjà.
 */
export function currentTale(tales, id, total = (tales ?? []).length) {
  return (tales ?? []).find((t) => t.id === id) ?? { id, n: total + 1, title: '', summary: '', script: '', status: 'idea', started: false, e: null, draft: true }
}

/**
 * Le conte suivant (« Épisode suivant », « Préparer l’épisode N ») : le premier après `id` qui n'a pas encore de vidéo, commencé ou
 * vide ; sinon un brouillon neuf (`clock` : l'horloge de son identifiant). Rend { id, n, draft }, ou null si la saison est pleine
 * et que rien ne reste à préparer. Depuis un brouillon : le même brouillon.
 */
export function nextTale(tales, id, clock) {
  const all = tales ?? []
  const at = all.findIndex((t) => t.id === id)
  if (at < 0) return all.length >= TALES_MAX ? null : { id, n: all.length + 1, draft: true }
  const next = all.slice(at + 1).find((t) => !hasVideo(t))
  if (next) return { id: next.id, n: next.n, draft: false }
  return freshTale(all, clock)
}

/**
 * Un conte neuf (« Nouvel épisode ») : une entrée restée vide de la saison si elle en a une (elle n'est dans aucune liste), sinon
 * un brouillon. null : saison pleine.
 */
export function newTale(tales, clock) {
  const all = tales ?? []
  const blank = all.find((t) => !t.started)
  return blank ? { id: blank.id, n: blank.n, draft: false } : freshTale(all, clock)
}
const freshTale = (all, clock) => (all.length >= TALES_MAX ? null : { id: taleId(clock, all), n: all.length + 1, draft: true })

/**
 * La vidéo qu'ouvre la tuile « + » de la scène : celle qui est ouverte si elle est encore vide (pas deux vides d'affilée), sinon une
 * neuve (`newTale`). null : saison pleine.
 */
export const tileTale = (tales, cur, clock) => (cur && !cur.started && !isFullDraft(tales, cur) ? cur : newTale(tales, clock))

/**
 * Le conte ouvert à l'arrivée : le premier commencé qui n'a pas encore de vidéo, sinon le dernier commencé, sinon un conte neuf
 * (`newTale`). Rend son id (null seulement pour une saison pleine d'entrées vides, qui n'existe pas en pratique).
 */
export function startTale(tales, clock) {
  const started = startedTales(tales)
  const open = started.find((t) => !hasVideo(t))
  if (open) return open.id
  if (started.length) return started[started.length - 1].id
  return newTale(tales, clock)?.id ?? (tales?.[0]?.id ?? null)
}

/** « Aucun épisode prêt », « 1 prêt », « 2 prêts » (« Aucune vidéo prête », « 2 prêtes ») : à côté du titre du sélecteur. */
export function readyLabel(tales, kind = 'conte') {
  const w = episodeWords(kind)
  const n = startedTales(tales).filter(hasVideo).length
  if (!n) return `Aucun${w.e} ${w.noun} ${w.ready}`
  return `${n} ${w.ready}${n > 1 ? 's' : ''}`
}

/** Résumé de la liste, sur une ligne : « 3 prêts · 1 en cours d’écriture », « 2 prêts, dont 1 à régénérer · 1 en échec ». */
export function listSummary(tales, kind = 'conte') {
  const w = episodeWords(kind)
  const started = startedTales(tales)
  const count = (...s) => started.filter((t) => s.includes(t.status)).length
  const ready = count('ready', 'stale')
  const stale = count('stale')
  const parts = [
    ready ? `${ready} ${w.ready}${ready > 1 ? 's' : ''}${stale ? `, dont ${stale} à régénérer` : ''}` : null,
    count('busy') ? `${count('busy')} en cours` : null,
    count('failed') ? `${count('failed')} en échec` : null,
    count('idea', 'written') ? `${count('idea', 'written')} en cours d’écriture` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : `Aucun${w.e} ${w.noun} pour l’instant`
}

const tally = (t) => (t && Number.isFinite(t.done) && Number.isFinite(t.total) && t.total > 0 ? `${t.done}/${t.total}` : '')
/** Où en est une génération, en quelques signes : « Images 12/30 », « Voix 3/5 », « 2/7 clips » ; '' si le serveur ne le dit pas. */
export function runShort(e, item = null) {
  if (!e) return ''
  if (isStillsRun(e)) {
    const images = tally(e.images)
    const voices = tally(e.voices)
    if (item === 'voice' && voices) return `Voix ${voices}`
    if (item === 'images' && images) return `Images ${images}`
    if (images && e.images.done < e.images.total) return `Images ${images}`
    return voices ? `Voix ${voices}` : images ? `Images ${images}` : ''
  }
  const p = Array.isArray(e.parts) ? e.parts : []
  return p.length ? `${p.filter((x) => x.status === 'done').length}/${p.length} clip${p.length > 1 ? 's' : ''}` : ''
}

/**
 * Sous-ligne d'un conte dans la liste, sur une ligne : la durée de la vidéo prête (« 5 min 02 »), « Modifié depuis la vidéo »
 * (vidéo faceless : « Texte modifié depuis la vidéo », une vidéo ne se dit pas modifiée depuis elle-même),
 * « Voix 3/5 · à relancer » après un échec (`tone: 'failed'`, en rouge), l'avancement en cours, « Vidéo à générer » (script écrit),
 * « Script à écrire ». Rend { text, tone? }.
 */
export function taleSub(t, kind = 'conte') {
  const e = t?.e
  switch (t?.status) {
    case 'ready': return { text: runDuration(e?.run?.seconds, kind) || 'Vidéo prête' }
    case 'stale': return { text: kind === 'faceless' ? 'Texte modifié depuis la vidéo' : 'Modifié depuis la vidéo' }
    case 'failed': {
      const where = runShort(e, e?.failedItem)
      return { text: where ? `${where} · à relancer` : 'À relancer', tone: 'failed' }
    }
    case 'busy': return { text: e?.status === 'assembling' ? 'Assemblage de la vidéo' : runShort(e) || 'Génération en cours' }
    case 'written': return { text: 'Vidéo à générer' }
    default: return { text: 'Script à écrire' }
  }
}

/** Ce qui a été gardé d'une génération en échec, quand le serveur le dit : « Gardé : images 30/30 · voix 3/5. », sinon ''. */
export function keptText(e) {
  if (!e) return ''
  if (isStillsRun(e)) {
    const parts = [tally(e.images) && `images ${tally(e.images)}`, tally(e.voices) && `voix ${tally(e.voices)}`].filter(Boolean)
    return parts.length ? `Gardé\u00a0: ${parts.join(' · ')}.` : ''
  }
  const p = Array.isArray(e.parts) ? e.parts : []
  const done = p.filter((x) => x.status === 'done').length
  return p.length > 1 && done > 0 ? `Gardé\u00a0: ${done} clip${done > 1 ? 's' : ''} sur ${p.length}.` : ''
}

/** Partie du script (1 = première) où la génération a échoué, ou null. */
export const failedPart = (e) => (Number.isInteger(e?.failedPart) ? e.failedPart + 1 : null)

/**
 * Textes du parcours selon le format (« épisode » d’une animation, « vidéo » d’une chaîne faceless), accordés et élidés (`episodeWords`). Une ligne chacun.
 */
export function taleWords(kind = 'conte') {
  const w = episodeWords(kind)
  const f = kind === 'faceless'
  return {
    listTitle: f ? 'Vidéos de la chaîne' : `${w.Cap}s de la série`,
    pick: `Changer ${w.de}`,
    fresh: w.New,
    full: `${TALES_MAX} ${w.noun}s au plus`,
    fullWhy: `${TALES_MAX} ${w.noun}s au plus.`,
    ideaLabel: f ? 'De quoi parle ta vidéo\u00a0?' : 'De quoi parle ton histoire\u00a0?',
    ideaPlaceholder: f ? 'Le sujet, l’angle, et ce qu’on y apprend.' : 'Qui, où, et ce qui arrive.',
    ideaWhy: 'Écris quelques mots\u00a0: le script part de là.',
    propose: 'Proposer une idée avec l’IA',
    proposeAgain: 'Proposer une autre idée avec l’IA',
    proposing: 'Recherche d’une idée…',
    proposeConfirm: 'Confirmer\u00a0: remplacer mon idée',
    proposeConfirmText: 'Ton idée actuelle sera remplacée. Clique encore pour confirmer.',
    writeAi: 'Écrire le script avec l’IA',
    rewriteAi: 'Réécrire avec l’IA',
    rewriteConfirm: 'Confirmer\u00a0: réécrire le script',
    writing: 'Écriture du script…',
    writeSelf: 'Écrire le script moi-même',
    free: 'Gratuit',
    settings: 'Modèle et réglages',
    toSettings: 'Modifier dans l’onglet Idée',
    editIdea: 'Modifier l’idée',
    scriptLabel: (n) => `Script ${w.of} ${n}`,
    scriptShape: `[Partie 1]\n(Une image, entre parenthèses)\nNarrateur\u00a0: la première phrase de ${f ? 'ta vidéo' : 'ton épisode'}…`,
    noIdeaTitle: `${w.This} n’a pas encore d’idée`,
    noIdeaText: 'Donne-lui quelques mots.',
    toIdea: 'Aller à l’idée',
    noVideoTitle: f ? 'Vidéo pas encore générée' : `Pas encore de vidéo pour ${w.this}`,
    noScriptText: 'Il lui manque un script.',
    toScript: 'Aller au script',
    waitText: (stills) => `${stills ? 'Quelques minutes' : 'Plusieurs minutes par clip'}. Tu peux quitter la page.`,
    prepare: (n) => `Préparer ${w.the} ${n}`,
    prepareSub: (running) => (running ? `Son idée et son script, en attendant` : 'Son idée et son script'),
    editScript: 'Modifier le script',
    editScriptSub: (part) => (part ? `Si un passage de la partie ${part} pose problème` : ''),
    regen: 'Régénérer la vidéo',
    next: `${w.Cap} suivant${w.e}`,
    nextTarget: (n) => `${w.Cap} ${n}`,
    paid: 'Payé pour ce qui est réussi',
    refunded: 'Remboursé sur ton solde',
    staleTitle: 'Le texte a changé depuis cette vidéo.',
    staleText: 'La vidéo montre l’ancienne version.',
    download: 'Télécharger',
    share: 'Partager',
  }
}

/**
 * L'annonce `notice` redit ce que montre déjà une carte de l'onglet ouvert : sur le Résultat (`step` 'edit'), l'échec du conte `n`
 * (`settledText`) au-dessus de sa carte d'échec, ou son lancement (« Génération de l’épisode 2 lancée. ») au-dessus de sa carte de
 * génération. Elle n'est alors pas montrée ; ailleurs (Idée, Script, un autre conte), si. `e` : l'épisode du conte ouvert.
 */
export function noticeShown(notice, { kind = 'conte', step, n, e = null } = {}) {
  const text = str(notice)
  if (!text || step !== 'edit' || !e) return Boolean(text)
  if (e.status === 'failed' && !isRunning(e) && text === settledText({ status: 'failed' }, n, kind)) return false
  const of = episodeWords(kind).of
  if (isRunning(e) && [`Génération ${of} ${n} lancée.`, `Relance ${of} ${n} lancée.`].some((h) => text.startsWith(h))) return false
  return true
}

/** Annonce d'une idée proposée par l'IA (`remaining` : propositions restantes du jour). */
export function ideaProposedText(remaining) {
  const done = 'Idée proposée par l’IA.'
  return Number.isFinite(remaining) && remaining <= 0 ? `${done} Plus de proposition possible aujourd’hui.` : done
}

/**
 * Écritures de saison (`name: 'season'`) terminées et encore listées par la lecture des épisodes : ces formats n'écrivent plus de
 * saison entière, leur résultat n'est donc jamais intégré ; il ne reste qu'à en accuser réception, une fois chacune (`seen` : ids
 * déjà accusés ici). Une écriture encore en cours est laissée : elle sera accusée à la lecture qui la dira terminée. Rend les ids.
 */
export function retiredSeasonWrites(writes, seen = new Set()) {
  return (Array.isArray(writes) ? writes : [])
    .filter((w) => w && typeof w === 'object' && w.name === 'season' && typeof w.id === 'string' && w.id && (w.status === 'done' || w.status === 'failed') && !seen.has(w.id))
    .map((w) => w.id)
}
