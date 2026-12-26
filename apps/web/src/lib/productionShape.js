/**
 * Briques de la normalisation des productions (lib/podcastData.js, lib/dramaData.js) : texte borné, choix dans une liste, identifiants
 * d'éléments, cases à cocher. Pur (ni React ni DOM). Copie voulue des mêmes fonctions de l'API (apps/api/src/productions.js) : pas de
 * paquet partagé entre le site et le Worker ; les tests de parité (test/podcastData.test.js, test/dramaData.test.js) comparent les sorties.
 */

// Texte : chaîne gardée telle quelle, nombre fini converti, le reste vide. Caractères de contrôle retirés (sauf tabulation et retour
// à la ligne si `lines`), coupé en points de code (jamais une moitié d'emoji).
const CONTROL = /[\u0000-\u001f\u007f]/g
const CONTROL_INLINE = /[\u0000-\u0008\u000b-\u001f\u007f]/g
export function text(v, max, { lines = false } = {}) {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return [...s.replace(lines ? CONTROL_INLINE : CONTROL, '').slice(0, max * 2)].slice(0, max).join('')
}
export const isObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
/** Valeur de `list` (un nombre écrit en texte compte si la liste est de nombres), sinon `fallback`. */
export const oneOf = (v, list, fallback) => { const n = typeof list[0] === 'number' && (typeof v === 'string' || typeof v === 'number') ? Number(v) : v; return list.includes(n) ? n : fallback }
/** Identifiant d'élément (ligne du déroulé, personnage, épisode) : lettres, chiffres, « _ » et « - » ; vide ou déjà pris : `fallback`, rendu unique. */
export function ids(items, max, fallback) {
  const seen = new Set()
  return items.map((it, i) => {
    let id = typeof it.id === 'string' ? it.id.replace(/[^\w-]/g, '').slice(0, max) : ''
    if (!id || seen.has(id)) { id = fallback(i); for (let n = 2; seen.has(id); n++) id = `${fallback(i)}-${n}`.slice(0, max) }
    seen.add(id)
    return { ...it, id }
  })
}
// Cases à cocher { id: booléen } : clés valides seulement (une clé trop longue est ignorée, pas coupée), `true` strict, `max` entrées.
const KEY = /^[\w-]{1,40}$/
export const flags = (v, max) => Object.fromEntries((isObject(v) ? Object.entries(v) : []).filter(([k]) => KEY.test(k)).slice(0, max).map(([k, b]) => [k, b === true]))

/** Taille en octets du JSON de `data`, telle que l'API la mesure. */
export const dataBytes = (data) => new TextEncoder().encode(JSON.stringify(data)).length
/** Taille maximale du JSON de `data` (octets) : au-delà, l'API répond 413 `too_large`. Commune à tous les `kind`. */
export const MAX_DATA_BYTES = 128 * 1024
/** Nom d'une production (nom de l'émission, de la série), comme l'API : 80 caractères au plus, sur une ligne. */
export const normalizeTitle = (v) => text(v, 80)
/** Deux déroulés identiques : mêmes lignes, dans le même ordre (identifiant, titre et durée). */
export const sameOutline = (a, b) => a.length === b.length && a.every((o, i) => o.id === b[i].id && o.title === b[i].title && o.duration === b[i].duration)

const FILE_ID = /^[\w:.-]{1,80}$/
/** `{ image }` d'un animateur, d'un personnage ou d'un décor (identifiant dans la bibliothèque), seulement s'il est valide. */
export const imageOf = (it) => (typeof it.image === 'string' && FILE_ID.test(it.image) ? { image: it.image } : {})
