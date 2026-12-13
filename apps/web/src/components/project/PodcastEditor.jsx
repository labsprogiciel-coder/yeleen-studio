import { apiEnabled } from '../../lib/api.js'
import { PODCAST_FORMAT, PODCAST_LIMITS as L, RATIO_LABELS, episodesLabel, minutesLabel, namedHosts, podcastChapters, podcastEpisodes } from '../../lib/podcastData.js'
import { PODCAST } from './examples.js'
import ProjectPanel from './ProjectPanel.jsx'
import Section from './Section.jsx'
import ChipRow from './ChipRow.jsx'
import Field from './Field.jsx'
import OutlineEditor from './OutlineEditor.jsx'
import DashedButton from './DashedButton.jsx'
import VoiceList from './VoiceList.jsx'
import SwatchPicker from './SwatchPicker.jsx'
import OptionList from './OptionList.jsx'
import ExportList from './ExportList.jsx'
import PlayerFrame from './PlayerFrame.jsx'
import EpisodeGrid from './EpisodeGrid.jsx'
import ChapterList from './ChapterList.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/*
 * Podcast d'une production (lib/useProduction.js, données de lib/podcastData.js) : le panneau à quatre étapes et sa scène, sur
 * les vraies données du compte. Le podcast d'exemple « Le Grin » garde ses propres composants (PodcastProject.jsx, PodcastExample.jsx) ;
 * d'examples.js, seuls les éléments communs à tout podcast servent ici : étapes, plateaux, formats d'export, noms des unités.
 */

/** Actions qui coûteraient des cauris (écrire, générer, monter) : rien derrière pour l'instant. */
export const PRODUCTION_SOON = 'L’écriture et la génération des podcasts arrivent bientôt : rien n’est lancé ni facturé. Tes réglages, eux, sont gardés.'
/** Écoute des voix, sans extrait audio pour l'instant. */
export const PRODUCTION_VOICE_SOON = 'L’écoute des voix arrive bientôt : aucun son n’est joué pour l’instant.'

// Couleurs des pastilles des deux animateurs (couleurs du contenu, fixes dans les deux thèmes).
const HOST_COLORS = [{ color: '#ff5a1f', ink: '#3a1456' }, { color: '#2b3bff', ink: '#ffffff' }]
const HOST_EXAMPLES = ['Aminata', 'Koffi']
// Habillage : options cochées par défaut (`on`) tant que l'utilisateur n'y a pas touché ; le logo est PRO.
const FINISHES = [
  { id: 'intro', label: 'Générique de l’émission (5 s)', on: true },
  { id: 'names', label: 'Noms des animateurs à l’écran', on: true },
  { id: 'chapters', label: 'Chapitres YouTube dans la description', on: true },
  { id: 'logo', label: 'Mon logo au lieu du filigrane Qreativ', pro: true },
]
const CTA = { concept: 'Écrire la saison', cast: 'Créer les 2 animateurs', units: 'Écrire la saison', edit: 'Monter les épisodes' }
const EPISODES_SHOWN = 12 // la grille de la scène : deux rangées de six, le reste en « + n épisodes à écrire »

export const showName = (title) => title.trim() || 'Ton émission'
const hostLabel = (h, i) => h.name.trim() || `Animateur ${i + 1}`
const has = (o, k) => Object.hasOwn(o, k)

/**
 * État de l'enregistrement, discret, en haut du panneau. Le texte visible suit chaque étape (« Enregistrement… ») ; la zone lue par
 * les lecteurs d'écran (role="status") ne dit que la dernière issue connue (`outcome` de useProduction : un envoi réussi ou raté,
 * ou la version chargée). Rien n'est annoncé à la frappe ni pendant un envoi, jamais « Enregistré » avant que ce soit vrai ; une
 * panne l'est une fois, son retour à la normale aussi.
 */
const failure = (error) => `Pas enregistré : ${error === 'unreachable' ? 'hors ligne' : error === 'account_blocked' ? 'compte bloqué' : 'réessaie plus tard'}`
export function SaveState({ load, save, error, outcome }) {
  const where = apiEnabled ? '' : ' sur cet appareil'
  const failed = save === 'error'
  const text = load !== 'ready' ? '' : failed ? failure(error)
    : save === 'new' ? 'Enregistrement automatique'
      : save === 'saved' ? `Enregistré${where}` : 'Enregistrement…'
  const stable = load !== 'ready' || !outcome ? '' : outcome.state === 'error' ? failure(outcome.error) : `Enregistré${where}`
  return (
    <span className="pk-save" data-state={failed ? 'error' : save}>
      <span aria-hidden="true"><i /><span className="pk-save-t">{text}</span></span>
      <span className="sr-only" role="status">{stable}</span>
    </span>
  )
}

