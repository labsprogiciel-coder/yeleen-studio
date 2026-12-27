/**
 * Entrée envoyée à fal pour chaque modèle. Les champs viennent des schémas OpenAPI publiés par fal
 * (https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=…) ; on n'envoie que ce que le modèle accepte.
 * Les modèles servis par Higgsfield (`provider: 'higgsfield'` : Soul 2, Soul Cinema, Soul Standard, Cinema Studio 4.0, outils Genjutsu) passent aussi par
 * `buildInput` ; leurs champs viennent de la documentation de son API (https://docs.higgsfield.ai/docs/models/…).
 */
import { splitLines } from '@studio/catalog/workflows'
import { toolInput } from '@studio/catalog/tools'
import { dims } from '@studio/catalog/edit-models'
import { styleText } from '@studio/catalog/styles'
import { citeHappyWan, videoText } from '@studio/catalog/text' // le même texte que compte l'application

// `style` : identifiant d'un style du catalogue (voir packages/catalog/src/styles.js), traduit ici en consigne.
const joinPrompt = (req) => [req.prompt?.trim(), req.styleHint, styleText(req.style), req.brandStyle].filter(Boolean).join(', ')
/** Texte d'un plan (prompts par plan) suivi du style ; `max` coupe le texte du plan, jamais le style. */
const shotText = (req, t, max = Infinity) => {
  const style = styleText(req.style)
  return style ? `${t.trim().slice(0, Math.max(0, max - style.length - 2))}, ${style}` : t.trim().slice(0, max)
}
const KLING4_SHOT = 512 // longueur au plus d'un plan de Kling 4.0, style compris
/** Vrai si aucun plan de la demande ne serait coupé à l'envoi (voir shotText). */
export function shotsFit(model, req) {
  const shots = model.id === 'kling-4' ? (req.plans ?? []).filter((p) => p.text?.trim()) : []
  return shots.length < 2 || shots.every((p) => shotText(req, p.text).length <= KLING4_SHOT)
}
const ratio = (r) => (!r || r === 'Auto' ? 'auto' : r)

/** Les champs d'un workflow : textes nettoyés, et chaque champ `lines` réparti sur les entrées que fal attend. */
function workflowInput(model, inputs) {
  const out = {}
  for (const f of model.inputs) {
    const v = inputs[f.key]
    if (v == null || v === '') continue
    if (f.type === 'lines') Object.assign(out, f.expand(splitLines(v)))
    else out[f.key] = f.type === 'text' ? v.trim() : v
  }
  return out
}

export function buildInput(kind, model, req) {
  if (kind === 'workflow') return workflowInput(model, req.inputs ?? {})
  if (kind === 'tool') return toolInput(model, req.inputs ?? {})
  if (kind === 'tryon') return { model_image: req.modelImageUrl, garment_image: req.garmentImageUrl, num_samples: 1, output_format: 'png' }
  if (kind === 'image') {
    const prompt = joinPrompt(req)
    const res = req.resolution ?? model.caps.resolutions[0]
    if (model.id === 'flux-3') {
      return { prompt, aspect_ratio: ratio(req.ratio), resolution: res.toLowerCase(), output_format: 'png' }
    }
    if (model.provider === 'higgsfield') { // une image par demande, format et résolution parmi ceux du catalogue ; champs documentés seulement
      const r = model.caps.ratios.includes(req.ratio) ? req.ratio : model.caps.ratios[0]
      const size = model.caps.resolutions.includes(res) ? res : model.caps.resolutions[0]
      // Soul 2, Soul Cinema, Soul Standard : même schéma ; style, graine et lot (batch_size) laissés à leur valeur par défaut.
      return { prompt, aspect_ratio: r, resolution: size }
    }
    if (model.id === 'krea-3') { // taille exacte au format choisi : le prix (au mégapixel) est celui calculé à l'envoi
      const r = model.caps.ratios.includes(req.ratio) ? req.ratio : model.caps.ratios[0]
      return { prompt, image_size: dims(r, model.caps.resUnits[res]), output_format: 'png' }
    }
    // Nano Banana (Pro et 2) : même schéma. `seed` et `outputFormat` (png par défaut) : envoyés par le moteur « Images + voix off »
    // des épisodes faceless, vérifiés par pricing.js ; la graine reste en plus bornée à 31 bits (entier signé du fournisseur).
    return clean({
      prompt,
      num_images: Math.min(Math.max(1, req.count ?? 1), model.caps.maxImages),
      aspect_ratio: ratio(req.ratio),
      resolution: res,
      output_format: req.outputFormat ?? 'png',
      seed: Number.isInteger(req.seed) ? req.seed & 0x7fffffff : undefined,
    })
  }
  if (kind === 'audio') {
    const has = (p) => model.caps.params.includes(p)
    const input = { text: req.prompt.trim(), voice: req.voice ?? 'Rachel' }
    if (has('stability') && req.stability != null) input.stability = req.stability
    if (has('language') && req.language && req.language !== 'auto') input.language_code = req.language
    if (has('normalization') && req.normalization) input.apply_text_normalization = req.normalization
    if (has('timestamps') && req.timestamps) input.timestamps = true
    return input
  }
  if (kind === 'video') return videoInput(model, req)
  throw new Error(`type non pris en charge : ${kind}`)
}

