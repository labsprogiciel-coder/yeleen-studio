import { Fragment, useState } from 'react'
import { flushSync } from 'react-dom'
import Icon from '../lib/icons.jsx'
import Menu from './Menu.jsx'
import Sheet from './project/Sheet.jsx'
import { useAssets } from '../lib/assets.jsx'
import { useHandoff } from '../lib/handoff.jsx'
import { useLibrary } from '../lib/libraryDialog.jsx'
import { useToast } from '../lib/toasts.jsx'
import { useBrand } from '../lib/brand.jsx'
import { features } from '../lib/features.js'
import { useNavigate } from 'react-router-dom'
import { markable, shareInfo } from '../lib/share.js'
import { useShare } from '../lib/shareDialog.jsx'
import { videoActions } from '../lib/videoActions.js'
import { PHONE_MAX } from '../lib/accountMenu.js'
import useMedia from '../lib/useMedia.js'
import '../styles/sendto.css'

const VIDEO_HEAD = 'Avec cette vidéo'

/**
 * Le fichier d'un asset tel qu'il sort du studio : une image générée porte le filigrane « Fait avec Qreativ » tant que le compte n'a
 * pas rechargé (`mark` le force, voir lib/share.js) ; le fichier de la bibliothèque, lui, reste net.
 */
export async function exportFile(assets, asset, { mark } = {}) {
  const file = await assets.getFile(asset)
  if (!markable(asset) || !(mark ?? (await shareInfo()).watermark)) return file
  const { watermarkImage } = await import('../lib/watermark.js')
  return watermarkImage(file)
}

