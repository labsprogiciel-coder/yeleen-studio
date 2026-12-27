/**
 * Textes tels qu'ils partent : l'API compose ainsi le texte d'une vidéo pour l'envoi (apps/api/src/inputs.js) et pour la limite du
 * fournisseur (`caps.promptMax`, apps/api/src/pricing.js) ; l'application le compte de la même façon avant d'allumer Générer.
 */
import { styleText } from './styles.js'

/** Texte d'une vidéo : les plans, la consigne du style choisi (`style`) puis le style de la marque (`brandStyle`). */
export const videoText = (req) => [req.plans.map((p) => p.text.trim()).filter(Boolean).join(' '), styleText(req.style), req.brandStyle].filter(Boolean).join(', ')

/**
 * Happy Wan : références citées en clair, par position, « Image 1 », « Audio 1 ». On traduit nos « @Image3 », et les « <<<image_3>>> »
 * de Higgsfield collés tels quels ; un numéro sans fichier reste tel quel. `references` : [{ kind }] dans l'ordre d'envoi.
 */
export function citeHappyWan(text, references = []) {
  const count = { image: 0, audio: 0 }
  for (const r of references) if (r.kind in count) count[r.kind]++
  const ok = (k, n) => Number(n) >= 1 && Number(n) <= count[k.toLowerCase()]
  const name = (k, n) => `${k[0].toUpperCase()}${k.slice(1).toLowerCase()} ${Number(n)}`
  return text
    .replace(/@(Image|Audio)(\d+)/g, (all, k, n) => (ok(k, n) ? name(k, n) : all))
    .replace(/<<<(image|audio)_(\d+)>>>/gi, (all, k, n) => (ok(k, n) ? name(k, n) : all))
}

/** Le texte que reçoit le modèle vidéo `model` : celui que mesure `caps.promptMax`. */
export const sentVideoText = (model, req) => (model.id === 'happy-wan' ? citeHappyWan(videoText(req), req.references ?? []) : videoText(req))

/** « Améliorer » (POST /enhance) : longueur du texte accepté, espaces de début et de fin retirés. */
export const ENHANCE_CHARS = { min: 3, max: 2000 }
/** « Décris ta vidéo », « Décris ton épisode » (faceless, animation, podcast, série) : longueur au plus de la demande, tapée ou améliorée. */
export const BRIEF_CHARS = 5000
/** Longueur au plus du texte qu'« Améliorer » accepte et rend, selon son `kind` : une demande d'épisode peut être bien plus longue qu'une instruction. */
export const enhanceMax = (kind) => (kind === 'brief' ? BRIEF_CHARS : ENHANCE_CHARS.max)

/**
 * « Créer les références avec l’IA » (POST /enhance, `kind: 'refs'`) : longueur du scénario lu, distincte d'« Améliorer ». Le maximum
 * est celui d'un texte Happy Wan (`caps.promptMax`), le modèle à références au texte le plus long.
 */
export const REFS_CHARS = { min: 20, max: 25000 }

/** Règles redites à la fin de chaque image de référence, même si l'utilisateur a modifié sa description. */
export const REF_IMAGE_RULES = 'Personnes fictives. Aucun texte, lettre, logo, drapeau ni insigne dans l’image.'
