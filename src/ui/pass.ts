import { rgb, silhouette } from '../data/brand';
import type { Card } from '../data/card';
import { picture, pixels, toDataUrl } from '../data/logo';
import { automatic, ink } from './colors';

/** Silhouettes déjà calculées, par logo et couleur. */
const shapes = new Map<string, Promise<string>>();

function shape(logo: string, color: string): Promise<string> {
  const key = `${color}${logo}`;
  let p = shapes.get(key);
  if (!p) {
    p = pixels(logo).then((px) => toDataUrl(silhouette(px, rgb(color)) as ImageData));
    p.catch(() => shapes.delete(key)); // réessayer plus tard, avec du réseau peut-être
    if (shapes.size > 60) shapes.delete(shapes.keys().next().value!);
    shapes.set(key, p);
  }
  return p;
}

/** Couleurs et logo, communs à la pile et à la carte ouverte. Remplace le contenu de l'élément. */
export function dress(el: HTMLElement, card: Card) {
  const color = card.color ?? automatic(card.name);
  const text = ink(color);
  el.style.setProperty('--tile', color);
  el.style.setProperty('--ink', text);
  if (card.accent) el.style.setProperty('--band', card.accent);
  else el.style.removeProperty('--band');
  if (!card.logo) return el.replaceChildren();
  if (card.logoOn !== 'mono') {
    const img = picture(card.logo);
    if (card.logoOn) img.className = 'bare';
    return el.replaceChildren(img);
  }
  // Silhouette dans la couleur du texte ; à défaut (logo illisible), le logo d'origine sur sa pastille.
  const img = new Image();
  img.alt = '';
  img.className = 'bare';
  const original = card.logo;
  shape(original, text === '#fff' ? '#ffffff' : '#000000').then(
    (src) => (img.src = src),
    () => img.replaceWith(picture(original)),
  );
  el.replaceChildren(img);
}
