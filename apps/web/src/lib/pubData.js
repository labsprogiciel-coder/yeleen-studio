/**
 * Données d'une pub produit (`kind: 'pub'`, voir lib/productions.js) : une vidéo de quelques secondes, refaite en plusieurs versions (A, B,
 * C…). Pur (ni React ni DOM) : testé sous Node (test/pubData.test.js). `normalizePub` est une copie de celle de l'API
 * (apps/api/src/productions.js), voulue : les deux doivent rester d'accord, à l'octet près (le test les compare).
 */
import { CLIP_SECONDS, clipSeconds } from '@studio/catalog/episodes'
import { PUB_STYLES, pubStyleId } from '@studio/catalog/stills'
import { PUB } from '../components/project/examples.js'
import { FACELESS_LIMITS, fileIds } from './facelessData.js'
import { ids, isObject, oneOf, text } from './productionShape.js'

/** Longueurs maximales : celles de la vidéo faceless (et de l'API). */
export const PUB_LIMITS = FACELESS_LIMITS
/** Durées d'un clip et cadres, le premier par défaut : vertical, pour le téléphone. */
export const PUB_FORMAT = { seconds: CLIP_SECONDS, ratio: ['9:16', '1:1', '16:9'] }

/**
 * { format: { seconds, ratio }, style, season: [{ id, title ≤ 70, summary ≤ BRIEF_CHARS (la demande), files? (les photos du produit), carried?
 * (true : photos reprises d'une autre version, pas encore touchées), style? (le sien : deux versions peuvent avoir le leur) }] (20 versions au plus) }.
 */
export function normalizePub(v) {
  const d = isObject(v) ? v : {}
  const f = isObject(d.format) ? d.format : {}
  return {
    format: { seconds: clipSeconds(f.seconds, 'pub'), ratio: oneOf(f.ratio, PUB_FORMAT.ratio, PUB_FORMAT.ratio[0]) },
    style: pubStyleId(d.style) ?? PUB_STYLES[0],
    season: ids((Array.isArray(d.season) ? d.season.filter(isObject).slice(0, PUB_LIMITS.season) : []).map((e) => {
      const files = fileIds(e.files, PUB_LIMITS.files) // gardés seulement s'il y en a
      return { id: e.id, title: text(e.title, PUB_LIMITS.episodeTitle), summary: text(e.summary, PUB_LIMITS.episodeSummary, { lines: true }), ...(files.length ? { files, ...(e.carried === true ? { carried: true } : {}) } : {}), ...(pubStyleId(e.style) ? { style: pubStyleId(e.style) } : {}) }
    }), 24, (i) => `ep${i + 1}`),
  }
}

/** Le style choisi : nom, pastille, décor du lecteur. */
export const pubStyle = (id) => PUB.styles.find((s) => s.id === id) ?? PUB.styles[0]
/** Nom affiché : celui du projet, sinon « Pub ». */
export const pubName = (title) => String(title ?? '').trim() || 'Pub'
