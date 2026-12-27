import { useEffect, useRef, useState } from 'react'
import useProduction, { CONFLICT_TEXT } from '../../lib/useProduction.js'
import useEpisodes from '../../lib/useEpisodes.js'
import { LEAVE_UNSAVED_TEXT, isRunning } from '../../lib/episodeRun.js'
import { seenProductionWrite } from '../../lib/productions.js'
import { withRun } from '../../lib/narratedPanel.js'
import { projectCrumb } from '../../lib/projectKit.js'
import { REWRITE_CONFIRM_TEXT, writingText, writtenText } from '../../lib/seasonWriter.js'
import { applyTitle, currentTale, isShow, nextVersion, retiredSeasonWrites, seasonWritten, startTale, startedTales, taleList, talesMax, tileTale } from '../../lib/tales.js'
import useSeasonWriter from './useSeasonWriter.js'
import '../../styles/project-kit.css'

/**
 * Projet vidéo de Cinéma (animation, vidéo faceless, podcast, série), en deux éléments frères : le panneau (un seul écran) puis la scène, à poser dans une mise en page à deux colonnes (Cinéma : `.cx-body`).
 * Ce sont les données du compte : la production la plus récente de ce `kind` (lib/useProduction.js), ou une production vide créée
 * côté serveur à la première modification, enregistrée toute seule. ConteProject.jsx, FacelessProject.jsx, PodcastProject.jsx
 * et DramaProject.jsx n'y branchent que leur format : `kind`, `kit` (examples.js), `Panel` et `Stage` (…Editor.jsx).
 * `panel` et `stage` : props passées au panneau et à la scène (id, classe, élément racine…).
 * « Retour » enregistre d'abord ce qui attend, scripts compris (useEpisodes.leave : un échec garde le panneau ouvert une fois). À
 * l'ouverture, si le focus s'est perdu (le bouton cliqué a disparu avec la liste), il va au panneau (`panel.id`, `tabIndex` -1).
 * `onCrumb(texte, nom)` : le fil d'Ariane de la barre du haut (« Contes de la savane · Animation », et le nom seul pour le téléphone),
 * redonné quand le nom change. `crumbOf(data)` : le format s'il dépend des données (le cadre d'une série), sinon `kit.crumb`.
 * À l'ouverture : le premier conte commencé qui n'a pas encore de vidéo, sinon le dernier commencé, sinon un
 * conte neuf (lib/tales.js `startTale`). Le conte n'est choisi qu'une fois la production et ses épisodes lus (ou leur lecture en
 * échec) : d'ici là le panneau attend, pour ne pas changer de conte sous les doigts ; un conte choisi entre-temps est gardé.
 * Titre proposé par l'IA avec le script (`onTitle`) : posé sur le conte s'il n'en a pas et n'a encore aucune génération (sauf celle
 * que cette écriture vient de lancer, faite avec ce titre : `launched`).
 * `onNew` de la scène (tuile « + ») : une vidéo neuve, dont le panneau prend la main (`ask` change : focus sur la description) ; celle
 * qui est ouverte et encore vide sert telle quelle. `onPanel()` : montrer le panneau (au téléphone, la scène est sur l'autre onglet).
 * Podcast et série : la saison s'écrit d'un coup si on veut (`season`, useSeasonWriter.js), depuis la feuille du panneau, que le lien de
 * la scène ouvre aussi. L'épisode ouvert le reste ; s'il n'est pas dans la nouvelle saison, le premier à faire s'ouvre.
 * Faceless et animation n'écrivent plus de saison entière : une écriture de saison restée en route (lancée avant, ou par une page plus
 * ancienne) n'est jamais intégrée ; une fois terminée, elle est seulement accusée de réception, pour ne plus être listée.
 */
