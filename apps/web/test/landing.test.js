import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { IMAGE_MODELS, VIDEO_MODELS } from '@studio/catalog'
import { PACKS } from '@studio/catalog/packs'
import { RECIPES, recipeCost } from '@studio/catalog/recipes'
import { AI_MODEL_IDS, PACK_INFO, SKELETON, TEMPLATE_BATCH, TIKTOK_HERO, aiModels, allTemplatesLabel, cauris, columnHeights, costRows, faq, fromTiktok, isVideo, masonry, mixCategories, mosaicColumns, needLine, packFor, perCauri, ratioHeight, templateBatch, tiktokExample, usage, welcomeText } from '../src/lib/landing.js'

const css = readFileSync(new URL('../src/styles/home.css', import.meta.url), 'utf8')
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')

test('modèles d’IA : tous dans le catalogue, sous leur nom du catalogue', () => {
  const all = [...IMAGE_MODELS, ...VIDEO_MODELS]
  const list = aiModels()
  assert.deepEqual(list.map((m) => m.id), AI_MODEL_IDS)
  for (const m of list) assert.equal(m.name, all.find((x) => x.id === m.id).name)
})

test('ancres : chaque lien de l’en-tête, du pied de page et de l’accueil mène à une section qui existe, aucun vers « comment »', () => {
  const home = read('pages/Home.jsx')
  const page = home + read('components/originals/OriginalsSection.jsx')
  const ids = new Set([...page.matchAll(/<section id="([\w-]+)"/g)].map((m) => m[1]))
  const links = [
    ...[...(read('components/Headers.jsx') + home).matchAll(/(?:href="|\[')#([\w-]+)/g)].map((m) => m[1]),
    ...[...read('components/SiteFooter.jsx').matchAll(/<At home=\{home\} id="([\w-]+)"/g)].map((m) => m[1]),
  ]
  assert.ok(links.length >= 9, links.join(' '))
  for (const id of links) assert.ok(ids.has(id), `#${id}`)
  assert.ok(!links.includes('comment') && !ids.has('comment'))
})

test('liste du haut de page : un seul passage de moins de 5 s, état final en mouvement réduit', () => {
  const jobs = css.split('\n').filter((l) => l.includes('.jobs li') && l.includes('animation'))
  assert.ok(jobs.length > 5)
  assert.ok(jobs.every((l) => !l.includes('infinite')))
  assert.match(css, /\.jobs li:last-child\{color:#fff;animation:ld-last 4\.4s linear\}/)
  assert.match(css.slice(css.indexOf('prefers-reduced-motion')), /\.jobs li,[^{]*\{animation:none\}/)
  // Bande des modèles d'IA : elle démarre seule, en boucle ; arrêtée si le visiteur a réduit les animations.
  assert.match(css, /\.ms-r\{[^}]*animation:ms-go 40s linear infinite\}/)
  assert.match(css.slice(css.indexOf('prefers-reduced-motion')), /\.ms-r\{animation:none\}/)
})

test('mosaïque : quatre colonnes de deux modèles distincts, au vrai prix', () => {
  const cols = mosaicColumns()
  assert.equal(cols.length, 4)
  const all = cols.flat()
  assert.ok(cols.every((c) => c.length === 2))
  assert.equal(new Set(all.map((t) => t.id)).size, 8)
  for (const t of all) assert.equal(t.cost, recipeCost(t.id))
})

test('coûts : triés, de l’image à la vidéo, avec le pack qui les paie (aucun au-delà du plus grand)', () => {
  const rows = costRows()
  assert.deepEqual(rows.map((r) => r.cost), [...rows.map((r) => r.cost)].sort((a, b) => a - b))
  assert.equal(rows[0].kind, 'Image')
  assert.ok(rows.some((r) => r.kind === 'Vidéo'))
  for (const r of rows) assert.equal(r.pack, PACKS.find((p) => p.jetons >= r.cost))
  assert.equal(packFor(PACKS.at(-1).jetons + 1), undefined)
})

test('packs : « Meilleur prix » sur celui où le cauri coûte le moins', () => {
  const best = PACKS.reduce((a, b) => (perCauri(b) < perCauri(a) ? b : a))
  assert.deepEqual(Object.keys(PACK_INFO).filter((k) => PACK_INFO[k].tag), [best.id])
  for (const p of PACKS) assert.ok(PACK_INFO[p.id], p.id)
})

test('usage d’un pack : en vraies vidéos, le petit pack en logos sans mention négative', () => {
  assert.match(usage(PACKS[0].jetons), /^≈ \d+ logos ou retouches$/)
  assert.match(usage(PACKS.at(-1).jetons), /^≈ \d+ vidéos ou [\d\s ]+ logos$/)
  assert.match(usage(recipeCost('wf-photo-to-video')), /^≈ 1 vidéo ou/)
})

test('crédit offert : rien à 0, sinon le nombre accordé', () => {
  assert.equal(welcomeText(0), null)
  assert.equal(welcomeText(1), '1 cauri offert à l’inscription')
  assert.equal(welcomeText(20), '20 cauris offerts à l’inscription')
  assert.equal(cauris(5.4), '5,4 cauris')
})

test('questions : les opérateurs donnés, les prix des packs et du catalogue', () => {
  const text = faq('Orange Money et Moov Money').flat().join(' ')
  assert.match(text, /Orange Money et Moov Money/)
  assert.ok(text.includes(PACKS[0].fcfa.toLocaleString('fr-FR')))
  assert.ok(text.includes(cauris(recipeCost('wf-logo_maker'))))
  const cheapestVideo = Math.min(...RECIPES.filter((r) => isVideo(r.id)).map((r) => recipeCost(r.id)))
  assert.ok(text.includes(cauris(cheapestVideo)))
})

// Modèles publiés : une liste au format de GET /templates (catégories et formats comme en production, 24 verticales pour 10 paysages).
const CATS = ['pub', 'produit', 'pub', 'pub', 'cinema', 'cinema', 'animaux', 'mode', 'mode', 'immobilier', 'explication', 'lifestyle', 'lifestyle', 'musique', 'danse', 'danse', 'mode', 'pub']
const TPLS = Array.from({ length: 34 }, (_, i) => ({ id: `t${i}`, name: `Modèle ${i}`, category: CATS[i % CATS.length], ratio: i % 7 === 1 || i % 7 === 4 || i % 5 === 3 ? '16:9' : '9:16' }))
const tall = (t) => ratioHeight(t.ratio) > 1

test('modèles : format d’une vidéo, 16:9 si « auto » ou inconnu', () => {
  assert.equal(ratioHeight('9:16'), 16 / 9)
  assert.equal(ratioHeight('16:9'), 9 / 16)
  assert.equal(ratioHeight('1:1'), 1)
  for (const r of ['auto', undefined, null, '', '0:16', 'abc']) assert.equal(ratioHeight(r), 9 / 16, String(r))
})

test('modèles : catégories mêlées, sans perte ni doublon', () => {
  const mixed = mixCategories(TPLS)
  assert.equal(mixed.length, TPLS.length)
  assert.equal(new Set(mixed).size, TPLS.length)
  const firstCats = mixed.slice(0, new Set(CATS).size).map((t) => t.category)
  assert.equal(new Set(firstCats).size, firstCats.length, 'une vidéo de chaque catégorie avant la deuxième d’une catégorie')
})

test('modèles : premier lot de 12, un tiers de verticales, plusieurs catégories, toujours le même', () => {
  const b = templateBatch(TPLS)
  assert.equal(b.length, TEMPLATE_BATCH)
  assert.equal(new Set(b.map((t) => t.id)).size, b.length)
  assert.equal(b.filter(tall).length, 4)
  assert.ok(new Set(b.map((t) => t.category)).size >= 6)
  assert.deepEqual(templateBatch(TPLS).map((t) => t.id), b.map((t) => t.id))
  // Peu de vidéos : toutes ; un seul format : l'autre complète.
  assert.equal(templateBatch(TPLS.slice(0, 5)).length, 5)
  assert.equal(templateBatch(TPLS.filter(tall)).length, TEMPLATE_BATCH)
  assert.equal(templateBatch([]).length, 0)
})

test('modèles : mosaïque à 4 et à 2 colonnes, chaque tuile une fois, colonnes de même hauteur', () => {
  const b = templateBatch(TPLS)
  for (const [n, extra] of [[4, 0.25], [2, 0.5]]) {
    for (const list of [b, SKELETON]) {
      const cols = masonry(list, n, extra)
      assert.equal(cols.length, n)
      assert.deepEqual(cols.flat().map((t) => t.id).sort(), list.map((t) => t.id).sort())
      const h = columnHeights(cols, extra)
      assert.ok(Math.max(...h) - Math.min(...h) < 1e-9, `${n} colonnes : ${h}`)
    }
  }
  // Une liste quelconque : l'écart entre colonnes ne dépasse jamais la plus haute tuile.
  const cols = masonry(TPLS.slice(0, 11), 4, 0.25)
  const h = columnHeights(cols, 0.25)
  assert.ok(Math.max(...h) - Math.min(...h) <= 16 / 9 + 0.25 + 1e-9)
  // Dans une colonne, verticales et paysages alternent tant qu'il y a des deux.
  for (const col of masonry(b, 4, 0.25)) for (let i = 1; i < col.length; i++) if (tall(col[i]) && tall(col[i - 1])) assert.ok(col.slice(i).every(tall))
})

test('modèles : lien vers tous les modèles, avec le vrai nombre', () => {
  assert.equal(allTemplatesLabel(34), 'Voir les 34 modèles')
  assert.equal(allTemplatesLabel(1), 'Voir tous les modèles')
  assert.equal(allTemplatesLabel(0), 'Voir tous les modèles')
})

test('modèles : ce qu’il faut apporter, rien d’inventé quand il n’y a rien', () => {
  assert.equal(needLine(['Votre photo']), 'Votre photo')
  assert.equal(needLine(['Une photo de la personne', 'Une photo du lieu']), 'Une photo de la personne · Une photo du lieu')
  assert.equal(needLine([]), null)
  assert.equal(needLine(undefined), null)
})

test('TikTok : utm_source=tiktok dans l’adresse ou dans la première source, sans tenir compte de la casse', () => {
  assert.equal(fromTiktok('?utm_source=tiktok&utm_campaign=creator', null), true)
  assert.equal(fromTiktok('?utm_source=TikTok', undefined), true)
  assert.equal(fromTiktok('', { source: 'tiktok', campaign: 'creator' }), true)
  assert.equal(fromTiktok('?utm_source=share', { source: 'tiktok' }), true)
  assert.equal(fromTiktok('?utm_source=tiktok', { source: 'share' }), true)
})

test('TikTok : ailleurs, l’accueil habituel', () => {
  assert.equal(fromTiktok('', null), false)
  assert.equal(fromTiktok(undefined, undefined), false)
  assert.equal(fromTiktok('?utm_source=facebook', { source: 'share' }), false)
  assert.equal(fromTiktok('?ref=tiktok', null), false)
  assert.equal(fromTiktok('?utm_medium=tiktok', { medium: 'tiktok' }), false)
  assert.equal(fromTiktok('?utm_source=tiktokx', { source: 42 }), false)
})

test('TikTok : la première image parle de scène animée et de téléphone', () => {
  assert.match(TIKTOK_HERO.title, /scène animée/)
  assert.match(TIKTOK_HERO.title, /téléphone/)
  assert.ok(TIKTOK_HERO.sub.length > 20)
})

test('TikTok : l’exemple de la barre de création est un vrai modèle, avec son prix et sa sortie', () => {
  const ex = tiktokExample()
  assert.equal(ex.cost, recipeCost(ex.id))
  assert.equal(ex.mode, isVideo(ex.id) ? 'video' : 'image')
  assert.ok(RECIPES.find((r) => r.id === ex.id).photos.length > 0, 'un emplacement d’envoi seulement pour un modèle qui prend une photo')
})

test('TikTok : sur téléphone, la barre de création seule (titre gardé pour les lecteurs d’écran) ; l’en-tête cache « Commencer » en haut de page', () => {
  const phone = css.slice(css.indexOf('@media (max-width:900px)'), css.indexOf('@media (max-width:420px)')) // le bloc téléphone seul
  assert.match(phone, /\.landing\.tk :is\(\.hx-bg,\.hx-n,\.hx-s,\.hx-acts,\.jobs,\.facts\)\{display:none\}/)
  assert.match(phone, /\.landing\.tk \.hc-wrap\{display:flex/)
  assert.match(css.slice(0, css.indexOf('@media (max-width:900px)')), /\.landing \.hc-wrap\{display:none\}/)
  assert.match(phone, /\.landing\.tk \.hx-h1\{position:absolute;width:1px;height:1px;[^}]*clip:rect\(0 0 0 0\)/)
  assert.doesNotMatch(phone, /\.landing\.tk \.hx-h1\{[^}]*display:none/)
  assert.match(phone, /\.landing\.tk \.ld-head:not\(\.float\) \.ld-cta\{visibility:hidden\}/)
})
