import { useId } from 'react'

/**
 * Un groupe d'une liste du panneau de création : son titre, puis ses lignes (`<li>`). Sans `title` (liste d'un seul groupe), la liste
 * est nommée par `label`.
 */
export default function ListGroup({ title, label, className = '', children }) {
  const id = useId()
  return (
    <section className="cx-group">
      {title && <h3 id={id}>{title}</h3>}
      <ul className={`cx-list${className ? ` ${className}` : ''}`} aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label}>{children}</ul>
    </section>
  )
}
