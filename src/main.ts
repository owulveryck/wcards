import { used, type Usage } from './data/order';
import { store } from './data/store';
import { edit, type Card } from './data/card';
import { adjust, allowed, fresh, isNear, MAX_ACCURACY, pickShop, locate, PlaceError, type Fix, type Place } from './geo/place';
import { registerWorker } from './pwa/register';
import * as checkout from './ui/checkout';
import { $, message, note } from './ui/dom';
import * as editor from './ui/editor';
import * as home from './ui/home';
import * as places from './ui/places';
import * as settings from './ui/settings';
import * as sharing from './ui/sharing';

// GitHub Pages ne permet pas d'interdire l'affichage dans un autre site.
if (window.top !== window.self) {
  document.documentElement.replaceChildren();
  throw new Error('Affichage dans un cadre refusé');
}

const installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
// « standalone » n'existe que dans Safari sur iPhone et iPad.
$('install').hidden = $('install-settings').hidden = installed || !('standalone' in navigator);
note('Mode', installed ? 'application installée' : 'navigateur');
note('Écran', `${innerWidth} × ${innerHeight}, densité ${devicePixelRatio}`);
note('Navigateur', navigator.userAgent);

const USAGE = 'usage';
const POSITION = 'position';
/** L'utilisateur a accepté d'être localisé : ne plus le lui demander à chaque ouverture. */
const NEARBY = 'nearby';
const agreed = async () => (await store.get<boolean>(NEARBY).catch(() => false)) || allowed();
let here: Fix | undefined;
async function refresh() {
  const [cards, usage, fix, savedAt] = await Promise.all([
    store.all(), store.get<Usage>(USAGE), store.get<Fix>(POSITION), store.get<string>(settings.SAVED_AT),
  ]);
  here = fresh(fix);
  home.show(cards, usage ?? {}, here, savedAt);
  // Le bouton n'a d'intérêt qu'avec un magasin mémorisé et sans localisation automatique.
  $('nearby').hidden = !cards.some((c) => c.locations?.length) || (await agreed());
}

/** Cette position ne figure pas dans les sauvegardes ; les lieux enregistrés, si. */
async function findPosition(maximumAge?: number): Promise<Fix> {
  let fix: Fix;
  try {
    fix = await locate(maximumAge);
  } catch (e) {
    // Refus : oublier l'accord, le bouton réapparaît.
    if (e instanceof PlaceError && e.denied) await store.set(NEARBY, false).then(refresh, () => {});
    throw e;
  }
  void store.set(NEARBY, true).catch(() => {});
  await store.set(POSITION, fix);
  here = fix;
  note('Localisation', `précise à ${Math.round(fix.accuracy)} m`);
  return fix;
}

// Ne jamais déplacer une carte sous le doigt : dès que l'écran est touché, le
// nouvel ordre attend le prochain passage par l'accueil.
let touched = false;
for (const e of ['pointerdown', 'keydown', 'scroll'] as const) addEventListener(e, () => (touched = true), { passive: true });

/** Sans question à l'utilisateur : seulement s'il a déjà accepté une fois. */
async function followPosition() {
  if (!(await store.all()).some((c) => c.locations?.length) || !(await agreed())) return;
  touched = false;
  await findPosition();
  if (touched) return;
  await refresh();
  await showNearest();
}

/** Dans un magasin connu, sa carte s'ouvre seule, les autres pliées dessous. Jamais sous le doigt. */
async function showNearest() {
  if (touched || document.querySelector('dialog[open]')) return;
  const card = pickShop(home.order(), fresh(here));
  if (card) await checkout.present(card, undefined, true);
}

$('nearby').onclick = async () => {
  $('nearby-status').textContent = 'Recherche de votre position…';
  try {
    await findPosition();
    $('nearby-status').textContent = '';
    await refresh();
  } catch (e) {
    $('nearby-status').textContent = `${message(e)}.`;
  }
};

async function savePlaces(id: string, places: Place[]): Promise<Card> {
  // Relire la carte : elle a pu changer entre-temps.
  const now = (await store.all()).find((c) => c.id === id);
  if (!now) throw new PlaceError('Cette carte n’existe plus');
  const next = edit(now, { ...now, locations: places.length ? places : undefined });
  await store.put(next);
  return next;
}

function openCard(card: Card, from?: HTMLElement) {
  void checkout.present(card, from);
  void store.get<Usage>(USAGE).then((u) => store.set(USAGE, used(u ?? {}, card.id))).catch(() => {});
}
home.setup(openCard);
// L'ordre change à la fermeture seulement, jamais sous le doigt.
checkout.setup(editor.openEditor, sharing.share, (card, changed) => {
  places.open(card.name, card.locations ?? [], here, async (next) => changed(await savePlaces(card.id, next)));
}, (card) => isNear(card.locations, fresh(here)), () => void refresh(), home.order, openCard, async (card) => {
  // Le magasin est ici : corriger son lieu sur cette carte, ou en ajouter un.
  const fix = await findPosition(0);
  if (fix.accuracy > MAX_ACCURACY) throw new PlaceError('Position trop imprécise. Réessayez près de l’entrée');
  const now = (await store.all()).find((c) => c.id === card.id) ?? card;
  const { places: next, replaced } = adjust(now.locations, fix);
  return { card: await savePlaces(card.id, next), replaced };
});
editor.setup(
  async (card) => {
    await store.put(card);
    void navigator.storage?.persist?.().then((ok) => note('Stockage', ok ? 'persistant' : 'non garanti'));
    await refresh();
  },
  async (card) => {
    await store.remove(card.id);
    await refresh();
  },
  store.all,
  (title, list, save) => places.open(title, list, here, save),
);
places.setup(() => findPosition(0)); // un lieu s'enregistre là où l'on est maintenant
settings.setup(refresh);
sharing.setup();
$('add').onclick = () => editor.openEditor();
$('open-settings').onclick = $('backup').onclick = settings.openSettings;

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // Au retour dans l'application, ne pas garder l'ordre d'un endroit quitté depuis longtemps.
  if (here && !fresh(here)) void refresh();
  void followPosition().catch((e) => note('Localisation', message(e)));
});

registerWorker((apply) => {
  $('update').hidden = false;
  $('apply-update').onclick = apply;
}).then((s) => note('Hors ligne', s), (e) => note('Hors ligne', message(e)));

refresh()
  .then(() => void followPosition().catch((e) => note('Localisation', message(e))))
  .catch((e) => ($('empty').textContent = `Stockage du téléphone indisponible : ${message(e)}`))
  .finally(checkout.preload);
