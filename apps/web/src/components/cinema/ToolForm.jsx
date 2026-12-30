import { useEffect, useMemo, useState } from 'react'
import Menu from '../Menu.jsx'
import Segmented from '../Segmented.jsx'
import PickMenu from './PickMenu.jsx'
import PanelChoice from '../project/PanelChoice.jsx'
import { Amount } from '../Cauri.jsx'
import MentionTextarea from '../MentionTextarea.jsx'
import { Section, DropTile, GenerateButton, LoadingTile, PromptBox } from '../GenPanel.jsx'
import { jetons, useJobs } from '../../lib/jobs.jsx'
import useFresh from '../../lib/useFresh.js'
import { findTool, isFileField, toolCarry, toolCheck, toolCost } from '@studio/catalog/tools'
import { findEditModel } from '@studio/catalog/edit-models'
import ModelLogo from '../ModelLogo.jsx'
import Icon from '../../lib/icons.jsx'
import { logoFor } from '../../lib/modelLogos.js'

const ICON = { image: 'img', images: 'img', video: 'vid', videos: 'vid', audio: 'mus' }
const one = (type) => type.replace(/s$/, '') // images → image
const lower = (label) => label.charAt(0).toLowerCase() + label.slice(1) // « Vidéo SDR » → « vidéo SDR »
// Un outil de l'interface peut regrouper plusieurs outils du catalogue (Parler : depuis un texte ou depuis un audio ; Genjutsu : la
// version complète, par défaut, ou Genjutsu Light, moins chère, pour une source de 15 s au plus).
const VARIANTS = {
  speak: [{ id: 'speak-text', title: 'Script' }, { id: 'speak-audio', title: 'Ajouter un audio' }],
  'motion-transfer': [{ id: 'motion-transfer', title: 'Genjutsu' }, { id: 'motion-transfer-light', title: 'Genjutsu Light' }],
  'object-swap': [{ id: 'object-swap', title: 'Genjutsu' }, { id: 'object-swap-light', title: 'Genjutsu Light' }],
}
const VARIANT_LABEL = { speak: 'Source' } // titre du choix ; « Version » sinon
export const toolJobs = (id) => VARIANTS[id] ?? (findTool(id) ? [{ id }] : null)

/** Durée (s) et plus petit côté (px, vidéo) d'un fichier, lus dans le navigateur pour refuser tôt ce que le serveur refuserait. */
function useMediaInfo(file, kind) {
  const [info, setInfo] = useState(null)
  useEffect(() => {
    if (!file) return setInfo(null)
    const url = URL.createObjectURL(file)
    const el = document.createElement(kind)
    el.preload = 'metadata'
    el.onloadedmetadata = () => setInfo({ secs: Math.round(el.duration * 10) / 10, short: Math.min(el.videoWidth, el.videoHeight) || null })
    el.onerror = () => setInfo(null)
    el.src = url
    return () => { el.removeAttribute('src'); URL.revokeObjectURL(url) }
  }, [file, kind])
  return info
}

// Formats que le serveur sait mesurer (apps/api/src/media.js) : les seuls acceptés par un outil à durée ou résolution limitée.
const MEASURED = { video: 'video/mp4,video/quicktime', audio: 'audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a' }

/** Tuile d'un fichier vidéo ou audio : remonte sa durée et son plus petit côté. */
function MediaTile({ field, file, asset, onFile, onInfo, limited }) {
  const kind = one(field.type) === 'video' ? 'video' : 'audio'
  const info = useMediaInfo(file, kind)
  useEffect(() => onInfo(info), [info]) // eslint-disable-line react-hooks/exhaustive-deps
  return <DropTile icon={ICON[field.type]} label={field.label} accept={limited ? MEASURED[kind] : `${kind}/*`} file={file} asset={file && kind === 'video' ? asset : null} onFile={onFile} required />
}

