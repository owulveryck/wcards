import { FORMATS } from '../barcode/formats';
import { parseContent, type CardFormat, type Content } from './card';

/**
 * Une carte partagée est une copie, sans identifiant ni dates. Le format est du
 * texte, pas un lien : iOS ouvrirait un lien dans Safari, dont le stockage est
 * séparé de l'application installée.
 *
 * v1 : JSON en base64url. v2 : JSON compact, compressé, en base64url ; environ
 * deux fois plus court, pour que le style et les lieux tiennent dans le QR.
 * Les deux se lisent ; seule la v2 s'écrit.
 */
const PATTERN = /wcards:(\d+):([A-Za-z0-9_-]+)/;

/** Une image copiée est trop lourde pour un QR : on transmet son adresse, que l'autre téléphone télécharge. */
const logoUrl = (c: Content) => (c.logo?.startsWith('data:') ? c.logoSource : c.logo);
/** Image venue du téléphone, donc sans adresse à transmettre. */
export const lostLogo = (c: Content): boolean => Boolean(c.logo && !logoUrl(c));

/** Le texte contient-il une carte partagée, valide ou non ? */
export const isShare = (text: string): boolean => PATTERN.test(text);

/** Numéros des formats en v2 : n'ajouter qu'à la fin. */
const KINDS: CardFormat[] = [...FORMATS, 'MANUAL_NUMBER'];

/** Débuts d'adresses de logos fréquents, remplacés par une lettre. N'ajouter qu'à la fin. */
const HOSTS: [string, string][] = [
  ['w', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/'],
  ['u', 'https://upload.wikimedia.org/wikipedia/commons/thumb/'],
  ['d', 'https://icons.duckduckgo.com/ip3/'],
];
/** Une vignette Commons répète le nom du fichier : a/ab/F.svg/250px-F.svg.png devient a/ab/F.svg|250. */
const THUMB = /^([0-9a-f]\/[0-9a-f]{2}\/)([^/|]+)\/(\d+)px-\2(\.png)?$/;

export function shortLogo(url: string): string {
  for (const [k, prefix] of HOSTS) {
    if (!url.startsWith(prefix)) continue;
    const rest = url.slice(prefix.length);
    if (k === 'd') return rest.endsWith('.ico') && !rest.includes('|') ? `d${rest.slice(0, -4)}` : `=${url}`;
    const m = THUMB.exec(rest);
    // Une vignette de SVG est un PNG, ajouté au nom ; sinon le nom est repris tel quel.
    if (m && /\.svg$/i.test(m[2]!) === Boolean(m[4])) return `${k}${m[1]}${m[2]}|${m[3]}`;
    return `=${url}`;
  }
  return `=${url}`;
}

export function longLogo(s: string): string {
  if (s.startsWith('=')) return s.slice(1);
  const prefix = HOSTS.find(([k]) => k === s[0])?.[1];
  if (!prefix) throw new Error('Logo inconnu');
  const rest = s.slice(1);
  if (s[0] === 'd') return `${prefix}${rest}.ico`;
  const m = /^([0-9a-f]\/[0-9a-f]{2}\/)([^/|]+)\|(\d+)$/.exec(rest);
  if (!m) throw new Error('Logo inconnu');
  return `${prefix}${m[1]}${m[2]}/${m[3]}px-${m[2]}${/\.svg$/i.test(m[2]!) ? '.png' : ''}`;
}

/** Le document v2, avant compression : clés d'une lettre, lieux en écarts de dix-millièmes de degré. */
function pack(c: Content, personal: boolean): Record<string, unknown> {
  const doc: Record<string, unknown> = { n: c.name, f: KINDS.indexOf(c.format), p: c.payload };
  if (c.payloadEncoding) doc.e = 1;
  if (c.isGS1) doc.g = 1;
  if (c.customerNumber) doc.c = c.customerNumber;
  if (c.color) doc.s = `${c.color.slice(1)}${c.accent?.slice(1) ?? ''}${c.logoOn ? `~${c.logoOn}` : ''}`.toLowerCase();
  const logo = logoUrl(c);
  if (logo) doc.l = shortLogo(logo);
  if (personal && c.note) doc.o = c.note;
  if (personal && c.locations?.length) {
    let [lat, lng] = [0, 0];
    doc.y = c.locations.map((p) => {
      const [a, b] = [Math.round(p.lat * 1e4), Math.round(p.lng * 1e4)];
      const step = [a - lat, b - lng, ...(p.name ? [p.name] : [])];
      [lat, lng] = [a, b];
      return step;
    });
  }
  return doc;
}

/** Remet le document v2 sous la forme v1, que parseContent valide entièrement. */
function unpack(doc: Record<string, unknown>): Record<string, unknown> {
  const style = doc.s === undefined ? undefined : /^([0-9a-f]{6})([0-9a-f]{6})?(?:~(none|mono))?$/.exec(String(doc.s));
  if (doc.s !== undefined && (typeof doc.s !== 'string' || !style)) throw new Error('style');
  if (doc.y !== undefined && !Array.isArray(doc.y)) throw new Error('lieux');
  let [lat, lng] = [0, 0];
  const locations = (doc.y as unknown[] | undefined)?.map((p) => {
    if (!Array.isArray(p) || !Number.isSafeInteger(p[0]) || !Number.isSafeInteger(p[1]) || p.length > 3) throw new Error('lieu');
    lat += p[0];
    lng += p[1];
    return { lat: lat / 1e4, lng: lng / 1e4, ...(p.length === 3 && { name: p[2] }) };
  });
  return {
    name: doc.n, format: typeof doc.f === 'number' ? KINDS[doc.f] : undefined, payload: doc.p,
    payloadEncoding: doc.e === 1 ? 'base64' : undefined, isGS1: doc.g === 1 || undefined, customerNumber: doc.c, note: doc.o,
    color: style && `#${style[1]}`, accent: style?.[2] && `#${style[2]}`, logoOn: style?.[3],
    logo: typeof doc.l === 'string' ? longLogo(doc.l) : doc.l, locations,
  };
}

/** Lit au plus max octets : une « bombe » de décompression s'arrête là, sans tout décompresser. */
async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, max = Infinity): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error('Trop long');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

