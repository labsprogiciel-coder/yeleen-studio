import Icon from '../../lib/icons.jsx'
import useTabKeys from '../../lib/useTabKeys.js'
import { isProject } from '../../lib/cinemaTools.js'
import { TAB_LABEL, TOOLS, toolById } from './tools.js'

/**
 * Panneau gauche : les onglets (Image, Vidéo…), puis la liste des outils de l'onglet, ou l'outil ouvert avec son en-tête (retour aux
 * outils) et son formulaire (`children`). Les modèles se choisissent dans la zone principale (onglet Modèles) : l'onglet « Modèles » ne
 * paraît ici que lorsqu'un modèle y est ouvert, pour son formulaire. Les formats de projet (drapeau `projects`, ex. Podcast YouTube)
 * ouvrent la liste, séparés des outils par un filet ; ouverts, ils remplacent ce panneau (pages/Cinema.jsx).
 */
export default function ToolPanel({ tab, onTab, tool, onTool, onTemplates, children }) {
  const onTabKeys = useTabKeys()
  const tabs = Object.keys(TOOLS).filter((t) => t !== 'recipe' || tab === 'recipe')
  const open = tool ? toolById(tool) : null
  return (
    <aside className="cx-panel" id="cx-outils" aria-label="Outils" tabIndex={-1}>
      <div className="cx-tabs" role="tablist" aria-label="Type de création" onKeyDown={onTabKeys}>
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" id={`cx-tab-${t}`} aria-selected={tab === t} aria-controls="cx-tool" tabIndex={tab === t ? 0 : -1} onClick={() => onTab(t)}>{TAB_LABEL[t]}</button>
        ))}
      </div>

      <div className="cx-tool" id="cx-tool" role="tabpanel" aria-labelledby={`cx-tab-${tab}`}>
        {open ? (
          <>
            <div className={`cx-head cx-head-${tab}`}>
              <div>
                <button type="button" className="cx-back" onClick={() => onTool(null)}><Icon name="chevL" size={14} />Outils</button>
                <h2>{open.title}</h2>
              </div>
              {tab === 'video' && (
                <button type="button" className="cx-tpl" onClick={onTemplates}><Icon name="layers" size={18} />Modèles</button>
              )}
            </div>
            {children}
          </>
        ) : (
          <ul className="cx-list" aria-label={`Outils ${TAB_LABEL[tab]}`}>
            {TOOLS[tab].map((t, i, list) => (
              <li key={t.id} className={isProject(t) && !isProject(list[i + 1]) && i + 1 < list.length ? 'cx-li-sep' : undefined}>
                <button type="button" data-tool={t.id} onClick={() => onTool(t.id)}>
                  {t.thumb ? <img className="cx-li-ic img" src={t.thumb} alt="" /> : <span className={`cx-li-ic ${tab}`}><Icon name={t.icon} size={20} /></span>}
                  <span><b>{t.title}</b><small>{t.desc}</small></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}