/** Fichiers produits, au même format quel que soit le modèle : [{ url, contentType, width?, height? }]. */
/**
 * Un workflow rend les champs de son nœud de sortie : on ne connaît pas leur forme à l'avance, on cherche donc tous les fichiers
 * (objets avec une adresse et un type de média ou un nom de fichier), vidéos d'abord.
 */
const TYPES = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', wav: 'audio/wav' }
const typeOf = (name) => TYPES[/\.([a-z0-9]+)(\?|$)/i.exec(name)?.[1]?.toLowerCase()]

export function workflowFiles(result) {
  const found = []
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk)
    if (x && typeof x === 'object') {
      if (typeof x.url === 'string' && /^https:\/\//.test(x.url) && (x.content_type || x.file_name || typeOf(x.url))) found.push({ url: x.url, contentType: x.content_type ?? typeOf(x.file_name ?? x.url), width: x.width, height: x.height })
      else Object.values(x).forEach(walk)
    }
  }
  walk(result)
  const rank = (f) => (/^video/.test(f.contentType ?? '') ? 0 : /^image/.test(f.contentType ?? '') ? 1 : 2)
  return [...new Map(found.map((f) => [f.url, f])).values()].sort((a, b) => rank(a) - rank(b))
}

export function outputsOf(kind, result) {
  const file = (f) => ({ url: f.url, contentType: f.content_type, width: f.width, height: f.height })
  if (kind === 'image' || kind === 'tryon') return (result.images ?? []).map(file)
  if (kind === 'workflow') return workflowFiles(result)
  if (kind === 'tool') {
    const found = workflowFiles(result)
    // Assemblage (`fal-ai/ffmpeg-api/compose`, outil interne faceless-compose) : { video_url, thumbnail_url } en simples adresses,
    // que workflowFiles ne voit pas. Lu seulement quand rien d'autre n'est trouvé : les autres outils ne changent pas.
    if (!found.length && typeof result?.video_url === 'string' && /^https:\/\//.test(result.video_url)) return [{ url: result.video_url, contentType: 'video/mp4' }]
    return found
  }
  if (kind === 'audio') return result.audio ? [file(result.audio)] : []
  if (kind === 'video') return result.video ? [file(result.video)] : []
  return []
}

/**
 * Motif d'échec d'une génération terminée sans fichier. Nano Banana refuse un contenu par une réponse 200 sans image (`images: []`),
 * avec une explication (`description`) : c'est un refus de modération, pas une panne du fournisseur. Le reste : `provider`.
 */
export function noOutputFailure(kind, result) {
  const refused = kind === 'image' && Array.isArray(result?.images) && !result.images.length && typeof result.description === 'string' && result.description.trim()
  return refused ? 'moderation' : 'provider'
}

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null))

/**
 * Vidéo : un schéma par famille de modèle (lus dans les OpenAPI de fal). `req.plans` : [{ text, dur }] ; `req.secs` : durée totale.
 * Les images et l'audio d'entrée sont des adresses du stockage de fal (voir POST /uploads).
 */

/**
 * Le point d'accès d'un modèle : chez fal et Higgsfield, son endpoint ; chez Runware, son identifiant (AIR). Un modèle à deux points d'accès
 * passe par `textEndpoint` quand la demande n'a ni image de départ (Kling 4.0, Wan 3.0, Flux 3 Max) ni référence (Happy Wan). Kling 4.5
 * en a un troisième, `refEndpoint`, pour les références, et prend une image de fin seule (`endFrame: true`). Les
 * modèles sans `caps.references` n'en reçoivent jamais : pricing.js les refuse avant l'envoi.
 */
