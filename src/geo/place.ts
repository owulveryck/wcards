export interface Place { lat: number; lng: number; name?: string }
export interface Fix extends Place { at: number; accuracy: number }

export const NEAR = 1000; // m
const SAME_SHOP = 300; // m : d'un bout à l'autre d'un hypermarché et de son parking
/** Assez près pour être dans le magasin : sa carte s'ouvre seule. Plus large, elle s'ouvrirait chez soi. */
export const IN_SHOP = SAME_SHOP;
/** Écart sous lequel deux magasins sont à égale distance : l'incertitude d'un lieu enregistré. */
export const TIE = 25; // m

/** La carte à ouvrir seule : le magasin le plus proche à moins de IN_SHOP ; à égalité, au hasard. */
export function pickShop<T extends { locations?: Place[] }>(cards: T[], here: Place | undefined, random = Math.random): T | undefined {
  const near = cards.map((c) => ({ c, d: nearest(c.locations, here) ?? Infinity })).filter((x) => x.d <= IN_SHOP);
  if (!near.length) return undefined;
  const best = Math.min(...near.map((x) => x.d));
  const tied = near.filter((x) => x.d - best <= TIE);
  return tied[Math.floor(random() * tied.length)]!.c;
}
export const MAX_PLACES = 30; // grandes enseignes : un tri sur 30 lieux par carte reste instantané
/** Au-delà, on a pu changer de magasin : mieux vaut l'ordre habituel qu'un ordre faux. */
const MAX_AGE = 10 * 60_000;
/** Large, car la position est mauvaise dans un grand bâtiment ; reste bien en dessous de NEAR. */
export const MAX_ACCURACY = 500;

export function distance(a: Place, b: Place): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance au lieu le plus proche, ou undefined sans lieu ou sans position. */
export const nearest = (places: Place[] | undefined, here: Place | undefined): number | undefined =>
  (here && places?.length ? Math.min(...places.map((p) => distance(p, here))) : undefined);

export const isNear = (places: Place[] | undefined, here: Place | undefined): boolean => (nearest(places, here) ?? Infinity) <= NEAR;

export const away = (m: number) =>
  (m < 995 ? `à ${Math.round(m / 10) * 10} m` : `à ${(m / 1000).toLocaleString('fr', { maximumFractionDigits: m < 10_000 ? 1 : 0 })} km`);

export const fresh = (fix: Fix | undefined, now = Date.now()): Fix | undefined => (fix && now - fix.at < MAX_AGE ? fix : undefined);

/** Ajoute un magasin, arrondi à environ 10 m. undefined s'il est déjà connu. */
/** Sous ce rayon, un lieu enregistré est le même endroit, à corriger plutôt qu'à doubler. */
export const ADJUST = 50; // m

/**
 * « Le magasin est ici » : le lieu de la carte à moins de ADJUST est déplacé sur la
 * position actuelle, son nom gardé ; sinon un lieu est ajouté.
 */
export function adjust(places: Place[] = [], here: Place): { places: Place[]; replaced: boolean } {
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  const spot: Place = { lat: round(here.lat), lng: round(here.lng) };
  const d = places.map((p) => distance(p, here));
  const i = d.indexOf(Math.min(...d));
  if (i >= 0 && d[i]! <= ADJUST) {
    const name = places[i]!.name;
    return { places: places.map((p, k) => (k === i ? { ...spot, ...(name && { name }) } : p)), replaced: true };
  }
  if (places.length >= MAX_PLACES) throw new PlaceError(`${MAX_PLACES} lieux au maximum : supprimez-en un d’abord`);
  return { places: [...places, spot], replaced: false };
}

export function remember(places: Place[] = [], here: Place): Place[] | undefined {
  if (places.some((p) => distance(p, here) < SAME_SHOP)) return undefined;
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  return [...places, { lat: round(here.lat), lng: round(here.lng) }];
}

export class PlaceError extends Error {
  /** L'utilisateur, ou le téléphone, a refusé la localisation. */
  constructor(message: string, readonly denied = false) {
    super(message);
  }
}

/** maximumAge : ancienneté acceptée d'une position déjà connue du téléphone, en ms. */
export function locate(maximumAge = 60_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new PlaceError('Localisation non prise en charge'));
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: timestamp }),
      (e) => reject(e.code === e.PERMISSION_DENIED
        ? new PlaceError('Localisation refusée. Vous pouvez l’autoriser dans les réglages du téléphone', true)
        : new PlaceError('Position introuvable pour le moment')),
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
