import type { Card } from '../data/card';
import { picture } from '../data/logo';
import { automatic, ink } from './colors';

/** Couleur et logo, communs à la pile et à la carte ouverte. Remplace le contenu de l'élément. */
export function dress(el: HTMLElement, card: Card) {
  const color = card.color ?? automatic(card.name);
  el.style.setProperty('--tile', color);
  el.style.setProperty('--ink', ink(color));
  el.replaceChildren(...(card.logo ? [picture(card.logo)] : []));
}
