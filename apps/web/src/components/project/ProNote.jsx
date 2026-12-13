import { Amount } from '../Cauri.jsx'
import ProBadge from './ProBadge.jsx'
import '../../styles/chrome.css' // .cauri, .amt, .sr-only
import '../../styles/project-kit.css'

/** Note sous une liste d'options : « Les options PRO sont payantes : (cauri) 50 en plus. » `children` remplace la phrase. */
export default function ProNote({ price, children }) {
  return (
    <p className="pk-note">
      {children ?? <>Les options <ProBadge hint={false} /> sont payantes{price != null ? <> : <Amount n={price} size={14} word /> en plus.</> : '.'}</>}
    </p>
  )
}
