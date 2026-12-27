/**
 * Version anglaise des textes améliorés (« Améliorer », voir apps/api/src/enhance.js) : le texte de l'utilisateur reste à l'écran, l'anglais part
 * avec la génération et c'est lui que reçoit le modèle (apps/api/src/english.js). Retrouvée par le texte exact : modifié depuis, il n'a plus de
 * traduction et part tel quel. Gardée le temps de l'onglet, pour survivre à un rechargement de la page.
 */
const KEY = 'qreativ.english'
const MAX = 40
const norm = (t) => String(t ?? '').normalize('NFC').replace(/\s+/g, ' ').trim()
const store = () => { try { return globalThis.sessionStorage ?? null } catch { return null } }

let known = null
function all() {
  if (known) return known
  try {
    const list = JSON.parse(store()?.getItem(KEY) ?? '[]')
    known = new Map(Array.isArray(list) ? list.filter((x) => Array.isArray(x) && x.length === 2 && x.every((t) => typeof t === 'string')) : [])
  } catch { known = new Map() }
  return known
}

export function rememberEnglish(text, english) {
  const from = norm(text)
  if (!from || typeof english !== 'string' || !english.trim()) return
  const map = all()
  map.delete(from) // la plus récente en dernier
  map.set(from, english.trim())
  while (map.size > MAX) map.delete(map.keys().next().value)
  try { store()?.setItem(KEY, JSON.stringify([...map])) } catch { /* stockage plein ou refusé : gardée en mémoire */ }
}

/** Changement de compte (lib/auth.jsx) : les traductions de l'un ne servent jamais à l'autre. */
export function forgetEnglish() {
  known = null
  try { store()?.removeItem(KEY) } catch { /* rien à effacer */ }
}

export const englishOf = (text) => all().get(norm(text)) ?? null

/** Texte réécrit par l'application (`fn` : citations renumérotées), et sa version anglaise avec lui. */
export function carryEnglish(text, fn) {
  const next = fn(text)
  const english = next === text ? null : englishOf(text)
  if (english) rememberEnglish(next, fn(english))
  return next
}

/**
 * Paires { from, to } des textes d'une demande, ou undefined. `sent` : ces textes tels qu'ils partent (« @Image 1 » devenu « @Image1 »), et
 * `rewrite` : la même réécriture, pour l'anglais (voir lib/mentions.js).
 */
export function englishPairs(texts, { sent = texts, rewrite = (t) => t } = {}) {
  const pairs = texts.flatMap((t, i) => { const en = englishOf(t); return en ? [{ from: sent[i], to: rewrite(en) }] : [] })
  return pairs.length ? pairs : undefined
}

/** Les textes d'une génération (prompt, plans, champs), pour une demande qui ne porte pas déjà ses paires. */
export const englishFor = (body) => englishPairs([body.prompt, ...(body.plans ?? []).map((p) => p.text), ...Object.values(body.inputs ?? {})].filter((t) => typeof t === 'string'))
