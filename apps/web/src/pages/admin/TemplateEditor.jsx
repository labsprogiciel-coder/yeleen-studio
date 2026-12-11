import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import useLeaveGuard from './useLeaveGuard.js'
import { VIDEO_MODELS } from '@studio/catalog'
import { findTool } from '@studio/catalog/tools'
import { PLAN_TEXT_MAX, findVideoModel } from '@studio/catalog/template-slots'
import Icon from '../../lib/icons.jsx'
import Menu from '../../components/Menu.jsx'
import ModelLogo from '../../components/ModelLogo.jsx'
import { logoFor } from '../../lib/modelLogos.js'
import { api, isAborted } from '../../lib/api.js'
import { caurisLabel, cauris } from '../../lib/admin.js'
import { categoryLabel } from '../../lib/templates.js'
import {
  ACCEPT, BLURB_MAX, GENJUTSU_FILES, GENJUTSU_LIMITS, GENJUTSU_RATIOS, GENJUTSU_TOOLS, NAME_MAX, capChips, categoryInput, categoryOptions, draftIssues, durationsFor, etaText,
  framesRefsWarning, fromTemplate, megabytes, planTabsState, pseudoAsset, uploadEta, uploadPercent, uploadTick,
  draftAfterSave, isCategory, isDirty, issueStep, issueText, patchInput, soundChoice, takesInputs, templateError, templatePrice, toPayload, unknownTokens, userNeeds,
} from '../../lib/adminTemplates.js'
import PlanTabs from '../../components/PlanTabs.jsx'
import MentionTextarea from '../../components/MentionTextarea.jsx'
import { DropTile, PromptBox, RefTile } from '../../components/GenPanel.jsx'
import { MAX_PLANS } from '../../lib/useGenSettings.js'
import { TOKEN_PATTERN, tokenItems } from '../../lib/templateRun.js'
import '../../styles/library.css' // aperçus AssetThumb (.at) des cases reprises du panneau de l'éditeur
import TemplateInputs from './TemplateInputs.jsx'

const fileName = (key) => (key ? key.split('/').pop() : '')

/**
 * Éditeur d'un modèle (vidéo à refaire) : présentation, fabrication (générateur vidéo ou Genjutsu), entrées, plans ; à droite,
 * l'aperçu, ce que l'utilisateur fournit, le prix et la publication. Rien n'est enregistré avant « Enregistrer », sauf les fichiers
 * déposés (rangés tout de suite sous templates/<id>/, et rattachés au modèle à l'enregistrement).
 */
const LEAVE = 'Quitter sans enregistrer les changements ?'

/** Modèles vidéo proposés dans l'éditeur : logo et nom. */
const MODEL_ITEMS = [
  ...VIDEO_MODELS.map((m) => ({ id: m.id, logo: logoFor(m.id), icon: 'video', title: m.name, group: 'Générateur vidéo' })),
  ...GENJUTSU_TOOLS.map((id) => ({ id, icon: 'wand', title: findTool(id)?.name ?? id, group: 'Genjutsu (à partir d’une vidéo source)' })),
]