const toBase64url = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
/** Un document plus grand n'a pas pu être produit par l'application. */
const MAX_JSON = 16_384;
/** Premier octet v2 : comment lire la suite. */
const RAW = 0;
const DEFLATE = 1;

/** personal : avec la note et les lieux. */
export async function encodeShare(c: Content, personal = true): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(pack(c, personal)));
  const z = await through(json, new CompressionStream('deflate-raw'));
  const body = z.length < json.length ? Uint8Array.of(DEFLATE, ...z) : Uint8Array.of(RAW, ...json);
  return `wcards:2:${toBase64url(body)}`;
}

/** undefined si le texte ne contient pas de carte ; lève une erreur si elle est invalide. */
export async function decodeShare(text: string): Promise<Content | undefined> {
  const m = PATTERN.exec(text);
  if (!m) return undefined;
  if (m[1] !== '1' && m[1] !== '2') throw new Error('Carte partagée par une version plus récente de l’application');
  try {
    let bytes: Uint8Array = fromBase64url(m[2]!);
    if (m[1] === '2') {
      const kind = bytes[0];
      bytes = bytes.subarray(1);
      if (kind === DEFLATE) bytes = await through(bytes, new DecompressionStream('deflate-raw'), MAX_JSON);
      else if (kind !== RAW) throw new Error();
    }
    if (bytes.length > MAX_JSON) throw new Error();
    const doc: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error();
    return parseContent(m[1] === '2' ? unpack(doc as Record<string, unknown>) : doc as Record<string, unknown>);
  } catch {
    throw new Error('Carte partagée incomplète ou abîmée');
  }
}
