import { FORMATS, type Format } from '../barcode/formats';
import { MAX_PLACES, type Place } from '../geo/place';

export type CardFormat = Format | 'MANUAL_NUMBER';
/** none : logo posé tel quel sur le fond ; mono : redessiné dans la couleur du texte. Absent : pastille blanche. */
export type LogoOn = 'none' | 'mono';

/** Ce qu'il faut pour redessiner un code à l'identique. */
export interface Code {
  format: CardFormat;
  /** Contenu exact, jamais nettoyé ni converti en nombre. En base64 si ce n'est pas du texte UTF-8. */
  payload: string;
  payloadEncoding?: 'base64';
  /** Code GS1 : commence par FNC1, et U+001D y sépare les champs. */
  isGS1?: true;
}

/** Ce que l'utilisateur saisit, et ce qui se partage (sauf une image de logo). */
export interface Content extends Code {
  name: string;
  /** Numéro à dicter, s'il diffère du contenu du code. */
  customerNumber?: string;
  note?: string;
  /** Fond, #rrggbb ; absente : couleur automatique. */
  color?: string;
  /** Seconde couleur de l'enseigne, en liseré ; seulement avec color. */
  accent?: string;
  /** Pose du logo sur le fond ; seulement avec color. */
  logoOn?: LogoOn;
  /** Magasins où la carte a servi. */
  locations?: Place[];
  /** Image copiée (data:) ou adresse https:. */
  logo?: string;
  /** Adresse d'origine d'une image copiée : c'est elle qui se partage. */
  logoSource?: string;
}

export interface Card extends Content {
  id: string;
  createdAt: string;
  updatedAt: string;
}

/** Retire les champs facultatifs absents, pour des fichiers lisibles. */
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
const tidy = (c: Content): Content => ({
  ...c, name: c.name.trim(), customerNumber: c.customerNumber?.trim(), note: c.note?.trim(),
});

export function newCard(content: Content, now = new Date()): Card {
  const at = now.toISOString();
  return compact({ ...tidy(content), id: crypto.randomUUID(), createdAt: at, updatedAt: at });
}

/** La date avance toujours, même si l'horloge du téléphone a reculé. */
export function edit(card: Card, content: Content, now = Date.now()): Card {
  const at = new Date(Math.max(now, Date.parse(card.updatedAt) + 1)).toISOString();
  // Les champs facultatifs non repris doivent disparaître, les champs inconnus rester.
  const blank = { payloadEncoding: undefined, isGS1: undefined, customerNumber: undefined, note: undefined, color: undefined, accent: undefined, logoOn: undefined, locations: undefined, logo: undefined, logoSource: undefined };
  return compact({ ...card, ...blank, ...tidy(content), updatedAt: at });
}

/** Texte présentable du contenu, ou undefined s'il n'est pas lisible tel quel. */
export const readable = (c: Code): string | undefined =>
  c.payloadEncoding || /\p{Cc}/u.test(c.payload) ? undefined : c.payload;

export const sameCard = (a: Code, b: Code): boolean =>
  a.format === b.format && a.payload === b.payload && a.payloadEncoding === b.payloadEncoding && a.isGS1 === b.isGS1;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const isWebImage = (s: string) => s.length <= 2048 && /^https:\/\/[^\s"'<>\\]+$/.test(s);
const LOGO_DATA = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
// Caractères de contrôle et de sens d'écriture : ils permettraient de maquiller un nom.
const UNSAFE = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

function text(c: Record<string, unknown>, key: string, max: number): string {
  const v = c[key];
  if (typeof v !== 'string' || !v || v.length > max) throw new Error(`Champ ${key} invalide`);
  return v;
}

function places(v: unknown): Place[] | undefined {
  if (!Array.isArray(v) || v.length > MAX_PLACES) throw new Error('Champ locations invalide');
  const out = v.map((p: Partial<Place> | null) => {
    const { lat, lng } = p ?? {};
    if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw new Error('Champ locations invalide');
    const name = p?.name === undefined ? '' : text(p as Record<string, unknown>, 'name', 60).trim();
    return { lat, lng, ...(name && { name }) };
  });
  return out.length ? out : undefined;
}

/** Valide un contenu venu d'ailleurs : fichier de sauvegarde, ou autre personne. */
export function parseContent(c: Record<string, unknown>): Content {
  const format = text(c, 'format', 20) as CardFormat;
  if (format !== 'MANUAL_NUMBER' && !FORMATS.includes(format)) throw new Error('Champ format invalide');
  const name = text(c, 'name', 80);
  if (!name.trim() || UNSAFE.test(name)) throw new Error('Champ name invalide');
  const payload = text(c, 'payload', 4096);
  if (c.payloadEncoding !== undefined && (c.payloadEncoding !== 'base64' || !BASE64.test(payload))) throw new Error('Champ payloadEncoding invalide');
  if (c.isGS1 !== undefined && typeof c.isGS1 !== 'boolean') throw new Error('Champ isGS1 invalide');
  const customerNumber = c.customerNumber === undefined ? undefined : text(c, 'customerNumber', 64);
  if (customerNumber && UNSAFE.test(customerNumber)) throw new Error('Champ customerNumber invalide');
  const hex = (key: string) => {
    const v = c[key] === undefined ? undefined : text(c, key, 7);
    if (v && !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`Champ ${key} invalide`);
    return v;
  };
  const color = hex('color');
  const accent = hex('accent');
  const logoOn = c.logoOn === undefined ? undefined : text(c, 'logoOn', 4);
  if (logoOn && logoOn !== 'none' && logoOn !== 'mono') throw new Error('Champ logoOn invalide');
  const logo = c.logo === undefined ? undefined : text(c, 'logo', 400_000);
  if (logo && !LOGO_DATA.test(logo) && !isWebImage(logo)) throw new Error('Champ logo invalide');
  const logoSource = c.logoSource === undefined ? undefined : text(c, 'logoSource', 2048);
  if (logoSource && !isWebImage(logoSource)) throw new Error('Champ logoSource invalide');
  return compact<Content>({
    name, format, payload, payloadEncoding: c.payloadEncoding as 'base64' | undefined, isGS1: c.isGS1 || undefined,
    customerNumber, note: c.note === undefined ? undefined : text(c, 'note', 500),
    // Le style d'enseigne complète une couleur de fond ; sans elle, il n'a pas de sens.
    color, accent: color && accent, logoOn: color ? logoOn as LogoOn | undefined : undefined, logo, logoSource, locations: c.locations === undefined ? undefined : places(c.locations),
  });
}

/** Lit une carte d'un fichier de sauvegarde, peut-être modifié à la main : tout est vérifié. */
export function parseCard(source: unknown): Card {
  if (!source || typeof source !== 'object') throw new Error('Carte invalide');
  const c = source as Record<string, unknown>;
  const date = (key: string): string => {
    const t = Date.parse(text(c, key, 40));
    if (Number.isNaN(t)) throw new Error(`Champ ${key} invalide`);
    return new Date(t).toISOString();
  };
  const id = text(c, 'id', 36);
  if (!UUID.test(id)) throw new Error('Champ id invalide');
  // Un champ ajouté par une version plus récente est conservé à la réécriture.
  // Les champs connus ne viennent que de parseContent, qui peut en écarter (style sans couleur).
  const { isGS1: _, locations: __, accent: ___, logoOn: ____, ...rest } = c;
  return { ...rest, ...parseContent(c), id, createdAt: date('createdAt'), updatedAt: date('updatedAt') };
}
