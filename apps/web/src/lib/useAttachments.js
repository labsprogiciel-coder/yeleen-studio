import { useMemo, useRef, useState } from 'react'
import { attachmentTokens, resolveAttachments } from './mentions.js'
import { addAttachments, missingAssets, refLimits, refusalText, renumber, replaceAttachment, slotRefs } from './attachments.js'

const newId = () => crypto.randomUUID()

/**
 * Pièces jointes numérotées d'un panneau vidéo (« Références et montage », « Générateur de vidéos ») : ce qui est joint est ce qui est
 * envoyé, cité dans le texte par « @Image 1 ». L'état vit dans le composant qui appelle le hook : dans Cinéma, il survit au changement
 * d'outil ; dans le Générateur, il part avec le panneau (et ses plans).
 *
 * - `pool` / `adopt` : la bibliothèque et l'adoption des éléments de la Bibliothèque Qreativ (voir lib/assets.jsx), sans laquelle
 *   un élément choisi là serait introuvable par son identifiant ;
 * - `caps` : le modèle choisi ; `files` : les cases remplies du panneau (Seedance 2.5 : elles partent aussi en références et
 *   réduisent les plafonds, voir lib/attachments.js) ;
 * - `texts` : les textes à résoudre (les plans en vidéo, la description en image dans Cinéma) ; `onTexts(fn)` applique `fn` à chacun
 *   (une pièce retirée n'y reste pas citée, et les suivantes y suivent leur nouveau numéro : voir `renumber`) ;
 * - `cap` : plafonner à l'ajout (Générateur). Cinéma ne plafonne pas : il garde les vidéos pour Suite et Modifier, et l'excédent y est
 *   marqué « non utilisé » ;
 * - `toast` et `modelName` : le refus du surplus est annoncé (« Happy Wan prend 50 images au plus : 3 images non ajoutées. »).
 *
 * Rend { att, attached, ref, limits, slots, lost, attach, detach, purge, clear, replace } : `attached` les pièces libellées
 * (« Image 1 »), `ref` le résultat de `resolveAttachments` (rôles, textes réécrits, références à envoyer), `limits` les plafonds (null
 * sans références), `slots` les cases remplies qui partent en références avec leur numéro (Seedance 2.5, voir `slotRefs`), `lost` les
 * numéros des pièces dont l'asset a disparu de la bibliothèque (['Image 1']) ; `purge()` les retire pour de bon.
 */
export default function useAttachments({ pool, adopt, caps, texts, onTexts, files = {}, cap = false, toast, modelName }) {
  const [att, setAtt] = useState([])
  const cur = useRef(att) // l'état le plus récent, pour deux ajouts dans le même rendu
  cur.current = att
  // Numéros de toutes les pièces, introuvables comprises : elles gardent leur place, et les suivantes leur numéro.
  const tokens = useMemo(() => attachmentTokens(att, pool), [att, pool])
  const attached = useMemo(() => tokens.filter((x) => !x.missing).map(({ id, asset, token }) => ({ id, asset, token })), [tokens])
  const lost = useMemo(() => tokens.filter((x) => x.missing).map((x) => x.token), [tokens])
  const limits = refLimits(caps, files)
  // Les rôles suivent les plafonds réduits par les cases remplies : le surplus est « non utilisé » et ne part pas.
  const rcaps = limits && (limits.images !== caps.references.images || limits.audios !== caps.references.audios) ? { ...caps, references: limits } : caps
  const slots = slotRefs(caps, files, attached, lost)
  const ref = resolveAttachments({ attached, texts, caps: rcaps, cited: slots.filter((x) => x.token) })

  /** Les numéros citables d'une liste de pièces : les pièces (introuvables comprises) puis les cases remplies (« Image 4 »). */
  const numbered = (list) => {
    const all = attachmentTokens(list, pool)
    const cases = slotRefs(caps, files, all.filter((x) => !x.missing), all.filter((x) => x.missing).map((x) => x.token))
    return [...all, ...cases.filter((x) => x.token).map((x) => ({ id: `case-${x.slot}`, token: x.token }))]
  }
  /** Remplace les pièces jointes et fait suivre aux citations leur nouveau numéro, dans tous les textes (voir `renumber`). */
  const commit = (next) => {
    const before = numbered(cur.current)
    cur.current = next
    setAtt(next)
    const after = numbered(next)
    if (before.some((x, i) => x.id !== after[i]?.id || x.token !== after[i]?.token)) onTexts((t) => renumber(t, before, after))
  }
  const drop = (keep) => commit(cur.current.filter(keep))
  const attach = (list) => {
    adopt(list.filter((a) => a.source === 'yeleen')) // les éléments de la Bibliothèque Qreativ se joignent comme les autres références
    const { att: next, refused } = addAttachments(cur.current, list, cap ? caps : null, newId, files, missingAssets(cur.current, pool))
    commit(next) // une image jointe prend « Image 4 » : l'image de départ citée « @Image 4 » devient « @Image 5 »
    const why = cap ? refusalText(refused, caps, modelName, files) : ''
    if (why) toast?.(why)
    return next
  }
  const detach = (id) => drop((y) => y.id !== id) // une pièce retirée ne reste pas citée, les suivantes changent de numéro
  /** Retire les pièces introuvables : leurs citations disparaissent, les suivantes changent de numéro. */
  const purge = () => { const gone = missingAssets(cur.current, pool); drop((y) => !gone.includes(y)) }
  const clear = () => { cur.current = []; setAtt([]) }
  /** Échange l'asset d'une pièce sans changer sa place ni son numéro (« Refaire » une image de référence). */
  const replace = (id, asset) => {
    if (asset.source === 'yeleen') adopt([asset])
    cur.current = replaceAttachment(cur.current, id, asset)
    setAtt(cur.current)
  }
  return { att, attached, ref, limits, slots, lost, attach, detach, purge, clear, replace }
}