export default function TemplateEditor({ id, onBack }) {
  const [t, setT] = useState(null) // le modèle tel que l'API l'a renvoyé
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [result, setResult] = useState(null) // { ok?, message, issues? }
  // Envois en cours : { [emplacement]: { name, sent, total, t0, s0 } } (voir uploadTick) ; `aborts` : de quoi les annuler.
  const [uploading, setUploading] = useState({})
  const aborts = useRef({})
  const [uploadErr, setUploadErr] = useState(null)
  const [files, setFiles] = useState({}) // { [emplacement]: { key, name, size, measured? } } du dernier dépôt (vidéo, source, image)
  const [others, setOthers] = useState([]) // tous les modèles (catégories déjà utilisées), lus une fois
  const [deleting, setDeleting] = useState(false)

  const apply = (tpl) => { const d = fromTemplate(tpl); setT(tpl); setSaved(d); setDraft(d) }
  const load = () => {
    setLoadErr(null)
    api.adminTemplate(id).then((r) => apply(r.template)).catch((e) => setLoadErr(templateError(e).message))
  }
  useEffect(load, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.adminTemplates().then((r) => setOthers(r.templates ?? []), () => {}) }, [])
  // Éditeur quitté : les envois en cours s'arrêtent (leur fichier ne serait rattaché à rien).
  useEffect(() => () => { for (const ac of Object.values(aborts.current)) ac.abort() }, [])

  const dirty = Boolean(draft && saved && isDirty(draft, saved))
  // Quitter la page avec des changements non enregistrés (rechargement, liens de l'application, Précédent) : confirmation demandée.
  useLeaveGuard(dirty, LEAVE)

  if (loadErr) {
    return (
      <div className="adm-card">
        <p className="adm-err" role="alert">{loadErr}</p>
        <div className="adm-actions"><button type="button" className="adm-btn" onClick={onBack}>← Modèles</button><button type="button" className="adm-btn" onClick={load}>Réessayer</button></div>
      </div>
    )
  }
  if (!draft) return <p className="adm-note" aria-live="polite">Chargement…</p>

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setG = (patch) => setDraft((d) => ({ ...d, genjutsu: { ...d.genjutsu, ...patch } }))
  const back = () => { if (!dirty || window.confirm(LEAVE)) onBack() }
  const gen = draft.kind === 'generator'
  const model = gen ? findVideoModel(draft.modelId) : null
  const issues = draftIssues(draft)
  const price = templatePrice({ ...draft, genjutsu: gen ? null : draft.genjutsu })
  const shownInputs = gen ? draft.inputs : []
  const steps = gen && takesInputs(model, draft.inputs) // modèle texte seul : pas d'ingrédient, les plans directement

  // Dépôt d'un fichier : son avancement réel (octets envoyés) s'affiche dans l'emplacement ; « Annuler » l'arrête sans message.
  const upload = async (role, file, slot, done) => {
    const ac = new AbortController()
    aborts.current[slot] = ac
    setUploading((u) => ({ ...u, [slot]: { name: file.name, sent: 0, total: file.size } }))
    setUploadErr(null)
    const onProgress = (sent, total) => setUploading((u) => (u[slot] ? { ...u, [slot]: uploadTick(u[slot], { name: file.name, sent, total }) } : u))
    try {
      const r = await api.adminUploadTemplateFile(id, file, role, { onProgress, signal: ac.signal })
      done(r)
    } catch (e) {
      if (!ac.signal.aborted && !isAborted(e)) setUploadErr(`${file.name} : ${templateError(e).message}`)
    } finally {
      if (aborts.current[slot] === ac) delete aborts.current[slot]
      setUploading(({ [slot]: _, ...u }) => u)
    }
  }
  const cancelUpload = (slot) => aborts.current[slot]?.abort()
  const noteFile = (slot, f, r, extra = {}) => setFiles((x) => ({ ...x, [slot]: { key: r.key, name: f.name, size: r.size ?? f.size, ...extra } }))
  // Ce qu'on sait du dernier dépôt d'un emplacement, seulement s'il est encore le fichier du brouillon (pas après ✕, rechargement…).
  const fileOf = (slot, key) => (key && files[slot]?.key === key ? files[slot] : null)
  const videoFile = fileOf('video', draft.videoKey)
  // Fichiers d'un modèle Genjutsu : ce que chaque dépôt change dans le brouillon, et ce que ✕ efface.
  const fileDone = {
    source: (f, r) => { setG({ sourceKey: r.key, source: r.url, ...(r.secs ? { secs: Math.round(r.secs * 10) / 10 } : {}) }); noteFile('source', f, r, { measured: Boolean(r.secs) }) },
    photo: (f, r) => { set({ photoKey: r.key, photo: r.url }); noteFile('photo', f, r) },
    video: (f, r) => { set({ videoKey: r.key, video: r.url }); noteFile('video', f, r) },
  }
  const fileClear = {
    source: () => setG({ sourceKey: '', source: null }),
    photo: () => set({ photoKey: '', photo: null }),
    video: () => set({ videoKey: '', video: null }),
  }

  // Après un enregistrement : la réponse devient la référence ; le brouillon n'est remplacé que s'il n'a pas changé pendant l'envoi.
  const settle = (tpl, sent) => {
    const d = fromTemplate(tpl)
    setT(tpl)
    setSaved(d)
    setDraft((cur) => draftAfterSave(cur, sent, d))
  }

  const save = async () => {
    setSaving(true)
    setResult(null)
    try {
      const sent = draft
      const r = await api.adminSaveTemplate(id, toPayload(sent))
      if (r?.template) settle(r.template, sent)
      else api.adminTemplate(id).then((x) => settle(x.template, sent)).catch(() => {})
      setResult({ ok: true, message: 'Modifications enregistrées.' })
    } catch (e) {
      const err = templateError(e)
      setResult({ message: err.message, issues: err.issues.map((i) => issueText(i, shownInputs)) })
    } finally { setSaving(false) }
  }

  const publish = async (on) => {
    setPublishing(true)
    setResult(null)
    try {
      const r = await api.adminPublishTemplate(id, on)
      if (r?.template) { setT(r.template); } else setT((x) => ({ ...x, published: on }))
      setResult({ ok: true, message: on ? 'Publié : visible par tous dans Modèles.' : 'Retiré de Modèles : visible seulement ici.' })
    } catch (e) {
      const err = templateError(e)
      setResult({ message: err.message, issues: err.issues.map((i) => issueText(i, shownInputs)) })
    } finally { setPublishing(false) }
  }

  const changeModel = (modelId) => {
    const m = findVideoModel(modelId)
    setDraft((d) => ({
      ...d, modelId,
      resolution: m?.caps.resolutions?.includes(d.resolution) ? d.resolution : null,
      ratio: m?.caps.ratios?.includes(d.ratio) ? d.ratio : null,
    }))
  }

  // Fichier du résultat (vidéo d'exemple) : le même dépôt pour les deux fabrications.
  const busyVideo = uploading.video
  // Un problème renvoie à la section où il se corrige (Ingrédients ou Consigne) : on la fait défiler à l'écran.
  const goIssue = (i) => document.getElementById(issueStep(i) === 'plans' ? 'tm-s-plans' : 'tm-s-ing')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  const pickModel = (v) => {
    if (GENJUTSU_TOOLS.includes(v)) { set({ kind: 'genjutsu' }); setG({ tool: v }) } else { set({ kind: 'generator' }); changeModel(v) }
  }
  const current = gen ? draft.modelId : draft.genjutsu.tool
  const tool = gen ? null : findTool(draft.genjutsu.tool)
  const canPublish = !dirty && issues.length === 0
  // Ce que l'utilisateur fournit, en une ligne comme sur la carte du studio (sans le compte en tête : « 2 : A, B » → « A, B »).
  const needs = userNeeds(draft).map((r) => r.value.replace(/^\d+ : /, '')).filter((v) => v !== 'aucun' && v !== 'aucune').join(' · ')

  return (
    <div className="tm-editor">
      <button type="button" className="tm-back" onClick={back}>← Modèles</button>
      <div className="tm-head">
        <h2>{draft.name || 'Sans nom'}</h2>
        <span className={`tm-tag${t.published ? ' pub' : ' draft'}`}>{t.published ? 'Publié' : 'Brouillon'}</span>
        <span className="sp">
          <Link className="adm-btn" to={`/cinema?tpl=${encodeURIComponent(id)}`}>Essayer sur mon compte</Link>
          <CategoryField value={draft.category} options={categoryOptions(others, draft.category)} onChange={(category) => set({ category })} />
          <button type="button" className={`adm-btn${dirty ? ' primary' : ''}`} onClick={save} disabled={saving || !dirty}>{saving ? 'Enregistrement…' : dirty ? 'Enregistrer' : 'Enregistré'}</button>
          {t.published
            ? <button type="button" className="adm-btn" onClick={() => publish(false)} disabled={publishing}>Retirer de Modèles</button>
            : <button type="button" className={`adm-btn${dirty ? '' : ' primary'}`} onClick={() => publish(true)} disabled={publishing || !canPublish}
              title={dirty ? 'Enregistrez d’abord vos changements' : issues.length ? 'Corrigez d’abord les points de « Prêt à publier ? »' : undefined}>{publishing ? 'Publication…' : 'Publier'}</button>}
          <button type="button" className="adm-btn tm-del" aria-label="Supprimer définitivement" title="Supprimer définitivement" onClick={() => setDeleting(true)}><Icon name="trash" size={16} /></button>
        </span>
      </div>

      <div className="tm-edit">
        <div className="tm-col">
          {uploadErr && <p className="adm-err" role="alert">{uploadErr}</p>}

          <section className="adm-card tm-recipe" aria-label="Recette du modèle">
            {/* 1. Le modèle d'abord : il décide des plans, des durées et des ingrédients possibles. */}
            <div className="tm-stage" aria-labelledby="tm-s-model-t" role="group">
              <div className="tm-stage-h">
                <span className="tm-stage-n" aria-hidden="true">1</span>
                <h3 id="tm-s-model-t">Modèle</h3>
                <small>À choisir d’abord : il décide des plans, des durées et des ingrédients possibles. L’utilisateur ne le change pas.</small>
              </div>
              <div className={gen ? 'tm-grid4' : 'tm-grid3'}>
                <div className="adm-field">
                  <span id="tm-model-l">Modèle</span>
                  <Menu items={MODEL_ITEMS} value={current} onChange={pickModel} label="Modèle" menuWidth={340} search="Rechercher un modèle" className="tm-model">
                    {gen
                      ? (model ? <><ModelLogo logo={logoFor(model.id)} size={18} /><span className="tm-model-n">{model.name}</span></> : <span className="tm-model-n">Modèle retiré ({draft.modelId})</span>)
                      : <><Icon name="wand" size={18} /><span className="tm-model-n">{tool?.name ?? draft.genjutsu.tool}</span></>}
                  </Menu>
                </div>
                {gen && model?.caps.resolutions && (
                  <label className="adm-field">
                    <span>Résolution</span>
                    <select value={draft.resolution ?? ''} onChange={(e) => set({ resolution: e.target.value || null })}>
                      <option value="">Par défaut ({model.caps.resolutions[0]})</option>
                      {model.caps.resolutions.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </label>
                )}
                {gen && model?.caps.ratios && (
                  <label className="adm-field">
                    <span>Format</span>
                    <select value={draft.ratio ?? ''} onChange={(e) => set({ ratio: e.target.value || null })}>
                      <option value="">Au choix de l’utilisateur</option>
                      {model.caps.ratios.map((r) => <option key={r} value={r}>{r === 'auto' ? 'Auto' : r}</option>)}
                    </select>
                  </label>
                )}
                {gen && soundChoice(model) && (
                  <label className="adm-check tm-sound"><input type="checkbox" checked={draft.sound} onChange={(e) => set({ sound: e.target.checked })} />Avec le son</label>
                )}
                {!gen && <GenjutsuSettings g={draft.genjutsu} setG={setG} ratio={draft.ratio} onRatio={(ratio) => set({ ratio })} measured={Boolean(fileOf('source', draft.genjutsu.sourceKey)?.measured)} />}
              </div>
              <div className="tm-capline">
                {gen && model && (
                  <ul className="tm-caps" aria-label={`Ce que ${model.name} permet`}>
                    {capChips(model).map((c) => <li key={c.label} className={`tm-cap${c.off ? ' off' : ' on'}`}>{c.off && <span className="sr">Non : </span>}{c.label}</li>)}
                  </ul>
                )}
                <span className="tm-price">Prix <b>{price ? caurisLabel(price.total) : '— cauris'}</b></span>
              </div>
              {gen && model && framesRefsWarning(model, draft.inputs) && (
                <p className="tm-warn-box" role="note"><Icon name="alert" size={16} />{model.name} ne combine pas les images de début et de fin avec des références : retirez les unes ou les autres avant de publier.</p>
              )}
            </div>

            {/* 2. Les ingrédients : les fichiers qui ont servi à faire la vidéo, fixes, à fournir par l'utilisateur ou générés. */}
            <div className="tm-stage" id="tm-s-ing" aria-labelledby="tm-s-ing-t" role="group">
              <div className="tm-stage-h">
                <span className="tm-stage-n" aria-hidden="true">2</span>
                <h3 id="tm-s-ing-t">Ingrédients</h3>
                <small>{gen ? 'Les fichiers qui ont servi à faire la vidéo. « À fournir » : l’utilisateur met le sien ; « Générée » : faite par Krea 3.' : 'La vidéo source, puis une photo par rôle, à fournir par l’utilisateur.'}</small>
              </div>
              {gen
                ? (steps
                  ? <TemplateInputs bare model={model} inputs={draft.inputs} onChange={(inputs) => set({ inputs })}
                    onPatch={(idx, patch) => setDraft((d) => ({ ...d, inputs: patchInput(d.inputs, idx, patch) }))} upload={upload} uploading={uploading} onCancel={cancelUpload} />
                  : <p className="tm-note">{model ? `${model.name} ne prend que du texte : pas d’ingrédient.` : 'Choisissez un modèle du catalogue.'}</p>)
                : (
                  <>
                    <div className="tm-tri">
                      {GENJUTSU_FILES.filter((x) => x.slot !== 'video').map((x) => {
                        const key = x.slot === 'source' ? draft.genjutsu.sourceKey : draft.photoKey
                        const url = x.slot === 'source' ? draft.genjutsu.source : draft.photo
                        const busy = uploading[x.slot]
                        return (
                          <div key={x.slot} className="tm-tri-c">
                            <DropTile icon={x.icon} label={x.label} accept={x.accept}
                              asset={key ? { id: `tpl-${x.slot}`, kind: x.kind, name: fileOf(x.slot, key)?.name ?? fileName(key), url } : null}
                              onFile={(f) => { if (!f) fileClear[x.slot]() }}
                              upload={{ busy: Boolean(busy), progress: busy ?? null, onCancel: () => cancelUpload(x.slot), onFile: (f) => upload(x.slot, f, x.slot, (r) => fileDone[x.slot](f, r)) }} />
                            <span className="tm-note">{busy ? busy.name : x.note}</span>
                          </div>
                        )
                      })}
                    </div>
                    <Roles bare roles={draft.genjutsu.roles} onChange={(roles) => setG({ roles })} />
                  </>
                )}
            </div>

            {/* 3. La consigne : les plans du générateur (comme dans le studio), ou la consigne Genjutsu. */}
            <div className="tm-stage" id="tm-s-plans" aria-labelledby={gen ? 'tm-pl-t' : 'tm-s-gp-t'} role="group">
              <div className="tm-stage-h">
                <span className="tm-stage-n" aria-hidden="true">3</span>
                {gen ? <h3 className="tm-stage-t" aria-hidden="true">Consigne</h3> : <h3 id="tm-s-gp-t">Consigne</h3>}
                <small>{gen ? 'Visible par l’utilisateur. Tapez @ pour citer un ingrédient ; plusieurs plans si le modèle sait les enchaîner.' : 'Envoyée à Genjutsu ; reste sur le serveur.'}</small>
              </div>
              {gen
                ? <Plans bare model={model} plans={draft.plans} inputs={draft.inputs} onChange={(plans) => set({ plans })} />
                : (
                  <label className="adm-field">
                    <span className="sr">Consigne envoyée à Genjutsu</span>
                    <textarea value={draft.genjutsu.prompt} maxLength={GENJUTSU_LIMITS.prompt} onChange={(e) => setG({ prompt: e.target.value })} placeholder="Ex. : Personne A au centre, personne B à droite. Garder le décor." />
                    <small className="tm-note">L’utilisateur ne la voit jamais.</small>
                  </label>
                )}
            </div>
          </section>
        </div>

        <aside className="tm-side" aria-label="Résultat et publication">
          <section className="adm-card tm-sec" aria-labelledby="tm-a-t">
            <h3 id="tm-a-t"><span className="tm-stage-n eq" aria-hidden="true">=</span>Résultat <small>comme dans Modèles</small></h3>
            <div className="tm-prev" aria-busy={Boolean(busyVideo)}>
              {draft.video ? <video src={draft.video} muted loop playsInline autoPlay preload="metadata" aria-hidden="true" /> : <span className="tm-prev-empty"><Icon name="play" size={20} />Aucune vidéo</span>}
              <span className="pill">{categoryLabel(draft.category)}</span>
              <div className="tm-prev-t">
                <b>{draft.name || 'Sans nom'}</b>
                {draft.blurb && <small>{draft.blurb}</small>}
                <span className="tm-prev-need">
                  <span>{needs ? <>Il vous faut : <b>{needs}</b></> : 'Rien à fournir'}</span>
                  {price && <b className="tm-prev-cost">{caurisLabel(price.total)}</b>}
                </span>
              </div>
            </div>
            {busyVideo ? <UploadProgress p={busyVideo} onCancel={() => cancelUpload('video')} /> : (
              <div className="tm-prev-act">
                <FileButton accept={ACCEPT.video} progress={busyVideo} label={draft.videoKey ? 'Remplacer la vidéo' : 'Déposer la vidéo'}
                  onFile={(f) => upload('video', f, 'video', (r) => fileDone.video(f, r))} />
                <span className="tm-note">{videoFile ? `${videoFile.name} · ${megabytes(videoFile.size)}` : 'Fichier déjà léger (20 Mo au plus) : il n’est pas recompressé.'}</span>
              </div>
            )}
            {price && price.lines.length > 1 && <dl className="tm-kv">{price.lines.map((l) => <div key={l.label}><dt>{l.label}</dt><dd>{cauris(l.cost)}</dd></div>)}</dl>}
            <label className="adm-field"><span>Nom</span><input value={draft.name} maxLength={NAME_MAX} onChange={(e) => set({ name: e.target.value })} /></label>
            <label className="adm-field">
              <span>Phrase au survol <small>({draft.blurb.length}/{BLURB_MAX})</small></span>
              <textarea className="tm-blurb" rows={3} value={draft.blurb} maxLength={BLURB_MAX} onChange={(e) => set({ blurb: e.target.value.replace(/\s*\n\s*/g, ' ') })} placeholder="Ex. : Ta bouteille surgit d’une vague de glaçons." />
            </label>
          </section>

          <section className="adm-card tm-sec" aria-labelledby="tm-pub-t">
            <h3 id="tm-pub-t">Prêt à publier ?</h3>
            <ul className="tm-check" aria-label="Avant de publier">
              <li className={dirty ? 'no' : 'ok'}>{dirty ? 'Changements à enregistrer' : 'Tout est enregistré'}</li>
              {issues.length === 0 && <li className="ok">Rien à corriger</li>}
              {issues.map((i, n) => (
                <li key={n} className="no">{issueStep(i)
                  ? <button type="button" className="tm-issue-go" onClick={() => goIssue(i)}>{issueText(i, shownInputs)}</button>
                  : issueText(i, shownInputs)}</li>
              ))}
            </ul>
            {dirty && <p className="tm-note">« Essayer sur mon compte » utilise la version enregistrée.</p>}
            {result && (
              <div className={result.ok ? 'adm-ok' : 'adm-err'} role={result.ok ? 'status' : 'alert'}>
                <p>{result.message}</p>
                {result.issues?.length > 0 && <ul>{result.issues.map((m, n) => <li key={n}>{m}</li>)}</ul>}
              </div>
            )}
          </section>
        </aside>
      </div>
      {deleting && <DeleteDialog id={id} name={t.name} onClose={() => setDeleting(false)} onDeleted={onBack} />}
    </div>
  )
}


