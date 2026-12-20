export interface Place { lat: number; lng: number; name?: string }
export interface Fix extends Place { at: number; accuracy: number }

export const NEAR = 1000; // m
const SAME_SHOP = 300; // m : d'un bout à l'autre d'un hypermarché et de son parking
export const MAX_PLACES = 10;
const MAX_AGE = 24 * 3600_000;
/** Large, car la position est mauvaise dans un grand bâtiment ; reste bien en dessous de NEAR. */
export const MAX_ACCURACY = 500;

export function distance(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance au magasin le plus proche, ou undefined au-delà de 1 km. */
export function nearest(places: Place[] | undefined, here: Place | undefined): number | undefined {
  if (!here || !places?.length) return undefined;
  const d = Math.min(...places.map((p) => distance(p, here)));
  return d <= NEAR ? d : undefined;
}

export const fresh = (fix: Fix | undefined, now = Date.now()): Fix | undefined => (fix && now - fix.at < MAX_AGE ? fix : undefined);

/** Ajoute un magasin, arrondi à environ 10 m. undefined s'il est déjà connu. */
export function remember(places: Place[] = [], here: Place): Place[] | undefined {
  if (places.some((p) => distance(p, here) < SAME_SHOP)) return undefined;
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  return [...places, { lat: round(here.lat), lng: round(here.lng) }];
}

export class PlaceError extends Error {}

/** maximumAge : ancienneté acceptée d'une position déjà connue du téléphone, en ms. */
export function locate(maximumAge = 60_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new PlaceError('Localisation non prise en charge'));
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp }),
      (e) => reject(new PlaceError(e.code === e.PERMISSION_DENIED
        ? 'Localisation refusée. Vous pouvez l’autoriser dans les réglages du téléphone' : 'Position introuvable pour le moment')),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge },
    );
  });
}

/** Vrai si la position peut être lue sans faire apparaître de question. */
export async function allowed(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch {
    return false;
  }
}
