import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PACKS } from '@studio/catalog/packs'
import { RECIPES, recipeCost } from '@studio/catalog/recipes'
import { CAROUSEL, CENTER, PACK_INFO, SKELETON, TEMPLATE_BATCH, TIKTOK_HERO, allTemplatesLabel, carouselCards, cauris, columnHeights, costRows, faq, fromTiktok, isVideo, masonry, mixCategories, mosaicColumns, nearestIndex, needLine, packFor, perCauri, ratioHeight, templateBatch, usage, welcomeText } from '../src/lib/landing.js'

const ids = new Set(RECIPES.map((r) => r.id))

test('carrousel : six modèles distincts du catalogue, au vrai prix, la carte du centre en k2', () => {
  const cards = carouselCards()
  assert.equal(cards.length, 6)
  assert.equal(new Set(cards.map((c) => c.id)).size, 6)
  for (const [i, c] of cards.entries()) {
    assert.ok(ids.has(c.id), c.id)
    assert.equal(c.cost, recipeCost(c.id))
    assert.equal(c.step, `k${i}`)
    assert.match(c.slot, /^\p{L}[\p{L}-]*$/u, 'emplacement : un seul mot')
    assert.ok(c.prompt.length > 20 && c.tag.length > 0)
  }
  assert.deepEqual(cards.filter((c) => c.center).map((c) => c.step), [`k${CENTER}`])
})

test('carrousel : un emplacement d’envoi seulement pour un modèle qui prend une photo', () => {
  for (const c of CAROUSEL) assert.ok(RECIPES.find((r) => r.id === c.id).photos.length > 0, c.id)
})

// Le carrousel ne tourne qu'en CSS : on lit home.css pour vérifier que cartes, demande, emplacement et prix gardent le même pas.
const css = readFileSync(new URL('../src/styles/home.css', import.meta.url), 'utf8')

test('carrousel : une carte au centre toutes les 4 s, chacune son tour sur les 24 s, en phase avec la demande et le prix', () => {
  for (const name of ['ld-fan', 'ld-sync', 'ld-swap']) assert.match(css, new RegExp(`animation:${name} 24s[^;}]* infinite`), name)
  // kN démarre avec 4·N s d'avance : sa phase au départ est 4N/24 du tour.
  for (let n = 0; n < CAROUSEL.length; n++) {
    assert.ok(css.includes(`.landing .k${n}{animation-delay:${n ? `-${4 * n}s` : '0s'}}`), `k${n}`)
  }
  assert.ok(!css.includes(`.landing .k${CAROUSEL.length}{`))
  assert.equal(CAROUSEL.length * 4, 24)
  // Le centre occupe 33,33 % à 50 % du tour dans ld-fan, ld-sync et ld-swap : au départ, c'est donc la carte k(CENTER).
  assert.equal((4 * CENTER) / 24, 1 / 3)
  assert.match(css, /33\.33%,46\.8%\{transform:translateX\(0\) scale\(1\)/)
  assert.match(css, /@keyframes ld-swap\{0%\{opacity:0\}33\.33%\{opacity:1\}50%\{opacity:0\}\}/)
  assert.match(css, /@keyframes ld-sync\{0%,33\.6%\{opacity:0[^}]*\}35\.5%,48\.5%\{opacity:1/)
  // Sans animation, l'éventail fixe montre la même carte que la demande.
  for (const sel of [`.fc.k${CENTER}{transform:none`, `.sync.k${CENTER}{opacity:1}`, `.swap.k${CENTER}{opacity:1}`]) assert.ok(css.includes(sel), sel)
})

test('bande du téléphone : la carte retenue est la plus près du milieu, d’après sa place à l’écran', () => {
  // Ordre de CAROUSEL, mais k2 en tête à l'écran (order:-1) : milieux mesurés, pas rang dans la liste.
  const centers = [373, 615, 131, 857, 1099, 1341]
  assert.equal(nearestIndex(centers, 187), CENTER)
  assert.equal(nearestIndex(centers, 600), 1)
  assert.equal(nearestIndex(centers, 870), 3)
  assert.equal(nearestIndex(centers, 2000), 5)
  assert.equal(nearestIndex([100, 300], 200), 0, 'à égalité, la première')
  // 600 px, au début : la première ne peut pas être centrée mais s'arrête seule à 0 ; la suivante, plus près du milieu, est à 73 px.
  assert.equal(nearestIndex([131, 373, 615, 857, 1099, 1341], 300, 0, 872), 0)
  assert.equal(nearestIndex([131, 373, 615, 857, 1099, 1341], 300, 1, 871), 0)
  assert.equal(nearestIndex([131, 373, 615, 857, 1099, 1341], 300, 73, 799), 1)
  // À la fin : la dernière s'arrête seule au bout.
  assert.equal(nearestIndex([-741, -499, -257, -15, 227, 469], 300, 872, 0), 5)
  // 768 px : les deux premières s'arrêtent toutes deux à 0 (et les deux dernières au bout) ; on retient celle du milieu.
  assert.equal(nearestIndex([131, 373, 615, 857, 1099, 1341], 384, 0, 704), 1)
  assert.equal(nearestIndex([-573, -331, -89, 153, 395, 637], 384, 704, 0), 4)
  assert.equal(nearestIndex([], 100), -1)
})

test('bande du téléphone : la demande suit la classe cur posée par la page, plus de k2 figée', () => {
  const mobile = css.slice(css.indexOf('@media (max-width:900px)'), css.indexOf('@media (max-width:420px)'))
  assert.ok(mobile.includes('.hx :is(.sync,.swap).cur{opacity:1}'))
  assert.ok(mobile.includes('.hx-pr.cur{display:block}'))
  assert.ok(!/\.k\d/.test(mobile), 'aucune position kN dans le bloc téléphone')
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

test('TikTok : la première image parle de scène animée et de téléphone, un bouton d’inscription gratuit', () => {
  assert.match(TIKTOK_HERO.title, /scène animée/)
  assert.match(TIKTOK_HERO.title, /téléphone/)
  assert.match(TIKTOK_HERO.cta, /gratuit/)
  assert.ok(TIKTOK_HERO.sub.length > 20)
})

test('TikTok : sur téléphone, titre, phrase et bouton passent avant le carrousel ; l’en-tête cache « Commencer » en haut de page', () => {
  const phone = css.slice(css.indexOf('@media (max-width:900px)'), css.indexOf('@media (max-width:420px)')) // le bloc téléphone seul
  for (const [sel, order] of [['.hx-h1', -3], ['.hx-sub', -2], ['.hx-cta', -1]]) {
    assert.match(phone, new RegExp(`\\.landing\\.tk \\${sel}\\{order:${order}[;}]`), sel)
  }
  assert.match(css, /\.landing \.hx-cta\{display:none\}/)
  assert.match(phone, /\.landing\.tk \.ld-head:not\(\.float\) \.ld-cta\{visibility:hidden\}/)
})
