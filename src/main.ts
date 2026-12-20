import type { Decoded } from './barcode/decode';
import { FORMATS } from './barcode/formats';
import { layout, render, type Barcode } from './barcode/render';
import { scanCamera, scanPhoto } from './barcode/scanner';
import { toPng } from './barcode/png';
import { newCard, type CardFormat } from './data/card';
import * as store from './data/store';
import type { Entry } from './data/store';
import { plan } from './data/sync';
import * as auth from './google/auth';
import { Drive, ExpiredError } from './google/drive';

// GitHub Pages ne permet pas d'interdire l'affichage dans un autre site.
if (window.top !== window.self) {
  document.documentElement.replaceChildren();
  throw new Error('Affichage dans un cadre refusé');
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// --- Diagnostic -----------------------------------------------------------
const diag = new Map<string, string>();
function note(key: string, value: string) {
  diag.set(key, value);
  $('diag').replaceChildren(...[...diag].flatMap(([k, v]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    return [dt, dd];
  }));
}
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
note('Mode', standalone ? 'application installée' : 'navigateur');
note('Écran', `${innerWidth} × ${innerHeight}, densité ${devicePixelRatio}`);
note('Wake Lock', 'wakeLock' in navigator ? 'disponible, non testé' : 'absent');
note('Navigateur', navigator.userAgent);
$('copy').onclick = async () => {
  // Ni email ni contenu de carte : ce texte est fait pour être partagé.
  try {
    await navigator.clipboard.writeText([...diag].map(([k, v]) => `${k} : ${v}`).join('\n'));
    $('copy').textContent = 'Copié';
  } catch {
    $('copy').textContent = 'Copie refusée';
  }
};

// --- Cartes et Drive ------------------------------------------------------
const drive = new Drive(auth.accessToken);
let entries: Entry[] = [];
let syncing = false;

async function refresh() {
  entries = (await store.all()).sort((a, b) => a.card.name.localeCompare(b.card.name, 'fr'));
  const visible = entries.filter((e) => e.pending !== 'delete');
  $('cards').replaceChildren(...visible.map(({ card, pending }) => {
    const li = document.createElement('li');
    const open = document.createElement('button');
    open.className = 'open';
    open.textContent = card.name;
    if (pending) {
      const s = document.createElement('small');
      s.textContent = 'non sauvegardée';
      open.append(s);
    }
    open.onclick = () => checkout(card.format, card.payload);
    const del = document.createElement('button');
    del.className = 'alt';
    del.textContent = 'Supprimer';
    del.setAttribute('aria-label', `Supprimer ${card.name}`);
    del.onclick = async () => {
      if (!confirm(`Supprimer « ${card.name} » ? Si elle est dans Drive, elle ira dans la corbeille.`)) return;
      await store.put({ card, pending: 'delete' });
      await refresh();
      if (auth.accessToken()) await sync();
    };
    li.append(open, del);
    return li;
  }));
  const waiting = entries.filter((e) => e.pending).length;
  const connected = Boolean(auth.accessToken());
  $('redirect').hidden = $('popup').hidden = connected || !auth.configured;
  $('sync').hidden = !connected;
  if (!syncing) {
    $('sync-status').textContent = waiting
      ? `${waiting} changement${waiting > 1 ? 's' : ''} à envoyer vers Drive.`
      : visible.length ? 'Tout est sauvegardé dans Drive.' : 'Aucune carte sur ce téléphone.';
  }
  note('Cartes', `${visible.length}, dont ${waiting} en attente`);
}

async function sync() {
  if (syncing) return;
  syncing = true;
  $('sync-status').textContent = 'Synchronisation…';
  let outcome: string;
  try {
    const before = await store.all();
    const { cards, unreadable } = await drive.pull();
    const p = plan(before, cards);
    // Un fichier illisible n'est ni écrasé ni interprété comme une suppression.
    const keep = before.filter((e) => unreadable.includes(e.card.id));
    const skip = new Set(unreadable);
    for (const c of p.save) if (!skip.has(c.id)) await drive.save(c, await toPng(c));
    for (const id of p.remove) await drive.trash(id);
    // Un changement fait pendant la synchronisation reste en attente.
    const at = new Map(before.map((e) => [e.card.id, `${e.card.updatedAt}${e.pending ?? ''}`]));
    const late = (await store.all()).filter((e) => e.pending && at.get(e.card.id) !== `${e.card.updatedAt}${e.pending}`);
    const held = new Set([...late, ...keep].map((e) => e.card.id));
    await store.replaceAll([
      ...p.result.filter((c) => !held.has(c.id)).map((card) => ({ card })),
      ...keep.filter((e) => !late.some((l) => l.card.id === e.card.id)), ...late,
    ]);
    outcome = unreadable.length ? `Synchronisé. ${unreadable.length} fichier(s) illisible(s) dans Drive, laissé(s) tel(s) quel(s).` : 'Synchronisé avec Drive.';
    if (p.suspicious) outcome = 'Aucune carte dans ce Drive. Est-ce le bon compte Google ? Les cartes de ce téléphone sont conservées.';
    note('Drive', `${cards.length} carte(s) lue(s), ${p.save.length} envoyée(s), ${p.remove.length} supprimée(s)`);
  } catch (e) {
    if (e instanceof ExpiredError) auth.forget();
    outcome = `${message(e)}. Vos cartes restent sur ce téléphone.`;
    note('Drive', message(e));
  }
  await refresh();
  syncing = false;
  $('sync-status').textContent = outcome;
}

$('sync').onclick = () => void sync();
$('redirect').onclick = () => auth.connectByRedirect();
$('popup').onclick = async () => {
  try {
    await auth.connectByPopup();
    note('Connexion', 'réussie par fenêtre');
    await sync();
  } catch (e) {
    note('Connexion', message(e));
    $('sync-status').textContent = message(e);
  }
};
// Le script doit être prêt avant le geste, sinon iOS bloque la fenêtre.
for (const ev of ['pointerenter', 'focus', 'touchstart'] as const) {
  $('popup').addEventListener(ev, () => void auth.loadPopup().catch(() => {}), { once: true, passive: true });
}
$('wipe').onclick = async () => {
  const waiting = entries.filter((e) => e.pending).length;
  if (!confirm(waiting ? `${waiting} changement(s) non envoyé(s) seront perdus. Effacer ?` : 'Effacer les cartes de ce téléphone ? Elles restent dans Drive.')) return;
  await store.clear();
  auth.forget();
  await refresh();
};

async function start() {
  if (!auth.configured) note('Connexion', 'identifiant client Google absent de cette version');
  let back = false;
  let failure = '';
  try {
    back = auth.consumeRedirect();
    if (back) note('Connexion', 'réussie par redirection');
  } catch (e) {
    failure = message(e);
    note('Connexion', failure);
  }
  await refresh();
  if (failure) $('sync-status').textContent = failure;
  if (back) await sync();
}

// --- Scan -----------------------------------------------------------------
let scan: AbortController | undefined;
const video = $<HTMLVideoElement>('video');

function found(d: Decoded, source: string) {
  if (!d.format) {
    $('scan-status').textContent = `Format ${d.rawFormat} lu, mais non pris en charge.`;
    return;
  }
  $('scan-status').textContent = `${d.format} : ${d.payload}`;
  $<HTMLSelectElement>('format').value = d.format;
  $<HTMLInputElement>('payload').value = d.payload;
  $('form-status').textContent = '';
  note(source, `${d.format} lu`);
}

$('scan').onclick = async () => {
  if (scan) return scan.abort();
  const ctl = (scan = new AbortController());
  $('scan').textContent = 'Arrêter';
  $('scan-status').textContent = 'Visez le code.';
  video.hidden = false;
  const start = performance.now();
  try {
    const d = await scanCamera(video, ctl.signal);
    found(d, 'Caméra');
    note('Durée du scan', `${((performance.now() - start) / 1000).toFixed(1)} s`);
  } catch (e) {
    if (ctl.signal.aborted) $('scan-status').textContent = 'Scan arrêté.';
    else {
      const denied = e instanceof DOMException && e.name === 'NotAllowedError';
      $('scan-status').textContent = denied ? 'Caméra refusée. Choisissez une photo ou saisissez le code.' : `Caméra indisponible : ${message(e)}`;
      note('Caméra', e instanceof Error ? e.name : 'erreur');
    }
  } finally {
    scan = undefined;
    video.hidden = true;
    $('scan').textContent = 'Ouvrir la caméra';
  }
};

$<HTMLInputElement>('photo').onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  scan?.abort();
  $('scan-status').textContent = 'Analyse de la photo…';
  try {
    const [first] = await scanPhoto(file);
    if (first) found(first, 'Photo');
    else $('scan-status').textContent = 'Aucun code trouvé sur cette photo.';
  } catch (err) {
    $('scan-status').textContent = `Photo illisible : ${message(err)}`;
  } finally {
    input.value = '';
  }
};

