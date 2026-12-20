import { nearest, type Place } from '../geo/place';
import type { Card } from './card';

export type Usage = Record<string, { score: number; at: number }>;

const HALF_LIFE = 30 * 24 * 3600_000;
const decayed = (u: Usage[string] | undefined, now: number) => (u ? u.score * 0.5 ** (Math.max(0, now - u.at) / HALF_LIFE) : 0);

/** Chaque présentation compte pour 1, et perd la moitié de son poids en 30 jours. */
export const used = (usage: Usage, id: string, now = Date.now()): Usage => ({ ...usage, [id]: { score: decayed(usage[id], now) + 1, at: now } });

/** Cartes ayant un lieu, de la plus proche à la plus éloignée ; puis usage, puis ordre alphabétique. */
export const sortCards = (cards: Card[], usage: Usage, now = Date.now(), here?: Place): Card[] => {
  const far = new Map(cards.map((c) => [c.id, nearest(c.locations, here) ?? Infinity]));
  const gap = (a: Card, b: Card) => (far.get(a.id) === far.get(b.id) ? 0 : far.get(a.id)! - far.get(b.id)!);
  return [...cards].sort((a, b) => gap(a, b) || decayed(usage[b.id], now) - decayed(usage[a.id], now) || a.name.localeCompare(b.name, 'fr'));
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Tous les mots cherchés doivent figurer dans le nom, sans tenir compte des accents. */
export function search(cards: Card[], query: string): Card[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return cards.filter((c) => words.every((w) => fold(c.name).includes(w)));
}
