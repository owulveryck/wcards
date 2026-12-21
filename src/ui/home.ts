import { search, sortCards, type Usage } from '../data/order';
import type { Card } from '../data/card';
import { unsaved } from '../data/backup';
import { away, isNear, nearest, type Place } from '../geo/place';
import { dress } from './pass';
import { $, note, plural } from './dom';

let cards: Card[] = [];
let savedAt: string | undefined;
let usage: Usage = {};
let here: Place | undefined;
let open: (c: Card, from: HTMLElement) => void = () => {};

export function show(next: Card[], nextUsage: Usage, position: Place | undefined, lastSave: string | undefined) {
  cards = next;
  savedAt = lastSave;
  usage = nextUsage;
  here = position;
  draw();
}

/** Une carte de la pile : couleur, logo, nom et distance. */
export function tile(card: Card, onPick: (c: Card, from: HTMLElement) => void): HTMLLIElement {
  const li = document.createElement('li');
  const b = document.createElement('button');
  dress(b, card);
  const label = document.createElement('span');
  label.textContent = card.name;
  b.append(label);
  const far = nearest(card.locations, here);
  if (far !== undefined) {
    const s = document.createElement('small');
    s.textContent = isNear(card.locations, here) ? 'À proximité' : away(far);
    b.append(' ', s);
  }
  b.onclick = () => onPick(card, b);
  li.append(b);
  return li;
}

let sorted: Card[] = [];
/** Toutes les cartes, la plus proche d'abord, sans tenir compte de la recherche. */
export const order = () => sorted;

function draw() {
  const query = $<HTMLInputElement>('search').value;
  sorted = sortCards(cards, usage, Date.now(), here);
  const found = search(sorted, query);
  $('cards').replaceChildren(...found.map((card) => tile(card, open)));
  $('search-box').hidden = cards.length < 6 && !query;
  $('empty').textContent = !cards.length
    ? 'Aucune carte sur ce téléphone. Touchez + pour en ajouter une, ou importez un fichier de sauvegarde dans les réglages.'
    : found.length ? '' : 'Aucune carte ne correspond.';
  const waiting = unsaved(cards, savedAt);
  $('pending').hidden = !waiting;
  $('pending-text').textContent = `${plural(waiting, 'carte non sauvegardée', 'cartes non sauvegardées')}`;
  note('Cartes', `${cards.length}, dont ${waiting} non sauvegardées`);
}

export function setup(onOpen: typeof open) {
  open = onOpen;
  $('search').oninput = draw;
}
