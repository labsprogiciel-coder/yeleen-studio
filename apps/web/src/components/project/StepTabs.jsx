import useTabKeys from '../../lib/useTabKeys.js'
import '../../styles/project-kit.css'

/**
 * Onglets des étapes d'un projet (Émission / Animateurs / Épisodes / Montage…) : libellés courts dans une pilule.
 * Modèle ARIA tablist : ← → Début Fin activent l'onglet voisin (lib/useTabKeys.js). `idBase` relie chaque onglet
 * au panneau `${idBase}-panel` (aria-controls) ; ProjectPanel le fournit.
 *
 * <StepTabs steps={[{ key: 'concept', label: 'Émission' }, …]} value={step} onChange={setStep} label="Étapes du podcast" idBase={id} />
 */
export default function StepTabs({ steps, value, onChange, label, idBase }) {
  const onKeyDown = useTabKeys()
  return (
    <div className="pk-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {steps.map((st) => {
        const on = st.key === value
        return (
          <button key={st.key} id={idBase ? `${idBase}-tab-${st.key}` : undefined} type="button" role="tab" className="pk-tab" aria-selected={on} aria-controls={idBase ? `${idBase}-panel` : undefined} tabIndex={on ? 0 : -1} title={st.label} onClick={() => onChange(st.key)}>
            {st.label}
          </button>
        )
      })}
    </div>
  )
}
