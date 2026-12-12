/**
 * Idée tapée dans la barre de l'accueil, transmise au studio par l'adresse : `/cinema?p=<texte>&m=image|video`.
 * Visiteur pas encore connecté : `/sign-up?redirect_url=<cette adresse encodée>`, et Clerk l'y ramène après l'inscription.
 * Sans React ni navigateur (testé par node --test).
 */

/**
 * Longueur gardée : une idée, pas un script. L'adresse est encodée deux fois quand elle passe par l'inscription (un « é » y prend
 * 10 caractères) : 1 000 caractères la gardent loin des limites d'URL des serveurs (16 ko chez Cloudflare).
 */
export const PROMPT_MAX = 1000
export const PROMPT_MODES = ['image', 'video']

// Caractères de contrôle retirés, sauf la tabulation et le retour à la ligne.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g // eslint-disable-line no-control-regex

/** Texte propre : une chaîne, sans caractère de contrôle, sans blanc autour, coupée à PROMPT_MAX caractères (sans casser un émoji). */
export function cleanPrompt(v) {
  if (typeof v !== 'string') return ''
  const s = v.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim()
  const chars = Array.from(s)
  return chars.length > PROMPT_MAX ? chars.slice(0, PROMPT_MAX).join('').trim() : s
}

/** Mode accepté (image ou video), sinon null. */
export const promptMode = (m) => (PROMPT_MODES.includes(m) ? m : null)

/** Le studio avec l'idée et le mode (vidéo par défaut), ou le studio seul si le texte est vide. */
export function studioLink(text, mode) {
  const p = cleanPrompt(text)
  if (!p) return '/cinema'
  return `/cinema?${new URLSearchParams({ p, m: promptMode(mode) ?? 'video' })}`
}

/** Où mène « Créer » : le studio si l'on est connecté, sinon l'inscription, qui y renvoie ensuite (l'idée comprise). */
export function startLink(text, mode, signedIn) {
  const to = studioLink(text, mode)
  if (signedIn) return to
  return to === '/cinema' ? '/sign-up' : `/sign-up?redirect_url=${encodeURIComponent(to)}`
}

/** Lecture côté studio : { text, mode } d'après `?p` et `?m` (texte nettoyé, mode vidéo s'il est absent ou inconnu), ou null sans texte. */
export function readPromptLink(search) {
  const q = new URLSearchParams(search ?? '')
  const text = cleanPrompt(q.get('p') ?? '')
  return text ? { text, mode: promptMode(q.get('m')) ?? 'video' } : null
}
