import Icon from '../../lib/icons.jsx'
import Menu from '../../components/Menu.jsx'
import { Section, DropTile, AddMedia, citeAssets, PlanSection, OptionChips, GenerateBar, StyleSection } from '../../components/GenPanel.jsx'
import { findStyle } from '@studio/catalog/styles'
import useGenSettings from '../../lib/useGenSettings.js'
import useFresh from '../../lib/useFresh.js'
import useMediaSecs from '../../lib/useMediaSecs.js'
import { VIDEO_MODELS, editBilledSecs, editTooLong, findModel, priceLabel } from '@studio/catalog'
import { modelItem } from '../../lib/modelItem.js'
import { logoFor } from '../../lib/modelLogos.js'
import ModelLogo from '../../components/ModelLogo.jsx'
import { useAssets } from '../../lib/assets.jsx'
import { useHandoff } from '../../lib/handoff.jsx'
import { useToast } from '../../lib/toasts.jsx'
import { gradient } from '../../lib/gradients.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import RefsSection from '../../components/RefsSection.jsx'
import useAttachments from '../../lib/useAttachments.js'
import { acceptFor, keptText, lostCitedText, orphanText, slotNote, strayText } from '../../lib/attachments.js'
import RefsAI from '../../components/RefsAI.jsx'
import useRefsAI from '../../lib/useRefsAI.js'
import { features } from '../../lib/features.js'
import { apiEnabled } from '../../lib/api.js'
import { useBrand } from '../../lib/brand.jsx'
import { promptLimit } from '../../lib/promptLimit.js'

const g = (i) => gradient(i, 'video')
const SLOT_SUB = { start: 'Votre image de départ', end: 'Votre image de fin', audio: 'Votre piste audio' } // sous « Image 4 » dans le menu « @ »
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

/** Panneau de création vidéo. `banner` : la carte du preset en tête (l'écran Vidéo) ; Cinéma a son propre en-tête d'outil. `onDone` : après l'envoi.
 * `again` : la demande d'une génération passée (son `draft`), reprise si le formulaire est vide. `fresh` : compteur de « Nouvelle vidéo »,
 * qui remet tout à zéro sauf le modèle. */
