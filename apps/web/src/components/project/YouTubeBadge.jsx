/**
 * Le logo YouTube (rectangle rouge, triangle blanc), décoratif : le texte voisin dit déjà « YouTube » ou le format. Sans feuille de
 * style : le studio (liste des formats, parcours guidé) l'importe sans charger le kit projet (project-kit.css arrive avec le projet).
 */
export default function YouTubeBadge({ width = 26, height = 18 }) {
  return (
    <svg width={width} height={height} viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#ff0000" /><path d="M11 6l7 4-7 4z" fill="#fff" /></svg>
  )
}
