import type { Card } from '../data/card';
import { encodeShare, lostLogo } from '../data/share';
import { $, message } from './dom';

const dialog = $<HTMLDialogElement>('sharing');
const personal = $<HTMLInputElement>('share-personal');
let current: Card | undefined;
let text = '';

export async function share(card: Card) {
  current = card;
  text = '';
  personal.checked = true;
  $('share-personal-box').hidden = !card.note && !card.locations?.length;
  dialog.showModal();
  await draw();
}

async function draw() {
  const card = current;
  if (!card) return;
  const mine = personal.checked;
  const data = await encodeShare(card, mine);
  if (current !== card || mine !== personal.checked) return; // changé entre-temps
  text = `Carte « ${card.name} », à coller dans wcards : ${data}`;
  $('sharing-title').textContent = `Partager « ${card.name} »`;
  $('share-status').textContent = lostLogo(card) ? 'Le logo n’est pas transmis : il vient de ce téléphone, pas du web.' : '';
  $('send').textContent = 'Envoyer';
  $('share-code').replaceChildren();
  try {
    const { render, layout } = await import('../barcode/render');
    const code = render({ format: 'QR_CODE', payload: data });
    if (current !== card || mine !== personal.checked) return; // changé entre-temps
    const size = layout(code, dialog.clientWidth, innerHeight - 430, devicePixelRatio);
    if (size.tooSmall) throw new Error('trop dense');
    $('share-code').innerHTML = code.svg; // produit par bwip-js
    const svg = $('share-code').querySelector('svg')!;
    svg.style.width = `${size.width}px`;
    svg.style.height = `${size.height}px`;
  } catch {
    $('share-status').textContent = 'Cette carte contient trop d’informations pour un code à scanner. Envoyez-la, ou retirez la note et les lieux.';
  }
}

export function setup() {
  personal.onchange = () => void draw();
  $('sharing-close').onclick = () => dialog.close();
  $('send').onclick = async () => {
    if (!text) return; // encore en préparation
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        $('share-status').textContent = 'Carte copiée : collez-la dans un message.';
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // partage annulé
      $('share-status').textContent = `Envoi impossible : ${message(e)}`;
    }
  };
}
