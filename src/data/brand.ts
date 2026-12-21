/**
 * Identité visuelle d'une enseigne, tirée des pixels de son logo : aucune
 * requête, et cela marche hors ligne sur un logo copié. Les sites des marques
 * ne donnent pas leurs couleurs à une page d'un autre domaine (CORS), et
 * Wikidata ne les a presque jamais.
 */
import type { LogoOn } from './card';

/** Proposition de style, montrée avant d'être appliquée. */
export interface BrandStyle {
  color: string;
  accent?: string;
  logoOn?: LogoOn;
  /** Pourquoi cette couleur, en clair. */
  why: string;
}

export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }

export type RGB = [number, number, number];
interface Cluster { rgb: RGB; lab: RGB; weight: number }

export const hex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** OKLab : distances proches de la perception. */
export function oklab([r, g, b]: RGB): RGB {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const chroma = (lab: RGB) => Math.hypot(lab[1], lab[2]);
export const luminance = (c: RGB) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
export const contrast = (a: RGB, b: RGB) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const SAME = 0.09; // en OKLab : deux teintes que l'œil confond sur une carte
const NEUTRAL = 0.04; // chroma sous lequel une couleur est un gris
const CLEAR = 0.05; // en OKLab : nuance du fond d'un logo, à effacer

/** Couleurs du logo, de la plus présente à la moins présente, fond du logo à part. */
function analyse({ data, width, height }: Pixels): { edge?: Cluster; clusters: Cluster[]; transparent: boolean; area: number } {
  const at = (x: number, y: number) => (y * width + x) * 4;
  // Le bord dit si le logo a un fond, et lequel.
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(at(x, 0), at(x, height - 1));
  for (let y = 1; y < height - 1; y++) border.push(at(0, y), at(width - 1, y));
  const clear = border.filter((i) => data[i + 3]! < 128).length;
  const transparent = clear > border.length / 2;
  let edge: Cluster | undefined;
  if (!transparent) {
    const opaque = border.filter((i) => data[i + 3]! >= 128).map((i) => [data[i]!, data[i + 1]!, data[i + 2]!] as RGB);
    const [top] = group(opaque.map((c) => ({ rgb: c, lab: oklab(c), weight: 1 })));
    if (top && top.weight >= opaque.length * 0.6) edge = top;
  }
  // Histogramme sur 5 bits par canal, puis regroupement des teintes voisines.
  const bins = new Map<number, { sum: RGB; n: number }>();
  let total = 0;
  // Les pixels semi-transparents sont le bord adouci des lettres : seuls les pleins comptent.
  let solid = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! >= 250) solid++;
  const minAlpha = solid > 50 ? 250 : 128;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a < minAlpha) continue;
    const c: RGB = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (edge && dist(oklab(c), edge.lab) < SAME) continue;
    const key = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3);
    const b = bins.get(key) ?? { sum: [0, 0, 0], n: 0 };
    b.sum[0] += c[0]; b.sum[1] += c[1]; b.sum[2] += c[2]; b.n++;
    bins.set(key, b);
    total++;
  }
  const raw = [...bins.values()].map(({ sum, n }) => {
    const c = sum.map((v) => v / n) as RGB;
    return { rgb: c, lab: oklab(c), weight: n };
  });
  // Les bords adoucis (mélanges) et les détails épars ne sont pas des couleurs de la marque.
  const all = group(raw);
  const bg = edge && { ...edge, weight: Infinity };
  const clusters = all
    .filter((c) => c.weight >= total * 0.03 && !mixture(c, all, bg))
    .map((c) => ({ ...c, weight: c.weight / (total || 1) }));
  // Part de l'image couverte par le dessin : faible pour un logo au trait, forte pour un aplat ou une photo.
  return { edge: edge && { ...edge, weight: 1 }, clusters, transparent, area: total / (width * height) };
}

/**
 * Mélange de deux couleurs : le bord adouci entre elles, pas une couleur de la
 * marque. Entre deux couleurs du logo, il pèse bien moins qu'elles. Contre le
 * fond, il peut peser autant que le dessin : un texte fin est surtout fait de bords.
 */
function mixture(c: Cluster, all: Cluster[], bg?: Cluster): boolean {
  const heavier = all.filter((o) => o !== c && o.weight > c.weight * 2);
  const pairs: [Cluster, Cluster][] = heavier.flatMap((a) => heavier.map((b): [Cluster, Cluster] => [a, b]));
  if (bg) for (const o of all) if (o !== c && o.weight > c.weight / 2) pairs.push([bg, o]);
  return pairs.some(([a, b]) => {
    if (a === b) return false;
    const ab = a.rgb.map((v, k) => b.rgb[k]! - v);
    const len = ab.reduce((s, v) => s + v * v, 0);
    if (!len) return false;
    const t = ab.reduce((s, v, k) => s + v * (c.rgb[k]! - a.rgb[k]!), 0) / len;
    if (t <= 0.1 || t >= 0.9) return false;
    return dist(oklab(a.rgb.map((v, k) => v + t * ab[k]!) as RGB), c.lab) < SAME / 2;
  });
}

