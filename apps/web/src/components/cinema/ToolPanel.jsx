import Icon from '../../lib/icons.jsx'
import useTabKeys from '../../lib/useTabKeys.js'
import { LISTED, TAB_LABEL, TOOLS, toolById } from './tools.js'
import FormatList from './FormatList.jsx'

/**
 * Panneau gauche : les onglets (Image, Vidéo, Audio, Outils), puis la liste de l'onglet, ou l'outil ouvert avec son en-tête (retour à
 * la liste) et son formulaire (`children`). Les modèles se choisissent dans la zone principale (onglet Modèles) : l'onglet « Modèles »
 * ne paraît ici que lorsqu'un modèle y est ouvert, pour son formulaire. L'onglet Outils ne liste que deux outils (OUTILS_LIST) ; un
 * autre outil vidéo ouvert par son identifiant (vidéo à refaire, idée de l'accueil) garde son en-tête et son formulaire.
 * L'onglet Vidéo liste les formats de projet (FormatList) : `goal` est le format choisi, `onGoal(id)` le choisit ; sur téléphone
 * (`phone`), `guide` (le parcours guidé du format choisi) remplace la liste. Un format ouvert remplace ce panneau (pages/Cinema.jsx).
 */
export default function ToolPanel({ tab, onTab, tool, onTool, onTemplates, goal, onGoal, phone = false, guide = null, children }) {
  const onTabKeys = useTabKeys()
  const tabs = Object.keys(TOOLS).filter((t) => t !== 'recipe' || tab === 'recipe')
  const open = tool ? toolById(tool) : null
  return (
    <aside className="cx-panel" id="cx-outils" aria-label="Panneau de création" tabIndex={-1}>
      <div className={`cx-tabs${tabs.length > 4 ? ' is-5' : ''}`} role="tablist" aria-label="Type de création" onKeyDown={onTabKeys}>
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" id={`cx-tab-${t}`} aria-selected={tab === t} aria-controls="cx-tool" tabIndex={tab === t ? 0 : -1} onClick={() => onTab(t)}>{TAB_LABEL[t]}</button>
        ))}
      </div>

      <div className="cx-tool" id="cx-tool" role="tabpanel" aria-labelledby={`cx-tab-${tab}`}>
        {open ? (
          <>
            <div className={`cx-head cx-head-${tab}`}>
              <div>
                <button type="button" className="cx-back" onClick={() => onTool(null)}><Icon name="chevL" size={14} />{TAB_LABEL[tab]}</button>
                <h2>{open.title}</h2>
              </div>
              {tab === 'outils' && (
                <button type="button" className="cx-tpl" onClick={onTemplates}><Icon name="layers" size={18} />Modèles</button>
              )}
            </div>
            {children}
          </>
        ) : tab === 'video' ? (
          guide ?? <FormatList goal={goal} phone={phone} onPick={onGoal} />
        ) : (
          <ul className="cx-list" aria-label={`Liste : ${TAB_LABEL[tab]}`}>
            {LISTED[tab].map((t) => (
              <li key={t.id}>
                <button type="button" data-tool={t.id} onClick={() => onTool(t.id)}>
                  {t.thumb ? <img className="cx-li-ic img" src={t.thumb} alt="" /> : <span className={`cx-li-ic ${tab}`}><Icon name={t.icon} size={20} /></span>}
                  <span><b>{t.title}</b><small>{t.brief ?? t.desc}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}
