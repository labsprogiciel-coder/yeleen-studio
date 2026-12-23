import Icon from '../../lib/icons.jsx'
import useTabKeys from '../../lib/useTabKeys.js'
import { toolGroups } from '../../lib/cinemaTools.js'
import { LISTED, MAKES, TAB_LABEL, TOOLS, toolById } from './tools.js'
import FormatList from './FormatList.jsx'
import ListGroup from './ListGroup.jsx'

/**
 * Panneau gauche : les onglets (Image, Vidéo, Audio, Outils), puis la liste de l'onglet, ou l'outil ouvert avec son en-tête (retour à
 * la liste) et son formulaire (`children`). Les modèles se choisissent dans la zone principale (onglet Modèles) : l'onglet « Modèles »
 * ne paraît ici que lorsqu'un modèle y est ouvert, pour son formulaire. L'onglet Outils ne liste que deux outils (OUTILS_LIST) ; un
 * autre outil vidéo ouvert par son identifiant (vidéo à refaire, idée de l'accueil) garde son en-tête et son formulaire.
 * L'onglet Vidéo liste les formats de projet (FormatList) : `onFormat(id)` ouvre celui touché, comme un outil des autres onglets ;
 * son panneau de projet remplace alors ce panneau (pages/Cinema.jsx). Les autres listes sont en deux groupes, « Créer » et
 * « Retoucher » (lib/cinemaTools.js `toolGroups`).
 * `head` : l'en-tête d'un écran d'outil image ou vidéo (ToolHead.jsx) à la place des onglets et du titre.
 * Absent (`undefined`) : le panneau d'avant (listes, audio, modèles).
 */
export default function ToolPanel({ tab, onTab, tool, onTool, onTemplates, onFormat, head, children }) {
  const onTabKeys = useTabKeys()
  const tabs = Object.keys(TOOLS).filter((t) => t !== 'recipe' || tab === 'recipe')
  const open = tool ? toolById(tool) : null
  const bare = head !== undefined
  // `children` garde la même place avec ou sans `head` : passer par « Modèles » ne vide pas le formulaire de l'outil ouvert.
  return (
    <aside className={`cx-panel${bare ? ' is-ot' : ''}`} id="cx-outils" aria-label="Panneau de création" tabIndex={-1}>
      {bare ? head : (
      <div className={`cx-tabs${tabs.length > 4 ? ' is-5' : ''}`} role="tablist" aria-label="Type de création" onKeyDown={onTabKeys}>
        {tabs.map((t) => (
          <button key={t} type="button" role="tab" id={`cx-tab-${t}`} aria-selected={tab === t} aria-controls="cx-tool" tabIndex={tab === t ? 0 : -1} onClick={() => onTab(t)}>{TAB_LABEL[t]}</button>
        ))}
      </div>
      )}

      <div className="cx-tool" id="cx-tool" {...(bare ? {} : { role: 'tabpanel', 'aria-labelledby': `cx-tab-${tab}` })}>
        {open ? (
          <>
            {!bare && <div className={`cx-head cx-head-${tab}`}>
              <div>
                <button type="button" className="cx-back" onClick={() => onTool(null)}><Icon name="chevL" size={14} />{TAB_LABEL[tab]}</button>
                <h2>{open.title}</h2>
              </div>
              {tab === 'outils' && (
                <button type="button" className="cx-tpl" onClick={onTemplates}><Icon name="layers" size={18} />Modèles</button>
              )}
            </div>}
            {children}
          </>
        ) : tab === 'video' ? (
          <FormatList onPick={onFormat} />
        ) : (
          toolGroups(LISTED[tab], MAKES).map((g) => (
            <ListGroup key={g.id} title={g.title} label={`Liste : ${TAB_LABEL[tab]}`}>
              {g.items.map((t) => (
                <li key={t.id}>
                  <button type="button" data-tool={t.id} onClick={() => onTool(t.id)}>
                    {t.thumb ? <img className="cx-li-ic img" src={t.thumb} alt="" /> : <span className={`cx-li-ic ${tab}`}><Icon name={t.icon} size={20} /></span>}
                    <span><b>{t.title}</b><small>{t.brief ?? t.desc}</small></span>
                  </button>
                </li>
              ))}
            </ListGroup>
          ))
        )}
      </div>
    </aside>
  )
}
