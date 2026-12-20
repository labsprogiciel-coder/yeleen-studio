import Icon from '../../lib/icons.jsx'
import ModelLogo from '../ModelLogo.jsx'
import Section from './Section.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/menu.css' // .ml (ModelLogo)
import '../../styles/project-kit.css'

/**
 * Voix des personnages : une ligne « @nom · rôle », dessous « Voix … » sur une ligne tronquée, et un bouton rond pour l'écouter.
 * `logo` (lib/modelLogos.js) : le fournisseur de voix, à côté du titre ; avec `solo`, une seule carte de narrateur, logo dans la
 * ligne. `onChange` ajoute un bouton « Changer de voix ». `playing` : id de la voix en cours d'écoute (bouton « Écouter la voix
 * de … » enfoncé, aria-pressed, icône pause ; libellé fixe pour ne pas contredire l'état annoncé). `whose` (facultatif, par voix) :
 * la fin de ces libellés quand `name` n'est pas un prénom (« du narrateur », « du conteur ») ; avec `solo`, la voix décrite tient sur
 * deux lignes au lieu d'une. `soon` (« bientôt ») : écoute et choix pas encore branchés, ajouté au nom et à l'infobulle des boutons ;
 * `playSoon` : le même pour le seul bouton d'écoute (le choix de la voix, lui, marche). `changeRef` et `changeProps` vont au bouton
 * « Changer la voix » quand il ouvre une liste (useListbox : référence, aria-haspopup, aria-expanded, clavier).
 *
 * <VoiceList title="Rôles et voix" logo={logoFor('eleven')} items={[{ id, name: 'Awa', role: 'animatrice', voice: 'chaleureuse, rieuse' }]} onPlay={play} />
 */
// « de » élidé devant une voyelle : « Écouter la voix d’Aminata », « de Koffi ».
const of = (name) => (/^[aeiouyàâäéèêëîïôöûüÿæœ]/i.test(name) ? `d’${name}` : `de ${name}`)

export default function VoiceList({ title, meta, logo, items = [], onPlay, playing = null, onChange, solo = false, soon = '', playSoon = '', changeRef, changeProps }) {
  const named = (s, later = soon) => (later ? { 'aria-label': `${s}, ${later}`, title: `${s} · ${later}` } : { 'aria-label': s })
  return (
    <Section title={title} meta={meta} logo={solo ? null : logo} tight>
      <ul className="pk-voices">
        {items.map((v) => {
          const on = playing === v.id
          const whose = v.whose ?? of(v.name)
          return (
            <li key={v.id} className={`pk-voice${solo ? ' solo' : ''}`}>
              {solo && logo && <><ModelLogo logo={logo} size={22} />{logo.brand && <span className="sr-only">{logo.brand}</span>}</>}
              <span className="pk-tx">
                <b>@{v.name}{v.role ? ` · ${v.role}` : ''}</b>
                {v.voice && <small title={`Voix ${v.voice}`}>Voix {v.voice}</small>}
              </span>
              {onPlay && (
                <button type="button" className="pk-round" aria-pressed={on} {...named(`Écouter la voix ${whose}`, soon || playSoon)} onClick={() => onPlay(on ? null : v.id)}>
                  <Icon name={on ? 'pause' : 'play'} size={14} fill={on ? 'none' : 'currentColor'} />
                </button>
              )}
              {onChange && (
                <button ref={changeRef} type="button" className="pk-round bare" {...named(`Changer la voix ${whose}`)} {...changeProps} onClick={() => onChange(v.id)}>
                  <Icon name="chevD" size={16} />
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
