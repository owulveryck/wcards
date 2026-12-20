/** Toutes assez sombres pour un texte blanc (contraste AA). */
export const COLORS: Record<string, string> = {
  '#1f3a5f': 'Bleu nuit', '#7a2e3a': 'Bordeaux', '#2f5d50': 'Vert sapin', '#6a4a1c': 'Brun',
  '#4b3b78': 'Violet', '#14616e': 'Bleu canard', '#8a3b12': 'Rouille', '#4a5320': 'Olive',
};
const LIST = Object.keys(COLORS);

/** Couleur automatique, stable pour un même nom. */
export function automatic(name: string): string {
  let h = 0x811c9dc5; // FNV-1a
  for (const ch of name.toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  h ^= h >>> 15; // les bits de poids faible seuls se répartissent mal
  return LIST[(h >>> 0) % LIST.length]!;
}

/** Noir ou blanc : une couleur libre peut venir d'un fichier modifié à la main. */
export function ink(color: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}
