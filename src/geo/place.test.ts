import { describe, expect, it } from 'vitest';
import { fromText, toFile } from '../data/backup';
import { edit, newCard, parseCard } from '../data/card';
import { sortCards } from '../data/order';
import { COLORS, automatic, ink } from '../ui/colors';
import { adjust, away, distance, fresh, isNear, MAX_PLACES, nearest, pickShop, remember, type Place } from './place';

const paris = { lat: 48.8566, lng: 2.3522 };
const north = (m: number): Place => ({ lat: paris.lat + m / 111_195, lng: paris.lng });

describe('proximité', () => {
  it('mesure une distance', () => {
    expect(distance(paris, { lat: 45.764, lng: 4.8357 }) / 1000).toBeCloseTo(391.5, 0);
    expect(distance({ lat: 0, lng: 179.999 }, { lat: 0, lng: -179.999 })).toBeLessThan(300);
  });
  it('retient le lieu le plus proche, « à proximité » jusqu’à 1 km', () => {
    expect(nearest([north(900), north(300)], paris)).toBeCloseTo(300, 0);
    expect(nearest([north(1100)], paris)).toBeCloseTo(1100, 0);
    expect([900, 1100].map((m) => isNear([north(m)], paris))).toEqual([true, false]);
    expect(isNear(undefined, paris) || isNear([paris], undefined)).toBe(false);
    expect([4, 996, 2345, 391_500].map(away)).toEqual(['à 0 m', 'à 1 km', 'à 2,3 km', 'à 392 km']);
    expect(nearest([], paris)).toBeUndefined();
    expect(nearest([paris], undefined)).toBeUndefined();
  });
  it('mémorise sans doublon, arrondi, sans toucher aux autres lieux', () => {
    expect(remember(undefined, { lat: 48.856613, lng: 2.352222 })).toEqual([paris]);
    expect(remember([paris], north(250))).toBeUndefined(); // autre entrée du même magasin
    const named = { ...paris, name: 'Centre' };
    const places = remember([named], north(500))!;
    expect(places[0]).toBe(named);
    expect(distance(places[1]!, north(500))).toBeLessThan(15);
  });
  it('oublie une position de plus de dix minutes', () => {
    const fix = { ...paris, accuracy: 5, at: 0 };
    expect(fresh(fix, 9 * 60_000)).toBe(fix);
    expect(fresh(fix, 11 * 60_000)).toBeUndefined();
  });
  it('classe du plus proche au plus éloigné, puis les cartes sans lieu par fréquence', () => {
    const c = (name: string, at?: Place) => newCard({ name, format: 'QR_CODE', payload: 'x', ...(at && { locations: [at] }) });
    const cards = [c('Fréquente'), c('Rare'), c('Loin', north(5000)), c('Près', north(800)), c('Ici', north(20))];
    const usage = { [cards[0]!.id]: { score: 9, at: 0 } };
    expect(sortCards(cards, usage, 0, paris).map((x) => x.name)).toEqual(['Ici', 'Près', 'Loin', 'Fréquente', 'Rare']);
    expect(sortCards(cards, usage, 0)[0]!.name).toBe('Fréquente');
  });
});

describe('lieux et couleur dans la carte', () => {
  const card = newCard({ name: 'A', format: 'QR_CODE', payload: 'x', color: '#14616e', locations: [paris] });
  it('sont sauvegardés, et retirés si on les efface', async () => {
    expect(fromText(await toFile([card]).text()).cards).toEqual([card]);
    const { color: _, locations: __, ...rest } = card;
    expect(edit(card, rest)).not.toHaveProperty('locations');
    expect(edit(card, rest)).not.toHaveProperty('color');
  });
  it('garde le nom d’un lieu', () => {
    const named = { ...card, locations: [{ ...paris, name: 'Centre-ville' }] };
    expect(parseCard(named)).toEqual(named);
    expect(parseCard({ ...card, locations: [{ ...paris, name: ' ' }] }).locations).toEqual([paris]);
  });
  it.each([
    ['couleur', { color: 'red;background:url(x)' }], ['latitude', { locations: [{ lat: 91, lng: 0 }] }],
    ['trop de lieux', { locations: Array(MAX_PLACES + 1).fill(paris) }], ['lieux mal formés', { locations: 'ici' }],
  ])('refuse : %s', (_, bad) =>
    expect(() => parseCard({ ...card, ...bad })).toThrow());
});

describe('couleurs', () => {
  it('restent lisibles', () => {
    for (const c of Object.keys(COLORS)) expect(ink(c)).toBe('#fff');
    expect(ink('#ffff00')).toBe('#000');
    expect(COLORS).toHaveProperty(automatic('Épicerie'));
  });
});

describe('carte ouverte seule', () => {
  const at = (m: number): Place => ({ lat: 48.8566 + m / 111_195, lng: 2.3522 }); // m mètres au nord
  const here = at(0);
  const shop = (name: string, m?: number): { name: string; locations?: Place[] } => ({ name, ...(m !== undefined && { locations: [at(m)] }) });
  it('le magasin le plus proche', () => {
    expect(pickShop([shop('loin', 200), shop('près', 50), shop('sans lieu')], here)?.name).toBe('près');
  });
  it('aucune au-delà de 300 m', () => {
    expect(pickShop([shop('voisin', 400)], here)).toBeUndefined();
    expect(pickShop([shop('a', 10)], undefined)).toBeUndefined();
  });
  it('au hasard à égale distance', () => {
    const cards = [shop('a', 100), shop('b', 110), shop('c', 200)];
    expect(pickShop(cards, here, () => 0)?.name).toBe('a');
    expect(pickShop(cards, here, () => 0.99)?.name).toBe('b');
  });
});

describe('le magasin est ici', () => {
  const at = (m: number): Place => ({ lat: 48.8566 + m / 111_195, lng: 2.3522 });
  it('corrige un lieu à quelques mètres, nom gardé', () => {
    const r = adjust([{ ...at(30), name: 'Centre' }, at(2000)], at(0));
    expect(r.replaced).toBe(true);
    expect(r.places).toEqual([{ lat: 48.8566, lng: 2.3522, name: 'Centre' }, at(2000)]);
  });
  it('ajoute au-delà', () => {
    const r = adjust([at(120)], at(0));
    expect(r.replaced).toBe(false);
    expect(r.places).toHaveLength(2);
    expect(adjust(undefined, at(0)).places).toEqual([{ lat: 48.8566, lng: 2.3522 }]);
  });
  it('refuse un lieu de trop', () => {
    expect(() => adjust(Array.from({ length: MAX_PLACES }, (_, k) => at(1000 * (k + 1))), at(0))).toThrow();
  });
});
