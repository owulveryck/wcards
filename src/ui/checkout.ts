import { readable, type Card } from '../data/card';
import type { Barcode } from '../barcode/render';
import { $, message, note } from './dom';
import { dress } from './pass';
import { automatic, ink } from './colors';

const dialog = $<HTMLDialogElement>('checkout');
// L'encodeur pèse lourd : chargé à part, juste après l'affichage de l'accueil.
const barcode = () => import('../barcode/render');
export const preload = () => void barcode().catch(() => {});

let shown: Barcode | undefined;
let lock: WakeLockSentinel | undefined;
let current: Card | undefined;
let near: (c: Card) => boolean = () => false;
let others: () => Card[] = () => [];

/** Quelques autres cartes en pile pliée ; le dernier pli dit combien il y en a. */
function fold(card: Card) {
  const rest = others().filter((c) => c.id !== card.id);
  const pile = $('folded');
  pile.hidden = !rest.length;
  const label = rest.length === 1 ? '1 autre carte' : `${rest.length} autres cartes`;
  pile.setAttribute('aria-label', `Revenir à toutes les cartes (${label})`);
  pile.replaceChildren(...rest.slice(0, 4).reverse().map((c, i, shown) => {
    const s = document.createElement('span');
    const color = c.color ?? automatic(c.name);
    s.style.setProperty('--tile', color);
    s.style.setProperty('--ink', ink(color));
    if (i === shown.length - 1) s.textContent = label;
    return s;
  }));
}

/** Carte choisie à la main, sans lieu connu autour : proposer d'enregistrer celui-ci. */
function suggest(card: Card) {
  const known = near(card);
  $('place-hint').hidden = known;
  $('remember').textContent = known ? 'Gérer les lieux' : 'Enregistrer ce lieu';
}

async function keepAwake() {
  if (!('wakeLock' in navigator)) return note('Wake Lock', 'absent');
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!dialog.open) return void l.release();
    await lock?.release();
    lock = l;
    note('Wake Lock', 'obtenu');
  } catch (e) {
    note('Wake Lock', `refusé (${e instanceof Error ? e.name : 'erreur'})`);
  }
}

async function draw() {
  const { layout } = await barcode();
  if (!shown || !dialog.open) return;
  const box = $('code');
  box.replaceChildren();
  box.removeAttribute('style');
  $('checkout-info').textContent = 'Montez la luminosité de l’écran.';
  // Toute la place laissée par le reste de l'écran, code vide.
  const { paddingTop, paddingBottom } = getComputedStyle(dialog);
  const pile = $('folded');
  const free = dialog.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom) - $('checkout-body').offsetHeight - (pile.hidden ? 0 : pile.offsetHeight + 12);
  const l = layout(shown, $('panel').clientWidth, Math.max(free, 160), devicePixelRatio);
  box.innerHTML = shown.svg; // produit par bwip-js, sans texte de l'utilisateur
  const svg = box.querySelector('svg')!;
  svg.style.width = `${l.width}px`;
  svg.style.height = `${l.height}px`;
  box.style.width = `${l.rotated ? l.height : l.width}px`;
  box.style.height = `${l.rotated ? l.width : l.height}px`;
  if (l.rotated) svg.style.transform = `translateX(${l.height}px) rotate(90deg)`;
  if (l.tooSmall) $('checkout-info').textContent = 'Code très dense : si la lecture échoue, dictez le numéro.';
  // Le centrage peut tomber entre deux pixels physiques et rendre les barres floues.
  box.style.translate = '';
  const r = box.getBoundingClientRect();
  const snap = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio - v;
  box.style.translate = `${snap(r.left)}px ${snap(r.top)}px`;
  note('Dernier code', `module ${l.module.toFixed(2)} px${l.rotated ? ', pivoté' : ''}${l.tooSmall ? ', trop dense' : ''}`);
}

/** La carte touchée s'élève de la pile. Sans effet si le navigateur ou l'utilisateur ne veut pas d'animation. */
async function lift(from: HTMLElement | undefined) {
  if (!from || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.showModal();
  from.style.viewTransitionName = 'pass';
  const t = document.startViewTransition(() => {
    from.style.viewTransitionName = '';
    $('pass').style.viewTransitionName = 'pass';
    dialog.showModal();
  });
  t.ready.catch(() => {}); // animation sautée : l'écran est affiché quand même
  t.finished.catch(() => {}).finally(() => ($('pass').style.viewTransitionName = ''));
  await t.updateCallbackDone;
}

export async function present(card: Card, from?: HTMLElement): Promise<void> {
  if (current) return; // double tapotement pendant l'animation
  current = card;
  shown = undefined;
  dress($('pass-head'), card);
  $('pass').style.cssText = $('pass-head').style.cssText;
  const title = document.createElement('h2');
  title.id = 'checkout-name';
  title.textContent = card.name;
  $('pass-head').append(title);
  const number = card.customerNumber ?? readable(card);
  $('number').textContent = number ?? '';
  $('code').replaceChildren();
  $('code').removeAttribute('style');
  suggest(card);
  fold(card);
  $('checkout-info').textContent = card.format === 'MANUAL_NUMBER' ? 'Numéro à dicter en caisse.' : '';
  await lift(from);
  void keepAwake();
  if (card.format === 'MANUAL_NUMBER') return;
  try {
    const { render } = await barcode();
    if (current !== card) return;
    shown = render(card);
    await draw();
  } catch (e) {
    // Le numéro reste affiché : la carte sert encore.
    $('checkout-info').textContent = `Code impossible à dessiner (${message(e)}).${number ? ' Dictez le numéro.' : ''}`;
  }
}

export function setup(onEdit: (c: Card) => void, onShare: (c: Card) => void, onPlaces: (c: Card, changed: (c: Card) => void) => void, isNear: (c: Card) => boolean, onClose: () => void, list: () => Card[]) {
  near = isNear;
  others = list;
  $('checkout-close').onclick = $('folded').onclick = () => dialog.close();
  $('edit').onclick = () => {
    const card = current;
    dialog.close();
    if (card) onEdit(card);
  };
  $('remember').onclick = () => {
    const card = current;
    if (card) onPlaces(card, (next) => {
      if (current?.id !== card.id) return;
      current = next;
    });
  };
  // Les lieux ou la position ont pu changer.
  $('places-dialog').addEventListener('close', () => current && suggest(current));
  $('share').onclick = () => {
    if (current) onShare(current); // par-dessus : on revient ensuite à la caisse
  };
  dialog.onclose = () => {
    current = undefined;
    void lock?.release();
    lock = undefined;
    onClose();
  };
  addEventListener('resize', () => void draw());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && dialog.open) void keepAwake();
  });
}
