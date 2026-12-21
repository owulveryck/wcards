import type { Decoded } from '../barcode/decode';
import { FORMATS, LABELS } from '../barcode/formats';
import { scanCamera, scanPhoto } from '../barcode/scanner';
import { edit, newCard, readable, sameCard, type Card, type CardFormat, type Code, type Content } from '../data/card';
import { embed, fromUrl, picture } from '../data/logo';
import { searchLogos, type Candidate } from '../data/logo-search';
import { decodeShare } from '../data/share';
import type { Place } from '../geo/place';
import { COLORS } from './colors';
import { $, message, note, plural } from './dom';

const dialog = $<HTMLDialogElement>('editor');
const video = $<HTMLVideoElement>('video');
const name = $<HTMLInputElement>('name');
const payload = $<HTMLInputElement>('payload');
const format = $<HTMLSelectElement>('format');
const customer = $<HTMLInputElement>('customer');
const memo = $<HTMLTextAreaElement>('memo');
const status = (text: string) => ($('scan-status').textContent = text);

let scan: AbortController | undefined;
let current: Card | undefined;
/** Contenu qu'un champ de saisie altérerait (binaire, GS1, retours à la ligne) : gardé à part. */
let exact: Code | undefined;
/** Contenu dont l'utilisateur a accepté l'enregistrement malgré l'avertissement. */
let accepted: string | undefined;
let locations: Place[] | undefined;
let logo: string | undefined;
let logoSource: string | undefined;

function showLogo(next: string | undefined, text = '', source?: string) {
  logo = next;
  logoSource = source;
  $('logo-preview').replaceChildren(...(next ? [picture(next, () => ($('logo-status').textContent = 'Logo inaccessible pour le moment.'))] : []));
  $('logo-remove').hidden = !next;
  $('logo-status').textContent = text;
}

/** Un chargement lent ne doit pas s'appliquer à une autre carte, ni remplacer un choix plus récent. */
let logoTurn = 0;
async function loadLogo(work: () => Promise<{ logo: string; text: string; source?: string }>) {
  const turn = ++logoTurn;
  $('logo-status').textContent = 'Chargement du logo…';
  try {
    const r = await work();
    if (turn === logoTurn) showLogo(r.logo, r.text, r.source);
  } catch (e) {
    if (turn === logoTurn) $('logo-status').textContent = `${message(e)}.`;
  }
}

let searching: AbortController | undefined;
let typing: ReturnType<typeof setTimeout> | undefined;

function stopSearch() {
  clearTimeout(typing);
  searching?.abort();
  searching = undefined;
  $('logo-found').hidden = true;
  $('logo-candidates').replaceChildren();
}

async function useLogo(url: string) {
  const r = await fromUrl(url);
  return { logo: r.logo, source: r.source, text: r.copied
    ? 'Logo copié sur ce téléphone.'
    : 'Ce site interdit la copie : le logo ne s’affichera qu’avec du réseau. Pour le garder, enregistrez l’image sur le téléphone puis choisissez-la.' };
}

/** Une proposition n'apparaît que si son image se charge, et n'est jamais appliquée sans accord. */
function propose(c: Candidate) {
  const b = document.createElement('button');
  const label = document.createElement('span');
  const detail = document.createElement('small');
  let shown = 0;
  const attempt = () => {
    const img = picture(c.urls[shown]!, () => {
      if (++shown < c.urls.length) attempt();
      else {
        b.remove();
        $('logo-found').hidden = !$('logo-candidates').childElementCount;
      }
    });
    b.prepend(img);
  };
  b.type = 'button';
  b.className = 'quiet';
  label.textContent = c.name;
  detail.textContent = c.detail;
  label.append(detail);
  b.append(label);
  b.onclick = () => {
    const url = c.urls[shown]!;
    stopSearch();
    void loadLogo(() => useLogo(url));
  };
  attempt();
  return b;
}

