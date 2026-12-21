/**
 * Un logo est soit une image copiée dans la carte (data:), disponible hors
 * ligne, soit une adresse https: quand le site interdit la copie.
 */
const SIDE = 256;
const MAX_INPUT = 15 * 1024 * 1024;
const COMFORTABLE = 60_000;

export class LogoError extends Error {}

/** Réduit l'image et la redessine : rien du fichier d'origine n'est conservé (position GPS, scripts SVG). */
export async function embed(file: Blob): Promise<string> {
  if (file.size > MAX_INPUT) throw new LogoError('Image trop lourde (15 Mo au maximum)');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new LogoError('Ce fichier n’est pas une image lisible');
    }
    // Un SVG sans dimensions annonce 0.
    const w = img.naturalWidth || SIDE;
    const h = img.naturalHeight || SIDE;
    const k = Math.min(1, SIDE / Math.max(w, h)) || 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * k));
    canvas.height = Math.max(1, Math.round(h * k));
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    if (png.length <= COMFORTABLE) return png;
    // Une photo est bien plus légère en JPEG, sur fond blanc.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface Fetched {
  logo: string;
  /** false : le site interdit la copie, l'image demande du réseau. */
  copied: boolean;
  source: string;
}

export async function fromUrl(text: string): Promise<Fetched> {
  let url: URL;
  try {
    const t = text.trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
  } catch {
    throw new LogoError('Adresse invalide');
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new LogoError('L’adresse doit commencer par https://');
  if (url.href.length > 2048) throw new LogoError('Adresse trop longue');
  let blob: Blob | undefined;
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new LogoError(`Image introuvable (erreur ${res.status})`);
    blob = await res.blob();
  } catch (e) {
    if (e instanceof LogoError) throw e;
    // Copie interdite, ou pas de réseau : l'affichage direct va trancher.
  }
  if (blob) return { logo: await embed(blob), copied: true, source: url.href };
  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    const fail = () => reject(new LogoError('Aucune image à cette adresse, ou pas de réseau'));
    const timer = setTimeout(fail, 10_000);
    img.referrerPolicy = 'no-referrer';
    img.onload = () => (clearTimeout(timer), resolve());
    img.onerror = () => (clearTimeout(timer), fail());
    img.src = url.href;
  });
  return { logo: url.href, copied: false, source: url.href };
}

/** Image à afficher, retirée si elle ne se charge pas. */
export function picture(logo: string, onFail: () => void = () => {}): HTMLImageElement {
  const img = new Image();
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.onerror = () => {
    img.remove();
    onFail();
  };
  img.src = logo;
  return img;
}

/** Pixels d'un logo, pour en tirer des couleurs. Échoue si le site interdit leur lecture (CORS). */
export async function pixels(logo: string): Promise<ImageData> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  img.src = logo;
  try {
    await img.decode();
  } catch {
    throw new LogoError('Ce logo ne se laisse pas analyser');
  }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || SIDE;
  canvas.height = img.naturalHeight || SIDE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  try {
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    throw new LogoError('Ce logo ne se laisse pas analyser');
  }
}

/** Image affichable de pixels calculés. */
export function toDataUrl(px: { data: Uint8ClampedArray; width: number; height: number }): string {
  const canvas = document.createElement('canvas');
  canvas.width = px.width;
  canvas.height = px.height;
  canvas.getContext('2d')!.putImageData(new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0);
  return canvas.toDataURL('image/png');
}