function group(items: Cluster[]): Cluster[] {
  const out: Cluster[] = [];
  for (const it of [...items].sort((a, b) => b.weight - a.weight)) {
    const near = out.find((o) => dist(o.lab, it.lab) < SAME);
    if (!near) { out.push({ ...it, rgb: [...it.rgb], lab: [...it.lab] }); continue; }
    const w = near.weight + it.weight;
    near.rgb = near.rgb.map((v, k) => (v * near.weight + it.rgb[k]! * it.weight) / w) as RGB;
    near.lab = oklab(near.rgb);
    near.weight = w;
  }
  return out.sort((a, b) => b.weight - a.weight);
}

const isWhite = (c: Cluster) => c.lab[0] > 0.93 && chroma(c.lab) < NEUTRAL;
const isColor = (c: Cluster) => chroma(c.lab) >= NEUTRAL;

export function propose(px: Pixels): BrandStyle {
  const { edge, clusters, area } = analyse(px);
  const colors = clusters.filter(isColor);
  // 1. Logo opaque sur un fond qui n'est pas blanc (IKEA, Jardiland, un beige) : ce fond est la carte.
  if (edge && !isWhite(edge)) {
    // Le liseré est une seconde couleur de la marque : un gris ou le noir du texte n'en est pas une.
    const accent = colors.find((c) => dist(c.lab, edge.lab) > 0.15 && c.weight > 0.08);
    return { color: hex(edge.rgb), ...(accent && { accent: hex(accent.rgb) }), logoOn: 'none', why: 'Fond du logo' };
  }
  // 2. Logo d'une seule couleur : la carte prend cette couleur, le logo passe en blanc ou noir.
  const ink1 = clusters.filter((c) => !isWhite(c));
  if (ink1.length && area < 0.45 && ink1[0]!.weight / ink1.reduce((s, c) => s + c.weight, 0) > 0.88) {
    const main = ink1[0]!;
    const color = main.lab[0] > 0.8 ? hex(darken(main.rgb)) : hex(main.rgb);
    return { color, logoOn: 'mono', why: 'Couleur du logo, redessiné en blanc ou noir' };
  }
  // 3. Logo multicolore : la couleur dominante fait le fond, la suivante le liseré, pastille pour le logo.
  const [main, ...rest] = colors.length ? colors : clusters.filter((c) => !isWhite(c));
  if (!main) return { color: '#1f3a5f', why: 'Logo sans couleur : bleu nuit' };
  const accent = rest.find((c) => dist(c.lab, main.lab) > 0.15 && c.weight > 0.05);
  // Les couleurs du logo doivent toutes ressortir sur le fond pour se passer de pastille.
  const bg = main.rgb;
  const visible = clusters.every((c) => c.weight < 0.05 || contrast(c.rgb, bg) >= 3);
  return { color: hex(bg), ...(accent && { accent: hex(accent.rgb) }), ...(visible && { logoOn: 'none' }), why: 'Couleurs dominantes du logo' };
}

function darken(c: RGB): RGB {
  // Un logo jaune pâle donnerait un fond où le blanc ne se lit pas : on fonce, la teinte reste.
  let out = c;
  for (let k = 0.9; contrast(out, [255, 255, 255]) < 3 && k > 0.2; k -= 0.1) out = c.map((v) => v * k) as RGB;
  return out;
}

/**
 * Logo « mono » : silhouette dans la couleur du texte. L'opacité vient de
 * l'écart au fond du logo, ce qui garde le bord adouci des lettres. Calculée à
 * l'affichage : le partage n'a rien de plus à transmettre.
 */
export function silhouette(px: Pixels, color: RGB): Pixels {
  const { edge, clusters, transparent } = analyse(px);
  const main = clusters.find((c) => !isWhite(c)) ?? clusters[0];
  const out = new Uint8ClampedArray(px.data.length);
  const span = edge && main ? dist(main.lab, edge.lab) || 1 : 1;
  for (let i = 0; i < out.length; i += 4) {
    const a = px.data[i + 3]!;
    let k = a / 255;
    if (!transparent && edge) k *= Math.min(1, dist(oklab([px.data[i]!, px.data[i + 1]!, px.data[i + 2]!]), edge.lab) / span);
    out[i] = color[0]; out[i + 1] = color[1]; out[i + 2] = color[2]; out[i + 3] = Math.round(k * 255);
  }
  return { data: out, width: px.width, height: px.height };
}

/**
 * Logo posé sans pastille : son fond devient transparent, bordure et nuances
 * proches comprises, pour qu'aucun cadre ne se voie sur la carte. Les bords
 * adoucis deviennent semi-transparents. Un logo déjà transparent est rendu tel quel.
 */
export function knockout(px: Pixels): Pixels {
  const { edge, transparent } = analyse(px);
  if (transparent || !edge) return px;
  const out = new Uint8ClampedArray(px.data);
  for (let i = 0; i < out.length; i += 4) {
    const d = dist(oklab([out[i]!, out[i + 1]!, out[i + 2]!]), edge.lab);
    out[i + 3] = Math.round(out[i + 3]! * Math.min(1, Math.max(0, (d - CLEAR) / (SAME * 1.5 - CLEAR))));
  }
  return { data: out, width: px.width, height: px.height };
}