// --- Mode caisse ----------------------------------------------------------
const dialog = $<HTMLDialogElement>('checkout');
let shown: Barcode | undefined;
let lock: WakeLockSentinel | undefined;

async function keepAwake() {
  if (!('wakeLock' in navigator)) return;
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

function draw() {
  if (!shown || !dialog.open) return;
  const l = layout(shown, dialog.clientWidth, innerHeight - 220, devicePixelRatio);
  const box = $('code');
  box.innerHTML = shown.svg; // produit par bwip-js, sans texte de l'utilisateur
  const svg = box.querySelector('svg')!;
  svg.style.width = `${l.width}px`;
  svg.style.height = `${l.height}px`;
  box.style.width = `${l.rotated ? l.height : l.width}px`;
  box.style.height = `${l.rotated ? l.width : l.height}px`;
  if (l.rotated) svg.style.transform = `translateX(${l.height}px) rotate(90deg)`;
  // Le centrage peut tomber entre deux pixels physiques et rendre les barres floues.
  box.style.translate = '';
  const r = box.getBoundingClientRect();
  const snap = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio - v;
  box.style.translate = `${snap(r.left)}px ${snap(r.top)}px`;
  $('checkout-info').textContent = l.tooSmall ? 'Code très dense : la douchette peut échouer, dictez le numéro.' : 'Montez la luminosité de l’écran.';
  note('Dernier code', `module ${l.module.toFixed(2)} px${l.rotated ? ', pivoté' : ''}${l.tooSmall ? ', trop dense' : ''}`);
}

/** Affiche le code en plein écran. Renvoie false si le contenu est invalide. */
function checkout(format: CardFormat, payload: string): boolean {
  try {
    shown = format === 'MANUAL_NUMBER' ? undefined : render(format, payload);
  } catch (err) {
    $('form-status').textContent = `Contenu invalide pour ce format (${message(err)}).`;
    return false;
  }
  scan?.abort();
  $('code').replaceChildren();
  $('code').removeAttribute('style');
  $('checkout-info').textContent = shown ? '' : 'Numéro à dicter en caisse.';
  $('number').textContent = payload;
  dialog.showModal();
  draw();
  void keepAwake();
  return true;
}

const fields = () => ({
  name: $<HTMLInputElement>('name').value,
  format: $<HTMLSelectElement>('format').value as CardFormat,
  payload: $<HTMLInputElement>('payload').value,
});
$('preview').onclick = () => {
  const f = fields();
  if (f.payload && checkout(f.format, f.payload)) $('form-status').textContent = '';
};
$<HTMLFormElement>('form').onsubmit = async (e) => {
  e.preventDefault();
  const f = fields();
  if (!f.name.trim() || !f.payload) {
    $('form-status').textContent = 'Indiquez l’enseigne et le contenu du code.';
    return;
  }
  try {
    if (f.format !== 'MANUAL_NUMBER') render(f.format, f.payload);
  } catch (err) {
    $('form-status').textContent = `Contenu invalide pour ce format (${message(err)}).`;
    return;
  }
  // Enregistrée sur le téléphone d'abord : aucune connexion n'est nécessaire.
  await store.put({ card: newCard(f.name, f.format, f.payload), pending: 'save' });
  void navigator.storage?.persist?.().then((ok) => note('Stockage', ok ? 'persistant' : 'non garanti'));
  $<HTMLInputElement>('name').value = $<HTMLInputElement>('payload').value = '';
  $('form-status').textContent = 'Carte enregistrée sur ce téléphone.';
  await refresh();
  if (auth.accessToken()) await sync();
};
$('close').onclick = () => dialog.close();
dialog.onclose = () => {
  void lock?.release();
  lock = undefined;
};
addEventListener('resize', draw);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return scan?.abort();
  if (dialog.open) void keepAwake();
});

for (const f of [...FORMATS, 'MANUAL_NUMBER']) $('format').append(new Option(f === 'MANUAL_NUMBER' ? 'Numéro seul, sans code' : f, f));
void start().catch((e) => ($('sync-status').textContent = `Stockage du téléphone indisponible : ${message(e)}`));
