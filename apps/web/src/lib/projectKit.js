/**
 * Calculs purs du kit de panneau « projet » (série, podcast, faceless, explicatif, animation, mockumentaire, pub, clip) :
 * mentions @ à surligner, durées, frise proportionnelle, numéros ou lettres des unités, accords (prêt / prête…).
 * Sans React ni import d'asset : testé par `node --test` (test/projectKit.test.js), importé par components/project/.
 */

// Une mention commence par @ suivi d'une lettre (accentuée comprise : @Inès, @Gaïndé) ; chiffres et tiret bas admis ensuite
// (@Scene2, @Jean_Paul), trait d'union entre deux morceaux (@Mame-Coumba, @flux-3, comme les mots-clés de lib/mentions.js),
// jamais en fin de nom : « @Awa- » s'arrête à « @Awa ».
const MENTION = /@[\p{L}\p{M}][\p{L}\p{M}\p{N}_]*(?:-[\p{L}\p{M}\p{N}_]+)*/gu
// Un @ collé à une lettre ou un chiffre (adresse e-mail, « a@b ») n'ouvre pas de mention.
const WORD_CHAR = /[\p{L}\p{M}\p{N}_]/u

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Découpe un texte en morceaux `{ text, mention }` ; les mentions gardent leur @. Morceaux de texte voisins fusionnés.
 * `known` (facultatif) : liste de noms (avec ou sans @) ; seules ces mentions sont alors surlignées, sans tenir compte
 * de la casse ni des accents. mentionParts('@Awa et @Inès') → [{ text: '@Awa', mention: true }, { text: ' et ', … }, …]
 */
export function mentionParts(text, known = null) {
  const src = typeof text === 'string' ? text : text == null ? '' : String(text)
  if (!src) return []
  const allow = known ? new Set([...known].map((k) => fold(String(k).replace(/^@/, '')))) : null
  const out = []
  const push = (t, mention) => {
    if (!t) return
    const last = out[out.length - 1]
    if (last && !last.mention && !mention) last.text += t
    else out.push({ text: t, mention })
  }
  let at = 0
  for (const m of src.matchAll(MENTION)) {
    const before = m.index > 0 ? src[m.index - 1] : ''
    const ok = !(before && WORD_CHAR.test(before)) && (!allow || allow.has(fold(m[0].slice(1))))
    if (!ok) continue
    push(src.slice(at, m.index), false)
    push(m[0], true)
    at = m.index + m[0].length
  }
  push(src.slice(at), false)
  return out
}

/** Noms cités dans un texte, sans @ ni doublon, dans l'ordre d'apparition. */
export function mentionNames(text, known = null) {
  const seen = new Set()
  const names = []
  for (const p of mentionParts(text, known)) {
    if (!p.mention) continue
    const name = p.text.slice(1)
    const k = fold(name)
    if (!seen.has(k)) { seen.add(k); names.push(name) }
  }
  return names
}

/**
 * Nom en mention : « @Aminata », « @Mame-Coumba » (espaces et ponctuation deviennent des traits d'union, comme MENTION ci-dessus),
 * null si le nom ne fait pas une mention (vide, ou ne commence pas par une lettre : « 2Pac »).
 */
export function mentionOf(name) {
  const handle = String(name ?? '').trim().split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean).join('-')
  return /^\p{L}/u.test(handle) ? `@${handle}` : null
}

/** Libellé à trous : fill('{name}, vidéo {n}', { name: 'Ma chaîne', n: 2 }) → « Ma chaîne, vidéo 2 ». */
export const fill = (t, vars) => t.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m))

const secs = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 0)
const pad2 = (n) => String(n).padStart(2, '0')

