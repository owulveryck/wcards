import { fromText, merge, toFile } from '../data/backup';
import { store } from '../data/store';
import { $, diagnostic, message, note, plural } from './dom';

const dialog = $<HTMLDialogElement>('settings');
const status = (text: string): void => {
  $('backup-status').textContent = text;
};
export const SAVED_AT = 'savedAt';

async function showSaved() {
  const at = await store.get<string>(SAVED_AT).catch(() => undefined);
  $('saved-when').textContent = at
    ? `Dernière sauvegarde : ${new Date(at).toLocaleDateString('fr', { day: 'numeric', month: 'long', year: 'numeric' })}.`
    : 'Aucune sauvegarde depuis ce téléphone.';
}

export function openSettings() {
  if (dialog.open) return;
  $('backup-status').textContent = '';
  for (const d of dialog.querySelectorAll('details')) d.open = false;
  void showSaved();
  dialog.showModal();
}

/** true si le fichier a été remis à l'utilisateur. */
async function deliver(file: File): Promise<boolean> {
  // Dans l'application installée sur iPhone, seul le partage permet d'enregistrer un fichier.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      note('Sauvegarde', `partage refusé (${e instanceof Error ? e.name : 'erreur'})`);
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}

async function save(changed: () => Promise<void>) {
  const cards = await store.all();
  if (!cards.length) return status('Aucune carte à sauvegarder.');
  const now = new Date();
  if (!(await deliver(toFile(cards, now)))) return status('Sauvegarde annulée.');
  await store.set(SAVED_AT, now.toISOString());
  status(`${plural(cards.length, 'carte', 'cartes')} dans le fichier. Gardez-le hors de ce téléphone : il contient vos numéros en clair.`);
  note('Sauvegarde', 'fichier créé');
  void showSaved();
  await changed();
}

async function restore(file: File, changed: () => Promise<void>) {
  const { cards, invalid } = fromText(await file.text());
  const local = await store.all();
  const m = merge(local, cards);
  await store.put(...m.added, ...m.updated);
  // Sur un téléphone vide, le fichier importé est déjà la sauvegarde.
  if (!local.length && cards.length) await store.set(SAVED_AT, cards.map((c) => c.updatedAt).sort().at(-1));
  status([
    `${plural(m.added.length, 'carte ajoutée', 'cartes ajoutées')}, ${plural(m.updated.length, 'mise à jour', 'mises à jour')}, ${plural(m.kept, 'déjà présente', 'déjà présentes')}.`,
    ...(invalid ? [`${plural(invalid, 'carte abîmée ignorée', 'cartes abîmées ignorées')}.`] : []),
  ].join(' '));
  note('Restauration', `${m.added.length} ajoutées, ${m.updated.length} mises à jour, ${m.kept} gardées, ${invalid} ignorées`);
  void navigator.storage?.persist?.();
  void showSaved();
  await changed();
}

export function setup(changed: () => Promise<void>) {
  const guard = (work: Promise<void>) => work.catch((e) => {
    status(`${message(e)}.`);
    note('Sauvegarde', message(e));
  });
  $('settings-close').onclick = () => dialog.close();
  $('export').onclick = () => void guard(save(changed));
  $<HTMLInputElement>('import').onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) await guard(restore(file, changed));
    input.value = '';
  };
  $('wipe').onclick = async () => {
    if (!confirm('Effacer toutes les cartes de ce téléphone ? Sans fichier de sauvegarde, elles seront perdues.')) return;
    await guard(store.clear().then(changed).then(() => status('Cartes effacées.')).then(showSaved));
  };
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(diagnostic());
      $('copy').lastChild!.textContent = 'Copié';
    } catch {
      $('copy').lastChild!.textContent = 'Copie refusée';
    }
  };
}
