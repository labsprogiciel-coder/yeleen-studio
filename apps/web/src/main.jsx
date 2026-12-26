import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import Crash from './components/Crash.jsx'
import { BootEnd } from './components/RouteFallback.jsx'
import { AuthProvider } from './lib/auth.jsx'
import './styles/global.css'
import { captureTouch } from './lib/share.js'
import { captureClick } from './lib/metaPixel.js'
import { watchStaleBuild } from './lib/staleBuild.js'

captureTouch() // première source du visiteur (utm_*, ref), avant que la connexion ne change l'adresse
watchStaleBuild() // onglet ouvert avant un déploiement : rechargé une fois si un écran échoue et qu'une nouvelle version est en ligne
captureClick() // dernier clic publicitaire Meta (`fbclid`), gardé ici ; il ne part nulle part sans accord (lib/metaPixel.js)

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Crash>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </Crash>
    <BootEnd />
  </React.StrictMode>,
)