export function endpointFor(model, req = {}) {
  if (model.provider === 'runware') return model.air
  const refs = Boolean(req.references?.length)
  if (refs && model.refEndpoint) return model.refEndpoint
  const frame = req.startImageUrl || (model.caps?.endFrame === true && req.endImageUrl)
  return model.textEndpoint && !frame && !refs ? model.textEndpoint : model.endpoint
}

function videoInput(model, req) {
  const text = videoText(req)
  const secs = req.secs
  const res = req.resolution
  const sound = req.sound !== false

  if (model.id === 'cinema-studio-4') {
    // Higgsfield, Cinema Studio 4.0 (https://docs.higgsfield.ai/docs/models/cinema-studio-4/generate.md) : le schéma refuse tout autre
    // champ. Sans référence : texte vers vidéo ; avec des images ou de l'audio : références, citées « <<<image_1>>> », « <<<audio_1>>> »
    // (on traduit nos « @Image1 », « @Audio1 » ; un numéro sans fichier reste tel quel, l'API refuserait un jeton sans média).
    // Les réglages de mise en scène (genre, lumière, caméra…) ne sont pas envoyés : le modèle les choisit.
    const refs = req.references ?? []
    const urls = { image: refs.filter((r) => r.kind === 'image').map((r) => r.url), audio: refs.filter((r) => r.kind === 'audio').map((r) => r.url) }
    const cite = (t) => t.replace(/@(Image|Audio)(\d+)/g, (all, k, n) => (Number(n) >= 1 && Number(n) <= urls[k.toLowerCase()].length ? `<<<${k.toLowerCase()}_${Number(n)}>>>` : all))
    return clean({
      prompt: cite(text),
      duration: Math.round(secs),
      resolution: res,
      aspect_ratio: req.ratio,
      generate_audio: sound, // vrai par défaut chez Higgsfield : toujours envoyé, pour qu'une vidéo muette le reste
      image_urls: listOrNone(urls.image),
      audio_urls: listOrNone(urls.audio),
    })
  }
  if (model.id === 'happy-wan') {
    // fal, Happy Wan (https://fal.ai/models/alibaba/happy-wan/reference-to-video/llms.txt) : références citées en clair, par position,
    // « Image 1 », « Audio 1 » (vérifié par un appel réel). On traduit nos « @Image3 », et les « <<<image_3>>> » de Higgsfield collés
    // tels quels ; un numéro sans fichier reste tel quel (citeHappyWan, partagé avec la limite de texte). Sans référence, le même corps
    // part vers text-to-video (voir endpointFor).
    const refs = req.references ?? []
    const urls = { image: refs.filter((r) => r.kind === 'image').map((r) => r.url), audio: refs.filter((r) => r.kind === 'audio').map((r) => r.url) }
    return clean({
      prompt: citeHappyWan(text, refs),
      duration: Math.round(secs),
      resolution: res, // toujours envoyé : 1080p par défaut chez fal
      aspect_ratio: !req.ratio || req.ratio === 'auto' ? 'adaptive' : req.ratio,
      audio: sound, // toujours envoyé : vrai par défaut chez fal, une vidéo muette le reste
      reference_image_urls: listOrNone(urls.image),
      reference_audio_urls: listOrNone(urls.audio),
    })
  }
  if (model.id === 'h3-max' || model.id === 'h3-max-turbo') {
    return clean({
      prompt: text,
      prompt_expansion_mode: 'balanced',
      image_url: req.startImageUrl,
      end_image_url: req.endImageUrl,
      target_audio_url: req.audioUrl,
      resolution: res?.toUpperCase(), // « 768p » → « 768P »
      duration: secs,
    })
  }
  if (model.id === 'kling-4-5') {
    // Trois schémas (voir endpointFor). Avec des références : `image_urls`, citées « @Image1 » (lu tel quel par fal), puis les images de
    // départ et de fin, dans l'ordre des numéros que montre l'application. Sinon : images clés, dont le format suit l'image.
    const refs = (req.references ?? []).filter((r) => r.kind === 'image').map((r) => r.url)
    const framed = !refs.length && Boolean(req.startImageUrl || req.endImageUrl)
    return clean({
      prompt: text,
      image_urls: refs.length ? [...refs, req.startImageUrl, req.endImageUrl].filter(Boolean) : undefined,
      start_image_url: framed ? req.startImageUrl : undefined,
      end_image_url: framed ? req.endImageUrl : undefined,
      duration: Math.round(secs),
      resolution: res, // toujours envoyé : 1080p par défaut chez fal
      aspect_ratio: framed ? undefined : req.ratio || 'auto',
    })
  }
  if (model.id === 'kling-4') {
    // Plusieurs plans : multi_prompt (la durée est la somme des plans) ; un seul : prompt et duration.
    const shots = req.plans.filter((p) => p.text.trim())
    const multi = shots.length > 1
    return clean({
      start_image_url: req.startImageUrl,
      end_image_url: req.startImageUrl ? req.endImageUrl : undefined,
      prompt: multi ? undefined : text,
      multi_prompt: multi ? shots.map((p) => ({ prompt: shotText(req, p.text, KLING4_SHOT), duration: Math.round(p.dur) })) : undefined,
      duration: multi ? undefined : Math.round(secs),
      resolution: res,
      aspect_ratio: req.startImageUrl ? undefined : req.ratio, // avec une image, le format suit l'image
    })
  }
  if (model.id === 'wan-3') {
    return clean({
      prompt: text,
      start_image_url: req.startImageUrl,
      end_image_url: req.startImageUrl ? req.endImageUrl : undefined, // la fin exige un départ
      duration: Math.round(secs),
      resolution: res,
      aspect_ratio: !req.ratio || req.ratio === 'auto' ? 'adaptive' : req.ratio,
      audio: sound,
    })
  }
  if (model.id === 'flux-3-max') {
    return clean({
      prompt: text,
      image_url: req.startImageUrl,
      end_image_url: req.startImageUrl ? req.endImageUrl : undefined, // la fin exige un départ
      duration: Math.round(secs),
      resolution: res,
      aspect_ratio: req.ratio || 'auto',
      generate_audio: sound,
    })
  }
  if (model.input === 'audio' && model.id.startsWith('ltx-')) {
    // LTX 2.3 et 2.5 (Pro et Fast) : audio vers vidéo, image de départ facultative
    return clean({ audio_url: req.audioUrl, image_url: req.startImageUrl, prompt: text || undefined, aspect_ratio: req.ratio })
  }
  // LTX 2.3 et 2.5 : image vers vidéo ou texte vers vidéo
  return clean({
    prompt: text,
    image_url: model.caps.startFrame === 'none' ? undefined : req.startImageUrl,
    end_image_url: model.caps.endFrame ? req.endImageUrl : undefined,
    duration: secs,
    resolution: res,
    fps: req.fps,
    aspect_ratio: req.ratio,
    generate_audio: sound,
    camera_motion: model.caps.cameraMotion && req.camera && req.camera !== 'none' ? req.camera : undefined,
  })
}