/** Bouton de dépôt d'un fichier (un champ fichier caché dans un libellé) ; `progress` : envoi en cours ({ sent, total }). */
function FileButton({ accept, progress, label, onFile }) {
  const busy = Boolean(progress)
  return (
    <label className={`adm-btn sm tm-up${busy ? ' busy' : ''}`}>
      <Icon name="upload" size={14} />{busy ? (uploadPercent(progress) >= 100 ? 'Finalisation…' : `Envoi… ${uploadPercent(progress)} %`) : label}
      <input type="file" className="sr" accept={accept} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f) }} />
    </label>
  )
}

/**
 * Avancement d'un envoi : barre, pourcentage, Mo envoyés sur le total, temps restant (d'après le débit réel, affiché après quelques
 * secondes) et « Annuler ».
 */
function UploadProgress({ p, onCancel }) {
  const v = uploadPercent(p)
  const eta = etaText(uploadEta(p))
  return (
    <div className="tm-prog">
      <div className="tm-prog-bar" role="progressbar" aria-label={`Envoi de ${p.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}><i style={{ width: `${v}%` }} /></div>
      <div className="tm-prog-l">
        <span>{v >= 100 ? <b>Finalisation…</b> : <><b>{v} %</b> · {megabytes(p.sent)} sur {megabytes(p.total)}{eta && ` · ${eta}`}</>}</span>
        <button type="button" className="tm-link" onClick={onCancel} aria-label={`Annuler l’envoi de ${p.name}`}>Annuler</button>
      </div>
    </div>
  )
}

/**
 * Catégorie : un sélecteur de badges. Fermé, la catégorie choisie et un chevron ; ouvert, toutes les catégories (`options` : connues et
 * déjà utilisées, voir categoryOptions), la courante en évidence, et « + Nouvelle catégorie » (lettres minuscules, chiffres, tirets).
 * Clavier : un seul arrêt de tabulation dans la liste (le badge courant, sinon le premier), flèches entre les badges, Échap ferme et rend
 * le focus au bouton ; un clic ailleurs ou le focus qui sort du sélecteur (Tab) ferme.
 */
function CategoryField({ value, options, onChange }) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [typed, setTyped] = useState('')
  const box = useRef(null)
  const btn = useRef(null)
  const list = useRef(null)
  const label = options.find(([c]) => c === value)?.[1] ?? value
  const hasValue = options.some(([c]) => c === value)
  const close = (focus = true) => { setOpen(false); setAdding(false); setTyped(''); if (focus) btn.current?.focus() }
  const pick = (c) => { onChange(c); close() }
  useEffect(() => {
    if (!open) return undefined
    // À l'ouverture, le focus va au badge courant (ou au premier).
    const el = list.current?.querySelector('[aria-selected="true"]') ?? list.current?.querySelector('[role="option"]')
    el?.focus()
    const away = (e) => { if (!box.current?.contains(e.target)) close(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const onKeys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
    const opts = [...(list.current?.querySelectorAll('[role="option"]') ?? [])]
    const at = opts.indexOf(document.activeElement)
    if (at < 0) return
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    const to = step ? (at + step + opts.length) % opts.length : e.key === 'Home' ? 0 : e.key === 'End' ? opts.length - 1 : null
    if (to != null) { e.preventDefault(); opts[to].focus() }
  }
  return (
    <div className="adm-field tm-catp" ref={box} onKeyDown={open ? onKeys : undefined}
      onBlur={open ? (e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget)) close(false) } : undefined}>
      <span id="tm-cat-l" className="sr">Catégorie</span>
      <button ref={btn} type="button" className="tm-catbtn" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? 'tm-cat-list' : undefined}
        aria-labelledby="tm-cat-l tm-cat-v" onClick={() => (open ? close() : setOpen(true))}>
        {value ? <span id="tm-cat-v" className="tm-chip on">{label}</span> : <span id="tm-cat-v" className="tm-note">Choisir une catégorie</span>}
        <Icon name="chevD" size={16} />
      </button>
      {open && (
        <div className="tm-catmenu">
          <div id="tm-cat-list" ref={list} className="tm-chips" role="listbox" aria-labelledby="tm-cat-l">
            {options.map(([c, l], n) => (
              <button key={c} type="button" role="option" aria-selected={value === c} tabIndex={(hasValue ? value === c : n === 0) ? 0 : -1}
                className="tm-chip" onClick={() => pick(c)}>{l}</button>
            ))}
          </div>
          {adding ? (
            <form className="tm-catnew" onSubmit={(e) => { e.preventDefault(); if (isCategory(typed)) pick(typed) }}>
              <input autoFocus value={typed} maxLength={30} placeholder="ex. : sport" aria-label="Nouvelle catégorie" aria-invalid={Boolean(typed) && !isCategory(typed)}
                aria-describedby="tm-cat-rule" onChange={(e) => setTyped(categoryInput(e.target.value))} />
              <button type="submit" className="adm-btn sm" disabled={!isCategory(typed)}>Ajouter</button>
            </form>
          ) : (
            <button type="button" className="tm-chip tm-chip-add" onClick={() => setAdding(true)}>+ Nouvelle catégorie</button>
          )}
          {/* La règle ne s'affiche que pour une saisie invalide ; sinon elle reste lue par les lecteurs d'écran (aria-describedby). */}
          {adding && <small id="tm-cat-rule" className={typed && !isCategory(typed) ? 'tm-warn' : 'sr-only'}>Lettres minuscules sans accent, chiffres et tirets (30 au plus).</small>}
        </div>
      )}
    </div>
  )
}

/**
 * Plans du générateur, avec les pièces du panneau de l'éditeur (comme l'écran Cinéma) : onglets numérotés (PlanTabs), cadre de
 * texte (PromptBox) où « @ » cite une entrée (MentionTextarea), durée du plan au pied ; les cases des entrées citables, au-dessus,
 * insèrent leur jeton au curseur. Le plan affiché reste un état d'écran : le brouillon ne change que par `onChange(plans)`.
 */
function Plans({ model, plans, inputs, onChange, bare = false }) {
  const area = useRef(null)
  const [shown, setShown] = useState(0)
  const max = model?.caps.multiShot ? MAX_PLANS : 1
  const active = Math.min(shown, Math.max(0, plans.length - 1)) // moins de plans (autre modèle, rechargement) : le dernier
  const s = planTabsState(plans, active, { max, onChange, setActive: setShown, newDur: durationsFor(model)[0] ?? 5 })
  const cur = plans[active] ?? { text: '', dur: 5 }
  const cites = tokenItems(inputs).map((x) => ({ ...x, input: inputs.find((i) => i.idx === x.idx) }))
  const known = new Set(cites.map((x) => x.token))
  const items = cites.map((x) => ({ key: `tpl-${x.idx}`, token: x.token, label: x.token, sub: x.title, asset: x.input.url ? pseudoAsset(x.input, x.title) : null }))
  const stale = unknownTokens([cur], inputs)
  const setText = (text) => onChange(plans.map((p, k) => (k === active ? { ...p, text } : p)))
  const durs = durationsFor(model, cur.dur)
  return (
    <section className={`${bare ? '' : 'adm-card '}tm-sec tm-plans`} aria-labelledby="tm-pl-t">
      {!bare && cites.length > 0 && (
        <div className="ep-tiles tm-cites" aria-label="Entrées à citer dans le plan">
          {cites.map((x) => (x.input.url
            ? <RefTile key={x.idx} asset={pseudoAsset(x.input, x.title)} token={x.token} onCite={() => area.current?.insertAt(x.token)} />
            : (
              <div key={x.idx} className="ep-tile" title={x.title}>
                <button type="button" className="ep-pick" aria-label={`Citer ${x.token} (${x.title}) dans le texte`} onClick={() => area.current?.insertAt(x.token)} />
                <Icon name={x.input.kind === 'video' ? 'vid' : x.input.kind === 'audio' ? 'mus' : 'img'} size={20} />
                <span>{x.token}</span>
              </div>
            )))}
        </div>
      )}
      <div className="ep-row">
        <PlanTabs s={s} single={max === 1} singleReason="Ce modèle ne fait qu’un plan" controls="tm-plan" headingId="tm-pl-t" level={3} />
      </div>
      <PromptBox
        id="tm-plan" role={s.multi ? 'tabpanel' : undefined} aria-labelledby={s.multi ? `plan-tab-${active}` : undefined}
        canClear={Boolean(cur.text)} onClear={() => setText('')} clearLabel="Effacer le plan"
        note={stale.length > 0 && <p className="ep-refnote" role="status">{stale.map((t) => `@${t}`).join(', ')} : aucune entrée ne porte ce nom.</p>}
        foot={<>
          {cites.length > 0 && <button type="button" className="ep-at" aria-label="Citer une entrée" onClick={() => area.current?.insertAt()}><Icon name="at" size={16} /></button>}
          {durs.length > 0 && (
            <Menu items={durs.map((d) => ({ id: d, title: `${d} s` }))} value={cur.dur} onChange={(dur) => onChange(plans.map((p, k) => (k === active ? { ...p, dur: Number(dur) } : p)))}
              label={`Durée du plan ${active + 1}`} menuWidth={160} className="ep-chip">
              <Icon name="clock" size={16} />{cur.dur} s
            </Menu>
          )}
        </>}
      >
        <MentionTextarea
          ref={area}
          value={cur.text}
          onChange={setText}
          items={items}
          pattern={TOKEN_PATTERN}
          isRef={(t) => known.has(t)}
          emptyHint="Ajoutez un ingrédient pour pouvoir le citer ici."
          placeholder={s.multi ? `Ce qui se passe dans le plan ${active + 1}. Tapez @ pour citer un ingrédient.` : 'Ce qui se passe dans la vidéo. Tapez @ pour citer un ingrédient.'}
          aria-label={s.multi ? `Plan ${active + 1}` : 'Plan'}
          maxLength={PLAN_TEXT_MAX}
          rows={4}
        />
      </PromptBox>
      {plans.length > max && <p className="tm-warn">Ce modèle ne fait qu’un plan : retirez les autres.</p>}
    </section>
  )
}

/** Réglages Genjutsu (cases de la grille du modèle) : durée de la source (mesurée au dépôt, sinon saisie) et format. */
function GenjutsuSettings({ g, setG, ratio, onRatio, measured }) {
  const ratios = ratio && !GENJUTSU_RATIOS.includes(ratio) ? [ratio, ...GENJUTSU_RATIOS] : GENJUTSU_RATIOS
  return (
    <>
      <label className="adm-field">
        <span>Durée de la source (s)</span>
        <input type="number" min={GENJUTSU_LIMITS.minSecs} max={GENJUTSU_LIMITS.maxSecs} step="0.1" value={g.secs ?? ''} onChange={(e) => setG({ secs: e.target.value === '' ? null : Number(e.target.value) })} />
        <small className="tm-note">{measured ? 'Mesurée sur la vidéo : fixe le prix.' : `De ${GENJUTSU_LIMITS.minSecs} à ${GENJUTSU_LIMITS.maxSecs} s ; fixe le prix.`}</small>
      </label>
      <label className="adm-field">
        <span>Format</span>
        <select value={ratio ?? ''} onChange={(e) => onRatio(e.target.value || null)}>
          <option value="">Non précisé (16:9)</option>
          {ratios.map((r) => <option key={r} value={r}>{r === 'auto' ? 'Auto' : r}</option>)}
        </select>
        <small className="tm-note">Celui de la vidéo source.</small>
      </label>
    </>
  )
}

/** Photos demandées (Genjutsu) : un rôle par photo, dans l'ordre que la consigne désigne. */
function Roles({ roles, onChange, bare = false }) {
  return (
    <section className={`${bare ? '' : 'adm-card '}tm-sec`} aria-labelledby="tm-r-t">
      <h3 id="tm-r-t">Photos demandées <small>une par rôle, dans cet ordre</small></h3>
      {roles.map((r, n) => (
        <div key={n} className="tm-role">
          <label className="adm-field">
            <span>Rôle {n + 1}</span>
            <input value={r} maxLength={GENJUTSU_LIMITS.role} onChange={(e) => onChange(roles.map((x, k) => (k === n ? e.target.value : x)))} placeholder="Ex. : Personne A, au centre" />
          </label>
          {roles.length > 1
            ? <button type="button" className="tm-icon" aria-label={`Retirer le rôle ${n + 1}`} onClick={() => onChange(roles.filter((_, k) => k !== n))}><Icon name="close" size={16} /></button>
            : <span />}
        </div>
      ))}
      {roles.length < GENJUTSU_LIMITS.roles && <button type="button" className="adm-btn sm tm-add" onClick={() => onChange([...roles, ''])}><Icon name="plus" size={14} />Ajouter un rôle</button>}
    </section>
  )
}

/** Suppression définitive : il faut retaper le nom du modèle. */
function DeleteDialog({ id, name, onClose, onDeleted }) {
  const ref = useRef(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => { ref.current?.showModal?.() }, [])
  const close = () => { if (!busy) onClose() }
  const ok = typed.trim() === name.trim()
  const submit = async (e) => {
    e.preventDefault()
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      await api.adminDeleteTemplate(id)
      onDeleted()
    } catch (err) {
      setError(templateError(err).message)
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="adm-dlg" aria-labelledby="tm-del-t" onCancel={(e) => { e.preventDefault(); close() }}>
      <form onSubmit={submit}>
        <div className="adm-dlg-top">
          <h2 id="tm-del-t">Supprimer définitivement</h2>
          <button type="button" className="adm-x" aria-label="Fermer" onClick={close}><Icon name="close" size={16} /></button>
        </div>
        <div className="adm-dlg-body">
          <p>Le modèle disparaît de Modèles et ses fichiers sont effacés. Les vidéos déjà créées par les utilisateurs restent.</p>
          <label className="adm-field">
            <span>Tapez « {name} » pour confirmer</span>
            <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} disabled={busy} autoComplete="off" />
          </label>
          {error && <p className="adm-err" role="alert">{error}</p>}
        </div>
        <div className="adm-dlg-foot">
          <button type="button" className="adm-btn" onClick={close} disabled={busy}>Annuler</button>
          <button type="submit" className="adm-btn danger solid" disabled={!ok || busy}>{busy ? 'Suppression…' : 'Supprimer'}</button>
        </div>
      </form>
    </dialog>
  )
}
