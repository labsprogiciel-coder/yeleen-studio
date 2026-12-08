/**
 * Partage (D1) : le code de partage de chaque compte, le filigrane des exports et la première source d'un compte.
 * - Code : six caractères tirés au hasard (minuscules et chiffres, sans 0/o, 1/l/i), créé à la première demande, stable ensuite.
 * - Filigrane : tant que le compte n'a aucune recharge aboutie (table `topups`, copie du Durable Object), ses exports portent
 *   « Fait avec Qreativ » ; dès la première, plus rien (anciens fichiers compris : le filigrane n'est posé qu'à l'export).
 * - Source : utm_* et `ref` du premier lien suivi, une seule fois, dans les 24 h qui suivent la création du compte.
 */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const CODE_LEN = 6
const SOURCE_WINDOW = 24 * 3600_000
export const REF = /^[a-z0-9][a-z0-9-]{2,23}$/ // code d'un compte ou d'un créateur partenaire (« awa-k »)
const FIELD = /^[\w.+-]{1,100}$/ // valeur utm_* : lettres, chiffres, tirets, points, soulignés

export function newCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return [...random(CODE_LEN)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}

/** Code de partage du compte, créé s'il n'existe pas (quelques essais en cas de collision). */
export async function referralCode(db, id, { now = Date.now(), make = newCode } = {}) {
  const row = await db.prepare('SELECT code FROM referral_codes WHERE user_id = ?1').bind(id).first()
  if (row) return row.code
  for (let i = 0; i < 5; i++) {
    const r = await db.prepare('INSERT INTO referral_codes (code, user_id, created_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING').bind(make(), id, now).run()
    if ((r.meta?.changes ?? 0) > 0) break
  }
  // Créé ici ou, au même moment, par une autre requête du même compte : on relit la seule ligne du compte.
  const made = await db.prepare('SELECT code FROM referral_codes WHERE user_id = ?1').bind(id).first()
  if (!made) throw new Error('referral_code')
  return made.code
}

/** Vrai si le compte a au moins une recharge aboutie. */
export async function hasPaid(db, id) {
  return Boolean(await db.prepare("SELECT 1 AS ok FROM topups WHERE account = ?1 AND status = 'completed' LIMIT 1").bind(id).first())
}

const clean = (v) => (typeof v === 'string' && FIELD.test(v.trim()) ? v.trim().toLowerCase() : null)

/** Champs de source reçus du navigateur, nettoyés (une valeur invalide devient null) ; null s'il ne reste rien. */
export function sourceOf(body = {}) {
  const ref = typeof body.ref === 'string' && REF.test(body.ref.trim().toLowerCase()) ? body.ref.trim().toLowerCase() : null
  const out = { source: clean(body.source), medium: clean(body.medium), campaign: clean(body.campaign), content: clean(body.content), ref }
  const at = Number(body.landedAt)
  out.landedAt = Number.isFinite(at) && at > 0 ? Math.round(at) : null
  return Object.entries(out).some(([k, v]) => k !== 'landedAt' && v) ? out : null
}

/**
 * Enregistre la première source du compte. Rend { ok, recorded } : `recorded` faux si une source existe déjà ou si le compte a été
 * créé il y a plus de 24 h (`too_late`). Le `ref` du compte lui-même est ignoré.
 */
export async function recordSource(db, id, src, now = Date.now()) {
  const user = await db.prepare('SELECT created_at FROM users WHERE id = ?1').bind(id).first()
  if (!user) return { ok: false, error: 'not_found' }
  if (now - user.created_at > SOURCE_WINDOW) return { ok: true, recorded: false, reason: 'too_late' }
  let ref = src.ref
  if (ref) {
    const own = await db.prepare('SELECT 1 AS ok FROM referral_codes WHERE code = ?1 AND user_id = ?2').bind(ref, id).first()
    if (own) ref = null
  }
  const r = await db.prepare('INSERT INTO signup_sources (user_id, source, medium, campaign, content, ref, landed_at, recorded_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT(user_id) DO NOTHING')
    .bind(id, src.source, src.medium, src.campaign, src.content, ref, src.landedAt, now).run()
  return { ok: true, recorded: (r.meta?.changes ?? 0) > 0 }
}
