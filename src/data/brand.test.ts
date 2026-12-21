import { describe, expect, it } from 'vitest';
import { contrast, knockout, propose, rgb, silhouette, type Pixels } from './brand';

type C = [number, number, number, number];
/** Image w×h : fond, puis rectangles [x, y, w, h, couleur]. */
function img(w: number, h: number, bg: C, rects: [number, number, number, number, C][]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = rects.findLast(([a, b, c, d]) => x >= a && x < a + c && y >= b && y < b + d);
    data.set(r ? r[4] : bg, (y * w + x) * 4);
  }
  return { data, width: w, height: h };
}
const T: C = [0, 0, 0, 0], W: C = [255, 255, 255, 255];
const BLUE: C = [0, 88, 163, 255], YELLOW: C = [255, 219, 0, 255], RED: C = [227, 6, 19, 255], BLACK: C = [0, 0, 0, 255];

describe('identité tirée du logo', () => {
  it('logo opaque à fond de couleur (IKEA) : ce fond, l’autre couleur en liseré, pas de pastille', () => {
    const s = propose(img(100, 40, BLUE, [[10, 10, 80, 20, YELLOW]]));
    expect(s).toMatchObject({ color: '#0058a3', accent: '#ffdb00', logoOn: 'none' });
  });
  it('logo opaque sur fond clair teinté (beige) : ce fond, sans liseré pour un texte foncé', () => {
    const s = propose(img(100, 40, [230, 223, 215, 255], [[10, 10, 80, 20, [37, 36, 26, 255]]]));
    expect(s).toMatchObject({ color: '#e6dfd7', logoOn: 'none' });
    expect(s.accent).toBeUndefined();
  });
  it('texte fin sur fond beige (Auguste et Ferdinand) : le bord adouci, aussi lourd que le texte, n’est pas un liseré gris', () => {
    // Bordure plus claire, texte foncé de 2 px, entouré d'un mélange texte-fond de même surface.
    const rects: [number, number, number, number, C][] = [];
    for (let x = 10; x < 90; x += 8) rects.push([x, 10, 6, 20, [178, 173, 164, 255]], [x + 2, 10, 2, 20, [37, 36, 26, 255]]);
    const s = propose(img(100, 40, [234, 227, 220, 255], [[2, 2, 96, 36, [229, 222, 214, 255]], ...rects]));
    expect(s.logoOn).toBe('none');
    expect(s.accent).toBeUndefined();
  });
  it('logo d’une seule couleur sur transparent (Sephora) : carte de cette couleur, logo redessiné', () => {
    expect(propose(img(100, 20, T, [[5, 7, 90, 6, BLACK]]))).toMatchObject({ color: '#000000', logoOn: 'mono' });
  });
  it('monochrome sur fond blanc : pareil, le blanc n’est pas une couleur de marque', () => {
    expect(propose(img(100, 40, W, [[10, 10, 80, 20, RED]]))).toMatchObject({ color: '#e30613', logoOn: 'mono' });
  });
  it('aplat d’une couleur sur blanc (image de carte, pas un logo) : pas de mono, pastille', () => {
    const s = propose(img(100, 40, W, [[3, 3, 94, 34, [17, 132, 152, 255]]]));
    expect(s).toMatchObject({ color: '#118498' });
    expect(s.logoOn).toBeUndefined();
  });
  it('monochrome trop clair : le fond est foncé jusqu’à porter un texte blanc', () => {
    const s = propose(img(100, 40, T, [[10, 10, 80, 20, YELLOW]]));
    expect(s.logoOn).toBe('mono');
    expect(contrast(rgb(s.color), [255, 255, 255])).toBeGreaterThanOrEqual(3);
  });
  it('multicolore sur transparent (Intersport) : dominante en fond, seconde en liseré, pastille blanche', () => {
    const s = propose(img(100, 40, T, [[0, 5, 70, 30, BLUE], [70, 5, 30, 30, RED]]));
    expect(s).toMatchObject({ color: '#0058a3', accent: '#e30613' });
    expect(s.logoOn).toBeUndefined(); // le bleu du logo disparaîtrait sur un fond bleu
  });
  it('ignore le bord adouci sur transparent : pixels semi-transparents', () => {
    const s = propose(img(100, 40, T, [[10, 10, 80, 20, [0, 88, 163, 120]], [11, 11, 78, 18, BLUE]]));
    expect(s).toMatchObject({ color: '#0058a3', logoOn: 'mono' });
  });
  it('ignore le bord adouci sur blanc : mélange du bleu et du blanc', () => {
    const s = propose(img(100, 40, W, [[10, 10, 80, 20, [128, 172, 209, 255]], [11, 11, 78, 18, BLUE]]));
    expect(s).toMatchObject({ color: '#0058a3', logoOn: 'mono' });
  });
  it('ignore le bord adouci entre deux couleurs du logo', () => {
    const s = propose(img(100, 40, T, [[0, 5, 50, 30, BLUE], [50, 5, 4, 30, [113, 47, 91, 255]], [54, 5, 46, 30, RED]]));
    expect(s).toMatchObject({ color: '#0058a3', accent: '#e30613' });
  });
  it('logo vide ou blanc : couleur par défaut, rien d’inventé', () => {
    expect(propose(img(10, 10, T, [])).why).toMatch('sans couleur');
    expect(propose(img(10, 10, T, [[2, 2, 6, 6, W]])).why).toMatch('sans couleur');
  });
});

describe('silhouette', () => {
  it('logo rouge sur blanc opaque : le blanc devient transparent, le rouge devient blanc plein', () => {
    const s = silhouette(img(4, 4, W, [[1, 1, 2, 2, RED]]), [255, 255, 255]);
    expect([...s.data.slice(0, 4)]).toEqual([255, 255, 255, 0]);
    expect([...s.data.slice(20, 24)]).toEqual([255, 255, 255, 255]);
  });
  it('logo sur transparent : l’opacité d’origine est gardée', () => {
    const s = silhouette(img(4, 4, T, [[1, 1, 2, 2, [0, 0, 0, 128]], [2, 2, 1, 1, BLACK]]), [255, 255, 255]);
    expect(s.data[23]).toBe(128);
    expect(s.data[43]).toBe(255);
  });
});

describe('fond effacé', () => {
  it('efface le fond, sa bordure plus claire et ses nuances ; garde le dessin plein', () => {
    const k = knockout(img(20, 10, [238, 231, 225, 255], [[2, 2, 16, 6, [229, 222, 214, 255]], [8, 4, 4, 2, [37, 36, 26, 255]]]));
    const alpha = (x: number, y: number) => k.data[(y * 20 + x) * 4 + 3];
    expect([alpha(0, 0), alpha(3, 3), alpha(9, 4)]).toEqual([0, 0, 255]);
    expect([...k.data.slice((4 * 20 + 9) * 4, (4 * 20 + 9) * 4 + 3)]).toEqual([37, 36, 26]);
  });
  it('rend tel quel un logo déjà transparent', () => {
    const px = img(4, 4, T, [[1, 1, 2, 2, RED]]);
    expect(knockout(px)).toBe(px);
  });
});
