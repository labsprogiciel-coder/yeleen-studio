import { useEffect, useState } from 'react'
import { DramaEditorPanel, DramaEditorStage } from './DramaEditor.jsx'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import '../../styles/project-kit.css'

/**
 * Série courte de Cinéma (« Série et short drama »), en deux éléments frères comme le podcast (PodcastProject.jsx) : le panneau à
 * étapes puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`). Ce sont les données du compte : la
 * production série la plus récente (lib/useProduction.js, `kind: 'drama'`), ou une série vide créée côté serveur à la première
 * modification, enregistrée toute seule (DramaEditor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend (le démontage le ferait aussi). À l'ouverture, si le focus s'est perdu (le bouton
 * cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 *
 * <DramaProject onBack={() => openTool(null)} panel={{ id: 'cx-outils' }} stage={{ as: 'main', id: 'main' }} />
 */
export default function DramaProject({ onBack, panel = {}, stage = {} }) {
  const [step, setStepRaw] = useState('concept')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // liste ouverte : 'unit' | 'model' (modèles vidéo de l'épisode) | ''
  const [ep, setEp] = useState('ep1') // épisode choisi, le même dans le panneau (sélecteur) et la scène (liste, lecteur)
  const prod = useProduction('drama', { onConflict: () => setNotice(CONFLICT_TEXT) })
  // Épisodes générés (script, génération, vidéo), partagés par le panneau et la scène.
  const episodes = useEpisodes(prod, 'drama', { say: setNotice })
  const setStep = (s) => { setStepRaw(s); setNotice(''); setOpen('') }
  // Un épisode choisi dans la liste de la scène ferme aussi le sélecteur du panneau.
  const pick = (id) => { setEp(id); setOpen('') }
  const back = onBack && (() => { prod.flush(); onBack() })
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
