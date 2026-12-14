import { PodcastPanel, PodcastStage, usePodcastProject } from './PodcastProject.jsx'

/**
 * Exemple d'assemblage du kit hors de toute page : le podcast « Le Grin » (données de examples.js), panneau et scène côte à côte
 * dans une simple boîte flexible. En production, Cinéma pose PodcastProject dans sa propre mise en page (pages/Cinema.jsx).
 * Les actions payantes affichent le message « arrive bientôt » ; Télécharger et Partager ne font rien ici.
 */
export default function PodcastExample({ onBack }) {
  const project = usePodcastProject()
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, height: '100%' }}>
      {/* minWidth 0 : la colonne garde sa largeur d'une étape à l'autre (sans elle, le min-content des textes en nowrap la pilote). */}
      <div style={{ flex: '1 1 340px', maxWidth: 380, minWidth: 0, minHeight: 0, height: '100%' }}>
        <PodcastPanel project={project} onBack={onBack} />
      </div>
      <PodcastStage project={project} as="main" style={{ flex: '999 1 480px' }} onDownload={() => {}} onShare={() => {}} />
    </div>
  )
}