/** Durée en minutes:secondes (« 1:04 », « 0:00 ») ; au-delà d'une heure « 1:02:05 ». Valeur négative ou invalide → « 0:00 ». */
export function mmss(seconds) {
  const s = secs(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${pad2(m)}:${pad2(s % 60)}` : `${m}:${pad2(s % 60)}`
}

/** Durée lisible comme dans les maquettes : « 48 s », « 5 min », « 8 min 04 », « 1 h 02 ». */
export function durationLabel(seconds) {
  const s = secs(seconds)
  if (s < 60) return `${s} s`
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${pad2(s % 60)}` : `${s / 60} min`
  const m = Math.floor((s % 3600) / 60)
  return m ? `${Math.floor(s / 3600)} h ${pad2(m)}` : `${Math.floor(s / 3600)} h`
}

/** Plage de temps « 0:44–1:08 » (tiret demi-cadratin). */
export const rangeLabel = (start, end) => `${mmss(start)}–${mmss(end)}`

const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

/**
 * Frise proportionnelle (scènes d'un clip) : pour chaque élément `{ title, start?, end?, duration? }`, ajoute `start`, `end`,
 * `duration` (s), `share` (part de 0 à 1 du total), `flex` (valeur de flex-grow), `gap` (flex-grow d'un espace vide avant
 * l'élément : trou dans le découpage), `range` (« 0:44–1:08 ») et `label` (« Refrain · 0:44–1:08 », pour l'attribut title).
 * Sans `start`, l'élément suit le précédent. Sans `end`, il dure `duration` ; sans `duration` non plus, il va jusqu'au `start`
 * de l'élément suivant (le dernier, s'il a un `start`, jusqu'à `total`). `total` (facultatif) : durée de référence, sinon la fin du
 * dernier élément ; la fin non découpée se lit avec `timelineTail`. Aucune durée connue : parts nulles, largeurs égales,
 * plages vides (`label` = titre).
 */
export function timelineSegments(items, total) {
  const list = Array.isArray(items) ? items : []
  const tot = Number(total) > 0 ? Number(total) : 0
  let cursor = 0
  const segs = list.map((it, i) => {
    const s0 = num(it?.start)
    const start = s0 != null ? Math.max(0, s0) : cursor
    const e0 = num(it?.end)
    let end
    if (e0 != null) end = Math.max(start, e0)
    else if (secs(it?.duration) > 0) end = start + secs(it.duration)
    else {
      // Ni fin ni durée : jusqu'au début du suivant s'il est donné ; le dernier, placé par son `start`, va jusqu'à `total`.
      const next = i + 1 < list.length ? num(list[i + 1]?.start) : s0 != null && tot ? tot : null
      end = next != null && next > start ? next : start
    }
    const gap = Math.max(0, start - cursor)
    cursor = Math.max(cursor, end)
    return { ...it, start, end, duration: end - start, gap }
  })
  const sum = segs.reduce((n, s) => n + s.duration, 0)
  const ref = tot || segs.reduce((m, s) => Math.max(m, s.end), 0)
  return segs.map((s) => ({
    ...s,
    share: ref > 0 ? s.duration / ref : 0,
    // Durées toutes nulles (scènes découpées mais pas encore minutées) : largeurs égales, sans trou.
    flex: sum > 0 ? s.duration : 1,
    gap: sum > 0 ? s.gap : 0,
    // Pas encore minutée : pas de plage « 0:00–0:00 », le titre seul.
    range: sum > 0 ? rangeLabel(s.start, s.end) : '',
    label: sum > 0 ? (s.title ? `${s.title} · ${rangeLabel(s.start, s.end)}` : rangeLabel(s.start, s.end)) : s.title ?? '',
  }))
}

/** Fin non découpée d'une frise (flex-grow de l'espace vide après la dernière scène) : `total` moins la fin la plus tardive. */
export function timelineTail(segs, total) {
  const list = Array.isArray(segs) ? segs : []
  if (!(Number(total) > 0) || !list.some((s) => s.duration > 0)) return 0
  return Math.max(0, Number(total) - list.reduce((m, s) => Math.max(m, s.end), 0))
}

/** Repère d'une unité d'après sa position (0 = première) : 'number' → « 1 », « 2 »… ; 'letter' → « A »… « Z », « AA »… */
export function itemLabel(index, scheme = 'number') {
  const i = Number(index)
  if (!Number.isInteger(i) || i < 0) return ''
  if (scheme !== 'letter') return String(i + 1)
  let n = i + 1
  let s = ''
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) }
  return s
}

/** Initiales d'un nom (« Mame Coumba » → « MC », « Leuk » → « L ») : deux au plus, en capitales. */
export function initials(name) {
  const words = String(name ?? '').replace(/^@/, '').split(/[\s\-_.]+/u).filter((w) => /[\p{L}\p{N}]/u.test(w))
  return words.slice(0, 2).map((w) => w.match(/[\p{L}\p{N}]/u)[0].toUpperCase()).join('')
}

const VOWEL = /^[aeiouyhàâäéèêëîïôöûüÿæœ]/i