/** Liste de fichiers : une tuile par fichier posé, plus une tuile vide (ou autant qu'il en manque pour `min`) tant que le maximum n'est pas atteint. */
function FileList({ field, min, files = [], onFiles }) {
  // `cur` : la liste au moment où le fichier arrive ; deux cases remplies en même temps (fichiers lus sur le réseau) gardent leurs deux photos.
  const set = (i) => (f) => onFiles((cur = []) => {
    const at = files[i] ? cur.indexOf(files[i]) : -1
    if (!f) return cur.filter((_, j) => j !== at)
    return at < 0 ? [...cur, f].slice(0, field.max) : cur.map((x, j) => (j === at ? f : x))
  })
  const shown = files.length < field.max ? [...files, ...Array(Math.max(1, min - files.length)).fill(null)] : files
  return shown.map((f, i) => (
    <DropTile key={i} icon={ICON[field.type]} label={f ? field.label : `${field.label} (${i + 1})`} accept={`${one(field.type)}/*`} file={f} onFile={set(i)} required={i < min} />
  ))
}

/** Un choix : en boutons s'il y en a peu, sinon dans une liste. */
function Choice({ field, value, onChange }) {
  const items = field.options.map((o) => ({ id: o.id, title: o.label }))
  const current = items.find((o) => o.id === value) ?? items[0]
  if (items.length <= 4) return <Segmented items={items} value={current.id} onChange={onChange} label={field.label} />
  return (
    <Menu items={items} value={current.id} onChange={onChange} label={field.label} menuWidth={260} className="ep-chip ep-ell">
      <span className="ep-ell">{current.title}</span>
    </Menu>
  )
}

/**
 * Choix du modèle d'un outil image (champ `model`, voir editModels.js) : le même sélecteur que celui des vidéos, avec le prix de
 * l'outil pour chaque modèle (`costOf(id)`, d'après les entrées en cours).
 */
function ModelChoice({ field, value, onChange, costOf }) {
  const current = findEditModel(value) ?? findEditModel(field.options[0].id)
  const items = field.options.map((o) => {
    const m = findEditModel(o.id)
    return { id: m.id, icon: 'img', logo: logoFor(m.id), title: m.name, desc: m.tagline, cauris: costOf(m.id) }
  })
  return (
    <PickMenu items={items} value={current.id} onChange={onChange} label={`Modèle : ${current.name}`} title="Modèle" menuWidth={400} className="ep-msel">
      {logoFor(current.id) ? <ModelLogo logo={logoFor(current.id)} size={20} /> : <Icon name="img" size={20} />}<span className="ep-ell">{current.name}</span><span className="ot-price"><Amount n={costOf(current.id)} size={16} /></span>
    </PickMenu>
  )
}

/**
 * Formulaire d'un outil du catalogue (packages/catalog/src/tools.js) : fichiers, textes, choix et nombres, prix du catalogue,
 * puis une génération `tool` (les fichiers sont déposés chez fal avant l'envoi, voir lib/jobs.jsx). `onDone` : après l'envoi.
 * `sent` ({ asset, file }) : une vidéo envoyée depuis Créations (« Remplacer un personnage ») remplit la case `video` ; sans `file`, elle
 * est encore en cours de lecture et la case attend. `again` : la demande d'une génération passée, reprise si le formulaire est vide ;
 * `start` : l'image ou le son à refaire choisi (lib/imageModels.js, lib/audioModels.js) : son texte et ses réglages remplacent ceux du formulaire, les
 * photos déjà posées restent ; tant que son texte est là, toutes ses photos sont requises.
 * `onTemplate(again)` : la même chose quand elle venait d'une vidéo à refaire, qui a son propre formulaire (GenjutsuForm).
 */
