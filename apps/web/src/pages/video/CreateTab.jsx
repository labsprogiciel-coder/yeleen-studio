import Icon from '../../lib/icons.jsx'
import Menu from '../../components/Menu.jsx'
import { Section, DropTile, AddMedia, citeAssets, PlanSection, OptionChips, GenerateBar, StyleSection } from '../../components/GenPanel.jsx'
import { findStyle } from '@studio/catalog/styles'
import useGenSettings from '../../lib/useGenSettings.js'
import useMediaSecs from '../../lib/useMediaSecs.js'
import { VIDEO_MODELS, findModel, priceLabel } from '@studio/catalog'
import { modelItem } from '../../lib/modelItem.js'
import { logoFor } from '../../lib/modelLogos.js'
import ModelLogo from '../../components/ModelLogo.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useHandoff } from '../../lib/handoff.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { gradient } from '../../lib/gradients.js'
import { useEffect, useMemo, useState } from 'react'

const g = (i) => gradient(i, 'video')
const PRESETS = ['Travelling avant', 'Orbite 360°', 'Zoom explosif', 'Plan drone', 'Ralenti', 'Plongée', 'Caméra épaule', 'Ambiance néon']

// Audio dont la durée fixe le prix (audio vers vidéo) : seulement les formats que le serveur sait mesurer (apps/api/src/media.js).
const MEASURED_AUDIO = 'audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a'

const HINT = 'Décrivez le changement visuel souhaité, par exemple « Il neige » ou « Il fait nuit ».'

const PANEL_MODES = {
  generate: {
    title: 'Générateur de vidéos',
    tiles: { source: 'off', start: 'auto', end: 'auto', audio: 'auto' }, // 'auto' = follow model caps
    plans: true, duration: true,
    reasonOff: 'Non disponible pour ce mode',
  },
  edit: {
    title: 'Modifier la vidéo',
    tiles: { source: 'required', start: 'off', end: 'off', audio: 'off' },
    plans: false, duration: false,           // output length follows the source clip
    modelFilter: (m) => Boolean(m.caps.tasks?.includes('editing') || m.caps.edit), // des références seules (Cinema Studio 4.0) ne modifient pas une vidéo
    hint: 'Décrivez le changement visuel souhaité, par exemple « Il neige » ou « Il fait nuit ».',
  },
}

/** Modèle à utiliser pour qu'un asset reçu trouve sa place : on garde le modèle courant s'il convient. */
const modelFor = (slot, current) => {
  const c = current.caps
  if (slot === 'start' && c.startFrame !== 'none') return current.id
  if (slot === 'end' && c.endFrame) return current.id
  if (slot === 'audio' && c.audioRef) return current.id
  return { start: 'ltx-2-5-fast', end: 'ltx-2-3-pro', audio: 'ltx-2-3-a2v' }[slot]
}

