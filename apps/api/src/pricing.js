import { AUDIO_MODELS, IMAGE_MODELS, TRYON_MODEL, VIDEO_MODELS, editBilledSecs, findModel, imageCost, tryonCost, videoCost, voiceCost } from '@studio/catalog'
import { findWorkflow, workflowCost, workflowInputIssue } from '@studio/catalog/workflows'
import { VOICES } from '@studio/catalog/voices'
import { sentVideoText } from '@studio/catalog/text'
import { findTool, isFileField, toolCheck, toolCost, toolEndpoint, toolInputIssue } from '@studio/catalog/tools'

const LANGS = ['auto', 'fr', 'en', 'es', 'pt', 'de', 'ar']
const IMAGE_FORMATS = ['png', 'jpeg', 'webp'] // `outputFormat` d'une image (output_format chez fal)
const SEED_MAX = 0x7fffffff // graine d'une image : entier sur 31 bits

/** Fichiers d'un outil interne : tous fournis par le serveur (`ok` : ses adresses), et au moins un. */
function serverFiles(t, inputs, ok) {
  const files = t.inputs.filter(isFileField).flatMap((f) => [inputs[f.key]].flat())
  return files.length > 0 && files.every((v) => typeof v === 'string' && ok.includes(v))
}

/**
 * Le prix d'une génération, calculé ici à partir du catalogue : le prix envoyé par l'application n'est qu'un aperçu.
 * Valide aussi les options. Retourne { ok, cost, model, count } ou { ok: false, error }.
 * `secs` : durée mesurée du fichier d'un outil facturé à la seconde de sa source (`bySecs`, voir le catalogue des outils), ou de la
 * vidéo à modifier (tâche `editing`).
 * `trusted` : adresses de fichiers fournis par le serveur lui-même (source ou fichiers fixes d'une vidéo à refaire), acceptées comme
 * des fichiers déposés (une adresse ou une liste).
 */
export function priceJob(req, { secs, trusted } = {}) {
  const ok = [trusted ?? []].flat()
  const isFile = (v) => typeof v === 'string' && (FAL_FILE.test(v) || ok.includes(v))
  if (req.kind === 'workflow') { // workflow fal : seulement ceux de la liste, entrées contrôlées, prix du catalogue
    const w = findWorkflow(req.modelId)
    if (!w) return { ok: false, error: 'unknown_model' }
    const issue = workflowInputIssue(w, req.inputs ?? {}, (v) => typeof v === 'string' && FAL_FILE.test(v))
    if (issue) return { ok: false, error: issue.startsWith('missing_') && !['text', 'lines'].includes(w.inputs.find((f) => `missing_${f.key}` === issue)?.type) ? 'invalid_file_url' : 'invalid_text' }
    return { ok: true, model: { ...w, id: w.id }, count: 1, cost: workflowCost(w) }
  }
  if (req.kind === 'tool') { // outil du studio : un point d'accès fal de la liste, entrées contrôlées, prix du catalogue
    const t = findTool(req.modelId)
    if (!t) return { ok: false, error: 'unknown_model' }
    const inputs = req.inputs ?? {}
    // Outil interne (`serverOnly`, ex. l'assemblage faceless) : chacun de ses fichiers doit venir du serveur (`trusted`), une adresse
    // fal n'y suffit pas. Un client (POST /jobs) ne peut donc jamais le lancer : il est refusé comme un outil inconnu.
    if (t.serverOnly && !serverFiles(t, inputs, ok)) return { ok: false, error: 'unknown_model' }
    const issue = toolInputIssue(t, inputs, t.serverOnly ? (v) => typeof v === 'string' && ok.includes(v) : isFile)
    if (issue) {
      const f = t.inputs.find((x) => issue.endsWith(`_${x.key}`))
      return { ok: false, error: isFileField(f) ? 'invalid_file_url' : f.type === 'text' ? 'invalid_text' : 'invalid_option' }
    }
    if (toolCheck(t, inputs)) return { ok: false, error: 'invalid_option' }
    // Point d'accès résolu ici : celui du modèle d'édition choisi pour les outils image qui en proposent plusieurs.
    return { ok: true, model: { ...t, endpoint: toolEndpoint(t, inputs) }, count: 1, cost: toolCost(t, inputs, secs) }
  }
  if (req.kind === 'tryon') { // essayage : deux photos déposées chez fal
    if (req.modelId !== TRYON_MODEL.id) return { ok: false, error: 'unknown_model' }
    if (![req.modelImageUrl, req.garmentImageUrl].every((u) => FAL_FILE.test(u ?? ''))) return { ok: false, error: 'invalid_file_url' }
    return { ok: true, model: TRYON_MODEL, count: 1, cost: tryonCost() }
  }
  const list = { image: IMAGE_MODELS, video: VIDEO_MODELS, audio: AUDIO_MODELS }[req.kind]
  if (!list) return { ok: false, error: 'unknown_kind' }
  const model = findModel(list, req.modelId)
  if (!model || model.id !== req.modelId) return { ok: false, error: 'unknown_model' }
  if (req.kind === 'image') {
    if (!req.prompt?.trim()) return { ok: false, error: 'invalid_text' }
    const res = req.resolution ?? model.caps.resolutions[0]
    if (!model.caps.resolutions.includes(res)) return { ok: false, error: 'unsupported_resolution' }
    if (req.ratio && !model.caps.ratios.includes(req.ratio)) return { ok: false, error: 'unsupported_ratio' }
    // Graine et format du fichier (moteur « Images + voix off ») : envoyés tels quels au fournisseur, donc vérifiés ici.
    if (req.seed != null && !(Number.isInteger(req.seed) && req.seed >= 0 && req.seed <= SEED_MAX)) return { ok: false, error: 'invalid_option' }
    if (req.outputFormat != null && !IMAGE_FORMATS.includes(req.outputFormat)) return { ok: false, error: 'invalid_option' }
    const count = Math.min(Math.max(1, req.count ?? 1), model.caps.maxImages)
    return { ok: true, model, count, cost: imageCost(model, res, count) }
  }
  if (req.kind === 'video') return priceVideo(req, model, isFile, secs)
  const chars = req.prompt?.trim().length ?? 0
  if (!(chars > 0)) return { ok: false, error: 'invalid_text' }
  if (req.voice && !VOICES.some((v) => v.id === req.voice)) return { ok: false, error: 'unknown_voice' }
  if (req.language && !LANGS.includes(req.language)) return { ok: false, error: 'unsupported_language' }
  return { ok: true, model, count: 1, cost: voiceCost(model, chars) }
}

