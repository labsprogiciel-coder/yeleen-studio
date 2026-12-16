import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { adsConsent, onAdsConsent, setAdsConsent } from '../lib/consent.js'
import { metaEnabled, pageView, urlChanged } from '../lib/metaPixel.js'

const PRIVACY = '/privacy#9-cookies-stockage-local-et-statistiques'

/**
 * Mesure publicitaire (Meta), sur toutes les pages : le bandeau « Accepter » / « Refuser » tant que ce navigateur n'a pas choisi (ou
 * quand on le rouvre : pied de page, menu du compte), et les pages vues du pixel à chaque changement d'adresse (parties tant que la
 * personne n'a pas refusé ; inscription et recharges seulement après « Accepter », voir lib/metaPixel.js). Sans VITE_META_PIXEL_ID,
 * rien n'est affiché. Les deux boutons ont le même poids : refuser est aussi simple qu'accepter, et ne change rien au service.
 */
export default function AdsConsent() {
  const { pathname, search, hash } = useLocation()
  const [open, setOpen] = useState(() => metaEnabled && adsConsent() === null)
  const [asked, setAsked] = useState(false) // rouvert à la demande : le focus va au bandeau
  const title = useRef(null)
  const back = useRef(null) // élément qui a rouvert le bandeau : le focus y revient après le choix

  useEffect(() => { if (metaEnabled) pageView(pathname) }, [pathname])
  useEffect(() => { if (metaEnabled) urlChanged() }, [search, hash]) // même page, autres paramètres : rien ne part avec eux
  useEffect(() => onAdsConsent((e) => {
    if (!metaEnabled) return
    if (e.type === 'open') { back.current = document.activeElement; setOpen(true); setAsked(true) }
    else if (e.type === 'change' && e.remote) { setOpen(false); setAsked(false) } // choisi dans un autre onglet
  }), [])
  useEffect(() => { if (open && asked) title.current?.focus() }, [open, asked])

  if (!metaEnabled || !open) return null
  const current = adsConsent()
  const choose = (choice) => {
    setAdsConsent(choice)
    setOpen(false)
    setAsked(false)
    if (back.current?.isConnected) back.current.focus()
    back.current = null
  }
  return (
    <section className="ads-consent" aria-labelledby="ads-consent-h">
      <h2 id="ads-consent-h" ref={title} tabIndex={-1}>Mesure publicitaire</h2>
      <p>
        Pour mesurer nos publicités, nous informons Meta (Facebook, Instagram) des pages que vous visitez. Avec votre accord, aussi de
        votre inscription et de vos recharges. Si vous refusez, plus rien ne part chez Meta, et le service reste le même.{' '}
        <Link to={PRIVACY}>En savoir plus</Link>
      </p>
      {current && <p className="ads-consent-now">Votre choix actuel : {current === 'granted' ? 'accepté' : 'refusé'}.</p>}
      <div className="ads-consent-act">
        <button type="button" onClick={() => choose('denied')}>Refuser</button>
        <button type="button" onClick={() => choose('granted')}>Accepter</button>
      </div>
    </section>
  )
}