/**
 * Mots d'une unité (épisode, vidéo, scène, version…) accordés en genre. `unit` : `{ noun: 'épisode', feminine: false }`.
 * → { noun, the: 'l’épisode', pronoun: 'le', ready: 'prêt', readyPlural: 'prêts', written: 'écrit', generated: 'généré' }
 */
export function unitWords(unit = {}) {
  const noun = unit.noun ?? 'épisode'
  const f = Boolean(unit.feminine)
  const e = f ? 'e' : ''
  return {
    noun,
    the: VOWEL.test(noun) ? `l’${noun}` : `${f ? 'la' : 'le'} ${noun}`,
    pronoun: f ? 'la' : 'le',
    ready: `prêt${e}`,
    readyPlural: `prêt${e}s`,
    written: `écrit${e}`,
    generated: `généré${e}`,
  }
}

/**
 * Formes d'une unité dans une phrase, accordées en genre et élidées devant une voyelle : « l’épisode » / « la vidéo » / « le clip »
 * (`the`), « de l’épisode » / « de la vidéo » / « du clip » (`of`), « cet épisode » / « cette vidéo » / « ce clip » (`this`),
 * « d’épisode » / « de vidéo » (`de`, sans article : « Changer d’épisode »), « un épisode » / « une vidéo » (`a`), « tout l’épisode » /
 * « toute la vidéo » (`all`), « Nouvel épisode » / « Nouvelle vidéo » / « Nouveau clip » (`New`), les capitales (`Cap`, `The`, `This`),
 * la marque du féminin (`e`) et le pronom (`he` : « il » / « elle »). `unit` : comme `unitWords`.
 */
export function nounForms(unit = {}) {
  const noun = unit.noun ?? 'épisode'
  const f = Boolean(unit.feminine)
  const elide = VOWEL.test(noun)
  const the = elide ? `l’${noun}` : `${f ? 'la' : 'le'} ${noun}`
  const that = f ? `cette ${noun}` : `${elide ? 'cet' : 'ce'} ${noun}`
  return {
    noun, Cap: cap(noun), the, The: cap(the), of: elide ? `de l’${noun}` : f ? `de la ${noun}` : `du ${noun}`, this: that, This: cap(that),
    de: elide ? `d’${noun}` : `de ${noun}`, a: `${f ? 'une' : 'un'} ${noun}`, all: `${f ? 'toute' : 'tout'} ${the}`,
    New: `${f ? 'Nouvelle' : elide ? 'Nouvel' : 'Nouveau'} ${noun}`, e: f ? 'e' : '', he: f ? 'elle' : 'il',
  }
}

/**
 * États d'une unité. 'ready' : générée ; 'busy' : en cours ; 'written' : texte écrit, pas encore généré ; 'todo' : rien encore (à
 * écrire ou à générer, selon l'outil).
 */
export const STATUSES = ['ready', 'busy', 'written', 'todo']

const cap = (w) => w[0].toUpperCase() + w.slice(1)
/** Libellé court d'un état : « Prêt » / « Prête », « En cours », « Écrit » / « Écrite », « À écrire » (ou `unit.todo`, ex. « À générer »). */
export function statusLabel(status, unit = {}) {
  if (status === 'ready') return cap(unitWords(unit).ready)
  if (status === 'written') return cap(unitWords(unit).written)
  if (status === 'busy') return 'En cours'
  return unit.todo ?? 'À écrire'
}

/**
 * Étapes voisines de `step` dans `steps` ([{ key, label }], les onglets du panneau) : `{ prev, next }`, chacune `null` au bord ou si
 * l'étape n'existe pas. Sert au pied de navigation d'une étape sans action (« ← Recueil », « Suivant : Contes → »).
 */
export function stepNav(steps, step) {
  const list = Array.isArray(steps) ? steps : []
  const i = list.findIndex((s) => s?.key === step)
  if (i < 0) return { prev: null, next: null }
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null }
}

/**
 * Fil d'Ariane d'un projet ouvert, après le projet de la barre du haut (pages/Cinema.jsx) : « Empires d’Afrique · Faceless » ; le format
 * seul tant que la production n'a pas de nom (comme la ligne sous le titre du panneau sur téléphone, absente sans nom).
 */
export const projectCrumb = (title, label) => [String(title ?? '').trim(), label].filter(Boolean).join(' · ')

/** Résumé « 1 prêt sur 6 », « 3 prêtes sur 7 », « 0 prêt sur 12 » (un état `ready` compte comme prêt). */
export function readySummary(units, unit = {}) {
  const list = Array.isArray(units) ? units : []
  return readyText(list.filter((u) => u?.status === 'ready').length, list.length, unit)
}