/** Panneau de création vidéo. `banner` : la carte du preset en tête (l'écran Vidéo) ; Cinéma a son propre en-tête d'outil. `onDone` : après l'envoi. */
export function CreateLeft({ mode = 'generate', panel, banner = true, addLabel = 'Plus', onDone }) {
  const cfg = PANEL_MODES[mode]
  const models = useMemo(() => VIDEO_MODELS.filter(cfg.modelFilter ?? (() => true)), [cfg])

  const [modelId, setModelId] = useState(models[0].id)
  const model = findModel(models, modelId)
  const { caps } = model
  const [files, setFiles] = useState({})
  const [styleId, setStyleId] = useState(null) // style choisi dans l'onglet Styles : l'API ajoute sa consigne au texte
  const setFile = (key) => (f) => setFiles((o) => ({ ...o, [key]: f }))

  // Un asset envoyé depuis la bibliothèque : on l'installe dans la bonne entrée et, si besoin, on change de modèle.
  const { pending, take } = useHandoff()
  const lib = useAssets()
  const toast = useToast()
  useEffect(() => {
    if (pending?.target !== 'video.create') return
    const h = take('video.create')
    if (!h) return
    const asset = lib.assets.find((a) => a.id === h.assetId)
    if (!asset) return
    const wanted = h.modelId ?? modelFor(h.slot, model)
    if (wanted !== model.id) {
      setModelId(wanted)
      toast(`Modèle changé pour ${findModel(VIDEO_MODELS, wanted).name} : il accepte cette entrée.`)
    }
    lib.getFile(asset, { frame: h.frame }).then((f) => setFiles((o) => ({ ...o, [h.slot]: f }))).catch(() => toast('Fichier introuvable : réimportez-le dans la bibliothèque.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending])

  const audioSecs = useMediaSecs(files.audio)
  const sourceSecs = useMediaSecs(files.source, 'video')
  const s = useGenSettings(model, { audioSecs })

  const items = models.map((m) => modelItem(m, 'video'))
  const range = caps.duration.fromAudio
  const blocker = mode === 'edit' && !files.source ? 'Joignez une vidéo à modifier.'
    : caps.startFrame === 'required' && !files.start ? 'Ce modèle exige une image de départ.'
    : caps.endFrame === 'withStart' && files.end && !files.start ? 'Avec ce modèle, une image de fin demande aussi une image de départ.'
    : caps.audioRef === 'required' && !files.audio ? `Ce modèle exige un fichier audio${range ? ` de ${range.min} à ${range.max} s` : ''}.`
    : range && files.audio && !MEASURED_AUDIO.split(',').includes(files.audio.type) ? 'Ce modèle lit les fichiers audio MP3, WAV ou M4A.'
    : range && files.audio && (Number.isNaN(audioSecs) ? true : audioSecs !== null && (audioSecs < range.min - 0.05 || audioSecs > range.max + 0.5)) // mêmes marges que le serveur
      ? (Number.isNaN(audioSecs) ? 'Ce fichier audio n’a pas pu être lu.' : `Votre audio dure ${String(audioSecs).replace('.', ',')} s : il doit durer entre ${range.min} et ${range.max} s.`)
      : null
  const needsText = !(caps.startFrame === 'optional' && caps.audioRef === 'required' && files.start) // avec une image, le prompt devient facultatif
  const meta = `${model.name} · ${String(s.total).replace('.', ',')} s${s.resolutions ? ` · ${s.res}` : ''}${s.ratios && s.ratio !== 'auto' ? ` · ${s.ratio}` : ''}${caps.fps ? ` · ${s.fps} i/s` : ''}${styleId ? ` · ${findStyle(styleId).label}` : ''}`

  return (
    <div className="ep" {...panel}>
      {banner && <div className="mc" style={{ background: g(3) }}>
        <button type="button" className="chg" onClick={() => document.querySelector('[aria-label="Modèle"]')?.click()}><Icon name="pencil" size={13} />Changer</button>
        <h3>Général</h3>
        <span>{model.name}</span>
      </div>}

      <Section id="ep-model" title="Modèle">
        <Menu items={items} value={modelId} onChange={setModelId} label="Modèle" menuWidth={420} search="Rechercher un modèle…">
          {logoFor(model.id) ? <ModelLogo logo={logoFor(model.id)} size={18} /> : <Icon name="bars" size={18} />}<span className="ep-ell">{model.name}</span><span className="ep-price">{priceLabel(model)}</span>
        </Menu>
      </Section>

      <Section id="ep-ref" title="Références">
        <div className={`ep-tiles${mode === 'edit' ? ' one' : ''}`}>
          {mode === 'edit' ? (
            <DropTile icon="vid" label="Vidéo source" accept="video/*" file={files.source ?? null} onFile={setFile('source')} required />
          ) : (
            <>
              <DropTile icon="img" label="Départ" accept="image/*" file={files.start ?? null} onFile={setFile('start')} required={caps.startFrame === 'required'} disabled={caps.startFrame === 'none'} reason={caps.references ? 'Pas d’image de départ : citez vos images de référence avec @ dans le texte' : 'Ce modèle part du texte seul : pas d’image de départ'} />
              <DropTile icon="img" label="Fin" accept="image/*" file={files.end ?? null} onFile={setFile('end')} disabled={!caps.endFrame} reason={caps.startFrame === 'none' && !caps.references ? 'Texte seul : pas d’images en entrée' : 'Ce modèle n’accepte pas d’image de fin'} />
              <DropTile icon="mus" label="Piste audio" accept={range ? MEASURED_AUDIO : 'audio/*'} file={files.audio ?? null} onFile={setFile('audio')} required={caps.audioRef === 'required'} disabled={!caps.audioRef} reason="Ce modèle n’accepte pas de piste audio en entrée" />
            </>
          )}
        </div>
        {mode !== 'edit' && caps.elements && (
          <AddMedia
            key={model.id}
            label={addLabel}
            onAdd={(assets) => citeAssets(s, assets)}
          />
        )}
      </Section>

      <StyleSection value={styleId} onChange={setStyleId} />

      <PlanSection
        s={s}
        mentions={{ files }}
        single={mode === 'edit'}
        singleReason="La durée suit la vidéo source"
        hint={cfg.hint ?? (caps.audioRef === 'required' ? 'Décrivez la scène (obligatoire sans image de départ), ou comment animer votre image au rythme de l’audio.' : caps.startFrame === 'required' ? HINT : caps.startFrame === 'none' ? 'Décrivez la scène : sujet, décor, lumière, mouvement de caméra.' : 'Décrivez la scène, ou ajoutez une image de départ pour l’animer.')}
      />
      <OptionChips s={s} fixedSecs={mode === 'edit' ? (sourceSecs ?? 0) : null} />
      <GenerateBar
        s={s}
        title={model.name}
        meta={meta}
        blocker={blocker}
        needsText={needsText}
        brand
        secs={mode === 'edit' ? Math.max(4, Math.ceil(sourceSecs || 0)) : s.total}
        live={{ model, files, source: files.source, sourceSecs: sourceSecs || 0, task: mode === 'edit' ? 'editing' : undefined, style: styleId ?? undefined }}
        onDone={onDone}
      />
    </div>
  )
}

export function CreateRight() {
  return (
    <>
      <div>
        <h1>Créez des vidéos en un clic</h1>
        <p className="sub">Plus de 250 presets pour le mouvement de caméra, le cadrage et les effets, ou le preset général pour un contrôle manuel.</p>
      </div>
      <div className="steps">
        <div className="st">
          <div className="sv">
            <div className="up"><Icon name="img" size={34} />Importer une image</div>
            <div className="tilt" style={{ background: g(6) }} />
          </div>
          <b>Ajoutez une image</b><span>Importez ou générez l'image de départ</span>
        </div>
        <div className="st">
          <div className="sv">
            <div className="strip">
              <i style={{ background: g(8) }} /><i className="c" style={{ background: g(3) }} /><i style={{ background: g(9) }} />
            </div>
          </div>
          <b>Choisissez un preset</b><span>Réglez le mouvement de votre image</span>
        </div>
        <div className="st">
          <div className="sv"><div className="fr" style={{ background: g(4) }} /></div>
          <b>Obtenez la vidéo</b><span>Cliquez sur Générer pour animer</span>
        </div>
      </div>
      <div>
        <div className="sec"><h3>Presets populaires</h3><a href="#">Tout voir</a></div>
        <div className="rail" style={{ marginTop: 10 }}>
          {PRESETS.map((t, i) => (
            <div key={t} className="ps">
              <div className="pm" style={{ background: g(i + 1) }}><Icon name="vid" size={18} color="#fff" /></div>
              <b>{t}</b>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