export default function ToolForm({ tool: uiTool, sent = null, again = null, start = null, fresh = 0, onTemplate, onDone }) {
  const variants = toolJobs(uiTool)
  const [variant, setVariant] = useState(variants[0].id)
  const tool = findTool(variant)
  const { submit } = useJobs()
  const [values, setValues] = useState({})
  const [files, setFiles] = useState({})
  const [from, setFrom] = useState({}) // { [clé]: asset } : d'où vient le fichier d'une case, pour l'aperçu d'une vidéo
  const [media, setMedia] = useState({}) // { [clé]: { secs, short } }
  const secs = Object.fromEntries(Object.entries(media).map(([k, m]) => [k, m?.secs]))
  const [error, setError] = useState('')
  const set = (key) => (v) => { setValues((o) => ({ ...o, [key]: v })); setError('') }
  // « Nouvelle vidéo », « Nouvelle photo » : tout à zéro sauf le modèle et la version de l'outil.
  const kept = useFresh(fresh, () => { setValues(({ model }) => (model ? { model } : {})); setFiles({}); setFrom({}); setMedia({}); setError('') })
  const setFile = (key) => (f, a = null) => { if (!kept()) return; setFiles((o) => ({ ...o, [key]: typeof f === 'function' ? f(o[key]) : f })); setFrom((o) => ({ ...o, [key]: a })); setError('') }
  // Dès l'envoi, la vidéo d'avant quitte sa case : pendant la lecture de la nouvelle, Générer ne doit pas partir avec l'ancienne.
  useEffect(() => {
    if (!sent) return
    setFile('video')(sent.file ?? null, sent.asset)
    if (!sent.file) setMedia((o) => ({ ...o, video: sent.asset.secs > 0 ? { secs: sent.asset.secs } : null })) // le prix de sa durée connue
  }, [sent]) // eslint-disable-line react-hooks/exhaustive-deps

  // « Ta demande » (`again` : le `live` d'une génération passée) : son formulaire est repris s'il est vide (un modèle choisi ne compte pas).
  useEffect(() => {
    if (!again || !variants.some((v) => v.id === again.modelId)) return
    const filled = Object.values(files).some((f) => (Array.isArray(f) ? f.some(Boolean) : f)) || Object.entries(values).some(([k, v]) => k !== 'model' && (typeof v === 'string' ? v.trim() : typeof v === 'number'))
    if (filled) return
    if (again.template) return onTemplate?.(again)
    setVariant(again.modelId); setValues({ ...again.inputs }); setFiles({ ...again.inputFiles }); setFrom({})
  }, [again]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (start?.values) { setValues({ ...start.values }); setError('') } }, [start])

  // Éditeur de clips : la fin se cale sur la durée du clip dès qu'elle est connue.
  const clip = secs.video
  useEffect(() => {
    if (tool.id === 'clip-editor' && clip > 0) setValues((o) => ({ ...o, start: o.start ?? 0, end: Math.min(o.end ?? clip, clip) }))
  }, [tool.id, clip])

  const fields = tool.inputs
  const inputs = useMemo(() => Object.fromEntries(fields.filter((f) => !isFileField(f)).map((f) => [f.key, values[f.key]])), [fields, values])
  // Le prix de certains modèles dépend du nombre d'images fournies : l'aperçu compte les fichiers posés (le serveur fait foi).
  const priced = useMemo(() => ({
    ...inputs,
    ...Object.fromEntries(fields.filter(isFileField).map((f) => [f.key, f.type.endsWith('s') ? (files[f.key] ?? []).filter(Boolean).map(() => 'fichier') : files[f.key] ? 'fichier' : undefined])),
  }), [fields, inputs, files])
  const cost = toolCost(tool, priced, tool.bySecs ? secs[tool.bySecs] : undefined) // à la seconde de la source : sa durée mesurée
  const modelField = fields.find((f) => f.type === 'model')

  const minOf = (f) => (start?.photos && values.prompt === start.text ? Math.max(f.min, start.photos) : f.min)
  const lacking = fields.find((f) => isFileField(f) && (f.type.endsWith('s') ? (files[f.key]?.filter(Boolean).length ?? 0) < minOf(f) : !files[f.key]))
  const blocker = (() => {
    for (const f of fields) {
      if (f === lacking) return `Ajoutez : ${lower(f.label)}.`
      if (f.type === 'text' && f.required && !values[f.key]?.trim()) return `Renseignez : ${lower(f.label)}.`
      if (f.type === 'text' && (values[f.key]?.length ?? 0) > f.max) return `${f.label} : ${f.max} caractères au maximum.`
      if (f.type === 'number' && !(typeof values[f.key] === 'number' && values[f.key] >= f.min && values[f.key] <= f.max)) return `${f.label} : entre ${f.min} et ${f.max}.`
    }
    const long = tool.maxSecs && Object.values(secs).find((s) => s > tool.maxSecs)
    if (long) return `${tool.maxSecs} s au maximum : raccourcissez le fichier (il dure ${Math.round(long)} s).`
    const short = tool.minSecs && Object.values(secs).find((s) => s > 0 && s < tool.minSecs)
    if (short) return `${tool.minSecs} s au minimum : cette vidéo dure ${String(short).replace('.', ',')} s.`
    const tall = tool.maxP && Object.values(media).find((m) => m?.short > tool.maxP)
    if (tall) return `${tool.maxP}p au maximum : cette vidéo est en ${tall.short}p.`
    if (tool.id === 'clip-editor' && clip > 0 && values.end > clip) return `Le clip dure ${clip} s : la fin doit venir avant.`
    const issue = toolCheck(tool, priced)
    if (issue === 'too_many_images') {
      const m = findEditModel(values.model) ?? findEditModel(modelField.options[0].id)
      return `${m.name} accepte ${m.maxImages} images au plus : retirez-en une ou changez de modèle.`
    }
    if (issue) return 'La fin doit venir après le début.'
    return null
  })()

  // Une case vide porte déjà « requis » (ou prend toute la place) : pas besoin de le redire sous le formulaire.
  const why = lacking ? null : blocker

  const onGenerate = () => {
    const text = fields.filter((f) => f.type === 'text').map((f) => values[f.key]?.trim()).filter(Boolean).join(' / ')
    const chosen = fields.filter((f) => f.type === 'model' || f.type === 'select').map((f) => (f.options.find((o) => o.id === values[f.key]) ?? f.options[0]).label)
    const inputFiles = Object.fromEntries(fields.filter(isFileField).map((f) => [f.key, f.type.endsWith('s') ? files[f.key].filter(Boolean) : files[f.key]]))
    const count = tool.id === 'variations' ? Number(values.count ?? 2) : 1
    const r = submit({
      kind: tool.output, title: tool.name, prompt: text || tool.name, cost, count,
      meta: [tool.name, ...chosen].join(' · '),
      live: { kind: 'tool', modelId: tool.id, inputs, inputFiles },
    })
    if (!r.ok) return setError(`Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
    onDone?.()
    return true
  }

  const fileFields = fields.filter(isFileField)
  // Une seule photo à donner : une grande case. Les choix courts (taille, qualité) tiennent sur une ligne, dans la carte du haut.
  const solo = tool.output === 'image' && fileFields.length === 1 && fileFields[0].type === 'image' ? fileFields[0] : null
  const rows = fields.filter((f) => f.type === 'select' && f.options.length <= 5 && f.options.reduce((n, o) => n + o.label.length, 0) <= 18)
  // « Améliorer » dans les textes des outils image : une retouche quand l'outil part d'une image (pour le modèle choisi), sinon une
  // image à créer. Les autres outils (vidéo, audio) n'en ont pas.
  const enhanceFor = (f) => (tool.output !== 'image' ? null : {
    value: values[f.key] ?? '', onChange: set(f.key),
    ...(fileFields.length ? { kind: 'edit', modelId: values.model ?? modelField?.options[0].id } : { kind: 'image' }),
  })
  return (
    <div className="ep">
      {(variants.length > 1 || modelField || rows.length > 0) && (
        <div className="ot-card">
          {modelField && <ModelChoice field={modelField} value={values.model} onChange={set('model')} costOf={(id) => toolCost(tool, { ...priced, model: id })} />}
          {(variants.length > 1 || rows.length > 0) && (
            <div className="ot-sets">
              {variants.length > 1 && (
                <PanelChoice label={VARIANT_LABEL[uiTool] ?? 'Version'} items={variants.map((v) => ({ id: v.id, label: v.title }))} value={variant}
                  onChange={(v) => { setVariant(v); setValues((o) => toolCarry(findTool(v), o)); setError('') }} />
              )}
              {rows.map((f) => <PanelChoice key={f.key} label={f.label} items={f.options.map((o) => ({ id: o.id, label: o.label }))} value={values[f.key] ?? f.options[0].id} onChange={set(f.key)} />)}
            </div>
          )}
        </div>
      )}

      {solo && (
        <div className="ot-solo">
          <DropTile icon="plus" label="Ajouter une photo" accept="image/*" file={files[solo.key] ?? null} onFile={setFile(solo.key)} />
        </div>
      )}
      {!solo && fileFields.length > 0 && (
        <Section id="tf-files" title={tool.maxSecs ? `Fichiers · ${[`${tool.maxSecs} s`, tool.maxP && `${tool.maxP}p`].filter(Boolean).join(', ')} au maximum` : 'Fichiers'}>
          <div className={`ep-tiles${fileFields.length === 1 && !fileFields[0].type.endsWith('s') ? ' one' : ''}`}>
            {fileFields.map((f) => (f.type.endsWith('s')
              ? <FileList key={f.key} field={f} min={minOf(f)} files={files[f.key]} onFiles={setFile(f.key)} />
              : f.type === 'image'
                ? <DropTile key={f.key} icon="img" label={f.label} accept="image/*" file={files[f.key] ?? null} onFile={setFile(f.key)} required />
                : f.key === 'video' && sent && !sent.file ? <LoadingTile key={f.key} label={f.label} />
                : <MediaTile key={f.key} field={f} file={files[f.key] ?? null} asset={from[f.key]} onFile={setFile(f.key)} onInfo={(m) => setMedia((o) => ({ ...o, [f.key]: m }))} limited={Boolean(tool.maxSecs || tool.maxP)} />))}
          </div>
        </Section>
      )}

      {fields.filter((f) => f.type === 'text').map((f) => (
        <Section key={f.key} id={`tf-${f.key}`} title={f.label}>
          <PromptBox canClear={Boolean(values[f.key])} onClear={() => set(f.key)('')} clearLabel={`Effacer : ${f.label}`} enhance={enhanceFor(f)}
            foot={<span className="tf-count" aria-live="polite">{(values[f.key] ?? '').length} / {f.max}</span>}>
            <MentionTextarea mentions={false} value={values[f.key] ?? ''} onChange={set(f.key)} placeholder={f.placeholder} aria-label={f.label} rows={f.max > 500 ? 4 : 2} data-prompt />
          </PromptBox>
        </Section>
      ))}

      {fields.filter((f) => f.type === 'number').length > 0 && (
        <Section id="tf-numbers" title={clip > 0 ? `Découpe · le clip dure ${clip} s` : 'Découpe'}>
          <div className="tf-nums">
            {fields.filter((f) => f.type === 'number').map((f) => (
              <label key={f.key} className="tf-num">
                <span>{f.label}</span>
                <input type="number" inputMode="decimal" min={f.min} max={clip > 0 ? clip : f.max} step={f.step ?? 1} value={values[f.key] ?? ''}
                  onChange={(e) => set(f.key)(e.target.value === '' ? undefined : Number(e.target.value))} />
              </label>
            ))}
          </div>
        </Section>
      )}

      {fields.filter((f) => f.type === 'select' && !rows.includes(f)).map((f) => (
        <Section key={f.key} id={`tf-${f.key}`} title={f.label}>
          <Choice field={f} value={values[f.key]} onChange={set(f.key)} />
        </Section>
      ))}

      {why && <p className="tf-hint" role="status">{why}</p>}
      <GenerateButton price={cost} disabled={Boolean(blocker)} error={error} title={why ?? undefined} onClick={onGenerate} />
    </div>
  )
}