/** asked : à la demande, donc avec un compte rendu. Sinon, rien ne signale un échec. */
async function findLogo(asked: boolean) {
  const query = name.value.trim();
  stopSearch();
  if (query.length < 2) return asked ? name.focus() : undefined;
  const ctl = (searching = new AbortController());
  const say = (text: string) => asked && ($('logo-status').textContent = text);
  say('Recherche du logo…');
  try {
    const found = await searchLogos(query, AbortSignal.any([ctl.signal, AbortSignal.timeout(15_000)]));
    if (searching !== ctl) return;
    say(found.length ? '' : 'Aucun logo trouvé pour ce nom.');
    $('logo-found').hidden = !found.length;
    $('logo-candidates').replaceChildren(...found.map(propose));
    if (asked && found.length) $('logo-found').scrollIntoView({ block: 'center' });
  } catch {
    if (searching === ctl) say('Recherche de logos indisponible. Réessayez plus tard, avec du réseau.');
  }
}

const swatches = () => [...$('colors').querySelectorAll<HTMLInputElement>('input')];

function showPlaces() {
  $('places-count').textContent = locations?.length ? plural(locations.length, 'lieu enregistré', 'lieux enregistrés') : 'Aucun lieu enregistré';
}

function setCode(code: Code) {
  const plain = code.isGS1 ? undefined : readable(code);
  exact = plain === undefined ? code : undefined;
  payload.value = plain ?? (code.payloadEncoding ? 'Contenu binaire, conservé tel quel' : code.payload.replace(/\p{Cc}/gu, '␣'));
  payload.readOnly = format.disabled = Boolean(exact);
  $('unlock').hidden = !exact;
  format.value = code.format;
  summarize();
}

/** Le code est replié : son résumé suffit d'ordinaire. */
function summarize() {
  const label = format.selectedOptions[0]?.textContent ?? '';
  $('code-summary').textContent = payload.value ? `Code : ${label} · ${payload.value}` : 'Code : à saisir si la carte n’a pas été scannée';
}

function addSwatch(value: string, label: string): HTMLInputElement {
  const l = document.createElement('label');
  const input = document.createElement('input');
  const text = document.createElement('span');
  input.type = 'radio';
  input.name = 'color';
  input.value = value;
  text.textContent = label;
  text.className = value ? 'sr' : '';
  if (value) {
    l.style.backgroundColor = value;
    l.title = label;
  }
  l.append(input, text);
  $('colors').append(l);
  return input;
}

function fill(c: Content) {
  name.value = c.name;
  customer.value = c.customerNumber ?? '';
  memo.value = c.note ?? '';
  $<HTMLDetailsElement>('more').open = Boolean(c.customerNumber || c.note);
  $<HTMLDetailsElement>('code-box').open = false;
  locations = c.locations;
  showPlaces();
  stopSearch();
  logoTurn++;
  $<HTMLInputElement>('logo-url').value = '';
  showLogo(c.logo, '', c.logoSource);
  // Une couleur venue d'un fichier modifié à la main est conservée telle quelle.
  let match = swatches().find((i) => i.value === (c.color ?? ''));
  if (!match && c.color) match = addSwatch(c.color, 'Couleur actuelle');
  if (match) match.checked = true;
  setCode(c);
}

/** true si le texte contenait une carte partagée, valide ou non. */
function receive(text: string): boolean {
  try {
    const c = decodeShare(text);
    if (!c) return false;
    fill({ ...c, note: c.note ?? memo.value, logo: c.logo ?? logo, logoSource: c.logo ? undefined : logoSource });
    // Seule l'adresse du logo est transmise : en faire une copie, utilisable hors ligne.
    if (c.logo?.startsWith('https:')) void loadLogo(() => useLogo(c.logo!));
    status(`Carte « ${c.name} » reçue. Vérifiez-la, puis enregistrez-la.`);
  } catch (e) {
    status(message(e));
  }
  return true;
}

