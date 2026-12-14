import { useEffect, useRef, useState } from 'react'
import Icon from '../../lib/icons.jsx'
import { mentionParts } from '../../lib/projectKit.js'
import Section from './Section.jsx'
import '../../styles/chrome.css' // .sr-only
import '../../styles/project-kit.css'

/** Copie de secours (page non sécurisée, presse-papiers refusé) : zone de texte cachée et `execCommand('copy')`. */
function legacyCopy(text) {
  if (typeof document === 'undefined') return false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0'
  const back = document.activeElement
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  ta.remove()
  back?.focus?.({ preventScroll: true })
  return ok
}

/**
 * Prompt d'une unité (« Prompt de l'épisode 1 ») en lecture : les mentions @ sont surlignées (lib/projectKit.js `mentionParts` ;
 * `known` limite le surlignage aux références connues). Bouton « Copier » (presse-papiers, sinon copie de secours ; « Copié » ou « Copie impossible » deux secondes, annoncé aux
 * lecteurs d'écran ; `onCopy(texte, ok)`),
 * lien d'action en pied (« Modifier dans Émission ») avec une méta facultative à gauche. Unité pas prête : `emptyText` atténué,
 * sans bouton Copier. `children` : en fin de section, sous le lien (par ex. les champs d'un épisode, repliés). Pour éditer le prompt,
 * voir components/MentionTextarea.jsx.
 *
 * <PromptBox title="Prompt de l'épisode 1" text={prompt} edit={{ label: 'Modifier dans Émission', onClick: toConcept }} />
 */
export default function PromptBox({ title, text = '', ready = true, emptyText = 'Pas encore de prompt.', known = null, onCopy, edit, meta, children }) {
  const [copied, setCopied] = useState('') // '' | 'ok' | 'fail'
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => { setCopied('') }, [text])

  const copy = async () => {
    // Presse-papiers absent ou refusé (page http, permission, iframe) : copie de secours, puis « Copie impossible » si elle échoue.
    let ok = false
    try { await navigator.clipboard.writeText(text); ok = true } catch { ok = legacyCopy(text) }
    onCopy?.(text, ok)
    setCopied(ok ? 'ok' : 'fail')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(''), ok ? 2000 : 4000)
  }

  const show = ready && text
  const action = show ? (
    <button type="button" className={`pk-copy${copied === 'ok' ? ' done' : copied === 'fail' ? ' fail' : ''}`} onClick={copy}>
      <Icon name={copied === 'ok' ? 'check' : 'copy'} size={14} />{copied === 'ok' ? 'Copié' : copied === 'fail' ? 'Copie impossible' : 'Copier'}
    </button>
  ) : null

  return (
    <Section title={title} action={action}>
      <div className={`pk-box${show ? '' : ' muted'}`}>
        {show ? mentionParts(text, known).map((p, i) => (p.mention ? <mark key={i}>{p.text}</mark> : p.text)) : emptyText}
      </div>
      <span className="sr-only" role="status">{copied === 'ok' ? 'Prompt copié' : copied === 'fail' ? 'Copie impossible : sélectionne le texte pour le copier' : ''}</span>
      {(edit || meta) && (
        <div className="pk-links">
          {meta && <span className="pk-meta">{meta}</span>}
          {edit && <button type="button" className="pk-link" onClick={edit.onClick}>{edit.label}</button>}
        </div>
      )}
      {children}
    </Section>
  )
}