/** Fichier déposé chez fal : l'hôte est fal.media ou l'un de ses sous-domaines, rien d'autre (ni « evilfal.media », ni « fal.media@… »). */
export const FAL_FILE = /^https:\/\/([a-z0-9-]+\.)*fal\.media\//

/** Durée (en secondes) refusée par les capacités `caps` d'un modèle vidéo : la règle du prix, reprise par les vidéos à refaire. */
export function badDuration(c, secs, task = 'reference') {
  if (!(secs > 0)) return true
  if (c.duration.fromAudio) return secs < c.duration.fromAudio.min || secs > c.duration.fromAudio.max
  if (c.duration.values) return !c.duration.values.includes(secs)
  if (task === 'editing') return secs > 31 // durée imposée par la vidéo modifiée (fal : « auto »)
  return secs < c.duration.min || secs > c.duration.max || Boolean(c.duration.integer && !Number.isInteger(secs))
}

function priceVideo(req, model, isFile, sourceSecs) {
  const c = model.caps
  const plans = Array.isArray(req.plans) ? req.plans : []
  if (!plans.length || plans.length > 4 || plans.some((p) => !(p.dur > 0))) return { ok: false, error: 'invalid_plans' }
  if (plans.length > 1 && !c.multiShot) return { ok: false, error: 'single_plan_only' }
  // Plusieurs plans : le fournisseur reçoit la durée de chaque plan (en secondes entières) et la vidéo dure leur somme ; elle doit
  // être la durée facturée (req.secs).
  if (plans.length > 1 && Math.abs(plans.reduce((n, p) => n + Math.round(p.dur), 0) - req.secs) > 0.05) return { ok: false, error: 'invalid_duration' }

  // Références (Seedance) : images, vidéos et audio cités dans le prompt, et tâche (prolonger ou modifier une vidéo).
  const refs = Array.isArray(req.references) ? req.references : []
  if (refs.length && !c.references) return { ok: false, error: 'references_unsupported' }
  const count = (k) => refs.filter((r) => r.kind === k).length
  if (refs.some((r) => !['image', 'video', 'audio'].includes(r.kind) || !isFile(r.url))) return { ok: false, error: 'invalid_references' }
  // Avec des références, les images de départ et de fin partent aussi comme références (Seedance 2.5, Kling 4.5) : elles comptent.
  const frames = refs.length && c.startFrame !== 'none' ? [req.startImageUrl, c.endFrame && req.endImageUrl].filter(Boolean).length : 0
  if (c.references && (count('image') + frames > c.references.images || count('video') > c.references.videos || count('audio') > c.references.audios)) return { ok: false, error: 'too_many_references' }
  const task = req.task ?? 'reference'
  if (task !== 'reference' && (!c.tasks?.includes(task) || !count('video'))) return { ok: false, error: 'task_needs_video' }

  const needsText = c.audioRef !== 'required'
  if (needsText && !plans.some((p) => p.text?.trim()) && !refs.length) return { ok: false, error: 'invalid_text' }
  if (c.promptRequired && !plans.some((p) => p.text?.trim())) return { ok: false, error: 'invalid_text' } // des références ne remplacent pas le texte (Cinema Studio 4.0)
  // Limite du fournisseur (Happy Wan : 25 000 caractères chez fal) : refusé ici plutôt que débité puis remboursé après le refus de fal.
  // Compté comme il part chez le fournisseur (sentVideoText : plans, style, style de la marque, citations « Image 1 » de Happy Wan),
  // pas sur les plans seuls.
  if (c.promptMax && plans.every((p) => typeof p?.text === 'string') && sentVideoText(model, { ...req, plans, references: refs }).length > c.promptMax) return { ok: false, error: 'prompt_too_long' }

  const secs = req.secs
  if (badDuration(c, secs, task)) return { ok: false, error: 'invalid_duration' }

  if (c.resolutions && !c.resolutions.includes(req.resolution)) return { ok: false, error: 'unsupported_resolution' }
  if (c.fps && !c.fps.includes(req.fps)) return { ok: false, error: 'unsupported_fps' }
  if (c.ratios && !c.ratios.includes(req.ratio)) return { ok: false, error: 'unsupported_ratio' }

  const files = { start: req.startImageUrl, end: req.endImageUrl, audio: req.audioUrl }
  // Cinema Studio 4.0 (`strictFiles`) : son API n'a ni image de départ, ni image de fin, ni piste audio. On refuse la demande plutôt
  // que de la facturer en laissant tomber ces fichiers (les images et l'audio y passent par les références).
  if (c.strictFiles && files.start) return { ok: false, error: 'start_unsupported' }
  if (c.strictFiles && files.end) return { ok: false, error: 'end_unsupported' }
  if (c.strictFiles && files.audio) return { ok: false, error: 'audio_unsupported' }
  if (c.startFrame === 'required' && !files.start) return { ok: false, error: 'missing_start_image' }
  if (c.endFrame === 'withStart' && files.end && !files.start) return { ok: false, error: 'missing_start_image' } // sinon l'image de fin serait ignorée
  if (c.audioRef === 'required' && !files.audio) return { ok: false, error: 'missing_audio' }
  if (Object.values(files).some((u) => u && !isFile(u))) return { ok: false, error: 'invalid_file_url' } // seulement des fichiers déposés chez fal via /uploads
  if (req.elements?.length) {
    if (!c.elements) return { ok: false, error: 'elements_unsupported' }
    if (req.elements.length > (c.maxElements ?? 4) || req.elements.some((e) => !['image', 'video'].includes(e.kind) || !isFile(e.url))) return { ok: false, error: 'invalid_elements' }
  }

  // Vidéos de référence : elles changent le tarif (Runware : tarif « vidéo en entrée » ; fal : leur durée est aussi facturée), et une
  // modification produit une vidéo aussi longue que la source : c'est la durée de celle-ci, mesurée au téléversement (`sourceSecs`, voir
  // prepareJob), qui est facturée, jamais celle que le client annonce ; sans mesure, la durée maximale. En entrée, le pire cas
  // (30,2 s) : Runware n'en facture que le tarif, pas les secondes. Le son compte aussi quand le fournisseur facture moins cher sans (Kling 3.0, Veo 3.1 Lite).
  const inputSecs = count('video') ? 30.2 : 0
  const billedSecs = task === 'editing' ? editBilledSecs(c.duration, sourceSecs) : secs
  const sound = c.audio === 'always' || req.sound !== false
  return { ok: true, model, count: 1, cost: videoCost(model, billedSecs, c.resolutions ? req.resolution : undefined, { inputSecs, sound }) }
}
