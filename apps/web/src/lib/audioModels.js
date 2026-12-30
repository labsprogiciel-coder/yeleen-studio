import { AUDIO_MODELS, voiceCost } from '@studio/catalog'
import { findTool, toolCost } from '@studio/catalog/tools'

/**
 * Onglet Modèles, côté Audio : des sons à refaire, rangés par type. Chacun ouvre son outil déjà réglé : la voix choisie (`voice`), ou le
 * texte et la durée (`values`) du générateur de musique ou d'effets. Données pures, sans React ; les extraits à écouter sont trouvés par
 * leur identifiant (components/cinema/samples.js). `text` : montré dans le formulaire ; `en` : le même en anglais, envoyé au modèle
 * (lib/english.js).
 */
export const AUDIO_GROUPS = [
  { id: 'voix', name: 'Voix' },
  { id: 'musiques', name: 'Musiques' },
  { id: 'ambiances', name: 'Ambiances' },
  { id: 'effets', name: 'Effets sonores' },
]

const VOIX = [
  ['Brian', 'Brian, grave'], ['George', 'George, conteur'], ['Sarah', 'Sarah, douce'], ['Aria', 'Aria, vive'],
  ['Rachel', 'Rachel, claire'], ['Laura', 'Laura, jeune'], ['Roger', 'Roger, posé'], ['Charlie', 'Charlie, naturel'],
]

const MUSIQUES = [
  ['au-afrobeat', 'Afrobeat', 'Afrobeat entraînant et ensoleillé : percussions syncopées, ligne de basse ronde, cuivres festifs, guitare claire. Tempo moyen, ambiance de fête.', 'Upbeat sunny afrobeat: syncopated percussion, round bass line, festive brass, bright guitar. Mid tempo, party mood.'],
  ['au-coupe-decale', 'Coupé-décalé', 'Coupé-décalé ivoirien pour danser : batterie électronique rapide, percussions qui roulent, synthés joyeux et guitare vive. Énergie de boîte de nuit.', 'Ivorian coupé-décalé for dancing: fast electronic drums, rolling percussion, joyful synths and lively guitar. Nightclub energy.'],
  ['au-mbalax', 'Mbalax', 'Mbalax sénégalais : sabar et tama très présents, rythmes croisés, claviers brillants, guitare et basse nerveuses. Festif et puissant.', 'Senegalese mbalax: prominent sabar and tama drums, interlocking rhythms, bright keyboards, tight guitar and bass. Festive and powerful.'],
  ['au-zouglou', 'Zouglou', 'Zouglou ivoirien : percussions acoustiques, clochette, guitare chaleureuse et basse souple. Tempo dansant, esprit de quartier, bonne humeur.', 'Ivorian zouglou: acoustic percussion, bell, warm guitar and supple bass. Danceable tempo, neighbourhood spirit, good mood.'],
  ['au-rumba', 'Rumba', 'Rumba congolaise élégante : guitares entrelacées, basse chantante, congas douces et cuivres discrets. Lente, romantique, pour danser à deux.', 'Elegant Congolese rumba: interwoven guitars, singing bass, soft congas and discreet brass. Slow, romantic, for dancing together.'],
  ['au-gospel', 'Gospel', 'Gospel africain lumineux : orgue, piano, battements de mains, batterie qui monte peu à peu. Plein d’espoir et d’élan.', 'Radiant African gospel: organ, piano, handclaps, drums that build gradually. Full of hope and uplift.'],
  ['au-highlife', 'Highlife', 'Highlife ghanéen classique : guitares claires et sautillantes, cuivres chaleureux, percussions légères. Joyeux, nostalgique, ensoleillé.', 'Classic Ghanaian highlife: bright bouncing guitars, warm brass, light percussion. Joyful, nostalgic, sunny.'],
  ['au-amapiano', 'Amapiano', 'Amapiano profond : grosse basse « log drum », shakers, accords de piano jazz et nappes douces. Tempo posé, ambiance de soirée.', 'Deep amapiano: heavy log drum bass, shakers, jazzy piano chords and soft pads. Laid-back tempo, evening mood.'],
]