/**
 * Runware (modèles du catalogue avec `provider: 'runware'`) : un format commun (`positivePrompt`, `duration`, `inputs.*`, `settings`,
 * `providerSettings`) et des règles propres à chaque modèle, lues dans https://runware.ai/docs/models/<modèle> (« Compatibility &
 * Validation »). Les fichiers d'entrée restent des adresses du stockage de fal (POST /uploads) : Runware les télécharge.
 */
// Dimensions acceptées par format et résolution (Seedance 2.5 ; Veo 3.1 Lite n'en garde que 16:9 et 9:16 en 720p et 1080p).
const DIMS = {
  '480p': { '21:9': [992, 432], '16:9': [854, 480], '4:3': [752, 560], '1:1': [640, 640], '3:4': [560, 752], '9:16': [480, 854] },
  '720p': { '21:9': [1470, 630], '16:9': [1280, 720], '4:3': [1112, 834], '1:1': [960, 960], '3:4': [834, 1112], '9:16': [720, 1280] },
  '1080p': { '21:9': [2206, 946], '16:9': [1920, 1080], '4:3': [1664, 1248], '1:1': [1440, 1440], '3:4': [1248, 1664], '9:16': [1080, 1920] },
}
const size = (res, r) => { const d = DIMS[res]?.[r]; return d ? { width: d[0], height: d[1] } : {} }
const frames = (start, end) => [start && { image: start, frame: 'first' }, end && { image: end, frame: 'last' }].filter(Boolean)
const listOrNone = (a) => (a.length ? a : undefined)