export function CreateLeft({ mode = 'generate', panel, banner = true, addLabel = 'Plus', again = null, fresh = 0, onDone }) {
  const cfg = PANEL_MODES[mode]
  const models = useMemo(() => VIDEO_MODELS.filter(cfg.modelFilter ?? (() => true)), [cfg])

  const [modelId, setModelId] = useState(models[0].id)
  const model = findModel(models, modelId)
  const { caps } = model
  const [files, setFiles] = useState({})
  const [styleId, setStyleId] = useState(null) // style choisi dans l'onglet Styles : l'API ajoute sa consigne au texte
  const setFile = (key) => (f) => { if (kept()) setFiles((o) => ({ ...o, [key]: f })) }

  const lib = useAssets()
  const toast = useToast()
  const audioSecs = useMediaSecs(files.audio)
  const sourceSecs = useMediaSecs(files.source, 'video')
  const s = useGenSettings(model, { audioSecs })
  const area = useRef(null)

  // Modèle à références (Happy Wan, Seedance 2.5, Cinema Studio 4.0) : les pièces jointes numérotées de Cinéma, citées « @Image 1 ».
  // Elles restent en mémoire, cachées et non envoyées, avec un modèle qui n'en prend pas. Le hook renumérote aussi le texte quand une
  // case change de numéro (remplir ou vider Départ, Fin, la piste audio ; changer de modèle) : voir lib/useAttachments.js.
  const refMode = mode !== 'edit' && Boolean(caps.references)
  const tiles = mode === 'edit' ? {} : { start: caps.startFrame !== 'none', end: Boolean(caps.endFrame), audio: Boolean(caps.audioRef) }
  const slotFiles = { start: tiles.start ? files.start : null, end: tiles.end ? files.end : null, audio: tiles.audio ? files.audio : null }
  const refs = useAttachments({
    pool: lib.pool, adopt: lib.adopt, caps, files: slotFiles, cap: true, toast, modelName: model.name,
    texts: s.plans.map((p) => p.text),
    onTexts: (fn) => s.plans.forEach((p, i) => s.patch(i, { text: fn(p.text) })),
  })
  const roles = Object.fromEntries(refs.ref.items.map((i) => [i.token, i.role]))
  // « @ » propose les pièces jointes, puis les cases remplies qui partent en références (Seedance 2.5 : « Image 4 », votre image de départ).
  const cited = refs.slots.filter((x) => x.token)
  const attachItems = [
    ...refs.attached.map((x) => ({ key: x.id, token: x.token, label: x.token, sub: x.asset.name, asset: x.asset })),
    ...cited.map((x) => ({ key: `slot-${x.slot}`, token: x.token, label: x.token, sub: SLOT_SUB[x.slot] })),
  ]
  const note = slotNote(caps, slotFiles, refs.attached, refs.lost)
  // « Créer les références avec l’IA » (voir lib/useRefsAI.js) : le hook vit ici, avec les pièces jointes, pour suivre les images
  // même quand le modèle choisi n'a plus de références (elles sont alors jointes et gardées cachées).
  const { brand: kit, style: brandStyle } = useBrand()
  const castLimit = (after) => { // même compte que Générer : le texte envoyé, style et style de la marque compris
    const l = promptLimit(model, { plans: s.plans.map((p, i) => ({ text: refs.ref.texts[i] ?? p.text })), style: styleId ?? undefined, brandStyle: kit.apply && brandStyle ? brandStyle : undefined, references: refs.ref.references })
    return { max: l.max, over: l.max != null && l.length + after.length - s.current.text.length > l.max }
  }
  const ai = useRefsAI({
    text: s.current.text, setText: (text) => s.patch(s.active, { text }), model, ratio: s.ratios ? s.ratio : undefined,
    attached: refs.attached, attach: refs.attach, detach: refs.detach, replace: refs.replace, limits: refs.limits, limit: castLimit, session: fresh, toast,
  })
  const wasRef = useRef(refMode)
  useEffect(() => { // passage à un modèle sans références : les pièces jointes sont gardées, on le dit une fois
    if (wasRef.current && !refMode) { const t = keptText(refs.att, caps); if (t) toast(t) }
    wasRef.current = refMode
  }, [refMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Un asset envoyé depuis la bibliothèque : on l'installe dans la bonne entrée et, si besoin, on change de modèle. Avec un modèle à
  // références qui n'a pas cette case (Happy Wan), il est joint, sans changer de modèle.
  const { pending, take } = useHandoff()
  useEffect(() => {
    if (pending?.target !== 'video.create') return
    const h = take('video.create')
    if (!h) return
    const asset = lib.assets.find((a) => a.id === h.assetId)
    if (!asset) return
    if (refMode && !h.modelId && !h.frame && modelFor(h.slot, model) !== model.id && acceptFor(caps).includes(`${asset.kind}/`)) {
      refs.attach([asset])
      return
    }
    const wanted = h.modelId ?? modelFor(h.slot, model)
    if (wanted !== model.id) {
      setModelId(wanted)
      toast(`Modèle changé pour ${findModel(VIDEO_MODELS, wanted).name} : il accepte cette entrée.`)
    }
    lib.getFile(asset, { frame: h.frame }).then(setFile(h.slot)).catch(() => toast('Fichier introuvable : réimportez-le dans la bibliothèque.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending])

  // Reprise en deux temps, comme une vidéo à refaire (pages/Cinema.jsx) : le modèle, puis, une fois en place, ses réglages et ses fichiers.
  const [redraft, setRedraft] = useState(null)
  const kept = useFresh(fresh, () => { s.reset(); setFiles({}); setStyleId(null); refs.clear(); ai.close(); setRedraft(null) })
  useEffect(() => {
    if (!again || refs.att.length || Object.values(files).some(Boolean) || s.plans.some((p) => p.text.trim())) return
    setModelId(again.modelId); setRedraft(again)
  }, [again]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!redraft || model.id !== redraft.modelId) return
    s.restore(redraft); setFiles(redraft.files); setStyleId(redraft.styleId)
    refs.clear(); refs.attach(redraft.assets)
    setRedraft(null)
  }, [redraft, model.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Des « @Image 1 » restés dans le texte sans modèle à références (ou en « Modifier la vidéo ») partent tels quels : on le dit.
  const stray = refMode ? '' : strayText(s.plans.map((p) => p.text), mode === 'edit' ? '« Modifier la vidéo » ne prend pas de références' : undefined)
  // La citation d'une case qui n'est plus citable garde son nom (« @Image de départ ») et part telle quelle : on le dit aussi.
  const orphan = orphanText(s.plans.map((p) => p.text), cited)
  // Une pièce introuvable encore citée viserait une autre image : Générer attend qu'on la retire (« Retirer », dans Références).
  const lostCited = refMode ? lostCitedText(refs.lostCited) : ''
  const items = models.map((m) => modelItem(m, 'video'))
  const range = caps.duration.fromAudio
  const blocker = lostCited ? lostCited
    : mode === 'edit' && !files.source ? 'Joignez une vidéo à modifier.'
    : mode === 'edit' && editTooLong(caps.duration, sourceSecs) ? `Pour être modifiée, la vidéo doit durer ${caps.duration.max} s au plus.`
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

      {/* Seulement les cases que le modèle prend (jamais de case grise) ; avec des références, la bande des pièces jointes. */}
      <Section id="ep-ref" title="Références">
        {mode === 'edit' ? (
          <div className="ep-tiles one">
            <DropTile icon="vid" label="Vidéo source" accept="video/*" file={files.source ?? null} onFile={setFile('source')} required />
          </div>
        ) : (tiles.start || tiles.end || tiles.audio) ? (
          <div className="ep-tiles">
            {tiles.start && <DropTile icon="img" label="Départ" accept="image/*" file={files.start ?? null} onFile={setFile('start')} required={caps.startFrame === 'required'} />}
            {tiles.end && <DropTile icon="img" label="Fin" accept="image/*" file={files.end ?? null} onFile={setFile('end')} />}
            {tiles.audio && <DropTile icon="mus" label="Piste audio" accept={range ? MEASURED_AUDIO : 'audio/*'} file={files.audio ?? null} onFile={setFile('audio')} required={caps.audioRef === 'required'} />}
          </div>
        ) : !refMode && !caps.elements && <p className="ep-none">Ce modèle part du texte seul.</p>}
        {refMode && (
          <RefsSection
            attached={refs.attached} roles={roles} caps={caps} files={slotFiles} modelName={model.name} lost={refs.lost} onPurge={refs.purge}
            onAdd={refs.attach} accept={acceptFor(caps)} taken={refs.att.map((x) => x.assetId)}
            onCite={(token) => area.current?.insertAt(token)} onRemove={refs.detach}
            notes={note && <p className="ep-refinfo">{note}</p>}
          >
            {features.refsai && apiEnabled && <RefsAI ai={ai} />}
          </RefsSection>
        )}
        {mode !== 'edit' && caps.elements && (
          <AddMedia
            key={model.id}
            label={addLabel}
            onAdd={(assets) => { lib.adopt(assets.filter((a) => a.source === 'yeleen')); citeAssets(s, assets) }}
          />
        )}
      </Section>

      <StyleSection value={styleId} onChange={setStyleId} />

      <PlanSection
        s={s}
        area={area}
        mentions={{ files }}
        attach={refMode ? { items: attachItems, roles, isRef: (t) => refs.attached.some((x) => x.token === t) || cited.some((x) => x.token === t) } : null}
        note={(stray || orphan) ? <>{stray && <p className="ep-refnote">{stray}</p>}{orphan && <p className="ep-refnote">{orphan}</p>}</> : null}
        single={mode === 'edit'}
        singleReason="La durée suit la vidéo source"
        hint={cfg.hint ?? (refMode ? 'Décrivez la scène et citez vos références avec @.' : caps.audioRef === 'required' ? 'Décrivez la scène (obligatoire sans image de départ), ou comment animer votre image au rythme de l’audio.' : caps.startFrame === 'required' ? HINT : caps.startFrame === 'none' ? 'Décrivez la scène : sujet, décor, lumière, mouvement de caméra.' : 'Décrivez la scène, ou ajoutez une image de départ pour l’animer.')}
      />
      <OptionChips s={s} fixedSecs={mode === 'edit' ? (sourceSecs ?? 0) : null} />
      <GenerateBar
        s={s}
        title={model.name}
        meta={meta}
        blocker={blocker}
        needsText={needsText}
        brand
        secs={mode === 'edit' ? (files.source && caps.duration.min ? editBilledSecs(caps.duration, sourceSecs) : 4) : s.total}
        live={{ model, files, source: files.source, sourceSecs: sourceSecs || (files.source ? 0.1 : 0), task: mode === 'edit' ? 'editing' : undefined, style: styleId ?? undefined }}
        resolved={refMode ? refs.ref : null}
        draft={{ tool: mode === 'edit' ? 'modify-video' : 'video-gen', modelId: model.id, ...s.settings, files, styleId, assets: refs.attached.map((x) => x.asset) }}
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
        <p className="sub">Des presets pour le mouvement de caméra, le cadrage et les effets, ou le preset général pour un contrôle manuel.</p>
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
