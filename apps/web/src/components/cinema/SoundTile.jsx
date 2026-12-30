import Icon from '../../lib/icons.jsx'
import { jetons } from '../../lib/jobs.jsx'
import { Amount } from '../Cauri.jsx'
import { AUDIO_STARTS } from '../../lib/audioModels.js'
import { waveBars } from '../../lib/wave.js'
import { sampleOf } from './samples.js'

export const READY = 'Prêt à générer'
/** Voile d'une tuile : ce qu'il faut fournir, ou rien. */
export const Need = ({ m }) => <span>{m.need ? <>Il vous faut : <b>{m.need}</b></> : <b>{READY}</b>}</span>

const TINTS = { voix: ['#7a3bb0', '#2f0f4d'], musiques: ['#e0461a', '#6d1640'], ambiances: ['#138075', '#0b2f3d'], effets: ['#3d4bff', '#1c1466'] }

/** Fond et forme d'onde de chaque tuile, dessinés une fois : la place de la tuile dans son thème la distingue de ses voisines. */
const LOOKS = Object.fromEntries(Object.keys(TINTS).flatMap((group) => AUDIO_STARTS.filter((m) => m.group === group).map((m, k) => {
  const bars = waveBars(m.name, k, group).map((h, i) => `<rect x="${i * 5 + 1}" y="${23 - h / 2}" width="3" height="${h}" rx="1.5"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 46" preserveAspectRatio="none" fill="#fff">${bars}</svg>`
  return [m.id, { background: `linear-gradient(${125 + (k % 4) * 18}deg, ${TINTS[group].join(', ')})`, '--wave': `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }]
})))

/**
 * Tuile d'un son à refaire : sa couleur (le type) et son onde, son nom, son prix ; toute la tuile est le bouton « Utiliser ce modèle », et le
 * bouton rond lit l'extrait (`player`, voir samples.js), dont l'onde se remplit au fil de la lecture.
 */
export default function SoundTile({ m, onPick, selected = false, player }) {
  const id = `cx-tt-${m.id}`
  const playing = player?.now?.id === m.id
  const secs = playing ? player.now.secs : 0
  return (
    <li className={`cx-tt cx-snd${selected ? ' on' : ''}${playing ? ' playing' : ''}`}>
      <button type="button" className="cx-tt-v" style={LOOKS[m.id]} onClick={() => onPick(m)} aria-pressed={selected} aria-describedby={id}
        aria-label={`${selected ? 'Modèle choisi' : 'Utiliser ce modèle'} : ${m.name}, ${jetons(m.cost)} cauri${m.cost >= 2 ? 's' : ''}${m.per ? ` ${m.per}` : ''}`}>
        <i className="cx-snd-w" aria-hidden="true" />
        {secs > 0 && <i className="cx-snd-w lit" style={{ animationDuration: `${secs}s` }} aria-hidden="true" />}
        <span className="cx-tt-price"><Amount n={m.cost} /></span>
        <span className="cx-snd-n" aria-hidden="true">{m.name}</span>
        <span className="cx-tt-over" aria-hidden="true">
          <Need m={m} />
          <span className="cx-tt-cta">{selected ? 'Modèle choisi' : 'Utiliser ce modèle'}</span>
        </span>
      </button>
      {player && sampleOf(m.id) && (
        <button type="button" className="cx-snd-p" aria-label={`${playing ? 'Arrêter' : 'Écouter'} : ${m.name}`} onClick={() => player.toggle(m.id)}>
          <span><Icon name={playing ? 'pause' : 'play'} size={16} /></span>
        </button>
      )}
      <span id={id} className="sr-only">{m.need || READY}</span>
    </li>
  )
}
