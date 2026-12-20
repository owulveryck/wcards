import { distance, MAX_ACCURACY, MAX_PLACES, PlaceError, remember, type Fix, type Place } from '../geo/place';
import { $, message } from './dom';

const dialog = $<HTMLDialogElement>('places-dialog');
const status = (text: string): void => {
  $('places-status').textContent = text;
};

let list: Place[] = [];
let here: Place | undefined;
let save: (places: Place[]) => Promise<void> = async () => {};
/** Change à chaque ouverture et fermeture : une position trouvée trop tard est ignorée. */
let session = 0;

const away = (m: number) => (m < 1000 ? `à ${Math.round(m / 10) * 10} m` : `à ${(m / 1000).toLocaleString('fr', { maximumFractionDigits: m < 10_000 ? 1 : 0 })} km`);

async function apply(next: Place[], text: string) {
  try {
    await save(next);
    list = next;
    status(text);
  } catch (e) {
    status(`Enregistrement impossible : ${message(e)}.`);
  }
  draw();
}

function draw() {
  $('places-list').replaceChildren(...list.map((place, i) => {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const input = document.createElement('input');
    const info = document.createElement('small');
    const remove = document.createElement('button');
    label.append(`Lieu ${i + 1}`, input);
    input.value = place.name ?? '';
    input.maxLength = 60;
    input.placeholder = 'Nom, par exemple : centre-ville';
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.onchange = () => {
      const { name: _, ...rest } = place;
      const name = input.value.trim();
      void apply(list.map((p) => (p === place ? { ...rest, ...(name && { name }) } : p)), 'Nom enregistré.');
    };
    input.onkeydown = (e) => e.key === 'Enter' && input.blur();
    info.textContent = `${place.lat.toFixed(4)}, ${place.lng.toFixed(4)}${here ? ` · ${away(distance(place, here))}` : ''}`;
    remove.type = 'button';
    remove.className = 'danger';
    remove.textContent = 'Supprimer';
    remove.setAttribute('aria-label', `Supprimer ${place.name ?? `le lieu ${i + 1}`}`);
    remove.onclick = () => void apply(list.filter((p) => p !== place), 'Lieu supprimé.');
    li.append(label, info, remove);
    return li;
  }));
  $('places-empty').hidden = list.length > 0;
}

/** onSave reçoit la liste complète après chaque changement. */
export function open(title: string, places: Place[], position: Place | undefined, onSave: typeof save) {
  session++;
  list = places;
  here = position;
  save = onSave;
  $('places-title').textContent = title ? `Lieux de « ${title} »` : 'Lieux';
  status('');
  draw();
  dialog.showModal();
}

export function setup(find: () => Promise<Fix>) {
  $('places-close').onclick = () => dialog.close();
  dialog.onclose = () => session++;
  $('place-add').onclick = async () => {
    const turn = session;
    status('Recherche de votre position…');
    try {
      if (list.length >= MAX_PLACES) throw new PlaceError(`${MAX_PLACES} lieux au maximum : supprimez-en un d’abord`);
      const fix = await find();
      if (turn !== session) return;
      if (fix.accuracy > MAX_ACCURACY) throw new PlaceError('Position trop imprécise. Réessayez près de l’entrée');
      here = fix;
      const next = remember(list, fix);
      if (!next) {
        draw();
        return status('Vous êtes dans un lieu déjà enregistré.');
      }
      await apply(next, 'Lieu enregistré. Vous pouvez lui donner un nom.');
      $('places-list').querySelector<HTMLInputElement>('li:last-child input')?.focus();
    } catch (e) {
      if (turn === session) status(`${message(e)}.`);
    }
  };
}
