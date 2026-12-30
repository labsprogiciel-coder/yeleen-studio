import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import Icon from '../lib/icons.jsx'
import { IMAGE_MODELS, VIDEO_MODELS, editBilledSecs, editTooLong, findModel, imageCost, videoCost } from '@studio/catalog'
import { recipeById, recipeCost } from '@studio/catalog/recipes'
import { findTool } from '@studio/catalog/tools'
import { SkipLink } from '../components/Headers.jsx'
import MentionTextarea from '../components/MentionTextarea.jsx'
import PlanTabs from '../components/PlanTabs.jsx'
import { PromptBox, GenerateButton, GenerateLabel } from '../components/GenPanel.jsx'
import RefsSection from '../components/RefsSection.jsx'
import useAttachments from '../lib/useAttachments.js'
import RefsAI from '../components/RefsAI.jsx'
import useRefsAI from '../lib/useRefsAI.js'
import { StyleChip } from '../components/StyleChip.jsx'
import { findStyle } from '@studio/catalog/styles'
import BrandToggle from '../components/BrandToggle.jsx'
import { features } from '../lib/features.js'
import ModelLogo from '../components/ModelLogo.jsx'
import Rail, { RailBalance } from '../components/cinema/Rail.jsx'
import RailDrawer from '../components/cinema/RailDrawer.jsx'
import { readRail, saveRail } from '../lib/railPrefs.js'
import ToolPanel from '../components/cinema/ToolPanel.jsx'
import Showcase from '../components/cinema/Showcase.jsx'
import { formatById } from '../lib/videoFormats.js'
import { PROJECT_HEADS } from '../lib/projectHeads.js'
import { TAB_LABEL, TOOLS, tabOf, toolById } from '../components/cinema/tools.js'
import ProjectPicker from '../components/cinema/ProjectPicker.jsx'
import { CreateLeft } from './video/CreateTab.jsx'
import AudioPanel from './audio/AudioPanel.jsx'
import ToolForm, { toolJobs } from '../components/cinema/ToolForm.jsx'
import GenjutsuForm from '../components/cinema/GenjutsuForm.jsx'
import AssetModal from '../components/cinema/AssetModal.jsx'
import PickMenu from '../components/cinema/PickMenu.jsx'
import ToolHead from '../components/cinema/ToolHead.jsx'
import ToolResult from '../components/cinema/ToolResult.jsx'
import PanelChoice from '../components/project/PanelChoice.jsx'
import { ToolIcon } from '../components/project/ProjectPanel.jsx'
import ProjectSkeleton from '../components/project/ProjectSkeleton.jsx'
import { Amount } from '../components/Cauri.jsx'
import { inProject, useProjects } from '../lib/projects.js'
import { askText, ctaLabel, screenBadge, screenFamily, screenItems, screenJobs } from '../lib/toolScreen.js'
import { RecipeForm, RunStrip } from '../components/cinema/Recipes.jsx'
import { useAssets } from '../lib/assets.jsx'
import { useBrand } from '../lib/brand.jsx'
import { useHandoff } from '../lib/handoff.jsx'
import { taskPlaceholder, videoAction } from '../lib/videoActions.js'
import { jetons, useJobs } from '../lib/jobs.jsx'
import { englishPairs, rememberEnglish } from '../lib/english.js'
import { ATTACH_PATTERN } from '../lib/mentions.js'
import { lostCitedText } from '../lib/attachments.js'
import { logoFor } from '../lib/modelLogos.js'
import { modelItem } from '../lib/modelItem.js'
import { promptLimit, templateReferences } from '../lib/promptLimit.js'
import { readPromptLink } from '../lib/promptLink.js'
import { useToast } from '../lib/toasts.jsx'
import useDocumentTitle from '../lib/useDocumentTitle.js'
import useGenSettings from '../lib/useGenSettings.js'
import useMedia from '../lib/useMedia.js'
import useMediaSecs from '../lib/useMediaSecs.js'
import { useAssetUrl } from '../components/AssetThumb.jsx'
import useTabKeys from '../lib/useTabKeys.js'
import { PHONE_MAX } from '../lib/accountMenu.js'
import { loadTemplates, useTemplates, withInputs } from '../lib/templates.js'
import { TOKEN_PATTERN, blockerText, generatedCost, missingInputs, sentInputs, todoText, tokenItems, tplInputs, tplParam, tplRatio } from '../lib/templateRun.js'
import TemplateInputs from '../components/cinema/TemplateInputs.jsx'
import { api, apiEnabled } from '../lib/api.js'
import useIsAdmin from '../lib/useIsAdmin.jsx'
import '../styles/shell.css'
import { track } from '../lib/posthog.js'
import '../styles/library.css'
import '../styles/cinema.css'
import '../styles/studio.css'
import '../styles/tool-screen.css'

// Le modèle audio vers vidéo se pilote par un fichier audio : il a sa place dans l'écran Vidéo, pas ici.
const VIDEO_LIST = VIDEO_MODELS.filter((m) => m.input !== 'audio')
const NO_ASSET = {}
const STYLES_VIEW = { tab: 'styles' } // la fenêtre des références ouverte sur ses styles (objet fixe : la fenêtre ne se réinitialise pas à chaque rendu)
const CINEMA = ['seedance-2-5', 'kling-4-5', 'kling-3-pro', 'h3-max', 'happy-wan'] // modèles pensés pour le récit : références, personnages, plans fidèles au texte (le premier est le modèle par défaut)
const rank = (id) => (CINEMA.includes(id) ? CINEMA.indexOf(id) : CINEMA.length)
const VIDEO_ITEMS = [...VIDEO_LIST]
  .sort((a, b) => rank(a.id) - rank(b.id))
  .map((m) => ({ ...modelItem(m, 'video'), group: CINEMA.includes(m.id) ? 'Modèles cinéma' : 'Autres modèles' }))
const IMAGE_ITEMS = IMAGE_MODELS.map((m) => modelItem(m, 'image'))
// Téléphone et tablette : les deux vues de l'écran (une seule à la fois), choisies sous la barre du projet.
const PHONE = `(max-width:${PHONE_MAX}px)`
// Formats de projet de l'onglet Vidéo, par identifiant d'entrée (PROJECTS de lib/cinemaTools.js) : chargés à l'ouverture seulement,
// le kit ne pèse rien tant qu'aucun projet n'est ouvert.
const PROJECT_VIEWS = {
  podcast: lazy(() => import('../components/project/PodcastProject.jsx')),
  drama: lazy(() => import('../components/project/DramaProject.jsx')),
  faceless: lazy(() => import('../components/project/FacelessProject.jsx')),
  conte: lazy(() => import('../components/project/ConteProject.jsx')),
  pub: lazy(() => import('../components/project/PubProject.jsx')),
}
const PVIEWS = [{ id: 'creer', label: 'Créer', pane: 'cx-outils' }, { id: 'creations', label: 'Créations', pane: 'main' }] // `pane` : le panneau montré
const COUNTS = [1, 2, 3, 4]