function pick(d: Decoded) {
  $('choices').replaceChildren();
  $('form-status').textContent = '';
  if (d.format === 'QR_CODE' && receive(d.payload)) return;
  if (!d.format) return status(`Type de code ${d.rawFormat} lu, mais non pris en charge.`);
  const { rawFormat: _, ...code } = d;
  setCode({ ...code, format: d.format });
  status(`${LABELS[d.format]} lu : ${payload.value}`);
  if (!name.value) name.focus();
}

async function camera() {
  if (scan) return scan.abort();
  const ctl = (scan = new AbortController());
  $('scan').lastElementChild!.textContent = 'Arrêter';
  $('choices').replaceChildren();
  status('Visez le code.');
  video.hidden = false;
  const start = performance.now();
  try {
    pick(await scanCamera(video, ctl.signal));
    note('Durée du scan', `${((performance.now() - start) / 1000).toFixed(1)} s`);
  } catch (e) {
    if (ctl.signal.aborted) status('');
    else {
      status(e instanceof DOMException && e.name === 'NotAllowedError'
        ? 'Caméra refusée. Choisissez une photo ou saisissez le numéro.' : `Caméra indisponible : ${message(e)}`);
      note('Caméra', e instanceof Error ? e.name : 'erreur');
    }
  } finally {
    scan = undefined;
    video.hidden = true;
    $('scan').lastElementChild!.textContent = 'Scanner la carte';
  }
}

async function photo(file: File) {
  scan?.abort();
  $('choices').replaceChildren();
  status('Analyse de la photo…');
  try {
    const found = await scanPhoto(file);
    if (!found.length) return status('Aucun code trouvé sur cette photo.');
    if (found.length === 1) return pick(found[0]!);
    status('Plusieurs codes trouvés. Lequel garder ?');
    $('choices').replaceChildren(...found.map((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quiet';
      b.textContent = `${d.format ? LABELS[d.format] : d.rawFormat} : ${(readable({ ...d, format: d.format ?? 'MANUAL_NUMBER' }) ?? 'contenu particulier').slice(0, 40)}`;
      b.onclick = () => pick(d);
      return b;
    }));
  } catch (e) {
    status(`Photo illisible : ${message(e)}`);
  }
}

/** Sans carte : ajout. */
export function openEditor(card?: Card) {
  current = card;
  $('editor-title').textContent = card ? 'Modifier la carte' : 'Nouvelle carte';
  accepted = undefined;
  fill(card ?? { name: '', format: 'EAN_13', payload: '' });
  $('save').textContent = 'Enregistrer';
  $('delete').hidden = !card;
  $('form-status').textContent = '';
  status('');
  $('choices').replaceChildren();
  dialog.showModal();
  dialog.scrollTop = 0;
}

