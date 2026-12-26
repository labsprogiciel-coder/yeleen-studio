/**
 * Fichiers joints à une vidéo faceless, préparés puis déposés chez le fournisseur au moment de « Générer la vidéo » (`api.upload`).
 * Un fichier déjà déposé pendant la visite garde son adresse : un nouvel essai après une coupure est exactement la même demande.
 */
import { api } from './api.js'

const SENT = new Map() // `${fichier}|${cadre}` → promesse de l'adresse
const SIDE = 2048 // plus grand côté d'une photo envoyée en référence
const KEEP = ['image/jpeg', 'image/png', 'image/webp']
const FRAME = { '16:9': [1920, 1080], '9:16': [1080, 1920] }

/** Un fichier n'a pas pu être lu ou envoyé : `name` le nomme à l'écran. */
export class FileError extends Error {
  constructor(name, cause) { super('file'); this.name = 'FileError'; this.file = name; this.cause = cause }
}
export const fileErrorText = (e) => `${e.file} n’a pas pu être envoyé. Retire-le ou réessaie. Rien n’a été facturé.`

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })
const toJpeg = (canvas, name) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(new File([b], `${name}.jpg`, { type: 'image/jpeg' })) : no(new Error('encode'))), 'image/jpeg', 0.92))
const base = (name) => name.replace(/\.[^.]+$/, '') || 'photo'

/**
 * Où dessiner une image de `iw` × `ih` dans un cadre `w` × `h` : elle le remplit si elle perd peu (un quart au plus), sinon elle y tient
 * entière (`whole`), sur un fond tiré d'elle-même.
 */
export function placement(iw, ih, w, h) {
  const cover = Math.max(w / iw, h / ih)
  const lost = 1 - (w * h) / (iw * cover * ih * cover)
  const k = lost <= 0.25 ? cover : Math.min(w / iw, h / ih)
  return { x: (w - iw * k) / 2, y: (h - ih * k) / 2, w: iw * k, h: ih * k, whole: lost > 0.25 }
}

/** Photo mise au cadre de la vidéo (« Images + voix off » : elle devient un plan de la vidéo). */
async function framed(file, ratio) {
  const img = await createImageBitmap(file)
  const [w, h] = FRAME[ratio] ?? FRAME['16:9']
  const c = canvasOf(w, h)
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, w, h)
  const at = placement(img.width, img.height, w, h)
  if (at.whole) { // fond flou : l'image réduite à quelques points puis agrandie
    const small = canvasOf(Math.round(w / 60), Math.round(h / 60))
    const s = small.getContext('2d')
    const k = Math.max(small.width / img.width, small.height / img.height)
    s.fillStyle = '#ffffff'
    s.fillRect(0, 0, small.width, small.height)
    s.drawImage(img, (small.width - img.width * k) / 2, (small.height - img.height * k) / 2, img.width * k, img.height * k)
    g.imageSmoothingQuality = 'high'
    g.drawImage(small, 0, 0, w, h)
  }
  g.drawImage(img, at.x, at.y, at.w, at.h)
  img.close?.()
  return toJpeg(c, base(file.name))
}

/** Photo envoyée en référence : telle quelle si le modèle peut la lire, sinon réduite et convertie. */
async function reference(file) {
  const img = await createImageBitmap(file)
  const k = Math.min(1, SIDE / Math.max(img.width, img.height))
  if (k === 1 && KEEP.includes(file.type)) { img.close?.(); return file }
  const c = canvasOf(Math.round(img.width * k), Math.round(img.height * k))
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  img.close?.()
  return toJpeg(c, base(file.name))
}

/**
 * Dépose `files` ([{ asset, kind, name }], ceux que le modèle prend, dans l'ordre) et rend [{ kind, url, ref? }]. `getFile(asset)` : le fichier
 * réel (lib/assets.jsx) ; `ref` (série, podcast) : à qui est l'image, rendu avec elle ; `stills` : photos mises au cadre `ratio`. Lève FileError au premier fichier impossible.
 */
export function sendFiles(files, { getFile, stills = false, ratio = '16:9' }) {
  return Promise.all(files.map(async ({ asset, kind, name, ref }) => {
    const key = `${asset.id}|${kind === 'image' && stills ? ratio : ''}`
    if (!SENT.has(key)) {
      const sent = (async () => {
        const file = await getFile(asset)
        return api.upload(kind !== 'image' ? file : stills ? await framed(file, ratio) : await reference(file))
      })()
      SENT.set(key, sent)
      sent.catch(() => SENT.delete(key))
    }
    try {
      return { kind, url: await SENT.get(key), ...(ref ? { ref } : {}) }
    } catch (e) {
      throw new FileError(name, e)
    }
  }))
}