const AMBIANCES = [
  ['au-marche', 'Marché animé', 'Marché africain animé en plein jour : voix lointaines qui marchandent, pas, sacs posés, une moto qui passe.', 'Busy African market in daytime: distant voices bargaining, footsteps, bags being set down, a motorbike passing.'],
  ['au-maquis', 'Maquis le soir', 'Terrasse de maquis le soir : conversations et rires, verres et couverts, grillades qui crépitent, musique lointaine.', 'Open-air restaurant terrace at night: chatter and laughter, glasses and cutlery, sizzling grill, faint distant music.'],
  ['au-pluie', 'Pluie sur la tôle', 'Forte pluie tropicale sur un toit de tôle, gouttes régulières, tonnerre très lointain.', 'Heavy tropical rain on a corrugated iron roof, steady drops, very distant thunder.'],
  ['au-foret', 'Forêt la nuit', 'Forêt tropicale la nuit : grillons, grenouilles, un hibou au loin, feuilles qui bougent doucement.', 'Tropical forest at night: crickets, frogs, an owl in the distance, leaves moving gently.'],
  ['au-mer', 'Bord de mer', 'Vagues calmes sur une plage de sable, léger vent dans les palmiers, quelques mouettes.', 'Calm waves on a sandy beach, light wind in the palm trees, a few seagulls.'],
  ['au-rue', 'Rue de Dakar', 'Rue animée d’une grande ville d’Afrique de l’Ouest : taxis, klaxons courts, cars rapides, vendeurs, passants.', 'Busy street in a large West African city: taxis, short horns, minibuses, street vendors, passers-by.'],
]

const EFFETS = [
  ['au-applaudissements', 'Applaudissements', 'Applaudissements nourris d’une salle, quelques cris de joie.', 'Warm applause from a full hall, a few cheers.'],
  ['au-klaxon', 'Klaxon de taxi', 'Deux coups de klaxon courts d’un vieux taxi, dans la rue.', 'Two short horn beeps from an old taxi, in the street.'],
  ['au-tonnerre', 'Coup de tonnerre', 'Un coup de tonnerre puissant et proche, qui roule puis s’éloigne.', 'A powerful close thunderclap that rolls and fades away.'],
  ['au-porte', 'Porte qui grince', 'Une vieille porte en bois qui grince lentement en s’ouvrant.', 'An old wooden door creaking slowly as it opens.'],
  ['au-tam-tam', 'Tam-tam', 'Un court roulement de djembé, sec et rythmé, avec une frappe finale.', 'A short tight djembe roll with a final strike.'],
  ['au-moto', 'Moto qui démarre', 'Une petite moto qui démarre au kick, puis accélère et s’en va.', 'A small motorbike kick-starting, then revving and riding away.'],
  ['au-caisse', 'Tiroir-caisse', 'Un tiroir-caisse qui s’ouvre avec sa sonnette et des pièces.', 'A cash register opening with its bell and coins.'],
  ['au-notification', 'Notification', 'Une notification de téléphone douce et courte, deux notes claires.', 'A short soft phone notification, two clear notes.'],
]

const made = (tool, group, values) => ([id, name, text, en]) => {
  const inputs = { prompt: text, ...values }
  return { id, name, group, need: '', kind: 'audio', words: '', tool, values: inputs, text, en, cost: toolCost(findTool(tool), inputs) }
}

/** Tuiles des sons à refaire : { id, name, group, need, cost, kind: 'audio', tool, voice } pour une voix, { …, values, text, en } sinon. */
export const AUDIO_STARTS = [
  // Une voix se paie au texte lu, par tranche de 1 000 caractères : c'est le prix affiché.
  ...VOIX.map(([voice, name]) => ({
    id: `au-voix-${voice.toLowerCase()}`, name, group: 'voix', need: 'Votre texte', kind: 'audio', words: '', tool: 'voice-generator', voice,
    cost: voiceCost(AUDIO_MODELS[0], 1000), per: 'les 1 000 caractères',
  })),
  ...MUSIQUES.map(made('music-generator', 'musiques', { length: '60', vocals: 'instrumental' })),
  ...AMBIANCES.map(made('sound-effect-generator', 'ambiances', { length: '20' })),
  ...EFFETS.map(made('sound-effect-generator', 'effets', { length: '5' })),
]
