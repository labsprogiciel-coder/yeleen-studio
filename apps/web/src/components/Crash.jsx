import { Component, lazy, Suspense } from 'react'
import { useLocation } from 'react-router-dom'
import { reportError } from '../lib/sentry.js'
import { preloadFailed, recoverFromStaleBuild } from '../lib/staleBuild.js'

// En-têtes chargés seulement si un écran échoue : la page d'erreur garde la navigation sans alourdir le premier chargement.
const ShellHeader = lazy(() => import('./Headers.jsx').then((m) => ({ default: m.ShellHeader })))
const HomeHeader = lazy(() => import('./Headers.jsx').then((m) => ({ default: m.HomeHeader })))

const reload = () => location.reload()
const RELOAD_CANCELLED_MS = 4000 // rechargement annulé (« Quitter la page ? ») : l'écran d'erreur revient

/**
 * Erreur imprévue de l'interface, signalée à Sentry s'il est actif : recharger suffit le plus souvent.
 * - `scope="panel"` (un écran, voir `PanelCrash`) : l'en-tête et la navigation restent, le message prend la place de l'écran.
 * - sans `scope` (racine, main.jsx) : dernier recours, la page entière.
 */
export default class Crash extends Component {
  state = { failed: false, recovering: false }

  // Un import dynamique vient d'échouer : peut-être une ancienne version (onglet ouvert avant un déploiement). Rien n'est affiché
  // le temps de vérifier ; si une nouvelle version est en ligne, la page se recharge (lib/staleBuild.js), ce n'est pas une panne.
  static getDerivedStateFromError() { return { failed: true, recovering: preloadFailed() } }

  componentDidCatch(error, info) {
    recoverFromStaleBuild().then((reloading) => {
      if (reloading) {
        if (!this.gone) this.timer = setTimeout(() => this.setState({ recovering: false }), RELOAD_CANCELLED_MS)
        return
      }
      reportError(error, info?.componentStack)
      if (!this.gone && this.state.recovering) this.setState({ recovering: false })
    })
  }

  componentWillUnmount() { this.gone = true; clearTimeout(this.timer) }

  render() {
    if (!this.state.failed) return this.props.children
    if (this.state.recovering) return null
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
