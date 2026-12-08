import { useEffect, useRef, useState } from 'react'
import Icon from '../lib/icons.jsx'
import { useAssets } from '../lib/assets.jsx'
import { track } from '../lib/posthog.js'
import { useRecharge } from '../lib/rechargeDialog.jsx'
import { caption, facebookHref, markable, shareInfo, shareUrl, whatsappHref } from '../lib/share.js'
import { useToast } from '../lib/toasts.jsx'
import { exportFile } from './SendToMenu.jsx'
import '../styles/share.css'

const KIND = { image: 'Image', video: 'Vidéo', audio: 'Audio' }
const APPS = [
  { id: 'whatsapp', name: 'WhatsApp', glyph: 'W' },
  { id: 'tiktok', name: 'TikTok', glyph: 'T' },
  { id: 'instagram', name: 'Instagram', glyph: 'I' },
  { id: 'facebook', name: 'Facebook', glyph: 'f' },
]
const origin = () => (typeof location === 'undefined' ? 'https://qreativ.app' : location.origin)
const save = (file) => {
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Fenêtre « Partager » d'un résultat (planche Partage de la maquette). Sur téléphone, chaque application ouvre la feuille de partage du
 * système avec le fichier (TikTok, Instagram, WhatsApp, Statut…). Sans elle (ordinateur) : WhatsApp et Facebook par leur lien de partage
 * web, TikTok et Instagram par le fichier téléchargé et le lien copié. Le lien suivi porte le code du compte (`?ref=`) et le canal (utm).
 * Filigrane « Fait avec Qreativ » sur une image générée : imposé tant que le compte n'a pas rechargé, au choix ensuite (éteint par défaut).
 */
export default function ShareDialog({ asset, onClose }) {
  const dlg = useRef(null)
  const assets = useAssets()
  const assetsRef = useRef(assets)
  assetsRef.current = assets
  const toast = useToast()
  const { openRecharge } = useRecharge()
  const [info, setInfo] = useState(null) // { code, watermark }
  const [optIn, setOptIn] = useState(false) // compte qui a rechargé : filigrane choisi
  const [file, setFile] = useState(null)
  const [failed, setFailed] = useState(false)
  const canMark = markable(asset)
  const forced = Boolean(info?.watermark)
  const mark = canMark && (forced || optIn)

  useEffect(() => { dlg.current?.showModal() }, [])
  useEffect(() => { let on = true; shareInfo({ fresh: true }).then((i) => on && setInfo(i)); return () => { on = false } }, [])
  // Le fichier est préparé dès l'ouverture : la feuille de partage du téléphone doit s'ouvrir dans le geste (le toucher), pas après.
  useEffect(() => {
    if (!info) return undefined
    let on = true
    setFile(null)
    exportFile(assetsRef.current, asset, { mark }).then((f) => on && setFile(f)).catch(() => on && setFailed(true))
    return () => { on = false }
  }, [asset, info, mark])

  const native = Boolean(file && typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] }))
  const link = shareUrl(origin(), info?.code, 'copy')
  const copy = async (url = link, quiet = false) => {
    try { await navigator.clipboard.writeText(url); if (!quiet) toast('Lien copié') } catch { if (!quiet) toast('Copie impossible') }
  }
  const go = async (app) => {
    const url = shareUrl(origin(), info?.code, app.id)
    const text = caption(url)
    track('share_clicked', { kind: asset.kind, channel: app.id, via: native ? 'native' : app.id === 'whatsapp' || app.id === 'facebook' ? 'web' : 'download', watermark: mark })
    if (native) {
      try { await navigator.share({ files: [file], text }); return } catch (e) { if (e?.name === 'AbortError') return } // fermée par l'utilisateur
    }
    if (app.id === 'whatsapp') window.open(whatsappHref(text), '_blank', 'noopener')
    else if (app.id === 'facebook') window.open(facebookHref(url), '_blank', 'noopener')
    else if (file) { save(file); await copy(text, true); toast(`Fichier téléchargé et légende copiée : publiez-les depuis ${app.name}.`) }
  }

  const ready = Boolean(file)
  return (
    <dialog ref={dlg} className="sh-dlg" aria-labelledby="sh-title" onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === dlg.current) onClose() }}>
      <header className="sh-top">
        <h2 id="sh-title">Partager</h2>
        <span className="sh-kind">{KIND[asset.kind] ?? 'Fichier'}</span>
        <button type="button" className="sh-x" onClick={onClose} aria-label="Fermer"><Icon name="close" size={18} /></button>
      </header>
      <div className="sh-apps" role="group" aria-label="Partager vers" aria-busy={!ready}>
        {APPS.map((a) => (
          <button key={a.id} type="button" className={`sh-app sh-${a.id}`} disabled={!ready} onClick={() => go(a)}>
            <i aria-hidden="true">{a.glyph}</i>{a.name}
          </button>
        ))}
      </div>
      {failed && <p className="sh-err" role="alert">Fichier introuvable : le partage est impossible pour l’instant.</p>}
      {!ready && !failed && <p className="sh-wait" role="status">Préparation du fichier…</p>}
      <div className="sh-link">
        <Icon name="chain" size={16} />
        <span title={link}>{link.replace(/^https?:\/\//, '')}</span>
        <button type="button" onClick={() => { track('share_clicked', { kind: asset.kind, channel: 'copy', via: 'copy', watermark: mark }); copy() }}>Copier</button>
      </div>
      {canMark && info && (
        <div className="sh-mark">
          <label htmlFor="sh-mark-sw">
            <b>Filigrane « Fait avec Qreativ »</b>
            <small>{forced ? 'Retiré dès votre première recharge' : 'En bas à droite de l’image'}</small>
          </label>
          <input id="sh-mark-sw" type="checkbox" role="switch" className="sh-sw" checked={mark} disabled={forced} onChange={(e) => setOptIn(e.target.checked)} />
        </div>
      )}
      {canMark && forced && (
        <button type="button" className="sh-recharge" onClick={() => openRecharge({})}>Recharger pour exporter sans filigrane</button>
      )}
    </dialog>
  )
}
