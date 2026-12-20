import { parseContent, type Content } from './card';

/**
 * Une carte partagée est une copie, sans identifiant ni dates. Le format est du
 * texte, pas un lien : iOS ouvrirait un lien dans Safari, dont le stockage est
 * séparé de l'application installée.
 */
const PATTERN = /wcards:(\d+):([A-Za-z0-9_-]+)/;

/** Une image copiée est trop lourde pour un QR : on transmet son adresse, que l'autre téléphone télécharge. */
const logoUrl = (c: Content) => (c.logo?.startsWith('data:') ? c.logoSource : c.logo);
/** Image venue du téléphone, donc sans adresse à transmettre. */
export const lostLogo = (c: Content): boolean => Boolean(c.logo && !logoUrl(c));

/** personal : avec la note et les lieux. */
export function encodeShare(c: Content, personal = true): string {
  const { name, format, payload, payloadEncoding, isGS1, customerNumber, color } = c;
  const json = new TextEncoder().encode(JSON.stringify({
    name, format, payload, payloadEncoding, isGS1, customerNumber, color,
    logo: logoUrl(c), ...(personal && { note: c.note, locations: c.locations }),
  }));
  return `wcards:1:${btoa(String.fromCharCode(...json)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/** undefined si le texte ne contient pas de carte ; lève une erreur si elle est invalide. */
export function decodeShare(text: string): Content | undefined {
  const m = PATTERN.exec(text);
  if (!m) return undefined;
  if (m[1] !== '1') throw new Error('Carte partagée par une version plus récente de l’application');
  try {
    const bytes = Uint8Array.from(atob(m[2]!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const doc: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!doc || typeof doc !== 'object') throw new Error();
    return parseContent(doc as Record<string, unknown>);
  } catch {
    throw new Error('Carte partagée incomplète ou abîmée');
  }
}
