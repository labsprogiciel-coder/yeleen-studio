import { useEffect, useState } from 'react'
import { FacelessEditorPanel, FacelessEditorStage } from './FacelessEditor.jsx'
import { FACELESS } from './examples.js'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import { LEAVE_UNSAVED_TEXT } from '../../lib/episodeRun.js'
import { projectCrumb } from '../../lib/projectKit.js'
import '../../styles/project-kit.css'

/**
 * Série faceless de Cinéma (« Faceless » : des vidéos en voix off, sans visage), en deux éléments frères comme la série courte
 * (DramaProject.jsx) : le panneau à étapes puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`). Ce
 * sont les données du compte : la production faceless la plus récente (lib/useProduction.js, `kind: 'faceless'`), ou une série vide
 * créée côté serveur à la première modification, enregistrée toute seule (FacelessEditor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend, scripts compris (useEpisodes.leave : un échec garde le panneau ouvert une fois). À l'ouverture, si le focus s'est perdu (le bouton
 * cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 * `onCrumb(texte, nom)` : le fil d'Ariane de la barre du haut (« Empires d’Afrique · Faceless », et le nom seul pour le téléphone), redonné quand le nom change.
 *
 * <FacelessProject onBack={() => openTool(null)} onCrumb={setCrumb} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function FacelessProject({ onBack, onCrumb, onHead, panel = {}, stage = {} }) {
  const [step, setStepRaw] = useState('concept')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // liste ouverte : 'unit' | 'model' (modèles vidéo) | 'style' | 'music' | ''
  const [ep, setEp] = useState('ep1') // vidéo choisie, la même dans le panneau (sélecteur) et la scène (grille, lecteur)
  const prod = useProduction('faceless', { onConflict: () => setNotice(CONFLICT_TEXT) })
  // Vidéos générées (script, génération, vidéo), partagées par le panneau et la scène.
  const episodes = useEpisodes(prod, 'faceless', { say: setNotice })
  const setStep = (s) => { setStepRaw(s); setNotice(''); setOpen('') }
  // Une vidéo choisie dans la grille de la scène ferme aussi le sélecteur du panneau.
  const pick = (id) => { setEp(id); setOpen('') }
  const back = onBack && (() => { prod.flush(); episodes.leave(onBack, () => setNotice(LEAVE_UNSAVED_TEXT)) })
  const crumb = projectCrumb(prod.doc.title, FACELESS.crumb)
  useEffect(() => { onCrumb?.(crumb, prod.doc.title.trim()) }, [crumb]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = document.activeElement
    if (panel.id && (!at || at === document.body)) document.getElementById(panel.id)?.focus({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <FacelessEditorPanel prod={prod} episodes={episodes} step={step} onStep={setStep} ep={ep} onEp={setEp} notice={notice} say={setNotice} open={open} onOpen={setOpen} onBack={back} onHead={onHead} {...panel} />
      <FacelessEditorStage prod={prod} episodes={episodes} ep={ep} onEp={pick} {...stage} />
    </>
  )
}
