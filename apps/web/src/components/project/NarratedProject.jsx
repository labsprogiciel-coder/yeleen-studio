import { useEffect, useRef, useState } from 'react'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import { LEAVE_UNSAVED_TEXT } from '../../lib/episodeRun.js'
import { seenProductionWrite } from '../../lib/productions.js'
import { projectCrumb } from '../../lib/projectKit.js'
import { applyTitle, currentTale, retiredSeasonWrites, startTale, taleList, tileTale } from '../../lib/tales.js'
import '../../styles/project-kit.css'

/**
 * Projet d'un format raconté (animation, vidéo faceless), « Départ express », en deux éléments frères comme le podcast
 * (PodcastProject.jsx) : le panneau à trois onglets puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`).
 * Ce sont les données du compte : la production la plus récente de ce `kind` (lib/useProduction.js), ou une production vide créée
 * côté serveur à la première modification, enregistrée toute seule. ConteProject.jsx et FacelessProject.jsx n'y branchent que leur
 * format : `kind`, `kit` (examples.js), `Panel` et `Stage` (ConteEditor.jsx, FacelessEditor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend, scripts compris (useEpisodes.leave : un échec garde le panneau ouvert une fois). À
 * l'ouverture, si le focus s'est perdu (le bouton cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 * `onCrumb(texte, nom)` : le fil d'Ariane de la barre du haut (« Contes de la savane · Animation », et le nom seul pour le téléphone),
 * redonné quand le nom change.
 * À l'ouverture : l'onglet Idée, sur le premier conte commencé qui n'a pas encore de vidéo, sinon le dernier commencé, sinon un
 * conte neuf (lib/tales.js `startTale`). Le conte n'est choisi qu'une fois la production et ses épisodes lus (ou leur lecture en
 * échec) : d'ici là le panneau attend, pour ne pas changer de conte sous les doigts ; un conte choisi entre-temps est gardé.
 * Titre proposé par l'IA avec le script (`onTitle`) : posé sur le conte s'il n'en a pas et n'a encore aucune génération (sauf celle
 * que cette écriture vient de lancer, faite avec ce titre : `launched`).
 * `onNew` de la scène (tuile « + ») : une vidéo neuve, dont le panneau prend la main (`ask` change : focus sur la description) ; celle
 * qui est ouverte et encore vide sert telle quelle. `onPanel()` : montrer le panneau (au téléphone, la scène est sur l'autre onglet).
 * Ces formats n'écrivent plus de saison entière : une écriture de saison restée en route (lancée avant, ou par une page plus
 * ancienne) n'est jamais intégrée ; une fois terminée, elle est seulement accusée de réception, pour ne plus être listée.
 */
export default function NarratedProject({ kind, kit, Panel, Stage, onBack, onCrumb, onHead, onPanel, panel = {}, stage = {} }) {
  const [step, setStepRaw] = useState('idea')
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // feuille ou liste ouverte : 'tales' | 'settings' | 'model' (modèles vidéo) | ''
  const [ep, setEpRaw] = useState(null) // conte ouvert, le même dans le panneau et la scène ; null tant qu'il n'est pas choisi
  const chosen = useRef(false)
  const prod = useProduction(kind, { onConflict: () => setNotice(CONFLICT_TEXT) })
  const runs = useRef({})
  // Contes générés (script, génération, vidéo), partagés par le panneau et la scène.
  const episodes = useEpisodes(prod, kind, {
    say: setNotice,
    // Titre proposé par une écriture de script : enregistré tout de suite, sans le délai de la frappe (moins de temps pour qu'un
    // autre onglet enregistre ou lance la génération entre les deux, ce qui perdrait le titre ou rendrait la vidéo « à régénérer »).
    onTitle: (id, title, { launched = false } = {}) => {
      let given = false
      prod.update((x) => {
        const season = applyTitle(x.data.season, id, title, { run: !launched && Boolean(runs.current[id]?.run) })
        if (season === x.data.season) return x
        given = true
        return { ...x, data: { ...x.data, season } }
      })
      if (given) prod.flush()
    },
  })
  runs.current = episodes.byId
  const setStep = (s) => { setStepRaw(s); setNotice(''); setOpen('') }
  const setEp = (id) => { chosen.current = true; setEpRaw(id) }
  // Un conte choisi dans la grille de la scène ferme aussi la feuille ouverte du panneau.
  const pick = (id) => { setEp(id); setOpen('') }
  const [ask, setAsk] = useState(0)
  const startNew = () => {
    const tales = taleList(prod.doc.data.season, episodes.byId, episodes.scripts)
    const next = tileTale(tales, currentTale(tales, ep), Date.now())
    if (!next) return
    setNotice('')
    pick(next.id)
    setAsk((n) => n + 1)
    onPanel?.()
  }
  // Le conte d'ouverture, une seule fois : production chargée, épisodes lus (ou illisibles, ou sans API).
  const settled = prod.load === 'ready' && (!episodes.available || episodes.loaded || episodes.load === 'failed')
  useEffect(() => {
    if (!settled || chosen.current) return
    chosen.current = true
    setEpRaw(startTale(taleList(prod.doc.data.season, episodes.byId, episodes.scripts), Date.now()))
  }, [settled]) // eslint-disable-line react-hooks/exhaustive-deps
  // Écritures de saison terminées encore listées : accusées de réception, une fois chacune, jamais intégrées.
  const acked = useRef(new Set())
  const writes = episodes.view?.writes
  useEffect(() => {
    if (prod.id == null) return
    for (const wid of retiredSeasonWrites(writes, acked.current)) {
      acked.current.add(wid)
      seenProductionWrite(prod.id, wid).catch(() => { /* au mieux : elle sera accusée à une prochaine ouverture */ })
    }
  }, [writes, prod.id])
  const back = onBack && (() => { prod.flush(); episodes.leave(onBack, () => setNotice(LEAVE_UNSAVED_TEXT)) })
  const crumb = projectCrumb(prod.doc.title, kit.crumb)
  useEffect(() => { onCrumb?.(crumb, prod.doc.title.trim()) }, [crumb]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = document.activeElement
    if (panel.id && (!at || at === document.body)) document.getElementById(panel.id)?.focus({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Panel prod={prod} episodes={episodes} step={step} onStep={setStep} ep={ep} onEp={setEp} notice={notice} say={setNotice} open={open} onOpen={setOpen} onBack={back} onHead={onHead} ask={ask} {...panel} />
      <Stage prod={prod} episodes={episodes} ep={ep} onEp={pick} onNew={startNew} {...stage} />
    </>
  )
}
