/** En-tête de section de l'accueil, le même partout : un titre, une ligne dessous, un bouton au plus (`children`). */
export default function SectionHead({ id, title, sub, children }) {
  return (
    <div className="sh">
      <div>
        <h2 id={id} className="disp">{title}</h2>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </div>
  )
}
