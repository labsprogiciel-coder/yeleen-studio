/**
 * Version anglaise d'un texte amélioré (« Améliorer », voir enhance.js) : l'utilisateur garde son texte à l'écran et dans son historique,
 * le modèle d'image ou de vidéo reçoit l'anglais. L'application renvoie les paires `english: [{ from, to }]` avec la génération ; un texte
 * modifié depuis ne correspond plus à `from` et part tel quel, jamais avec une traduction périmée.
 */
import { MAX_CHARS, tokensOf } from './enhance.js'

const MAX_PAIRS = 10
const norm = (t) => t.normalize('NFC').replace(/\s+/g, ' ').trim()
// Les fichiers cités, dans notre écriture et dans celle que Happy Wan reconnaît aussi (« <<<image_1>>> », voir citeHappyWan).
const cited = (t) => [...tokensOf(t), ...new Set((t.match(/<<<\w+>>>/g) ?? []).map((m) => m.toLowerCase()))]
const sameTokens = (a, b) => {
  const x = cited(a), y = cited(b)
  return x.length === y.length && x.every((t) => y.includes(t))
}

/** Les paires utilisables d'une demande : deux textes non vides, dans la limite (`max`), qui citent les mêmes fichiers. */
export function englishPairs(list, max = MAX_CHARS) {
  if (!Array.isArray(list)) return []
  return list.slice(0, MAX_PAIRS).flatMap((p) => {
    if (typeof p?.from !== 'string' || typeof p?.to !== 'string') return []
    const from = norm(p.from), to = p.to.trim()
    return from && to && to.length <= max && sameTokens(from, to) ? [{ from, to }] : []
  })
}

/** Le texte en anglais si une paire porte exactement sur lui, sinon tel quel. */
export const inEnglish = (text, pairs) => (typeof text === 'string' && pairs.length ? pairs.find((p) => p.from === norm(text))?.to ?? text : text)

/** La demande telle qu'elle part au modèle : prompt, plans et textes des champs (`keys` d'un outil ou d'un workflow) en anglais ; null si rien ne change. */
export function englishRequest(req, pairs, keys = []) {
  if (!pairs.length) return null
  let changed = false
  const en = (t) => { const r = inEnglish(t, pairs); if (r !== t) changed = true; return r }
  const next = {
    ...req,
    ...(typeof req.prompt === 'string' ? { prompt: en(req.prompt) } : {}),
    ...(Array.isArray(req.plans) ? { plans: req.plans.map((p) => ({ ...p, text: en(p?.text) })) } : {}),
    ...(req.inputs && keys.length ? { inputs: { ...req.inputs, ...Object.fromEntries(keys.filter((k) => typeof req.inputs[k] === 'string').map((k) => [k, en(req.inputs[k])])) } } : {}),
  }
  return changed ? next : null
}