export function setup(onSave: (c: Card) => Promise<void>, onDelete: (c: Card) => Promise<void>, existing: () => Promise<Card[]>,
  onPlaces: (title: string, places: Place[], save: (places: Place[]) => Promise<void>) => void,
) {
  for (const f of [...FORMATS, 'MANUAL_NUMBER'] as CardFormat[]) format.append(new Option(LABELS[f], f));
  addSwatch('', 'Auto');
  for (const [value, label] of Object.entries(COLORS)) addSwatch(value, label);
  $('manage-places').onclick = () => onPlaces(name.value.trim(), locations ?? [], async (next) => {
    // Comme le reste du formulaire : gardé par « Enregistrer ».
    locations = next.length ? next : undefined;
    showPlaces();
  });
  const address = $<HTMLInputElement>('logo-url');
  const useAddress = () => {
    if (!address.value.trim()) return void address.focus();
    void loadLogo(async () => {
      const r = await useLogo(address.value);
      address.value = '';
      return r;
    });
  };
  name.addEventListener('input', () => {
    // Une carte reçue en message se colle dans ce champ.
    if (receive(name.value)) return;
    stopSearch();
    if (!logo && navigator.onLine) typing = setTimeout(() => void findLogo(false), 800);
  });
  $('logo-search').onclick = () => void findLogo(true);
  $('logo-fetch').onclick = useAddress;
  address.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // ne pas enregistrer la carte
    useAddress();
  };
  $<HTMLInputElement>('logo-file').onchange = (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void loadLogo(async () => ({ logo: await embed(file), text: 'Logo copié sur ce téléphone.' }));
    input.value = '';
  };
  $('logo-remove').onclick = () => {
    logoTurn++;
    showLogo(undefined);
  };
  $('scan').onclick = () => void camera();
  $<HTMLInputElement>('photo').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) await photo(file);
    input.value = '';
  };
  // Une carte reçue peut être collée dans le champ du numéro.
  payload.oninput = () => void (receive(payload.value) || summarize());
  format.onchange = summarize;
  $('unlock').onclick = () => {
    setCode({ format: format.value as CardFormat, payload: '' });
    payload.focus();
  };
  $('editor-close').onclick = () => dialog.close();
  dialog.onclose = () => {
    scan?.abort();
    stopSearch();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) scan?.abort();
  });
  const guard = async (work: () => Promise<void>) => {
    try {
      await work();
      dialog.close();
    } catch (e) {
      $('form-status').textContent = `Enregistrement impossible : ${message(e)}`;
    }
  };
  $('delete').onclick = () => {
    const card = current;
    if (card && confirm(`Supprimer « ${card.name} » ? C’est définitif, sauf si elle est dans un fichier de sauvegarde.`)) void guard(() => onDelete(card));
  };
  $<HTMLFormElement>('form').onsubmit = async (e) => {
    e.preventDefault();
    const code: Code = exact ?? { format: format.value as CardFormat, payload: payload.value };
    const content: Content = { ...code, name: name.value, customerNumber: customer.value, note: memo.value,
      color: swatches().find((i) => i.checked)?.value || undefined, locations, logo,
      logoSource: logo?.startsWith('data:') ? logoSource : undefined };
    const card = current;
    const fail = (text: string) => {
      $('form-status').textContent = text;
      if (name.value.trim()) $<HTMLDetailsElement>('code-box').open = true; // c'est le code qui pose problème
    };
    // Pas de maxlength sur le champ : une carte reçue en message doit pouvoir y être collée entière.
    if (content.name.trim().length > 80) {
      $('form-status').textContent = 'Enseigne trop longue : 80 caractères au plus.';
      name.focus();
      return;
    }
    if (!content.name.trim() || !content.payload) {
      fail('Indiquez l’enseigne et le numéro.');
      (content.name.trim() ? payload : name).focus();
      return;
    }
    const key = JSON.stringify(code);
    // Ne pas contrôler à nouveau un code inchangé : renommer doit rester possible.
    if (accepted !== key && !(card && sameCard(card, code))) {
      let ok: boolean;
      try {
        ok = await (await import('../barcode/verify')).verify(code);
      } catch {
        return fail(`Ce contenu ne convient pas au type « ${LABELS[code.format]} ». Vérifiez le numéro ou choisissez un autre type.`);
      }
      if (!ok) {
        accepted = key;
        $('save').textContent = 'Enregistrer quand même';
        return fail('Le code redessiné ne se relit pas à l’identique : il risque d’être refusé en caisse. Essayez de scanner à nouveau la carte.');
      }
    }
    const twin = (await existing()).find((c) => c.id !== card?.id && sameCard(c, code));
    if (twin && !confirm(`Ce code est déjà enregistré sous « ${twin.name} ». L’enregistrer aussi sous « ${content.name.trim()} » ?`)) return;
    if (current !== card || !dialog.open) return; // fermé pendant le contrôle
    await guard(() => onSave(card ? edit(card, content) : newCard(content)));
  };
}