/**
 * Panneau à quatre étapes (Émission, Animateurs, Épisodes, Montage) d'une production podcast. `prod` : l'objet de useProduction
 * (doc, update, load, save…) ; `step`, `onStep` : étape ouverte ; `notice` : message au-dessus de l'action (« arrive bientôt »,
 * conflit), `say(texte)` le change. `open`, `onOpen` : liste déroulante ouverte (plateau). `id`, `tabIndex`, `className` : au panneau.
 */
export function PodcastEditorPanel({ prod, step, onStep, notice, say, open = '', onOpen, onBack, backLabel = 'Vidéo', id, tabIndex, className }) {
  const { doc, update, load } = prod
  const d = doc.data
  const soon = () => say(PRODUCTION_SOON)
  const setData = (fn) => update((x) => ({ ...x, data: fn(x.data) }))
  const setFormat = (k, v) => setData((x) => ({ ...x, format: { ...x.format, [k]: v } }))
  const setHost = (hid, patch) => setData((x) => ({ ...x, hosts: x.hosts.map((h) => (h.id === hid ? { ...h, ...patch } : h)) }))
  const setFlag = (k, fid, on) => setData((x) => ({ ...x, [k]: { ...x[k], [fid]: on } }))
  const ready = load === 'ready'
  return (
    <ProjectPanel id={id} tabIndex={tabIndex} className={className} title={PODCAST.title} icon={PODCAST.icon} onBack={onBack} backLabel={backLabel}
      aside={<SaveState load={load} save={prod.save} error={prod.error} outcome={prod.outcome} />}
      steps={PODCAST.steps} step={step} onStep={onStep} stepsLabel={PODCAST.stepsLabel} status={notice}
      cta={{ label: CTA[step], price: PODCAST.price, onClick: soon, disabled: !ready }}>
      {load === 'loading' && <p className="pk-box muted">Chargement de ton émission…</p>}
      {load === 'failed' && (
        <Section title="Émission">
          <p className="pk-box muted">Ton émission n’a pas pu être chargée. Vérifie ta connexion, puis réessaie.</p>
          <DashedButton onClick={prod.retry}>Réessayer</DashedButton>
        </Section>
      )}
      {ready && step === 'concept' && (
        <>
          <Field label="Nom de l’émission" value={doc.title} maxLength={L.title} placeholder="Ex. Le Grin" autoComplete="off"
            onChange={(v) => update((x) => ({ ...x, title: v }))} />
          <Field label="Concept" multiline rows={4} counter value={d.concept} maxLength={L.concept}
            placeholder="De quoi parle ton émission, pour qui, sur quel ton ? Ex. Deux amis, un thé, et les questions d’argent qu’on n’ose pas poser."
            onChange={(v) => setData((x) => ({ ...x, concept: v }))} />
          <Section title="Format" className="pk-format">
            <p className="pk-sublabel" aria-hidden="true">Épisodes par saison</p>
            <ChipRow label="Épisodes par saison" items={PODCAST_FORMAT.episodes.map((n) => ({ id: n, label: String(n) }))} value={d.format.episodes} onChange={(v) => setFormat('episodes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Durée d’un épisode<span className="pk-unit-alt"> (minutes)</span></p>
            <ChipRow label="Durée d’un épisode" items={PODCAST_FORMAT.minutes.map((m) => ({ id: m, label: <>{m}<span className="pk-unit">{'\u00a0'}min</span></>, title: `${m} min`, aria: `${m} minutes` }))}
              value={d.format.minutes} onChange={(v) => setFormat('minutes', v)} />
            <p className="pk-sublabel" aria-hidden="true">Cadre</p>
            <ChipRow label="Cadre" items={PODCAST_FORMAT.ratio.map((r) => ({ id: r, label: RATIO_LABELS[r] }))} value={d.format.ratio} onChange={(v) => setFormat('ratio', v)} />
          </Section>
          <OutlineEditor title="Déroulé de chaque épisode" items={d.outline} limits={{ title: L.segmentTitle, duration: L.segmentDuration }}
            onChange={(oid, patch) => setData((x) => ({ ...x, outline: x.outline.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }))} />
          <DashedButton onClick={soon}>{`Écrire les ${d.format.episodes} épisodes avec l’IA`}</DashedButton>
        </>
      )}
      {ready && step === 'cast' && (
        <>
          <Section title="Animateurs" meta="2 animateurs">
            <ul className="pk-hosts">
              {d.hosts.map((h, i) => (
                <li key={h.id}>
                  <i className="pk-avatar" style={{ background: HOST_COLORS[i].color, color: HOST_COLORS[i].ink }} aria-hidden="true">{namedHosts([h])[0]?.initials || i + 1}</i>
                  <Field label={`Animateur ${i + 1}`} value={h.name} maxLength={L.hostName} placeholder={`Ex. ${HOST_EXAMPLES[i]}`} autoComplete="off"
                    onChange={(v) => setHost(h.id, { name: v })} />
                </li>
              ))}
            </ul>
          </Section>
          <VoiceList title="Voix" items={d.hosts.map((h, i) => ({ id: h.id, name: hostLabel(h, i), voice: h.voice || 'à choisir' }))} onPlay={() => say(PRODUCTION_VOICE_SOON)} />
          <SwatchPicker title="Plateau" options={PODCAST.studios} value={d.studio} onChange={(v) => setData((x) => ({ ...x, studio: v }))} prefix={PODCAST.studioPrefix}
            custom={{ label: PODCAST.studioCustom, onClick: soon }} listLabel="Choisir un style de plateau" open={open === 'studio'} onOpenChange={(v) => onOpen?.(v ? 'studio' : '')} />
          <DashedButton onClick={soon}>{PODCAST.castAiLabel}</DashedButton>
        </>
      )}
      {ready && step === 'units' && (
        <Section title="Épisodes" meta={`${d.format.episodes} à écrire`}>
          <p className="pk-box muted">Les épisodes apparaîtront quand la saison sera écrite.</p>
          <ChipRow label="Format de la saison" items={[episodesLabel(d.format.episodes), minutesLabel(d.format.minutes), d.format.ratio]} />
        </Section>
      )}
      {ready && step === 'edit' && (
        <>
          <OptionList title="Habillage" items={FINISHES.map((f) => ({ ...f, checked: has(d.options, f.id) ? d.options[f.id] : Boolean(f.on) }))} onToggle={(fid, on) => setFlag('options', fid, on)} proPrice={PODCAST.price} />
          <ExportList items={exportItems(d)} onToggle={(fid, on) => setFlag('exports', fid, on)} proPrice={PODCAST.price} />
        </>
      )}
    </ProjectPanel>
  )
}

// Formats d'export du podcast (YouTube, Shorts, audio) ; l'image principale suit le cadre choisi.
function exportItems(d) {
  return PODCAST.exports.map((x) => ({
    ...x,
    ...(x.id === 'youtube' && d.format.ratio === '9:16' ? { meta: '1080 × 1920' } : {}),
    ...(has(d.exports, x.id) ? { checked: d.exports[x.id] } : {}),
  }))
}

/** Lecteur vide : les animateurs nommés (initiales sur leur couleur), puis où écrire la saison (masqué dans un petit lecteur). */
function EmptyPlayer({ hosts, n }) {
  return (
    <span className="pk-pl-wait">
      {hosts.length > 0 && (
        <span className="pk-pl-hosts">
          {hosts.map((h) => (
            <span key={h.id}><i style={{ background: h.color, color: h.ink }} aria-hidden="true">{h.initials}</i><b>{h.name}</b></span>
          ))}
        </span>
      )}
      <span>Épisode {n} pas encore écrit.<span className="pk-pl-more"><br />Écris la saison depuis l’onglet Émission.</span></span>
    </span>
  )
}

/**
 * Scène d'une production podcast : lecteur (16:9 ou 9:16 selon le format) en attente, sur le décor du plateau choisi, avec le nom
 * de l'émission et ses animateurs ; grille des épisodes « À écrire » (douze au plus, le reste résumé) ; chapitres déduits du déroulé.
 * `ep`, `onEp` : épisode choisi (synchronisé avec rien d'autre tant que la saison n'est pas écrite). `as` : élément racine.
 */
export function PodcastEditorStage({ prod, ep, onEp, as: Tag = 'div', className = '', ...rest }) {
  const { doc } = prod
  const d = doc.data
  const name = showName(doc.title)
  const { items, total, rest: more } = podcastEpisodes(d.format, EPISODES_SHOWN)
  const index = Math.max(0, items.findIndex((it) => it.id === ep))
  const tall = d.format.ratio === '9:16'
  const hosts = namedHosts(d.hosts.map((h, i) => ({ ...h, ...HOST_COLORS[i] })))
  const studio = PODCAST.studios.find((s) => s.id === d.studio) ?? PODCAST.studios[0]
  return (
    <Tag className={`pk-stage${className ? ` ${className}` : ''}`} {...rest}>
      <PlayerFrame aspect={d.format.ratio} width={tall ? 300 : undefined} background={studio.stage} ready={false} noun="l’épisode"
        label={`${name}, épisode ${index + 1} sur ${total}`} eyebrow={`${name} · Épisode ${index + 1} sur ${total}`} title={items[index]?.title}
        meta={`${minutesLabel(d.format.minutes)} · ${hosts.length ? hosts.map((h) => h.name).join(' et ') : '2 animateurs'}`}
        emptyText={<EmptyPlayer hosts={hosts} n={index + 1} />} />
      <EpisodeGrid title="Épisodes" unit={PODCAST.unit} items={items} value={items[index]?.id} onChange={onEp} meta={`${total} à écrire`}
        more={more > 0 ? `+ ${more} épisodes à écrire` : undefined} />
      <ChapterList title="Chapitres YouTube" items={podcastChapters(d.outline)} />
    </Tag>
  )
}
