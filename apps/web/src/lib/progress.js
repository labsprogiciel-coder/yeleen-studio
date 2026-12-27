/**
 * Pourcentage d'une génération en cours. Les fournisseurs n'en donnent presque jamais : c'est une estimation, d'après la durée habituelle
 * du modèle. Elle avance régulièrement jusqu'à 90 %, ralentit ensuite si le rendu dure plus longtemps, ne recule pas et ne dit
 * jamais 100 % : seul le résultat le dit. Module sans React, testé par test/progress.test.js.
 */

const TYPICAL_MS = { image: 16_000, video: 90_000, audio: 8_000 }
// Durées médianes mesurées sur nos rendus (décembre 2026) : 46 pour Happy Wan, 2 pour Kling 4.5. Les autres vidéos : la durée générale.
const MODEL_MS = { 'happy-wan': 300_000, 'kling-4-5': 120_000 }
const MERGE_MS = 30_000 // assemblage des clips ou des images

/** Durée habituelle (ms) d'une génération de ce type (`image`, `video`, `audio`), avec ce modèle s'il a été mesuré. */
export const typicalMs = (kind, modelId) => (kind === 'video' && MODEL_MS[modelId]) || TYPICAL_MS[kind] || TYPICAL_MS.video

/** Avancement estimé (0 à 99) après `ms`, pour une génération qui dure d'habitude `typical`. */
export function estimate(ms, typical) {
  const t = Math.max(0, Number(ms) || 0) / typical
  return t <= 1 ? 90 * t : 90 + 9 * (1 - Math.exp(1 - t))
}

/** Dernier pourcentage donné par le fournisseur dans ses messages (« 42 % »), ou null. */
export function reportedPercent(logs) {
  const n = (logs ?? []).map((m) => /^(\d+(?:\.\d+)?) %$/.exec(m)?.[1]).filter(Boolean).at(-1)
  return n == null ? null : Math.min(99, Number(n))
}

/**
 * Génération réelle en cours, avec son avancement : `reported` (celui du fournisseur, s'il en donne un), sinon l'estimation. Acceptée déjà en
 * cours (Runware), elle n'a pas encore de début : c'est maintenant.
 */
export function liveProgress(job, now) {
  const startedAt = job.startedAt ?? now
  return { ...job, startedAt, progress: Math.max(job.progress ?? 0, job.reported ?? estimate(now - startedAt, job.duration)) }
}

/** « 64 % », arrondi en dessous ; '' sans avancement connu. */
export const percentText = (p) => (p == null ? '' : `${Math.floor(p)}\u00a0%`)

const ACTIVE = ['pending', 'queued', 'running']
// Part faite (0 à 1) d'un clip ou d'un assemblage : `age` (ms) est donné par le serveur, `since` le temps passé depuis cette lecture.
const share = (x, typical, since) => {
  if (ACTIVE.includes(x.status)) return estimate((x.age ?? 0) + since, typical) / 100
  return x.status === 'todo' || x.status === 'waiting' ? 0 : 1
}
const mean = (xs, f) => xs.reduce((n, x) => n + f(x), 0) / xs.length

/**
 * Avancement (0 à 99) d'un épisode en cours : ses clips, ou ses images et ses voix, comptent pour 90 % et l'assemblage pour le reste ; un
 * clip seul, sans assemblage, compte pour tout. Une séquence refaite (`redo`) : elle seule compte. null hors génération, ou tant que le
 * serveur n'a pas dit où elle en est (`readAt` : moment de la lecture, posé par `readEpisode`). `floor` : ce qui a déjà été montré.
 */
export function episodePercent(e, now = Date.now()) {
  if (!['busy', 'assembling'].includes(e?.status) || !e.readAt) return null
  const since = Math.max(0, now - e.readAt)
  const merges = e.merges ?? []
  const { images, voices, parts } = e
  let made
  const shown = parts?.filter((x) => e.redo == null || x.index === e.redo)
  if (images?.total > 0 && voices?.total > 0) made = Math.min(1, (images.done + (images.replaced ?? 0) + voices.done) / (images.total + voices.total))
  else if (parts?.some((x) => ACTIVE.includes(x.status) && x.age == null)) return null // API d'avant : âge inconnu
  else if (shown?.length) made = mean(shown, (x) => share(x, typicalMs('video', e.run?.model), since))
  else return null
  if (e.status === 'assembling') made = 1
  const p = merges.length ? 90 * made + 10 * mean(merges, (x) => share(x, MERGE_MS, since)) : 100 * made
  return Math.min(99, Math.max(e.floor ?? 0, p))
}

/** « 64 % » d'un clip en cours (une séquence), estimé comme `episodePercent` ; '' s'il ne l'est pas, ou d'âge inconnu. */
export const partPercent = (e, part, now = Date.now()) => (!e?.readAt || !ACTIVE.includes(part.status) || part.age == null ? ''
  : percentText(100 * share(part, typicalMs('video', e.run?.model), Math.max(0, now - e.readAt))))

const sameRun = (a, b) => a?.run?.id === b?.run?.id && a?.requestId === b?.requestId
/**
 * Épisode lu maintenant (`now`), après sa lecture précédente `was` : une réponse lente ou un assemblage relancé ne fait pas reculer le
 * pourcentage d'une même demande.
 */
export const readEpisode = (e, was, now = Date.now()) => ({ ...e, readAt: now, floor: sameRun(e, was) ? episodePercent(was, now) ?? was.floor ?? 0 : 0 })