/**
 * Seedance 2.5 : texte seul, images de départ et de fin (`frameImages`), références (« @Image1 », « @Video1 », « @Audio1 » dans le
 * prompt, dans l'ordre de `references` ; l'image de départ, l'image de fin et l'audio fournis à part passent après), ou une vidéo à
 * modifier ou prolonger (`inputs.video`, la première vidéo citée). `frameImages` ne se combine pas avec des références, et un format
 * choisi (`width`/`height`) ne se combine ni avec `resolution` ni avec des images de départ ou une vidéo source.
 */
function seedanceRunware(req, text) {
  const refs = req.references ?? []
  const of = (k) => refs.filter((r) => r.kind === k).map((r) => r.url)
  const task = req.task ?? 'reference'
  const base = { positivePrompt: text || undefined, duration: Math.round(req.secs), settings: { audio: req.sound !== false } }
  const images = [...of('image'), req.startImageUrl, req.endImageUrl].filter(Boolean)
  const audios = [...of('audio'), req.audioUrl].filter(Boolean)
  if (task === 'editing' || task === 'extension') {
    const [video, ...others] = of('video')
    return clean({
      ...base,
      duration: task === 'editing' ? 'auto' : base.duration, // une modification dure autant que la vidéo source
      resolution: req.resolution,
      settings: { ...base.settings, operation: task === 'editing' ? 'edit' : 'extend' },
      inputs: clean({ video, referenceVideos: listOrNone(others), referenceImages: listOrNone(images), referenceAudios: listOrNone(audios) }),
    })
  }
  const hasRefs = refs.length > 0 || Boolean(req.audioUrl)
  if (!hasRefs && (req.startImageUrl || req.endImageUrl)) return clean({ ...base, resolution: req.resolution, inputs: { frameImages: frames(req.startImageUrl, req.endImageUrl) } })
  const sized = req.ratio && req.ratio !== 'auto' ? size(req.resolution, req.ratio) : { resolution: req.resolution }
  if (!hasRefs) return clean({ ...base, ...sized })
  return clean({ ...base, ...sized, inputs: clean({ referenceImages: listOrNone(images), referenceVideos: listOrNone(of('video')), referenceAudios: listOrNone(audios) }) })
}

/**
 * Kling 3.0 (Pro et Standard) : image vers vidéo, avec image de fin, personnages et objets (`inputs.elements`, cités dans le prompt
 * par « <<<element_1>>> » : on traduit nos « @Element1 ») et plusieurs plans (`multiPrompt`, qui remplace `positivePrompt`).
 * Un élément image demande une image de face et au moins une image : on donne la même.
 */
function klingRunware(req, text) {
  const cite = (t) => t.replace(/@Element(\d+)/g, '<<<element_$1>>>')
  const multi = req.plans.length > 1
  const elements = (req.elements ?? []).map((e, i) => {
    const head = { id: `element_${i + 1}`, description: `Élément ${i + 1}` }
    return e.kind === 'video' ? { ...head, videos: [e.url] } : { ...head, frontalImage: e.url, images: [e.url] }
  })
  return clean({
    positivePrompt: multi ? undefined : cite(text),
    duration: Math.round(req.secs),
    inputs: clean({ frameImages: frames(req.startImageUrl, req.endImageUrl), elements: listOrNone(elements) }),
    providerSettings: { klingai: clean({ sound: req.sound !== false, multiPrompt: multi ? req.plans.map((p) => ({ prompt: cite(shotText(req, p.text)), duration: Math.round(p.dur) })) : undefined }) },
  })
}

/** Veo 3.1 Lite : sans image, un format (`width`/`height`) ; avec une image de départ ou de fin, `resolution` et le format de l'image. */
function veoRunware(req, text) {
  const fr = frames(req.startImageUrl, req.endImageUrl)
  return clean({
    positivePrompt: text,
    duration: req.secs,
    ...(fr.length ? { resolution: req.resolution } : size(req.resolution, req.ratio ?? '16:9')),
    inputs: fr.length ? { frameImages: fr } : undefined,
    providerSettings: { google: { generateAudio: req.sound !== false } },
  })
}

/** Tâche `videoInference` envoyée à Runware pour un modèle du catalogue servi par Runware (sans `taskType` ni `taskUUID`). */
export function runwareInput(model, req) {
  const text = videoText(req)
  const build = model.id === 'seedance-2-5' ? seedanceRunware : model.id.startsWith('kling-3') ? klingRunware : model.id === 'veo-3-1-lite' ? veoRunware : null
  if (!build) throw new Error(`modèle Runware sans entrée : ${model.id}`)
  return { model: model.air, ...build(req, text) }
}
