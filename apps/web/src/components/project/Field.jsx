import { useId } from 'react'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/**
 * Champ de texte du panneau projet : vrai <label> (en petites capitales comme un titre de section, ou `hideLabel` : lu par les
 * lecteurs d'écran seulement), champ d'une ligne ou zone de texte (`multiline`), longueur bornée (`maxLength`).
 * `counter` : compteur « 120/600 » visible (ignoré par les lecteurs d'écran, qui annoncent déjà la limite du champ).
 * Contrôlé : `onChange(texte)`. Les autres attributs (placeholder, autoComplete…) passent au champ.
 *
 * <Field label="Nom de l'émission" value={title} onChange={setTitle} maxLength={80} placeholder="Ex. Le Grin" />
 */
export default function Field({ label, hideLabel = false, value = '', onChange, maxLength, multiline = false, rows = 4, counter = false, hint, className = '', ...rest }) {
  const id = useId()
  const Tag = multiline ? 'textarea' : 'input'
  return (
    <div className={`pk-field${className ? ` ${className}` : ''}`}>
      <div className={`pk-field-head${hideLabel && !counter ? ' sr-only' : ''}`}>
        <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
        {counter && maxLength && <span className="pk-meta" aria-hidden="true">{value.length}/{maxLength}</span>}
      </div>
      <Tag id={id} className="pk-input" value={value} maxLength={maxLength} rows={multiline ? rows : undefined} type={multiline ? undefined : 'text'}
        aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange?.(e.target.value)} {...rest} />
      {hint && <small id={`${id}-hint`} className="pk-hint">{hint}</small>}
    </div>
  )
}
