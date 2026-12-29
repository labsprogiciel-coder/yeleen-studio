import { Link } from 'react-router-dom'
import { useAuthState } from '../lib/auth.jsx'
import { features } from '../lib/features.js'
import { CONTACT, SOCIALS } from '../lib/contact.js'
import { openAdsConsent } from '../lib/consent.js'
import { metaEnabled } from '../lib/metaPixel.js'
import { operatorsText, topupOperators } from '../lib/topups.js'
import { OPERATOR_LOGOS } from './OperatorLogos.jsx'
import lockup from '../assets/brand/qreativ-lockup-horizontal-reversed.svg'
import '../styles/footer.css'

// Opérateurs des pays ouverts à la recharge (même règle que la fenêtre de recharge).
const OPS = topupOperators(import.meta.env.VITE_TOPUP_COUNTRIES)
const PAY = operatorsText(OPS)

/** Lien vers une section de l'accueil : ancre sur place depuis l'accueil, retour à l'accueil (sans recharger) ailleurs. */
function At({ home, id, ...rest }) {
  return home ? <a href={`#${id}`} {...rest} /> : <Link to={`/#${id}`} {...rest} />
}

/** Bande de formes abstraites, sur toute la largeur : halos de la charte, ondes et un cauri stylisé. */
function Strip() {
  return (
    <div className="sf-strip" aria-hidden="true">
      <svg viewBox="0 0 1200 180" preserveAspectRatio="xMidYMax slice" width="100%" height="100%" focusable="false">
        <defs>
          <radialGradient id="sf-g1"><stop offset="0" stopColor="#ff5a1f" /><stop offset="1" stopColor="#ff5a1f" stopOpacity="0" /></radialGradient>
          <radialGradient id="sf-g2"><stop offset="0" stopColor="#2b3bff" /><stop offset="1" stopColor="#2b3bff" stopOpacity="0" /></radialGradient>
          <radialGradient id="sf-g3"><stop offset="0" stopColor="#b48cff" /><stop offset="1" stopColor="#b48cff" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx="180" cy="150" r="170" fill="url(#sf-g1)" opacity=".75" />
        <circle cx="560" cy="170" r="210" fill="url(#sf-g2)" opacity=".7" />
        <circle cx="900" cy="130" r="160" fill="url(#sf-g3)" opacity=".6" />
        <circle cx="1120" cy="180" r="190" fill="url(#sf-g1)" opacity=".6" />
        <g fill="none" stroke="#eef1f6" strokeOpacity=".22" strokeWidth="1.5">
          <path d="M0 120 C150 60 300 170 450 110 S750 40 900 100 S1100 160 1200 90" />
          <path d="M0 145 C150 85 300 195 450 135 S750 65 900 125 S1100 185 1200 115" />
          <path d="M0 170 C150 110 300 220 450 160 S750 90 900 150 S1100 210 1200 140" />
        </g>
        <g fill="#ff5a1f"><circle cx="330" cy="70" r="7" /><circle cx="770" cy="52" r="5" /></g>
        <g fill="none" stroke="#eef1f6" strokeOpacity=".5" strokeWidth="2"><circle cx="1010" cy="60" r="14" /><rect x="96" y="40" width="26" height="26" rx="7" transform="rotate(18 109 53)" /></g>
        <g transform="translate(640 88) rotate(-24)"><ellipse rx="34" ry="22" fill="#eef1f6" fillOpacity=".9" /><path d="M-22 0 Q0 -5 22 0" stroke="#3a1456" strokeWidth="3" fill="none" strokeLinecap="round" /></g>
      </svg>
    </div>
  )
}

/** Pied de page public (accueil, /terms, /privacy) : un aplat sombre pleine largeur. `home` : les ancres de l'accueil restent sur place ; ailleurs, elles y ramènent. */
export default function SiteFooter({ home = false }) {
  const { signedIn } = useAuthState()
  return (
    <footer className="sf">
      <div className="sf-in">
        <div className="sf-top">
          <div className="sf-brand">
            <img className="sf-logo" src={lockup} alt="Qreativ" width="165" height="34" />
            <p>Le studio IA des créateurs de contenu et des petits studios : images, vidéos et son, au même endroit.</p>
            {/* Seuls les réseaux renseignés à la construction : jamais une icône qui mène nulle part. */}
            {SOCIALS.length > 0 && (
              <ul className="sf-soc" aria-label="Réseaux sociaux">
                {SOCIALS.map((n) => (
                  <li key={n.name}>
                    <a href={n.href} target="_blank" rel="noopener noreferrer" aria-label={`${n.name} (nouvel onglet)`} title={n.name}>
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path fill="currentColor" d={n.path} /></svg>
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <div className="sf-pay">
              <span className="sf-ops" aria-hidden="true">
                {OPS.map((o) => <i key={o} className={`sf-op sf-op-${o}`}>{OPERATOR_LOGOS[o]}</i>)}
              </span>
              <span>Paiement par {PAY}</span>
            </div>
          </div>
          <nav className="sf-cols" aria-label="Pied de page">
            {/* Sans page d'accueil (drapeau `home` éteint), « / » mène au studio, donc à la connexion : pas de liens vers ses sections. */}
            {features.home && (
              <div>
                <h2>Produit</h2>
                <At home={home} id="originals">Originals</At>
                <At home={home} id="modeles">Modèles</At>
                <At home={home} id="tarifs">Tarifs</At>
              </div>
            )}
            <div>
              <h2>Aide</h2>
              {features.home && <At home={home} id="faq">Questions</At>}
              {CONTACT.email && <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>}
              {CONTACT.whatsapp && <a href={`https://wa.me/${CONTACT.whatsapp}`} target="_blank" rel="noopener noreferrer">WhatsApp Business<span className="sr-only"> (nouvel onglet)</span></a>}
              {signedIn
                ? <Link to="/cinema">Ouvrir le studio</Link>
                : <><Link to="/sign-up">Créer un compte</Link><Link to="/sign-in">Connexion</Link></>}
            </div>
            <div>
              <h2>Légal</h2>
              <Link to="/terms">Conditions générales</Link>
              <Link to="/privacy">Confidentialité</Link>
              {metaEnabled && <button type="button" className="sf-link" onClick={openAdsConsent}>Gérer les cookies</button>}
              <Link to="/terms#mentions-legales">Mentions légales</Link>
            </div>
          </nav>
        </div>
      </div>
      <Strip />
      <div className="sf-in">
        <div className="sf-bar">
          <small>© {new Date().getFullYear()} Qreativ · édité par PROGICIEL LABS, Ouagadougou, Burkina Faso</small>
          <small>Cauri : <a href="https://www.vecteezy.com" target="_blank" rel="noopener noreferrer">Vecteezy.com<span className="sr-only"> (nouvel onglet)</span></a></small>
        </div>
      </div>
    </footer>
  )
}
