import { parseCard, sameCard, type Card } from './card';

/**
 * Sauvegarde : un seul fichier JSON, lisible sans l'application. Le format et le
 * contenu de chaque carte suffisent à recréer son code ailleurs.
 */
export function toFile(cards: Card[], now = new Date()): File {
  const text = JSON.stringify({ app: 'wcards', schema: 1, exportedAt: now.toISOString(), cards }, null, 2) + '\n';
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  // Extension propre : l'iPhone ne l'ouvre pas d'office dans une autre application.
  return new File([text], `wcards-${day}.wcards`, { type: 'application/octet-stream' });
}

export interface Backup {
  cards: Card[];
  /** Cartes abîmées, ignorées sans bloquer les autres. */
  invalid: number;
}

export function fromText(text: string): Backup {
  let doc: { app?: unknown; schema?: unknown; cards?: unknown } | null;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Ce fichier n’est pas une sauvegarde wcards');
  }
  if (doc?.app !== 'wcards' || !Array.isArray(doc.cards)) throw new Error('Ce fichier n’est pas une sauvegarde wcards');
  if (doc.schema !== 1) throw new Error('Sauvegarde créée par une version plus récente de l’application');
  const cards = new Map<string, Card>();
  let invalid = 0;
  for (const c of doc.cards as unknown[]) {
    try {
      const card = parseCard(c);
      const twin = cards.get(card.id);
      if (!twin || card.updatedAt > twin.updatedAt) cards.set(card.id, card);
    } catch {
      invalid++;
    }
  }
  return { cards: [...cards.values()], invalid };
}

export interface Merge {
  added: Card[];
  updated: Card[];
  /** Déjà présentes, identiques ou plus récentes ici. */
  kept: number;
}

/** Complète les cartes présentes : la plus récente l'emporte, rien n'est supprimé. */
export function merge(local: Card[], incoming: Card[]): Merge {
  const mine = new Map(local.map((c) => [c.id, c]));
  const out: Merge = { added: [], updated: [], kept: 0 };
  for (const c of incoming) {
    const old = mine.get(c.id);
    if (old) {
      if (c.updatedAt > old.updatedAt) out.updated.push(c);
      else out.kept++;
    } else if (local.some((l) => l.name === c.name && sameCard(l, c))) out.kept++; // recréée à la main entre-temps
    else out.added.push(c);
  }
  return out;
}

/** Cartes ajoutées ou modifiées depuis la dernière sauvegarde. */
export const unsaved = (cards: Card[], savedAt: string | undefined): number =>
  cards.filter((c) => !savedAt || c.updatedAt > savedAt).length;