export default function NarratedProject({ kind, kit, Panel, Stage, crumbOf, onBack, onCrumb, onHead, onPanel, panel = {}, stage = {} }) {
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState('') // feuille ouverte : 'settings' | 'script' | 'styles' | ''
  const show = isShow(kind)
  const max = talesMax(kind)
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
  const setEp = (id) => { chosen.current = true; setEpRaw(id) }
  // Un conte choisi dans la grille de la scène ferme aussi la feuille ouverte du panneau.
  const pick = (id) => { setEp(id); setOpen('') }
  const [ask, setAsk] = useState(0)
  const startNew = () => {
    const tales = taleList(prod.doc.data.season, episodes.byId, episodes.scripts, kind)
    const next = tileTale(tales, currentTale(tales, ep), Date.now(), max)
    if (!next) return
    setNotice('')
    if (kind === 'pub') prod.update((x) => {
      const from = currentTale(tales, ep)
      const data = nextVersion(x.data, from, next.id, { format: from.e?.run ? withRun(kind, x.data, from.e.run).format : x.data.format, max })
      return data === x.data ? x : { ...x, data }
    })
    pick(next.id)
    setAsk((n) => n + 1)
    onPanel?.()
  }
  // Le conte d'ouverture, une seule fois : production chargée, épisodes lus (ou illisibles, ou sans API).
  const settled = prod.load === 'ready' && (!episodes.available || episodes.loaded || episodes.load === 'failed')
  useEffect(() => {
    if (!settled || chosen.current) return
    chosen.current = true
    setEpRaw(startTale(taleList(prod.doc.data.season, episodes.byId, episodes.scripts, kind), Date.now(), max))
  }, [settled]) // eslint-disable-line react-hooks/exhaustive-deps
  // Podcast et série : l'écriture de la saison, une seule pour le panneau et la scène. La mise en garde et l'attente se lisent déjà
  // dans la feuille et sur la scène, pas en plus au pied du panneau.
  const landed = useRef(false)
  const going = useRef([]) // épisode dont le script s'écrit ou la génération part : pas encore d'exécution connue, déjà payé ou presque
  going.current = [episodes.writing, episodes.launching].filter(Boolean)
  const writer = useSeasonWriter({
    prod, step: open, kind, writes: show ? episodes.view?.writes : null,
    ready: settled && episodes.loaded,
    made: () => new Set([...Object.keys(runs.current).filter((x) => runs.current[x]?.run || isRunning(runs.current[x])), ...going.current]),
    say: (t) => setNotice(t === REWRITE_CONFIRM_TEXT || t === writingText(kind) ? '' : t),
    onDone: (n, remaining) => { landed.current = true; setNotice(writtenText(n, remaining, kind)) },
  })
  const season = show ? { ...writer, waiting: !episodes.loaded, written: seasonWritten(taleList(prod.doc.data.season, episodes.byId, episodes.scripts, kind)) } : null
  useEffect(() => {
    if (!landed.current) return
    landed.current = false
    const tales = taleList(prod.doc.data.season, episodes.byId, episodes.scripts, kind)
    if (!startedTales(tales).some((t) => t.id === ep)) setEp(startTale(tales, Date.now(), max))
  }, [prod.doc.data.season]) // eslint-disable-line react-hooks/exhaustive-deps
  // Écritures de saison terminées encore listées : accusées de réception, une fois chacune, jamais intégrées.
  const acked = useRef(new Set())
  const writes = episodes.view?.writes
  useEffect(() => {
    if (show || prod.id == null) return
    for (const wid of retiredSeasonWrites(writes, acked.current)) {
      acked.current.add(wid)
      seenProductionWrite(prod.id, wid).catch(() => { /* au mieux : elle sera accusée à une prochaine ouverture */ })
    }
  }, [writes, prod.id])
  const back = onBack && (() => { prod.flush(); episodes.leave(onBack, () => setNotice(LEAVE_UNSAVED_TEXT)) })
  const crumb = projectCrumb(prod.doc.title, crumbOf ? crumbOf(prod.doc.data) : kit.crumb)
  useEffect(() => { onCrumb?.(crumb, prod.doc.title.trim()) }, [crumb]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const at = document.activeElement
    if (panel.id && (!at || at === document.body)) document.getElementById(panel.id)?.focus({ preventScroll: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Panel prod={prod} episodes={episodes} ep={ep} onEp={setEp} notice={notice} say={setNotice} open={open} onOpen={setOpen} onBack={back} onHead={onHead} ask={ask} season={season} {...panel} />
      <Stage prod={prod} episodes={episodes} ep={ep} onEp={pick} onNew={startNew} season={season} onSeason={() => { setNotice(''); setOpen('settings'); onPanel?.() }} {...stage} />
    </>
  )
}
