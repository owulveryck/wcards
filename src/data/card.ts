import { FORMATS, type Format } from '../barcode/formats';

export type CardFormat = Format | 'MANUAL_NUMBER';

export interface Card {
  id: string;
  name: string;
  format: CardFormat;
  /** Contenu exact du code : jamais nettoyé ni converti en nombre. */
  payload: string;
  createdAt: string;
  updatedAt: string;
}

export function newCard(name: string, format: CardFormat, payload: string, now = new Date()): Card {
  const at = now.toISOString();
  return { id: crypto.randomUUID(), name: name.trim(), format, payload, createdAt: at, updatedAt: at };
}

export const serialize = (card: Card): string => JSON.stringify({ app: 'wcards', schema: 1, card }, null, 2) + '\n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Lit un carte.json. Le fichier est modifiable à la main dans Drive : tout est vérifié. */
export function parse(text: string): Card {
  const doc = JSON.parse(text) as { app?: unknown; schema?: unknown; card?: Record<string, unknown> } | null;
  if (doc?.app !== 'wcards' || !doc.card || typeof doc.card !== 'object') throw new Error('Ce fichier n’est pas une carte wcards');
  if (doc.schema !== 1) throw new Error('Carte créée par une version plus récente');
  const c = doc.card;
  const str = (key: string, max: number): string => {
    const v = c[key];
    if (typeof v !== 'string' || !v || v.length > max) throw new Error(`Champ ${key} invalide`);
    return v;
  };
  const date = (key: string): string => {
    const t = Date.parse(str(key, 40));
    if (Number.isNaN(t)) throw new Error(`Champ ${key} invalide`);
    return new Date(t).toISOString();
  };
  const id = str('id', 36);
  if (!UUID.test(id)) throw new Error('Champ id invalide');
  const format = str('format', 20) as CardFormat;
  if (format !== 'MANUAL_NUMBER' && !FORMATS.includes(format)) throw new Error('Champ format invalide');
  return { id, name: str('name', 80), format, payload: str('payload', 4096), createdAt: date('createdAt'), updatedAt: date('updatedAt') };
}
