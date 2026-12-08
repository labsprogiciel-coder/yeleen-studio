/**
 * Filigrane « Fait avec Qreativ » des exports d'image (comptes sans recharge aboutie, voir lib/share.js) : une pastille sombre en bas à
 * droite, l'icône et le mot, proportionnée à l'image sans couvrir le sujet. Posé à l'export seulement : le fichier de la bibliothèque
 * reste net, et une recharge suffit à exporter sans filigrane, sans rien régénérer. Même format (PNG, JPEG, WebP) et même résolution ;
 * une image d'un autre format (GIF) sort en PNG. Vidéo et audio : pas de filigrane pour l'instant.
 */
import iconUrl from '../assets/brand/qreativ-icon-tangerine.svg'
import { KEEP, MARK_TEXT, markLayout, markedName } from './watermarkLayout.js'

const loadImage = (src) => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src })

/** L'image avec le filigrane, en nouveau File ; l'original si l'image ne se lit pas (le partage ou l'export continue sans filigrane). */
export async function watermarkImage(file) {
  const url = URL.createObjectURL(file)
  try {
    const [img, logo] = await Promise.all([loadImage(url), loadImage(iconUrl).catch(() => null)])
    const w = img.naturalWidth; const h = img.naturalHeight
    if (!w || !h) return file
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const probe = markLayout(w, h)
    ctx.font = `700 ${probe.size}px 'Hanken Grotesk', system-ui, sans-serif`
    const L = markLayout(w, h, ctx.measureText(MARK_TEXT).width / probe.size)
    ctx.fillStyle = 'rgba(17, 12, 24, 0.62)'
    ctx.beginPath()
    ctx.roundRect ? ctx.roundRect(L.x, L.y, L.width, L.height, L.radius) : ctx.rect(L.x, L.y, L.width, L.height)
    ctx.fill()
    const iy = L.y + (L.height - L.icon) / 2
    if (logo) ctx.drawImage(logo, L.x + L.pad, iy, L.icon, L.icon)
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'middle'
    ctx.fillText(MARK_TEXT, L.x + L.pad + L.icon + Math.round(L.size * 0.45), L.y + L.height / 2 + 1)
    const type = KEEP.has(file.type) ? file.type : 'image/png'
    const blob = await new Promise((ok) => canvas.toBlob(ok, type, 0.92))
    return blob ? new File([blob], markedName(file.name, file.type), { type }) : file
  } catch {
    return file
  } finally {
    URL.revokeObjectURL(url)
  }
}
