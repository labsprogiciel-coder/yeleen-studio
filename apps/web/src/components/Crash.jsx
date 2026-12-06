import { Component, lazy, Suspense } from 'react'
import { useLocation } from 'react-router-dom'
import { reportError } from '../lib/sentry.js'

// En-têtes chargés seulement si un écran échoue : la page d'erreur garde la navigation sans alourdir le premier chargement.
const ShellHeader = lazy(() => import('./Headers.jsx').then((m) => ({ default: m.ShellHeader })))
const HomeHeader = lazy(() => import('./Headers.jsx').then((m) => ({ default: m.HomeHeader })))

const reload = () => location.reload()

/**
 * Erreur imprévue de l'interface, signalée à Sentry s'il est actif : recharger suffit le plus souvent.
 * - `scope="panel"` (un écran, voir `PanelCrash`) : l'en-tête et la navigation restent, le message prend la place de l'écran.
 * - sans `scope` (racine, main.jsx) : dernier recours, la page entière.
 */
export default class Crash extends Component {
  state = { failed: false }

  static getDerivedStateFromError() { return { failed: true } }

  componentDidCatch(error, info) { reportError(error, info?.componentStack) }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.props.scope === 'panel') {
      const Header = this.props.header === 'home' ? HomeHeader : ShellHeader
      return (
        <div className={`pg ${this.props.header === 'home' ? 'home' : 'shell'}`}>
          <Suspense fallback={null}><Header /></Suspense>
          <main id="main" className="crash crash-panel">
            <div className="crash-card" role="alert">
              <h1>Cet écran n’a pas pu s’afficher.</h1>
              <p>Vos fichiers et vos cauris ne sont pas touchés.</p>
              <button type="button" className="crash-btn" onClick={reload}>Recharger</button>
            </div>
          </main>
        </div>
      )
    }
    return (
      <main className="crash crash-page" role="alert">
        <h1>Une erreur est survenue.</h1>
        <p>Vos fichiers et vos cauris ne sont pas touchés.</p>
        <button type="button" className="crash-btn" onClick={reload}>Recharger la page</button>
      </main>
    )
  }
}

/** Une limite d'erreur par écran, remise à zéro quand on change d'écran (la clé suit l'adresse). */
export function PanelCrash({ header, children }) {
  const { pathname } = useLocation()
  return <Crash key={pathname} scope="panel" header={header}>{children}</Crash>
}