/** Le même à partir des nombres : « 1 prête sur 20 », « 2 prêtes sur 20 », « 0 prête sur 20 » (`unit` : voir `unitWords`). */
export function readyText(n, total, unit = {}) {
  const w = unitWords(unit)
  return `${n} ${n >= 2 ? w.readyPlural : w.ready} sur ${total}`
}

/**
 * Exports ou options payantes : les `free` premiers sont gratuits et cochés par défaut, les suivants PRO et décochés.
 * Un `pro` ou `checked` posé sur l'élément l'emporte. Renvoie de nouveaux objets `{ …item, pro, checked }`.
 */
export function withProDefaults(items, free = 1) {
  const list = Array.isArray(items) ? items : []
  return list.map((it, i) => {
    const pro = it.pro ?? i >= free
    return { ...it, pro: Boolean(pro), checked: it.checked ?? !pro }
  })
}

/** Nombre d'options PRO cochées (pour annoncer le supplément). */
export const proChecked = (items) => (Array.isArray(items) ? items : []).filter((it) => it.pro && it.checked).length

/**
 * Épisodes d'une saison pour le sélecteur, la grille et le lecteur (productions podcast et série) : ceux de la saison écrite (`season`,
 * statut 'written', leur titre et leur résumé), puis, si le format en demande plus (`n`), les suivants (`todoTitle`, statut 'todo').
 * Total : `n`, ou la saison écrite si elle en compte plus (rien d'écrit n'est caché). Les `shown` premiers seulement ; `rest` : le
 * nombre de ceux qui ne sont pas montrés. Un épisode écrit garde l'identifiant de la saison (celui que l'API connaît pour son script et
 * sa génération ; l'écriture de la saison les numérote `ep1`, `ep2`…, donc l'épisode choisi reste le même quand la saison est
 * réécrite) ; ceux à écrire prennent `ep` et leur rang (`ep7`), sans reprendre un identifiant déjà pris. Rend aussi `written` (épisodes écrits), `meta` (« 12 écrits », « 12 à écrire », « 6 écrits · 6 à écrire ») et `more` (la
 * case finale de la grille : « + 12 épisodes à écrire », « + 12 épisodes écrits », null s'il n'en reste pas).
 * `unit` (voir `unitWords`) : l'unité affichée, l'épisode par défaut ; une vidéo faceless donne « Vidéo 3 », « 6 écrites · 14 à écrire »,
 * « + 14 vidéos à écrire » (un épisode, au masculin : « Épisode 3 », « 6 écrits · 4 à écrire »). `ready` (nombre d'unités générées,
 * facultatif) : `meta` dit alors « 1 prête sur 20 » (série faceless), « 1 prêt sur 10 » (animation).
 */
export function seasonEpisodes(n, shown = 12, season = [], { todoTitle = 'À venir', unit = {}, ready } = {}) {
  const written = Array.isArray(season) ? season : []
  const total = Math.max(Number.isInteger(n) && n > 0 ? n : 0, written.length)
  const w = unitWords(unit)
  const e = unit.feminine ? 'e' : ''
  const taken = new Set(written.map((ep) => ep.id))
  const free = (id) => { let x = id; for (let k = 2; taken.has(x); k++) x = `${id}-${k}`; taken.add(x); return x }
  const items = Array.from({ length: Math.min(total, shown) }, (_, i) => {
    const ep = written[i]
    return ep
      ? { id: ep.id || `ep${i + 1}`, title: ep.title.trim() || `${cap(w.noun)} ${i + 1}`, summary: ep.summary.trim(), status: 'written' }
      : { id: free(`ep${i + 1}`), title: todoTitle, status: 'todo' }
  })
  const todo = total - written.length
  const rest = total - items.length
  const restTodo = Math.min(rest, todo)
  const meta = Number.isInteger(ready) && ready >= 0
    ? readyText(ready, total, unit)
    : [written.length && `${written.length} écrit${e}${written.length > 1 ? 's' : ''}`, todo && `${todo} à écrire`].filter(Boolean).join(' · ')
  const eps = `+ ${rest} ${w.noun}${rest > 1 ? 's' : ''}`
  const more = !rest ? null : restTodo === rest ? `${eps} à écrire` : restTodo === 0 ? `${eps} écrit${e}${rest > 1 ? 's' : ''}` : eps
  return { items, total, rest, written: written.length, meta, more }
}
