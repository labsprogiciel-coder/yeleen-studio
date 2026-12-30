/**
 * Hauteurs (4 à 44) des 30 barres dessinées sur la tuile d'un son, toujours les mêmes pour un même son. Un dessin, pas la mesure du fichier :
 * syllabes pour une voix, temps forts pour une musique, nappe pour une ambiance, coups qui retombent pour un effet.
 */
const SHAPES = {
  voix: (x, q, k, r) => Math.max(0.1, Math.abs(Math.sin(x * Math.PI * (2.4 + q * 0.8) + k))) * (0.55 + 0.45 * r),
  musiques: (x, q, k, r, i) => (i % (3 + q) === 0 ? 1 : 0.3 + 0.35 * r),
  ambiances: (x, q, k, r) => 0.35 + 0.22 * Math.sin(x * 6.3 * (1 + q * 0.5) + k) + 0.22 * r,
  effets: (x, q, k, r) => Math.max(0.08, Math.exp(-(((x * (1 + q)) % 1) * (3.2 - q * 0.4))) * (0.7 + 0.3 * r)),
}

export function waveBars(name, k, group) {
  let g = k * 7919 + name.length * 104729 + 13
  return Array.from({ length: 30 }, (_, i) => {
    g = (g * 1103515245 + 12345) % 2147483648
    return Math.max(4, Math.round(44 * Math.min(1, SHAPES[group](i / 29, k % 4, k, g / 2147483648, i))))
  })
}