/** Télécharge le fichier d'un asset (avec le filigrane s'il s'applique, voir exportFile). */
export async function downloadAsset(assets, asset, opts) {
  const file = await exportFile(assets, asset, opts)
  const url = URL.createObjectURL(file)
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Les actions « Envoyer vers » d'un asset, selon son type. Chaque action dit ce qu'elle remplit (titre)
 * et où elle mène (aside) ; la destination reprend l'asset et choisit un modèle compatible si besoin.
 * Une vidéo a les siennes (lib/videoActions.js), avec une description : elles ouvrent toutes un outil de Cinéma.
 */
export function useSendActions(asset, { withLibrary = false } = {}) {
  const { sendTo } = useHandoff()
  const assets = useAssets()
  const navigate = useNavigate()
  const toast = useToast()
  const { patch: patchBrand } = useBrand()
  const { openLibrary } = useLibrary()
  const { openShare } = useShare()
  const to = (spec, msg) => () => sendTo({ ...spec, assetId: asset.id }, msg)
  const list = []
  if (asset.kind === 'image') {
    list.push(
      { id: 'start', icon: 'img', title: 'Image de départ', aside: 'Vidéo · Créer', run: to({ target: 'video.create', slot: 'start' }, 'Image envoyée vers Vidéo · Créer') },
      { id: 'end', icon: 'img', title: 'Image de fin', aside: 'Vidéo · Créer', run: to({ target: 'video.create', slot: 'end' }, 'Image envoyée vers Vidéo · Créer') },
      { id: 'weather', icon: 'vid', title: 'Changer la météo (Météo à la carte)', aside: 'Cinéma · Modèles', run: to({ target: 'cinema.recipe', recipeId: 'wf-weather' }) },
      { id: 'fancam', icon: 'vid', title: 'Faire ma fan-cam', aside: 'Cinéma · Modèles', run: to({ target: 'cinema.recipe', recipeId: 'wf-fan-cam' }) },
      { id: 'hug', icon: 'vid', title: 'Retrouvailles (1re personne)', aside: 'Cinéma · Modèles', run: to({ target: 'cinema.recipe', recipeId: 'wf-photo-to-video' }) },
      { id: 'logo', icon: 'palette', title: 'Logo de la marque', run: () => { patchBrand({ logoId: asset.id }); toast('Logo de la marque mis à jour'); navigate('/brand') } },
    )
  } else if (asset.kind === 'video') {
    list.push(...videoActions(asset).map(({ id, icon, title, desc, disabled }) => ({ id, icon, title, desc, disabled, run: to({ target: 'cinema.video', action: id }) })))
  } else {
    list.push(
      { id: 'audio', icon: 'sound', title: 'Piste audio', aside: 'Vidéo · Audio → vidéo', run: to({ target: 'video.create', slot: 'audio', modelId: 'ltx-2-3-a2v' }, 'Audio envoyé vers Vidéo · Audio → vidéo') },
    )
  }
  if (withLibrary) list.push({ id: 'lib', icon: 'folder', title: 'Voir dans la bibliothèque', run: () => openLibrary({ focus: asset.id }) })
  list.push({ id: 'share', icon: 'share', title: 'Partager', aside: 'WhatsApp, TikTok…', run: () => openShare(asset) })
  list.push({ id: 'dl', icon: 'download', title: 'Télécharger', run: () => downloadAsset(assets, asset).catch(() => toast('Téléchargement impossible : fichier introuvable.')) })
  // Destinations éteintes par drapeau : Vidéo (créer) et Marque. Les actions d'une vidéo mènent à Cinéma, toujours là.
  const hidden = new Set([...(features.video ? [] : ['start', 'end', 'audio']), ...(features.brand ? [] : ['logo'])])
  return list.filter((a) => !hidden.has(a.id))
}

/** Bouton « Envoyer vers » (menu), pour les cartes de génération et les vignettes. Une vidéo a son propre menu, « Avec cette vidéo ». */
export default function SendToMenu({ asset, iconOnly = false, className = '', icon = 'send', label = 'Envoyer vers', title }) {
  const actions = useSendActions(asset, { withLibrary: true })
  const phone = useMedia(`(max-width:${PHONE_MAX}px)`)
  const cls = `send ${iconOnly ? 'icon' : ''} ${className}`
  const face = <><Icon name={icon} size={17} />{!iconOnly && <span>{label}</span>}</>
  if (asset.kind === 'video' && phone) return <VideoSheet actions={actions} label={title ?? `${VIDEO_HEAD} : ${asset.name}`} className={cls}>{face}</VideoSheet>
  const video = asset.kind === 'video'
  const items = actions.map(({ run, ...a }) => ({ ...a, line: video && a.id === 'lib' }))
  return (
    <Menu items={items} value={null} onChange={(id) => actions.find((a) => a.id === id).run()} label={title ?? `${video ? VIDEO_HEAD : 'Envoyer vers'} : ${asset.name}`} menuWidth={330} className={cls}
      heading={video ? VIDEO_HEAD : 'Envoyer vers'} listClass={video ? 'vact' : ''}>
      {face}
    </Menu>
  )
}

/** Téléphone et tablette : les actions d'une vidéo montent du bas de l'écran (la feuille des projets, project/Sheet.jsx). */
function VideoSheet({ actions, label, className, children }) {
  const [open, setOpen] = useState(false)
  // La feuille se ferme (et rend le focus) avant l'action : « Partager » ou la bibliothèque s'ouvrent par-dessus la page, pas sous elle.
  const pick = (a) => { flushSync(() => setOpen(false)); a.run() }
  return (
    <>
      <button type="button" className={`mn-btn ${className}`} aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={() => setOpen(true)}>
        {children}<Icon name="chevD" size={16} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={VIDEO_HEAD} className="vact" focus=".mn-opt">
        {actions.map((a) => (
          <Fragment key={a.id}>
            {a.id === 'lib' && <div className="mn-line" aria-hidden="true" />}
            <button type="button" className="mn-opt" disabled={a.disabled} onClick={() => pick(a)}>
              <span className="mn-ic"><Icon name={a.icon} size={18} /></span>
              <span className="mn-tx"><b>{a.title}</b>{a.desc && <small>{a.desc}</small>}</span>
              {a.aside && <span className="mn-aside">{a.aside}</span>}
            </button>
          </Fragment>
        ))}
      </Sheet>
    </>
  )
}