export default function Cinema() {
  useDocumentTitle('Studio cinéma')
  const toast = useToast()
  const { jobs, submit, balance, running, queued } = useJobs()
  const busy = running + queued // générations en file ou en cours
  const { assets, pool, adopt, addUpload, getFile, byJob } = useAssets()
  const { pending, take } = useHandoff()
  const { brand: kit, style } = useBrand()
  const area = useRef(null)
  // Onglet du panneau (image, video, recipe), outil ouvert (null : la liste des outils) et vue de la zone principale.
  const [tab, setTab] = useState('video')
  const [tool, setTool] = useState(null)
  const [view, setView] = useState('creations')
  // Barre latérale réduite ou agrandie : enregistré seulement quand la personne clique (sinon la largeur de la fenêtre décide).
  const [railCollapsed, setRailCollapsed] = useState(readRail)
  const toggleRail = () => setRailCollapsed((v) => { const next = !v; saveRail(next); return next })
  // Téléphone et tablette (colonne unique) : la barre latérale s'ouvre en volet (`menuOpen`), et l'écran montre soit le panneau
  // d'outils (« Créer »), soit la zone principale (« Créations »). Sur grand écran, les deux colonnes restent côte à côte.
  const phone = useMedia(PHONE)
  const onTabKeys = useTabKeys()
  const [menuOpen, setMenuOpen] = useState(false)
  const [pview, setPview] = useState('creer')
  useEffect(() => { if (!phone) setMenuOpen(false) }, [phone])
  const shown = useRef(pview)
  useEffect(() => { // chaque vue s'ouvre par son début
    if (shown.current === pview) return
    shown.current = pview
    if (!phone) return
    // Vue changée sans toucher à l'onglet (Générer, « Refaire », un modèle) : le bouton qui avait le focus vient de disparaître avec
    // son panneau. Le focus va à l'onglet de la vue montrée, qui l'annonce, plutôt que de se perdre en haut de la page.
    const at = document.activeElement
    if (!at || at === document.body || at.closest('#cx-outils, #main')?.id === PVIEWS.find((v) => v.id !== pview).pane) {
      (document.querySelector(`#${PVIEWS.find((v) => v.id === pview).pane} .ot-head h2`) ?? document.getElementById(`cx-pv-${pview}`))?.focus({ preventScroll: true })
    }
    window.scrollTo(0, 0)
  }, [pview]) // eslint-disable-line react-hooks/exhaustive-deps
  // Génération lancée : sur téléphone, on la suit dans Créations (sur grand écran, elle est déjà sous les yeux).
  // La vue change sous le doigt : le second appui d'un double appui sur Générer tomberait sur une carte de Créations (une vidéo à
  // refaire, par exemple). Un voile transparent l'absorbe pendant un instant.
  const [shield, setShield] = useState(false)
  const shieldT = useRef(null)
  useEffect(() => () => clearTimeout(shieldT.current), [])
  const launched = () => {
    setView('creations') // la zone principale montrait peut-être les modèles
    if (!phone) return
    setPview('creations')
    setShield(true)
    clearTimeout(shieldT.current)
    shieldT.current = setTimeout(() => setShield(false), 500)
  }
  // Format de projet ouvert : il remplace le panneau d'outils et la zone principale (voir cx-body plus bas).
  const ProjectView = tool && Object.hasOwn(PROJECT_VIEWS, tool) ? PROJECT_VIEWS[tool] : null
  // Fil d'Ariane du projet ouvert, après le projet de la barre du haut (« / Empires d’Afrique · Faceless ») : donné par sa vue
  // (`onCrumb`), gardé avec l'outil qui l'a donné pour ne pas montrer celui d'un autre projet. Sur téléphone, le nom seul
  // (« / Feu Ami », maquette SerieMobile), et rien tant que le projet n'a pas de nom.
  const [crumb, setCrumb] = useState({ tool: null, text: '', name: '' })
  const onCrumb = useCallback((text, name = '') => setCrumb({ tool, text, name }), [tool])
  const crumbText = ProjectView && crumb.tool === tool ? (phone ? crumb.name : crumb.text) : ''
  // Téléphone, projet à en-tête compact (formats racontés, NarratedPanel.jsx) : son retour, son icône et son titre montent sur la
  // ligne de « Créer / Créations » (`onHead`), qui reste visible dans les deux vues ; gardés avec l'outil qui les a donnés, comme le fil.
  const [phead, setPhead] = useState({ tool: null })
  const onHead = useCallback((h) => setPhead(h ? { tool, ...h } : { tool: null }), [tool])
  // Le projet arrive encore : son titre et son icône sont déjà connus (lib/projectHeads.js), la ligne ne change pas ensuite.
  const early = ProjectView ? PROJECT_HEADS[tool] : null
  const head = !phone || !ProjectView ? null : phead.tool === tool && phead.title ? phead : { title: early.panelTitle, icon: <ToolIcon icon={early.icon} />, onBack: () => backFromProject() }
  // Les modèles se montrent dans la zone principale : un projet ouvert la cache, il se ferme d'abord (volet « Modèles » sur téléphone).
  const showTemplates = () => { if (ProjectView) setTool(null); setView('templates'); setPview('creations') }
  // La barre latérale : « Modèles » ouvre l'onglet Modèles de la zone principale (on y choisit) ; les autres, leur onglet d'outils.
  const railTab = (t) => { if (t === 'recipe') return showTemplates(); openTab(t); setView('creations') }
  const railOn = view === 'templates' || tab === 'recipe' ? 'recipe' : tab
  const mode = tab === 'recipe' ? 'recipe' : tool === 'image' ? 'image' : 'video'
  const [itext, setItext] = useState('') // texte de l'image ; en vidéo, chaque plan porte le sien (s.plans)
  const [error, setError] = useState('')
  const [picking, setPicking] = useState(null) // 'recent' | 'styles' : la fenêtre des références est ouverte (sur cet onglet)
  const [styleId, setStyleId] = useState(null) // style choisi dans l'onglet Styles : l'API ajoute sa consigne au texte (voir packages/catalog/src/styles.js)
  const pickedLook = findStyle(styleId)

  // Vidéo : le panneau de réglages partagé avec l'écran Vidéo (durées, résolutions, formats, son selon le modèle)
  const [videoId, setVideoId] = useState(CINEMA[0])
  const [task, setTask] = useState('refs') // modèle à références : 'refs' (références), 'next' (prolonger la vidéo jointe), 'edit' (la modifier) ; choisi par le menu d'une vidéo (lib/videoActions.js), pas dans le formulaire
  const vmodel = findModel(VIDEO_LIST, videoId)
  const s = useGenSettings(vmodel)
  // Vidéos à refaire : un clic ouvre « Générer une vidéo » avec le modèle et les réglages de l'exemple. Ils sont appliqués une
  // fois le modèle en place (`tpl`), après que useGenSettings a ramené ses valeurs à celles du modèle (son effet passe avant).
  const { list: templates, loading: templatesLoading } = useTemplates(VIDEO_LIST)
  const [tpl, setTpl] = useState(null)
  // La vidéo à refaire ouverte (tant que « Générer une vidéo » l'est) et ses entrées (voir lib/templateRun.js) : `tin` les fichiers
  // remplis { [idx]: asset } ; les images `generated` se font en deux temps, comme chez Krea : Krea 3 les crée (consigne `tprompts`,
  // à partir de la photo de leur entrée `source` s'il y en a une), puis elles remplissent leur case. `tgens` : { [idx]: { jobId, key } }.
  const [startTpl, setStartTpl] = useState(null)
  const [genTpl, setGenTpl] = useState(null) // vidéo à refaire par Genjutsu (Remplacer un personnage, Remplacer un objet), tant que son outil est ouvert
  const [tin, setTin] = useState({})
  const [tprompts, setTprompts] = useState({})
  const [tgens, setTgens] = useState({})
  // Chaque ouverture (ou fermeture) d'une vidéo à refaire change `tplAct` : une image demandée pour une autre ne part pas, ni ne remplit
  // la case de celle-ci (la lecture de la photo peut finir après le changement).
  const tplAct = useRef(0)
  useEffect(() => { tplAct.current += 1 }, [startTpl])
  useEffect(() => {
    if (!tpl || vmodel.id !== tpl.modelId) return
    const { again: past, ...t } = tpl // `again` : une demande passée (« Ta demande »), avec les réglages choisis ce jour-là
    if (past) { s.restore(past); setStyleId(past.styleId) } else {
      s.replacePlans((vmodel.caps.multiShot ? t.plans : t.plans.slice(0, 1)).map((p) => ({ text: p.text, dur: p.dur })))
      if (t.resolution && s.resolutions?.includes(t.resolution)) s.setRes(t.resolution)
      if (t.ratio && s.ratios?.includes(t.ratio)) s.setRatio(t.ratio)
      if (vmodel.caps.audio !== 'always') s.setSound(t.sound)
    }
    tplAct.current += 1; setStartTpl(t); setTin({}); setTgens({})
    setTprompts(Object.fromEntries(tplInputs(tpl).filter((i) => i.mode === 'generated').map((i) => [i.idx, i.prompt ?? ''])))
    toast(`« ${tpl.name} » est prêt. ${todoText(tpl)}`)
    setTpl(null)
  }, [tpl, vmodel.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Demande passée à reprendre (« Ta demande ») : appliquée de la même façon, une fois son modèle en place.
  const [redraft, setRedraft] = useState(null)
  useEffect(() => {
    if (!redraft || vmodel.id !== redraft.modelId) return
    s.restore(redraft); setTask(redraft.task); setStyleId(redraft.styleId)
    clearAtt(); attach(redraft.assets)
    setRedraft(null)
  }, [redraft, vmodel.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Image
  const [imageId, setImageId] = useState(IMAGE_MODELS[0].id)
  const imodel = findModel(IMAGE_MODELS, imageId)
  const [iRatio, setIRatio] = useState('Auto')
  const [iRes, setIRes] = useState('2K')
  const [iCount, setICount] = useState(1)
  const iRes2 = imodel.caps.resolutions.includes(iRes) ? iRes : imodel.caps.resolutions.includes('2K') ? '2K' : imodel.caps.resolutions[0]
  const iRatio2 = imodel.caps.ratios.includes(iRatio) ? iRatio : imodel.caps.ratios[0] // Krea 3 n'a pas « Auto »
  const iN = Math.min(iCount, imodel.caps.maxImages)

  // Modèles : une photo et quelques mots donnent plusieurs plans ; chaque plan est une génération vidéo
  const [recipeId, setRecipeId] = useState(null)
  const [rtext, setRtext] = useState({})
  const [photos, setPhotos] = useState({}) // une photo par entrée du modèle : { photo } ou { model, garment }
  const [run, setRun] = useState(null) // { id, recipeId, shots } : le modèle en cours
  const [rerror, setRerror] = useState('')
  const recipe = mode === 'recipe'
  const examples = (id) => Object.fromEntries(recipeById(id).texts.map((t) => [t.key, t.example ?? '']))
  const pickRecipe = (id) => { setRecipeId(id); setRtext(examples(id)); setRerror('') }
  // « Avec cette vidéo » (menu d'une vidéo de Créations) : `sent` = { asset, action, file? } tant que l'outil ouvert par le menu l'est ;
  // `file` arrive une fois la vidéo (ou sa dernière image) lue. Tout changement d'outil l'oublie, et une lecture finie après ne fait rien.
  const [sent, setSent] = useState(null)
  const sentAct = useRef(0)
  const [fresh, setFresh] = useState(0) // compteur de « Nouvelle vidéo » : les formulaires des outils se vident quand il change
  const [again, setAgain] = useState(null) // demande d'un outil du catalogue à remettre dans son formulaire (« Ta demande », ToolForm.jsx)
  const [start, setStart] = useState(null) // image ou son à refaire (lib/imageModels.js, lib/audioModels.js) tant que l'outil qu'il a rempli est ouvert
  const [startRun, setStartRun] = useState(0) // un formulaire neuf à chaque modèle choisi
  const clearImage = () => { setItext(''); setStyleId(null); setIRatio('Auto'); setIRes('2K'); setICount(1) }
  // L'outil quitté : le texte d'un modèle, laissé tel quel, et son réglage ne restent pas dans le Générateur d'images ; celui de la personne, si.
  const dropStart = () => { if (start?.tool === 'image' && itext === start.text) { clearImage(); setImageId(IMAGE_MODELS[0].id) } setStart(null) }
  const dropSent = () => { sentAct.current += 1; setSent(null) }
  // Un outil s'ouvre dans son onglet ; un modèle (workflow) prépare aussi son formulaire.
  const openTool = (id) => {
    setError(''); dropSent(); dropStart(); setAgain(null)
    if (id !== 'video-refs') setStartTpl(null) // l'image de départ d'une vidéo à refaire ne vaut que pour elle
    setGenTpl(null) // une vidéo à refaire par Genjutsu ne vaut que tant que son outil est ouvert (recreate la remet)
    setPview('creer') // la liste des outils comme un formulaire sont dans le panneau
    if (!id) return setTool(null)
    const t = tabOf(id)
    setTab(t); setTool(id); setView('creations') // son résultat prend la place des modèles
    track('tool_opened', { tool: id, tab: t })
    if (t === 'recipe') pickRecipe(id)
  }
  // « Créer les références avec l’IA » : une vidéo à refaire ouverte change de session (ses images en cours n'y sont pas jointes).
  const [refsRun, setRefsRun] = useState(0)
  const lent = useRef(null) // qui a rempli le formulaire vidéo à la place de la personne : 'tpl' (une vidéo à refaire, texte compris), 'video' (le menu d'une vidéo, sans texte)
  const recreate = (t) => {
    setRefsRun((n) => n + 1)
    track('template_used', { template: t.id, genjutsu: Boolean(t.genjutsu), model: t.genjutsu?.tool ?? t.modelId ?? null })
    if (t.genjutsu) { openTool(t.genjutsu.tool); setGenTpl(t); setView('creations'); return } // la vidéo est la source : seulement des photos
    lent.current = 'tpl'
    openTool('video-refs'); setTask('refs'); clearAtt(); setStyleId(null); setVideoId(t.modelId); setTpl(t); setView('creations') // la vidéo à refaire a déjà son rendu
  }
  // Image ou son à refaire : son outil s'ouvre déjà rempli. Les modèles restent affichés à côté, celui-ci marqué « Modèle choisi ».
  const startModel = (m) => {
    track('template_used', { template: m.id, genjutsu: false, model: m.model ?? m.tool })
    openTool(m.tool)
    setStart(m); setStartRun((n) => n + 1)
    if (m.en) rememberEnglish(m.text, m.en)
    if (m.tool === 'image') { clearImage(); setItext(m.text); setImageId(m.model); setIRes(m.res); setIRatio(m.ratio) }
    else if (m.tool === 'editor') setAgain({ modelId: m.tool, inputs: { model: m.model, prompt: m.text, resolution: m.res, ratio: m.ratio }, inputFiles: {} })
    else if (m.values) setAgain({ modelId: m.tool, inputs: m.values, inputFiles: {} })
    setView('templates')
    toast(`« ${m.name} » est prêt. ${m.need ? `Ajoutez ${m.photos > 1 ? `vos ${m.need}` : m.need.replace(/^Votre/, 'votre').replace(/^Une/, 'une')}.` : 'Il n’y a plus qu’à générer.'}`)
  }
  // Lien direct `?tpl=<id>` (« Essayer sur mon compte » de l'administration) : la vidéo à refaire publiée, sinon, pour un compte
  // administrateur, le modèle non publié tel que Cinéma le recevrait (marqué `preview`). Le paramètre est retiré une fois appliqué.
  const [params, setParams] = useSearchParams()
  const linkId = tplParam(params.toString())
  const { ready: adminReady, admin } = useIsAdmin()
  const linked = useRef(null)
  useEffect(() => {
    if (!linkId || linked.current === linkId) return
    let alive = true
    let asking = false // aperçu demandé, réponse pas encore là : si le lien change, l'ancienne réponse est ignorée et le lien relu
    const usable = (t) => (t.genjutsu ? Boolean(findTool(t.genjutsu.tool)) : VIDEO_LIST.some((m) => m.id === t.modelId))
    const done = () => setParams((p) => { const n = new URLSearchParams(p); n.delete('tpl'); return n }, { replace: true })
    loadTemplates().then(async (all) => {
      if (!alive) return
      const found = all.find((t) => t.id === linkId && usable(t))
      if (found) { linked.current = linkId; recreate(found); return done() }
      if (!adminReady) return // on attend la réponse sur les droits avant de conclure
      linked.current = linkId
      if (!admin) { toast('Cette vidéo à refaire n’est pas disponible.'); return done() }
      asking = true
      let t = null
      try { t = withInputs({ ...(await api.adminPreviewTemplate(linkId)).template, preview: true }) } catch { /* dit plus bas */ }
      asking = false
      if (!alive) return // lien changé entre-temps : la réponse ne remplace pas la vidéo plus récente
      if (!t) toast('Impossible d’ouvrir l’aperçu de ce modèle.')
      else if (!usable(t)) toast('Le modèle de cette vidéo à refaire n’est plus au catalogue.')
      else recreate(t)
      done()
    })
    return () => { alive = false; if (asking && linked.current === linkId) linked.current = null }
  }, [linkId, adminReady, admin]) // eslint-disable-line react-hooks/exhaustive-deps
  // Idée tapée sur l'accueil (`?p=<texte>&m=image|video`, voir lib/promptLink.js) : l'outil du mode s'ouvre avec le texte (nettoyé et
  // borné), puis les paramètres sont retirés. Cinéma ne garde pas de brouillon d'une visite à l'autre : le champ est vide à l'arrivée ;
  // s'il ne l'était pas, l'idée de l'accueil le remplacerait quand même, c'est le dernier texte que la personne a tapé.
  const landingKey = params.has('p') || params.has('m') ? params.toString() : null
  useEffect(() => {
    if (!landingKey) return
    const got = readPromptLink(landingKey)
    const id = got?.mode === 'image' ? 'image' : 'video-refs'
    if (got && tabOf(id)) {
      openTool(id)
      if (got.mode === 'image') setItext(got.text)
      else s.patch(s.active, { text: got.text })
      setView('creations')
    }
    setParams((p) => { const n = new URLSearchParams(p); n.delete('p'); n.delete('m'); return n }, { replace: true })
  }, [landingKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // Changer d'onglet montre la liste de ses outils (les formats pour l'onglet Vidéo).
  const openTab = (t) => { setError(''); dropSent(); dropStart(); setTab(t); setTool(null); setStartTpl(null); setGenTpl(null); setPview('creer') }
  // « Vidéo » d'un projet : retour à la liste, le focus sur l'entrée du projet (le bouton cliqué a disparu avec le panneau du projet).
  const backFromProject = () => {
    const id = tool
    openTool(null)
    requestAnimationFrame(() => {
      document.querySelector(`#cx-outils [data-tool="${id}"]`)?.focus({ preventScroll: true })
    })
  }
  // Une entrée de la liste Vidéo, comme un outil des onglets Image et Audio : son panneau de projet, ou le générateur sans préréglage.
  // Le générateur s'y ouvre vide après une vidéo à refaire, après « Faire la suite » ou « Modifier la vidéo » (ce mode n'a plus de réglage à
  // l'écran), et après « Utiliser comme référence » si rien n'a été écrit. Ce que la personne a écrit pour une scène simple reste, avec ses fichiers.
  const pickFormat = (id) => {
    const f = formatById(id)
    const written = s.plans.some((p) => p.text.trim())
    if (f?.tool && (lent.current === 'tpl' || (lent.current && !written) || task !== 'refs')) emptyScene()
    if (f) openTool(f.project ?? f.tool)
  }
  const newCreation = () => { openTool(null); setView('creations') }
  useEffect(() => { // « Envoyer vers » un modèle : l'image arrive comme photo de départ, même si Cinéma est déjà ouvert
    if (pending?.target !== 'cinema.recipe') return
    const h = take('cinema.recipe')
    const a = h && pool.find((x) => x.id === h.assetId)
    if (!a) return
    openTool(h.recipeId); setPhotos({ [recipeById(h.recipeId).photos[0].key]: a })
  }, [pending]) // eslint-disable-line react-hooks/exhaustive-deps
  const runJobs = run ? jobs.filter((j) => j.spec?.recipe?.runId === run.id) : []
  const video = mode === 'video'
  const text = video ? s.current.text : itext
  const setText = (v) => (video ? s.patch(s.active, { text: v }) : setItext(v))
  const model = video ? vmodel : imodel
  const caps = vmodel.caps
  // Pièces jointes : [{ id, assetId, kind }], dans l'ordre d'ajout, partagées avec le Générateur de vidéos (voir lib/useAttachments.js).
  // Pas de plafond à l'ajout : les vidéos jointes servent à Suite et Modifier même avec Happy Wan, et l'excédent est « non utilisé ».
  const { att, attached, ref, limits, lost, lostCited, attach, detach, purge, replace, clear: clearAtt } = useAttachments({
    pool, adopt, caps, toast, modelName: vmodel.name,
    texts: video ? s.plans.map((p) => p.text) : [itext],
    onTexts: (fn) => (video ? s.plans.forEach((p, i) => s.patch(i, { text: fn(p.text) })) : setItext(fn)),
  })
  // Une vidéo de Créations, envoyée par son menu « Avec cette vidéo » (lib/videoActions.js) : l'outil s'ouvre avec elle, le texte vide et
  // prêt à écrire. Rien n'est dépensé avant Générer.
  const [cue, setCue] = useState(0)
  useEffect(() => { if (cue) area.current?.focus({ preventScroll: true }) }, [cue])
  useEffect(() => {
    if (pending?.target !== 'cinema.video') return
    const h = take('cinema.video')
    const asset = h && pool.find((x) => x.id === h.assetId)
    const action = h && videoAction(h.action)
    if (!asset || !action) { if (h) toast('Vidéo introuvable dans la bibliothèque.'); return }
    openTool(action.tool)
    const act = sentAct.current // une autre ouverture d'outil pendant la lecture : la vidéo n'y est pas jointe
    const refs = action.tool === 'video-refs'
    if (refs) {
      lent.current = 'video'
      setTpl(null); setStartTpl(null); setStyleId(null); clearAtt()
      setRefsRun((n) => n + 1) // les images « avec l'IA » encore en cours pour la scène d'avant ne viendront pas dans celle-ci
      setVideoId(CINEMA[0]); setTask(action.task); s.replacePlans([{ text: '', dur: 5 }])
      setCue((n) => n + 1)
    }
    setSent({ asset, action: action.id })
    if (refs && !action.frame) return void attach([asset])
    getFile(asset, { frame: action.frame }).then(async (f) => {
      // Même image envoyée deux fois : la date de la vidéo lui donne la même empreinte, la bibliothèque n'en garde qu'une.
      const image = action.frame && sentAct.current === act ? await addUpload(new File([f], f.name, { type: f.type, lastModified: asset.createdAt })) : null
      if (sentAct.current !== act) return
      if (image) attach([image])
      setSent({ asset, action: action.id, file: f })
    }).catch(() => {
      if (sentAct.current !== act) return
      setSent(null)
      toast('Vidéo illisible : réessayez, ou importez-la dans la bibliothèque.')
    })
  }, [pending]) // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = sent?.action === 'frame' && !sent.file // la dernière image arrive : Générer l'attend, sinon elle ne partirait pas
  // Vidéo à refaire avec des entrées : elles remplacent les pièces jointes libres (la numérotation doit suivre le texte du modèle).
  const tplIn = useMemo(() => tplInputs(startTpl), [startTpl])
  // Vidéo à refaire suivie : son modèle est verrouillé et aucun style (ni celui de la marque) ne s'ajoute, pour que le résultat ressemble à l'exemple.
  const tplOn = video && tool === 'video-refs' && Boolean(startTpl) && vmodel.id === startTpl.modelId
  const hasIn = tplOn && tplIn.length > 0
  const look = tplOn ? null : pickedLook
  // Sans l'écran Marque, personne ne peut régler (ni retirer) un style de marque ; une vidéo à refaire ne le prend pas non plus.
  const styled = !tplOn && features.brand && kit.apply && Boolean(style)
  const tplTokens = useMemo(() => tokenItems(tplIn), [tplIn])
  const missing = hasIn ? missingInputs(tplIn, tin, s.plans.map((p) => p.text)) : []
  const roles = hasIn ? {} : Object.fromEntries(ref.items.map((i) => [i.token, i.role]))
  const items = hasIn
    ? tplTokens.map((x) => ({ key: `tpl-${x.idx}`, token: x.token, label: x.token, sub: x.title, asset: tin[x.idx] }))
    : attached.map((x) => ({ key: x.id, token: x.token, label: x.token, sub: x.asset.name, asset: x.asset }))
  // Le modèle prolonge ou modifie lui-même une vidéo jointe (Seedance 2.5) ; des références seules (Cinema Studio 4.0) n'y suffisent pas.
  const native = Boolean(caps.references && caps.tasks?.some((t) => t !== 'reference'))
  const activeTask = native && !hasIn ? task : 'refs' // une vidéo à refaire part de ses entrées
  const clips = hasIn ? [] : ref.references.filter((r) => r.kind === 'video')
  const clipSecs = hasIn // durée des vidéos jointes (ou fournies pour le modèle) : facturée en entrée
    ? tplIn.filter((i) => i.slot === 'reference' && i.kind === 'video').reduce((n, i) => n + (tin[i.idx]?.secs || 0), 0)
    : clips.reduce((n, r) => n + (r.asset.secs || 0.1), 0) // durée pas encore lue : le tarif « vidéo en entrée » s'applique quand même
  // Modifier : la sortie dure autant que la vidéo, la première jointe. Le serveur la mesure et compte de même (createJob.js).
  // Lue dans le fichier : une vidéo générée ne garde que la durée demandée, le fichier peut être plus long.
  const editClip = activeTask === 'edit' ? clips[0]?.asset : null
  const editSecs = useMediaSecs(useAssetUrl(editClip ?? NO_ASSET), 'video') || editClip?.secs
  const secs = activeTask === 'edit' ? (clips.length ? editBilledSecs(caps.duration, editSecs) : caps.duration.min) : s.total
  const cost = video ? (native ? videoCost(vmodel, secs, s.res, { inputSecs: clipSecs, sound: s.sound }) : s.cost) : imageCost(imodel, iRes2, iN)

  // Ce qui manque pour lancer, dit en clair sous le texte.
  const needsStart = video && !hasIn && caps.startFrame === 'required' && !ref.slots.start // avec un modèle : ses entrées le disent
  const needsClip = video && !hasIn && native && activeTask !== 'refs' && !attached.some((x) => x.asset.kind === 'video')
  const clipLong = video && activeTask === 'edit' && editTooLong(caps.duration, editSecs)
  // Une pièce introuvable encore citée viserait une autre image : Générer attend qu'on la retire (« Retirer », dans Références).
  const stale = video && !hasIn ? lostCitedText(lostCited) : ''
  const needs = stale || (hasIn && missing.length ? blockerText(missing) : needsClip ? `Ajoute la vidéo à ${activeTask === 'next' ? 'prolonger' : 'modifier'}.` : clipLong ? `Pour être modifiée, la vidéo doit durer ${caps.duration.max} s au plus.` : needsStart && text.trim() ? 'Ce modèle part d’une image : ajoute-la à tes références.' : null) // l'image est réclamée une fois que l'on a commencé à écrire
  const idle = video && attached.length > 0 && ref.items.every((i) => i.role === 'unused') ? 'Ce modèle ne se sert pas de ces références.' : null
  const planHint = video && s.multi && s.plans.findIndex((p) => !p.text.trim()) >= 0 && s.current.text.trim() ? `Décris aussi le plan ${s.plans.findIndex((p) => !p.text.trim()) + 1}.` : null
  const emptyPlan = video ? s.plans.findIndex((p) => !p.text.trim()) : (itext.trim() ? -1 : 0) // premier plan sans texte
  // Information : la plupart des modèles coupent ou ignorent les prompts très longs (au-delà de 600 caractères, on affiche la longueur).
  // Un modèle qui annonce sa limite (`caps.promptMax`, Happy Wan : 25 000) accepte un script minuté : rien à dire avant cette limite,
  // comptée comme l'API sur le texte envoyé (plans, style, style de la marque, citations), pas sur le plan tapé.
  const fr = (n) => n.toLocaleString('fr-FR')
  const limit = video ? promptLimit(vmodel, {
    plans: s.plans.map((p, i) => ({ text: hasIn ? p.text : ref.texts[i] })), style: look?.id, brandStyle: styled ? style : undefined,
    references: hasIn ? templateReferences(tplIn, tin) : ref.references,
  }) : { max: null, over: false }
  const promptMax = limit.max
  const long = promptMax ? (limit.over ? `${fr(limit.length)} caractères envoyés : ce modèle en accepte ${fr(promptMax)} au plus.` : null)
    : text.length > 600 ? `${fr(text.length)} caractères` : null
  const tooLong = limit.over // l'API le refuserait : le bouton s'éteint
  // « Créer les références avec l’IA » (voir lib/useRefsAI.js) : propose les références du plan, crée leurs images et les joint. La
  // session change avec l'outil ouvert et chaque vidéo à refaire : une image demandée avant n'est pas jointe ensuite.
  const castLimit = (after) => {
    const l = promptLimit(vmodel, { plans: s.plans.map((p, i) => ({ text: ref.texts[i] ?? p.text })), style: look?.id, brandStyle: styled ? style : undefined, references: ref.references })
    return { max: l.max, over: l.max != null && l.length + after.length - s.current.text.length > l.max }
  }
  const ai = useRefsAI({
    text: s.current.text, setText: (t) => s.patch(s.active, { text: t }), model: vmodel, ratio: s.ratios ? s.ratio : undefined,
    attached, attach, detach, replace, limits, limit: castLimit, hasIn, session: `${tool}|${refsRun}`, toast,
  })
  const blocked = emptyPlan >= 0 || needsStart || needsClip || clipLong || missing.length > 0 || tooLong || Boolean(stale) || waiting

  const generate = async () => {
    setError('')
    if (!video) {
      const live = { kind: 'image', modelId: imodel.id, prompt: text.trim(), resolution: iRes2, ratio: iRatio2, count: iN, style: look?.id, brandStyle: styled ? style : undefined }
      const draft = { tool, text, modelId: imodel.id, res: iRes2, ratio: iRatio2, count: iN, styleId }
      const r = submit({ kind: 'image', title: imodel.name, prompt: text.trim(), count: iN, cost, live, draft, brandStyle: styled ? style : undefined, meta: `${iN} × ${iRes2}${iRatio2 === 'Auto' ? '' : ` · ${iRatio2}`}${look ? ` · ${look.label}` : ''}${styled ? ' · style de la marque' : ''}` })
      if (r.ok) launched()
      setError(r.ok ? '' : `Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
      return r.ok // « vrai » : la génération est partie, le bouton reste éteint un instant (voir GenerateButton)
    }
    if (hasIn) return generateTemplate()
    // Vidéo : les pièces jointes deviennent références (Seedance), image de départ, image de fin, audio ou éléments selon le modèle.
    let extra
    try {
      const get = (a) => (a ? getFile(a) : null)
      const [start, end, audio] = await Promise.all([get(ref.slots.start), get(ref.slots.end), get(ref.slots.audio)])
      const elements = await Promise.all(ref.elements.map(async (a) => ({ kind: a.kind, file: await getFile(a) })))
      const references = await Promise.all(ref.references.map(async (r) => ({ kind: r.kind, file: await getFile(r.asset) })))
      extra = { start, end, audio, elements, references }
    } catch {
      return setError('Une référence est introuvable : réimportez-la ou retirez-la.')
    }
    const total = Math.round(secs * 10) / 10
    const live = {
      kind: 'video', modelId: vmodel.id, plans: s.plans.map((p, i) => ({ text: ref.texts[i], dur: p.dur })), secs: total,
      english: englishPairs(s.plans.map((p) => p.text), { sent: ref.texts, rewrite: ref.send }),
      resolution: s.resolutions ? s.res : undefined, ratio: s.ratios ? s.ratio : undefined, fps: caps.fps ? s.fps : undefined, sound: s.sound, camera: 'none',
      style: look?.id,
      brandStyle: styled ? style : undefined,
      files: { start: caps.startFrame !== 'none' ? extra.start : null, end: caps.endFrame ? extra.end : null, audio: caps.audioRef ? extra.audio : null },
      elements: extra.elements.length ? extra.elements : undefined,
      references: extra.references.length ? extra.references : undefined,
      task: native ? { refs: 'reference', next: 'extension', edit: 'editing' }[activeTask] : undefined,
      inputSecs: clipSecs || undefined,
    }
    const base = `${vmodel.name}${activeTask === 'next' ? ' · suite' : activeTask === 'edit' ? ' · modification' : ''} · ${String(total).replace('.', ',')} s${s.resolutions ? ` · ${s.res}` : ''}${look ? ` · ${look.label}` : ''}`
    const draft = { tool: 'video-refs', modelId: vmodel.id, ...s.settings, task, styleId, assets: attached.map((x) => x.asset) }
    const r = submit({ kind: 'video', title: vmodel.name, prompt: s.plans.map((p) => p.text.trim()).join(' / '), cost, secs: total, live, draft, brandStyle: styled ? style : undefined, meta: styled ? `${base} · style de la marque` : base })
    if (r.ok) launched()
    setError(r.ok ? '' : `Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
    return r.ok
  }

  // Vidéo à refaire avec des entrées : le serveur place les fichiers selon le modèle (et ajoute ceux fournis par Qreativ) ; on n'envoie
  // que ceux de l'utilisateur et les images créées, avec leur numéro. Plans, résolution, format, son et style restent ceux du panneau.
  const generateTemplate = async () => {
    let templateInputs
    try {
      templateInputs = await Promise.all(sentInputs(tplIn, tin).map(async ({ idx, value }) => ({ idx, file: await getFile(value) })))
    } catch {
      return setError('Un fichier de la vidéo à refaire est introuvable : choisissez-le de nouveau.')
    }
    const total = Math.round(secs * 10) / 10
    const live = {
      kind: 'video', modelId: vmodel.id, template: startTpl.id, templateInputs,
      plans: s.plans.map((p) => ({ text: p.text, dur: p.dur })), secs: total,
      resolution: s.resolutions ? s.res : undefined, ratio: s.ratios ? s.ratio : undefined, fps: caps.fps ? s.fps : undefined, sound: s.sound, camera: 'none',
      style: look?.id,
      brandStyle: styled ? style : undefined,
      inputSecs: clipSecs || undefined,
    }
    const base = `${startTpl.name} · ${vmodel.name} · ${String(total).replace('.', ',')} s${s.resolutions ? ` · ${s.res}` : ''}${look ? ` · ${look.label}` : ''}`
    const r = submit({ kind: 'video', title: startTpl.name, prompt: s.plans.map((p) => p.text.trim()).join(' / '), cost, secs: total, live, draft: { tool: 'video-refs', modelId: vmodel.id, tpl: startTpl, ...s.settings, styleId }, brandStyle: styled ? style : undefined, meta: styled ? `${base} · style de la marque` : base })
    if (r.ok) launched()
    setError(r.ok ? '' : `Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
    return r.ok
  }

  // Images créées d'abord (entrées `generated`) : Krea 3 retouche la photo de leur entrée `source` au format de la vidéo, ou crée
  // l'image du texte seul. Prête, l'image remplit sa case.
  const kRatio = tplRatio(startTpl)
  const tcosts = Object.fromEntries(tplIn.filter((i) => i.mode === 'generated').map((i) => [i.idx, generatedCost(i, kRatio)]))
  const tbusy = Object.fromEntries(Object.keys(tgens).map((k) => [k, true]))
  const sending = useRef(new Set()) // envois en cours (lecture de la photo comprise) : un second clic ne lance pas une seconde image payante
  const makeImage = async (idx) => {
    if (sending.current.has(idx) || tgens[idx]) return
    sending.current.add(idx)
    try { return await sendImage(idx) } finally { sending.current.delete(idx) } // rend le lancement : le bouton reste occupé pendant l'envoi
  }
  const sendImage = async (idx) => {
    setError('')
    const i = tplIn.find((x) => x.idx === idx)
    const what = i.slot === 'end' ? 'l’image de fin' : 'l’image de début'
    const prompt = (tprompts[idx] ?? '').trim()
    if (!prompt) return setError(`Décrivez ${what}.`)
    const title = `${startTpl.name} · ${i.slot === 'end' ? 'image de fin' : 'image de début'}`
    const act = tplAct.current
    let r
    if (i.from != null) {
      const photo = tin[i.from]
      if (!photo) return setError('Ajoutez d’abord la photo demandée dans Références.')
      let file
      try { file = await getFile(photo) } catch { return tplAct.current === act && setError('La photo est introuvable : choisissez-la de nouveau.') }
      if (tplAct.current !== act) return // autre vidéo à refaire entre-temps : rien n'est lancé (ni payé)
      r = submit({ kind: 'image', title, prompt, cost: tcosts[idx], meta: `Krea 3 · ${kRatio}`,
        live: { kind: 'tool', modelId: 'template-image', inputs: { model: 'krea-3', prompt, ratio: kRatio }, inputFiles: { images: [file] } } })
    } else {
      r = submit({ kind: 'image', title, prompt, cost: tcosts[idx], count: 1, meta: `Krea 3 · ${kRatio}`,
        live: { kind: 'image', modelId: 'krea-3', prompt, resolution: '2K', ratio: kRatio, count: 1 } })
    }
    if (!r.ok) return setError(`Solde insuffisant : il manque ${jetons(r.missing)} cauris.`)
    setTgens((g) => ({ ...g, [idx]: { jobId: r.job.id, key: r.job.key, act } }))
    return r
  }
  // Image prête : elle remplit sa case. Vidéo à refaire quittée (ou changée) entre-temps : l'image reste dans Créations seulement.
  const tready = Object.entries(tgens).map(([idx, g]) => [Number(idx), pool.find((a) => a.id === `${g.key}-0`), g.act]).filter(([, a]) => a)
  const treadyKey = tready.map(([idx, a]) => `${idx}:${a.id}`).join(',')
  useEffect(() => {
    if (!tready.length) return
    setTgens((g) => Object.fromEntries(Object.entries(g).filter(([k]) => !tready.some(([idx]) => idx === Number(k)))))
    const fill = tready.filter(([, , act]) => act === tplAct.current) // demandée pour cette ouverture-ci de la vidéo à refaire
    if (!startTpl || !fill.length) return
    setTin((x) => ({ ...x, ...Object.fromEntries(fill.map(([idx, a]) => [idx, a])) }))
    toast(fill.some(([idx]) => tplIn.find((i) => i.idx === idx)?.slot === 'end') ? 'Image de fin prête : elle est dans Références.' : 'Image de début prête : elle est dans Références.')
  }, [treadyKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const tfailed = Object.entries(tgens).map(([idx, g]) => [Number(idx), jobs.find((j) => j.id === g.jobId)]).filter(([, j]) => j && (j.status === 'FAILED' || j.status === 'CANCELED'))
  const tfailedKey = tfailed.map(([idx, j]) => `${idx}:${j.id}`).join(',')
  useEffect(() => { // échec (remboursé par le serveur) ou annulation : on peut relancer
    if (!tfailed.length) return
    setTgens((g) => Object.fromEntries(Object.entries(g).filter(([k]) => !tfailed.some(([idx]) => idx === Number(k)))))
    setError(tfailed.some(([, j]) => j.status === 'FAILED')
      ? 'L’image n’a pas pu être créée (vous avez été remboursé) : réessayez ou changez la consigne.'
      : 'La création de l’image a été annulée : relancez-la quand vous voulez.')
  }, [tfailedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lance le workflow : un seul envoi ; les photos sont déposées chez le fournisseur par le moteur de générations.
  const runRecipe = async () => {
    setRerror('')
    const r = recipeById(recipeId)
    const cost = recipeCost(recipeId)
    if (balance != null && cost > balance) return setRerror(`Solde insuffisant : il manque ${jetons(Math.ceil((cost - balance) * 10) / 10)} cauris.`)
    let inputFiles
    try {
      inputFiles = Object.fromEntries(await Promise.all(r.photos.map(async (p) => [p.key, p.list ? [await getFile(photos[p.key])] : await getFile(photos[p.key])])))
    } catch { return setRerror('Une photo est introuvable : choisissez-la de nouveau.') }
    const inputs = Object.fromEntries(r.texts.map((t) => [t.key, (rtext[t.key] ?? '').trim()]))
    const id = crypto.randomUUID()
    const live = { kind: 'workflow', modelId: r.workflow.id, inputs, inputFiles }
    const res = submit({ kind: 'video', title: r.name, prompt: Object.values(inputs).filter(Boolean).join(' → ') || r.blurb, cost, live, recipe: { runId: id, step: 0, label: r.name }, meta: r.name })
    if (!res.ok) return setRerror(`Solde insuffisant : il manque ${jetons(res.missing)} cauris.`)
    setRun({ id: res.job.spec.recipe.runId, recipeId }) // l'identifiant de la génération réellement lancée (une demande répétée rend la première)
    launched()
    return true
  }

  const modelItems = video ? VIDEO_ITEMS : IMAGE_ITEMS
  const modelValue = video ? videoId : imageId
  // Le menu est verrouillé tant qu'une vidéo à refaire est suivie ; par sécurité, un autre modèle la laisse de côté, comme son ×.
  const onModel = video ? (id) => { if (startTpl && id !== startTpl.modelId) setStartTpl(null); setVideoId(id) } : setImageId
  const logo = logoFor(model.id)
  const durations = s.picks.map((d) => ({ id: d, title: `${String(d).replace('.', ',')} s` }))

  // Le formulaire des outils « Générateur d'images » et « Générer une vidéo » : le modèle et ses réglages dans une carte, puis le
  // texte, puis ce qui est facultatif (style, références) ; le bouton dit ce qu'il fait et son prix.
  const ask = askText(tool, activeTask)
  const pickItems = video
    ? modelItems.map((it) => ({ ...it, specs: undefined, desc: findModel(VIDEO_LIST, it.id).tagline }))
    : modelItems.map((it) => { // le prix de chaque modèle pour la demande en cours
      const m = findModel(IMAGE_MODELS, it.id)
      const res = m.caps.resolutions.includes(iRes) ? iRes : m.caps.resolutions.includes('2K') ? '2K' : m.caps.resolutions[0]
      return { ...it, specs: undefined, price: undefined, desc: m.tagline, cauris: imageCost(m, res, Math.min(iCount, m.caps.maxImages)) }
    })
  const face = <>{logo ? <ModelLogo logo={logo} size={20} /> : <Icon name="sparkle" size={20} />}<span className="ep-ell">{model.name}</span><span className="ot-price"><Amount n={cost} size={16} /></span></>
  const hasClip = attached.some((x) => x.asset.kind === 'video')
  const refsNote = activeTask === 'refs' ? 'Facultatif : photos, vidéos, sons' : hasClip ? 'Facultatif' : 'Il faut au moins une vidéo'
  const caution = needs ?? idle // ce qui manque, ou ce qui ne servira pas, sous les références
  const ratioWord = (r) => (r.toLowerCase() === 'auto' ? 'Auto' : r)
  const composer = (
    <div className="ep ot-compose">
      <div className="ot-card">
        {tplOn ? (
          <div className="mn-btn ep-msel ep-locked" title={`Fixé par « ${startTpl.name} » : retire la vidéo pour changer de modèle`}>{face}<Icon name="lock" size={16} /></div>
        ) : (
          <PickMenu items={pickItems} value={modelValue} onChange={onModel} label={`Modèle : ${model.name}`} title="Modèle" menuWidth={400} search="Rechercher un modèle…" className="ep-msel">{face}</PickMenu>
        )}
        <div className="ot-sets">
          {video
            ? s.resolutions?.length > 0 && <PanelChoice label="Qualité" items={s.resolutions.map((r) => ({ id: r, label: r }))} value={s.res} onChange={s.setRes} />
            : <PanelChoice label="Qualité" items={imodel.caps.resolutions.map((r) => ({ id: r, label: r }))} value={iRes2} onChange={setIRes} />}
          {!video && <PanelChoice label="Nombre" items={COUNTS.map((n) => ({ id: n, label: n, off: n > imodel.caps.maxImages, aria: `${n} image${n > 1 ? 's' : ''}` }))} value={iN} onChange={setICount} />}
          <div className="ot-chips">
            {!video && (
              <PickMenu items={imodel.caps.ratios.map((r) => ({ id: r, title: ratioWord(r) }))} value={iRatio2} onChange={setIRatio} label={`Format : ${ratioWord(iRatio2)}`} title="Format" menuWidth={180} className="ot-chip">
                <span>{iRatio2 === 'Auto' ? 'Format auto' : `Format ${iRatio2}`}</span>
              </PickMenu>
            )}
            {video && (s.ratios ? (
              <PickMenu items={s.ratios.map((r) => ({ id: r, title: ratioWord(r) }))} value={s.ratio} onChange={s.setRatio} label={`Format : ${ratioWord(s.ratio)}`} title="Format" menuWidth={160} className="ot-chip"><span>{ratioWord(s.ratio)}</span></PickMenu>
            ) : (
              <button type="button" className="mn-btn ot-chip" disabled title="Le format suit l’image de départ"><span>Auto</span></button>
            ))}
            {video && durations.length > 0 && activeTask !== 'edit' && (
              <PickMenu items={durations} value={s.current.dur} onChange={(d) => s.patch(s.active, { dur: d })} label={`${s.multi ? `Durée du plan ${s.active + 1}` : 'Durée'} : ${s.current.dur} s`} title={s.multi ? `Durée du plan ${s.active + 1}` : 'Durée'} menuWidth={160} className="ot-chip">
                <span>{String(s.current.dur).replace('.', ',')} s</span>
              </PickMenu>
            )}
            {video && s.soundMode !== 'provided' && (
              <button type="button" className="mn-btn ot-chip" aria-pressed={s.sound} aria-label="Son" disabled={s.soundMode === 'always'} onClick={() => s.setSound((v) => !v)} title={s.soundMode === 'always' ? 'Ce modèle génère toujours le son' : undefined}>
                <span>{s.sound || s.soundMode === 'always' ? 'Son' : 'Sans son'}</span>
              </button>
            )}
            {features.brand && !tplOn && <BrandToggle className="mn-btn ot-chip ot-chip-ic" iconOnly />}
          </div>
        </div>
      </div>

      <section className="ep-sec ot-ask" aria-labelledby="cn-plan-h">
        {video && caps.multiShot
          ? <div className="ep-row"><PlanTabs s={s} controls="cn-plan" headingId="cn-plan-h" title={ask.title} /></div>
          : <h2 id="cn-plan-h">{ask.title}</h2>}
        <PromptBox
          id="cn-plan" role={video && s.multi ? 'tabpanel' : undefined} aria-labelledby={video && s.multi ? `plan-tab-${s.active}` : undefined}
          enhance={{ value: text, onChange: (t) => { setText(t); setError('') }, kind: video ? 'video' : 'image', modelId: model.id, text: 'Améliorer', tu: true }}
          note={(planHint ?? long) && <p className="ep-refnote" role="status">{planHint ?? long}</p>}
          foot={video && items.length > 0 && <button type="button" className="ep-at" aria-label="Citer une référence" onClick={() => area.current?.insertAt()}><Icon name="at" size={18} /></button>}
        >
          <MentionTextarea
            ref={area}
            mentions={Boolean(video)}
            value={text}
            onChange={(t) => { setText(t); setError('') }}
            items={video ? items : []}
            pattern={hasIn ? TOKEN_PATTERN : ATTACH_PATTERN}
            isRef={(t) => (hasIn ? tplTokens.some((x) => x.token === t) : attached.some((x) => x.token === t))}
            roles={roles}
            emptyHint={hasIn ? 'Cette vidéo à refaire n’a pas de fichier à citer.' : 'Ajoute des références : tu pourras les citer ici.'}
            placeholder={(video && !s.multi && !hasIn && taskPlaceholder(activeTask, sent && attached[0]?.token)) || (video && s.multi ? `Décris le plan ${s.active + 1}.` : ask.placeholder)}
            aria-label={video && s.multi ? `Plan ${s.active + 1}` : ask.title}
            rows={4}
            data-prompt
          />
        </PromptBox>
        {video && s.multi && <p className="tf-hint">{String(Math.round(s.total * 10) / 10).replace('.', ',')} s au total</p>}
      </section>

      {!video && (look
        ? <StyleChip style={look} onOpen={() => setPicking('styles')} onClear={() => setStyleId(null)} />
        : <button type="button" className="ot-drop" aria-haspopup="dialog" onClick={() => setPicking('styles')}><Icon name="palette" size={20} /><span><b>Choisir un style</b><small>Facultatif</small></span></button>)}

      {video && (
        <section className="ep-sec ot-refs" aria-label="Références">
          {(attached.length > 0 || waiting || hasIn) && <h2>Tes références</h2>}
          <RefsSection
            attached={hasIn ? [] : attached} roles={roles} caps={caps} modelName={vmodel.name} lost={hasIn ? [] : lost} onPurge={purge}
            addTile loading={waiting ? 'Dernière image' : null}
            addLabel={<><b>Ajouter tes références</b><small>{refsNote}</small></>}
            onAdd={hasIn ? null : attach} taken={att.map((x) => x.assetId)} style={tplOn ? undefined : styleId} onStyle={tplOn ? undefined : setStyleId}
            onCite={(token) => area.current?.insertAt(token)} onRemove={detach}
            extra={<>
              {startTpl && (
                <div className="ep-from">
                  <video src={`${startTpl.video}#t=0.1`} muted loop playsInline preload="metadata" aria-hidden="true" onMouseEnter={(e) => e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />
                  <span><small>{startTpl.preview ? 'Aperçu : modèle non publié' : 'D’après la vidéo'}</small><b>{startTpl.name}</b></span>
                  <button type="button" className="ep-x" aria-label={`Ne plus suivre « ${startTpl.name} »`} title="Continuer sans cette vidéo" onClick={() => setStartTpl(null)}><Icon name="close" size={12} /></button>
                </div>
              )}
              {hasIn && (
                <TemplateInputs inputs={tplIn} given={tin} onGiven={(idx, a) => { setTin((x) => ({ ...x, [idx]: a ?? undefined })); setError('') }}
                  prompts={tprompts} onPrompt={(idx, v) => { setTprompts((x) => ({ ...x, [idx]: v })); setError('') }}
                  busy={tbusy} costs={tcosts} onMake={makeImage} onCite={(tok) => area.current?.insertAt(tok)} />
              )}
              {look && <StyleChip style={look} onOpen={() => setPicking('styles')} onClear={() => setStyleId(null)} />}
              {caution && <p className="ot-warn" role="status"><Icon name="alert" size={18} /><span>{caution}</span></p>}
            </>}
          >
            {features.refsai && apiEnabled && caps.references && <RefsAI ai={ai} />}
          </RefsSection>
        </section>
      )}

      <GenerateButton price={cost} disabled={blocked} error={error} onClick={generate}
        title={needs ?? (tooLong ? `Raccourcis le texte : ${fr(promptMax)} caractères au plus` : emptyPlan >= 0 ? (s.multi ? `Décris le plan ${emptyPlan + 1}` : ask.title) : needsStart ? 'Ajoute une image dans tes références' : undefined)} />
    </div>
  )

  // Écran d'un outil image ou vidéo : la demande à gauche, le résultat à droite ; sur téléphone, une vue à la fois sous le même en-tête, le
  // résultat à la place de la demande. L'onglet « Modèles » garde l'écran d'avant, comme les outils audio et les modèles.
  const ids = tool && !ProjectView && !recipe ? toolJobs(tool)?.map((v) => v.id) ?? null : null
  const family = tool && !ProjectView && !recipe ? screenFamily(tool, ids ? findTool(ids[0])?.output : undefined) : null
  const { current: project } = useProjects()
  const screenList = family ? screenItems(screenJobs(jobs.filter((j) => inProject(j, project)), family, ids), byJob) : []
  const inResult = phone && pview === 'creations'
  const screen = Boolean(family) && !(inResult && view === 'templates')
  const cta = screen ? ctaLabel(tool, { count: iN, task: activeTask }) : 'Générer'
  // « Ta demande » d'une génération (`job`) : le formulaire la reprend s'il est vide (outil quitté puis rouvert), sans jamais effacer ce
  // qui y est écrit. Elle s'ouvre dans l'outil qui l'a faite ; `stay` (dernier résultat supprimé) : seulement si c'est l'outil ouvert.
  const refill = (job, stay) => {
    const { live, draft: d } = job.spec ?? {}
    if (live?.kind === 'tool') return genTpl && live.template !== genTpl.id ? undefined : setAgain({ ...live, tpl: d?.tpl }) // une autre vidéo à refaire est ouverte : elle garde son formulaire
    if (!d) return
    if (d.tool !== tool) {
      if (stay) return
      openTool(d.tool)
    }
    if (d.tool === 'image') {
      if (itext.trim()) return
      setItext(d.text); setImageId(d.modelId); setIRes(d.res); setIRatio(d.ratio); setICount(d.count); setStyleId(d.styleId)
    } else if (d.tool === 'video-refs') {
      // Vidéo à refaire ouverte et intacte (après « Nouvelle vidéo ») : la demande de la même vidéo revient, avec son texte et ses réglages.
      const same = tplOn && (d.tpl ? d.tpl.id === startTpl.id : !tplIn.length && d.modelId === startTpl.modelId) // sans fichier à fournir, sa demande part comme une demande simple
      const intact = same && !attached.length && !Object.values(tin).some(Boolean) && !Object.keys(tgens).length && s.plans.every((p, i) => p.text === startTpl.plans[i]?.text)
      if (!intact && (startTpl || attached.length || s.plans.some((p) => p.text.trim()))) return
      lent.current = d.tpl ? 'tpl' : null
      setVideoId(d.modelId)
      if (d.tpl) setTpl({ ...d.tpl, again: d })
      else setRedraft(d)
    } else setAgain({ ...d })
  }
  const focusDemand = () => document.querySelector('#cx-outils [data-prompt], #cx-outils .ep-pick, #cx-outils .ep-add')?.focus()
  const toDemand = (job, { stay = false } = {}) => {
    if (job?.spec) refill(job, stay)
    if (phone) return setPview('creer')
    focusDemand()
  }
  // Le formulaire vidéo repart de zéro (texte, fichiers, style, mode, réglages), avec le même modèle.
  const emptyScene = () => {
    lent.current = null
    setRefsRun((n) => n + 1) // les images « avec l'IA » encore en cours ne viendront pas dans la nouvelle demande
    clearAtt(); ai.close(); setStyleId(null); setTask('refs'); setTpl(null); setRedraft(null); s.reset()
  }
  // « Nouvelle vidéo », « Nouvelle image » : la demande repart de zéro (texte, fichiers, style, réglages), avec le même modèle. Une vidéo à
  // refaire suivie reste ouverte, comme au premier clic. « Ta demande » d'une génération remet la sienne, le formulaire étant vide.
  const startFresh = () => {
    setError(''); dropSent(); setAgain(null)
    setFresh((n) => n + 1)
    setStart(null)
    if (tool === 'image') clearImage()
    if (tool === 'video-refs') {
      emptyScene()
      if (tplOn) { lent.current = 'tpl'; setTpl(startTpl) }
      else setStartTpl(null)
    }
    if (genTpl) setGenTpl({ ...genTpl, again: undefined })
    if (phone) setPview('creer')
  }
  useEffect(() => { if (fresh && !phone) focusDemand() }, [fresh]) // eslint-disable-line react-hooks/exhaustive-deps -- une fois le formulaire vidé (une vidéo à refaire remonte le sien)
  const toolHead = screen && (
    <ToolHead title={toolById(tool)?.title} backLabel={inResult ? 'Retour à ta demande' : `Retour : ${TAB_LABEL[tab]}`} onBack={inResult ? () => toDemand() : () => openTool(null)}
      badge={phone && !inResult ? screenBadge(screenList) : ''} badgeLabel={screenList.some((x) => x.state === 'run') ? `En création, ${screenBadge(screenList)}. Voir` : undefined} onBadge={() => { setView('creations'); setPview('creations') }} />
  )

  const runBusy = recipe && Boolean(run)
  // « Créer / Créations » (téléphone et tablette) : seul sous la barre du projet, ou à droite du titre d'un projet à en-tête compact.
  const seg = (
    <div className="cx-seg" role="tablist" aria-label="Vue" onKeyDown={onTabKeys}>
      {PVIEWS.map((v) => (
        <button key={v.id} type="button" role="tab" id={`cx-pv-${v.id}`} aria-selected={pview === v.id} aria-controls="cx-vue" tabIndex={pview === v.id ? 0 : -1}
          aria-label={v.id === 'creations' && busy > 0 ? `Créations, ${busy} génération${busy > 1 ? 's' : ''} en cours` : undefined} onClick={() => setPview(v.id)}>
          {v.label}{v.id === 'creations' && busy > 0 && <i className="cx-seg-n" aria-hidden="true">{busy}</i>}
        </button>
      ))}
    </div>
  )
  return (
    <div className="cx-page">
      {shield && <div className="cx-shield" aria-hidden="true" />}
      <SkipLink to={phone ? PVIEWS.find((v) => v.id === pview).pane : undefined} />
      {/* Titre de la page pour les lecteurs d'écran (le même que l'onglet) : les sections de l'écran commencent au niveau 2. */}
      <h1 className="sr-only">Studio cinéma</h1>
      {/* Pas de barre Plum ici : la barre latérale (Rail) porte le logo, le solde, le thème et le compte. */}
    <div className="cx cn">
      {phone
        ? <RailDrawer open={menuOpen} onClose={() => setMenuOpen(false)} tab={railOn} onTab={railTab} onNew={newCreation} />
        : <Rail tab={tab} onTab={openTab} onNew={newCreation} collapsed={railCollapsed} />}

      <div className="cx-shell">
      <header className="cx-top">
        <div className="cx-top-l">
          {/* À gauche du projet : sur grand écran, le bouton réduit ou agrandit la barre latérale ; sur téléphone, il l'ouvre en volet. */}
          {phone ? (
            <button type="button" className="cx-fold" aria-haspopup="dialog" aria-expanded={menuOpen} aria-label="Ouvrir le menu" onClick={() => setMenuOpen(true)}>
              <Icon name="sidebar" size={18} />
            </button>
          ) : (
            <button type="button" className="cx-fold" aria-expanded={!railCollapsed} aria-label={railCollapsed ? 'Agrandir le menu' : 'Réduire le menu'} title={railCollapsed ? 'Agrandir le menu' : 'Réduire le menu'} onClick={toggleRail}>
              <Icon name="sidebar" size={18} />
            </button>
          )}
          <ProjectPicker />
          {crumbText && <span className="cx-crumb" title={crumbText}>/ {crumbText}</span>}
        </div>
        {phone && <RailBalance />}
      </header>

      {/* Projet à en-tête compact : une seule ligne, le retour rond, l'icône et le titre du projet, puis « Créer / Créations » à droite.
          La même enveloppe porte « Créer / Créations » seul (`cx-pseg`, sans boîte) : ses onglets restent montés, et gardent le focus,
          quand l'en-tête arrive ou repart. Le retour montre d'abord le panneau : le projet peut refuser de quitter (script pas
          encore enregistré) et le dit dans son panneau, caché dans la vue « Créations ». Sous 375 px, où le fil d'Ariane s'efface,
          le nom du projet passe sous le titre. */}
      {phone && !screen && (
        <div className={head ? 'cx-phead' : 'cx-pseg'}>
          {head && <button type="button" className="cx-pback" aria-label="Retour aux projets vidéo" onClick={() => { setPview('creer'); head.onBack() }}><Icon name="chevL" size={18} /></button>}
          {head && (
            <div className="cx-phead-tt">
              <h2 className="cx-phead-t">{head.icon}<span>{head.title}</span></h2>
              {crumb.tool === tool && crumb.name && <p className="cx-phead-n" title={crumb.name}>{crumb.name}</p>}
            </div>
          )}
          {seg}
        </div>
      )}

      <div className={`cx-body${phone ? ` is-${pview}` : ''}${ProjectView ? ' is-project' : ''}`} {...(phone && !screen ? { id: 'cx-vue', role: 'tabpanel', 'aria-labelledby': `cx-pv-${pview}` } : {})}>
      {/* Un format de projet remplace le panneau d'outils et la zone principale : panneau à étapes à gauche, scène à droite (sur
          téléphone, « Créer » et « Créations »), mêmes identifiants pour le lien d'évitement et le focus des vues.
          Son état (étape, épisode…) vit tant qu'il est ouvert ; « Vidéo » ramène à la liste des formats. */}
      {ProjectView ? (
        <Suspense fallback={<ProjectSkeleton kind={tool} compact={phone} onBack={backFromProject} />}>
          <ProjectView key={tool} onBack={backFromProject} onCrumb={onCrumb} onHead={onHead} onPanel={() => setPview('creer')}
            panel={{ id: 'cx-outils', tabIndex: -1, className: 'cx-project', backName: 'Retour aux projets vidéo' }}
            stage={{ as: 'main', id: 'main', tabIndex: -1, className: 'cx-main' }} />
        </Suspense>
      ) : (<>
      <ToolPanel tab={tab} onTab={openTab} tool={tool} onTool={openTool} onTemplates={showTemplates} onFormat={pickFormat} head={screen ? toolHead : undefined}>
      <GenerateLabel.Provider value={cta}>
      {tool === 'video-gen'   && <CreateLeft key="generate" mode="generate" banner={false} addLabel="Ajouter un média" again={again} fresh={fresh} onDone={launched} />}
      {tool === 'modify-video' && <CreateLeft key="edit"    mode="edit"     banner={false} again={again} fresh={fresh} onDone={launched} />}
      {tool === 'voice-generator' && <AudioPanel key={`${tool}|${startRun}`} tool={tool} startVoice={start?.voice} onTool={openTool} onDone={launched} />}
      {tool && genTpl?.genjutsu.tool === tool
        ? <GenjutsuForm key={`${genTpl.id}|${fresh}`} template={genTpl} again={again} onClose={() => { setAgain(null); setGenTpl(null) }} onDone={() => { setView('creations'); launched() }} />
        : tool && toolJobs(tool) && <ToolForm key={`${tool}|${startRun}`} tool={tool} again={again} start={start} fresh={fresh} onTemplate={(a) => { setAgain(null); setGenTpl({ ...a.tpl, again: a }) }} sent={sent?.action === 'swap' ? sent : null} onDone={() => { setView('creations'); launched() }} />}
      {(tool === 'image' || tool === 'video-refs') && composer}
        {recipe && recipeId && (runBusy
          ? <p className="cx-note">Le modèle « {recipeById(recipeId).name} » est en cours : suivez-le dans Créations.</p>
          : <RecipeForm id={recipeId} texts={rtext} onText={(k, v) => { setRtext((x) => ({ ...x, [k]: v })); setRerror('') }} photos={photos} onPhoto={(k, a) => { setPhotos((x) => ({ ...x, [k]: a ?? undefined })); setRerror('') }} onPick={openTool} error={rerror} onRun={() => { runRecipe(); setView('creations') }} />)}
      </GenerateLabel.Provider>
      </ToolPanel>

      <Showcase
        view={view}
        onView={setView}
        tab={tab}
        tool={tool}
        onStart={startModel}
        startId={start?.id}
        hideModels={phone && busy > 0}
        onPickTemplate={(id) => { openTool(id); setView('creations') }}
        templates={templates}
        templatesLoading={templatesLoading}
        onRecreate={recreate}
        picked={screen && screenList.length && phone ? null : genTpl ?? startTpl}
        head={phone && screen ? toolHead : null}
        result={screen && (screenList.length || !(genTpl ?? startTpl)) ? <ToolResult key={tool} family={family} items={screenList} phone={phone} visible={!phone || pview === 'creations'} onNew={startFresh} onDemand={toDemand} /> : screen ? <></> : null}
        onUnpick={() => { setAgain(null); setGenTpl(null); setStartTpl(null); setView('templates') }}
        top={runBusy ? <RunStrip jobs={runJobs} onDone={() => setRun(null)} /> : null}
      />
      </>)}
      </div>
      </div>
    </div>

      <AssetModal open={Boolean(picking)} initialSub="recent" view={picking === 'styles' ? STYLES_VIEW : null} taken={att.map((x) => x.assetId)} onClose={() => setPicking(null)} onAdd={attach} style={styleId} onStyle={setStyleId} />
    </div>
  )
}
