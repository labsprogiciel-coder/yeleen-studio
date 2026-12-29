import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Cauri from '../Cauri.jsx'
import { jetonLabel } from '../../lib/jobs.jsx'
import { tiktokExample } from '../../lib/landing.js'
import { PROMPT_MAX, cleanPrompt } from '../../lib/promptLink.js'
import { sendIdea } from '../../lib/landingPrompt.js'

const EX = tiktokExample()

// Icônes de la barre : mode, format d'affiche, format vertical (ces deux derniers décoratifs).
const svg = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }
const ImageIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m21 16-5-5-9 9" /></svg>
const VideoIcon = () => <svg {...svg} width="20" height="20" strokeWidth="1.8"><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3" /></svg>
const PosterIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M8 7h8M8 11h5" /><path d="m5 18 4-4 3 3 2-2 5 5" /></svg>
const PortraitIcon = () => <svg {...svg} width="16" height="16" strokeWidth="1.9"><rect x="7" y="3" width="10" height="18" rx="2" /></svg>
const MODES = [{ id: 'image', label: 'Image', Icon: ImageIcon }, { id: 'video', label: 'Vidéo', Icon: VideoIcon }]

/**
 * Barre de création de l'accueil, pour les visiteurs venus de TikTok sur téléphone (home.css la cache ailleurs) : l'idée tapée et le
 * mode choisi partent vers le studio (lib/promptLink.js). Sans choix, le mode est celui de l'exemple ; son prix disparaît dès que la
 * personne choisit un mode ou écrit, il ne dirait plus le bon prix.
 */
export default function CreateBar({ start, signedIn }) {
  const navigate = useNavigate()
  const [idea, setIdea] = useState('')
  const [pick, setPick] = useState(null)
  const ideaRef = useRef(null)
  const mode = pick ?? EX.mode
  const onIdea = (v) => { setIdea(v); if (v && !pick) setPick(EX.mode) }
  const hasIdea = cleanPrompt(idea) !== ''
  const go = () => { if (hasIdea) sendIdea(navigate, idea, mode, signedIn) } // mesure sans le texte, puis le studio
  // Entrée crée, Maj+Entrée va à la ligne ; Entrée dans un champ vide ne fait rien (le bouton, lui, mène au studio).
  const onKey = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return // 229 : saisie en cours (Safari)
    e.preventDefault()
    go()
  }
  // Sans field-sizing (Firefox, anciens Safari), le champ grandit en JS jusqu'à 120 px, comme la règle CSS.
  useEffect(() => {
    const el = ideaRef.current
    if (!el || (typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content'))) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [idea])
  const cost = <small className="hc-cost" style={pick ? { visibility: 'hidden' } : undefined} aria-hidden="true"><Cauri size={14} />{jetonLabel(EX.cost)}</small>

  return (
    <form className="hc-wrap" onSubmit={(e) => { e.preventDefault(); go() }}>
      <div className="hc-mode" role="radiogroup" aria-label="Type de création" aria-describedby="hc-mode-hint">
        <span id="hc-mode-hint" className="sr-only">Sans choix de votre part, le mode de l’exemple affiché.</span>
        {MODES.map(({ id, label, Icon }) => (
          <label key={id} className={mode === id ? 'on' : ''}>
            <input type="radio" className="sr-only" name="hc-mode" value={id} checked={pick === id} onChange={() => setPick(id)} />
            <Icon />{label}
          </label>
        ))}
      </div>
      <div className="hc">
        {/* Un clic n'importe où dans la case blanche place le curseur dans le champ. */}
        <div className={`hc-in${idea ? ' filled' : ''}`} onClick={(e) => { if (e.target !== ideaRef.current) ideaRef.current?.focus() }}>
          <div className="hc-field">
            <label htmlFor="hc-idea" className="sr-only">Décrivez votre idée</label>
            <textarea ref={ideaRef} id="hc-idea" className="hc-ta" rows={1} maxLength={PROMPT_MAX} value={idea}
              onChange={(e) => onIdea(e.target.value)} onKeyDown={onKey} enterKeyHint="go" aria-describedby="hc-keys" />
            <span id="hc-keys" className="sr-only">Entrée pour créer, Maj+Entrée pour aller à la ligne.</span>
            {/* L'exemple, en guise d'indication : caché dès que l'on écrit (ou que le champ a le focus), transparent aux clics. */}
            <span className="hc-ex" aria-hidden="true">{EX.prompt}</span>
          </div>
          <div className="hc-chips" aria-hidden="true"><span><PosterIcon />Affiche</span><span><PortraitIcon />9:16</span></div>
        </div>
        <div className="hc-slot" aria-hidden="true"><b>+</b><span>{EX.slot}</span></div>
        <div className="hc-slot" aria-hidden="true"><b>+</b><span>Avatar</span></div>
        {/* Sans idée, « Créer » est un lien (nouvel onglet, copie du lien) ; avec une idée, il envoie le formulaire. */}
        {hasIdea ? <button type="submit" className="cta hc-go">Créer{cost}</button> : <Link className="cta hc-go" to={start}>Créer{cost}</Link>}
      </div>
    </form>
  )
}
