import { useEffect, useRef, useState } from 'react'
import { DramaEditorPanel, DramaEditorStage } from './DramaEditor.jsx'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import { LEAVE_UNSAVED_TEXT } from '../../lib/episodeRun.js'
import { dramaFormat, dramaStartStep } from '../../lib/dramaData.js'
import { projectCrumb } from '../../lib/projectKit.js'
import '../../styles/project-kit.css'

/**
 * Série courte de Cinéma (« Série et short drama »), en deux éléments frères comme le podcast (PodcastProject.jsx) : le panneau à
 * étapes puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`). Ce sont les données du compte : la
 * production série la plus récente (lib/useProduction.js, `kind: 'drama'`), ou une série vide créée côté serveur à la première
 * modification, enregistrée toute seule (DramaEditor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend, scripts compris (useEpisodes.leave : un échec garde le panneau ouvert une fois). À l'ouverture, si le focus s'est perdu (le bouton
 * cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 * `onCrumb(texte, nom)` : le fil d'Ariane de la barre du haut (« Feu Ami · Short drama », et le nom seul pour le téléphone), redonné
 * quand le nom ou le cadre change.
 * Étape à l'ouverture : Épisodes (comme la maquette) quand la série chargée a déjà sa saison écrite, la Bible sinon (série neuve,
 * rien à montrer à l'étape Épisodes) ; un onglet choisi pendant le chargement est gardé.
 *
 * <DramaProject onBack={() => openTool(null)} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function DramaProject({ onBack, onCrumb, panel = {}, stage = {} }) {
  const [step, setStepRaw] = useState('concept')
  const chosen = useRef(false) // l'utilisateur a choisi une étape : l'étape d'ouverture ne la remplace plus
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // liste ouverte : 'unit' | 'model' (modèles vidéo de l'épisode) | ''
  const [ep, setEp] = useState('ep1') // épisode choisi, le même dans le panneau (sélecteur) et la scène (liste, lecteur)
  const prod = useProduction('drama', { onConflict: () => setNotice(CONFLICT_TEXT) })
  // Épisodes générés (script, génération, vidéo), partagés par le panneau et la scène.
  const episodes = useEpisodes(prod, 'drama', { say: setNotice })
  const setStep = (s) => { chosen.current = true; setStepRaw(s); setNotice(''); setOpen('') }
  // Une fois la série chargée (une seule fois), l'étape d'ouverture : Épisodes si la saison est écrite.
  useEffect(() => {
    if (prod.load !== 'ready' || chosen.current) return
    chosen.current = true
    setStepRaw(dramaStartStep(prod.doc.data))
  }, [prod.load]) // eslint-disable-line react-hooks/exhaustive-deps
  // Un épisode choisi dans la liste de la scène ferme aussi le sélecteur du panneau.
  const pick = (id) => { setEp(id); setOpen('') }
  const back = onBack && (async () => { prod.flush(); if (await episodes.leave()) onBack(); else setNotice(LEAVE_UNSAVED_TEXT) })
  // Fil d'Ariane de la barre du haut : « Feu Ami · Short drama » ou « Feu Ami · Épisodes 16:9 », selon le cadre choisi.
  const crumb = projectCrumb(prod.doc.title, dramaFormat(prod.doc.data?.format?.ratio).name)
  useEffect(() => { onCrumb?.(crumb, prod.doc.title.trim()) }, [crumb]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = document.activeElement
    if (panel.id && (!at || at === document.body)) document.getElementById(panel.id)?.focus({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <DramaEditorPanel prod={prod} episodes={episodes} step={step} onStep={setStep} ep={ep} onEp={setEp} notice={notice} say={setNotice} open={open} onOpen={setOpen} onBack={back} {...panel} />
      <DramaEditorStage prod={prod} episodes={episodes} ep={ep} onEp={pick} {...stage} />
    </>
  )
}
