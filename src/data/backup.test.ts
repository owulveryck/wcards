import { describe, expect, it } from 'vitest';
import { fromText, merge, toFile, unsaved } from './backup';
import { edit, newCard, parseCard, type Card } from './card';
import { search, sortCards, used } from './order';
import { decodeShare, encodeShare } from './share';

const logo = 'data:image/png;base64,iVBORw0KGgo=';
const a = newCard({ name: 'Épicerie', format: 'EAN_13', payload: '4006381333931', logo, note: 'x', customerNumber: '007' });
const b = newCard({ name: 'B', format: 'CODE_128', payload: '01\x1d10', isGS1: true });
const c = newCard({ name: 'C', format: 'QR_CODE', payload: 'AP/pQQo=', payloadEncoding: 'base64', logo: 'https://exemple.fr/logo.svg?x=1' });
const file = (cards: unknown, more = {}) => JSON.stringify({ app: 'wcards', schema: 1, cards, ...more });

describe('sauvegarde', () => {
  it('restitue tout à l’identique', async () => {
    const f = toFile([a, b, c], new Date(2026, 0, 5, 23, 30));
    expect(f.name).toBe('wcards-2026-01-05.wcards');
    expect(fromText(`\uFEFF${await f.text()}`)).toEqual({ cards: [a, b, c], invalid: 0 });
  });
  it('garde un champ ajouté par une version plus récente', () => {
    const { cards } = fromText(file([{ ...a, futur: [1] }]));
    expect(edit(cards[0]!, { ...cards[0]!, name: 'Z' })).toMatchObject({ name: 'Z', futur: [1] });
  });
  it('ignore les cartes abîmées et garde les autres', () =>
    expect(fromText(file([a, { ...b, payload: 1 }, null, 'x', b]))).toEqual({ cards: [a, b], invalid: 3 }));
  it.each([
    ['texte quelconque', 'bonjour', 'pas une sauvegarde'], ['JSON étranger', '{"a":1}', 'pas une sauvegarde'], ['null', 'null', 'pas une sauvegarde'],
    ['version future', file([], { schema: 2 }), 'plus récente'],
  ])('refuse : %s', (_, t, why) => expect(() => fromText(t)).toThrow(why));
  it.each([
    ['id', 'x'], ['name', ''], ['name', 'A\u202Etxt'], ['format', 'X'], ['payload', 12], ['payloadEncoding', 'hex'], ['updatedAt', 'hier'],
    ['logoSource', 'http://exemple.fr/a.png'], ['logo', 'javascript:alert(1)'], ['logo', 'http://exemple.fr/a.png'], ['logo', 'data:image/svg+xml;base64,AAAA'],
    ['logo', 'data:text/html;base64,AAAA'], ['logo', 'https://exemple.fr/"onerror='], ['logo', `data:image/png;base64,${'A'.repeat(400_000)}`],
  ])('refuse le champ %s = %s', (k, v) => expect(() => parseCard({ ...a, [k]: v })).toThrow());
});

describe('import', () => {
  const newer = edit(a, { ...a, name: 'Épicerie 2' });
  const names = (cs: Card[]) => cs.map((x) => x.name);
  it('complète sans rien supprimer, la plus récente l’emporte', () => {
    expect(merge([], [a, b])).toEqual({ added: [a, b], updated: [], kept: 0 });
    expect(merge([a, c], [newer, b])).toEqual({ added: [b], updated: [newer], kept: 0 });
    expect(merge([newer], [a])).toEqual({ added: [], updated: [], kept: 1 });
  });
  it('est sans effet la deuxième fois', () => expect(merge([a, b], [a, b])).toEqual({ added: [], updated: [], kept: 2 }));
  it('reconnaît une carte recréée à la main, mais garde deux noms pour un même code', () => {
    expect(merge([newCard(a)], [a]).kept).toBe(1);
    expect(names(merge([newCard(a)], [newCard({ ...a, name: 'Autre' })]).added)).toEqual(['Autre']);
  });
  it('compte les cartes à sauvegarder', () => {
    expect(unsaved([a, b], undefined)).toBe(2);
    expect(unsaved([newer, b], b.updatedAt > a.updatedAt ? b.updatedAt : a.updatedAt)).toBe(1);
  });
});

describe('style d’enseigne', () => {
  const styled = { ...a, color: '#0058A3', accent: '#ffdb00', logoOn: 'none' as const };
  it('se garde, et disparaît sans couleur de fond', () => {
    expect(fromText(file([styled])).cards[0]).toMatchObject({ accent: '#ffdb00', logoOn: 'none' });
    const { cards } = fromText(file([{ ...styled, color: undefined }]));
    expect(cards[0]).not.toHaveProperty('accent');
    expect(cards[0]).not.toHaveProperty('logoOn');
  });
  it.each([['accent', 'jaune'], ['accent', '#fff'], ['logoOn', 'plate'], ['logoOn', 3]])('refuse %s = %s', (k, v) =>
    expect(fromText(file([{ ...styled, [k]: v }])).invalid).toBe(1));
  it('disparaît quand on le retire', () => {
    const c = edit(newCard(styled), a);
    expect(c).not.toHaveProperty('accent');
    expect(c).not.toHaveProperty('logoOn');
  });
});

describe('logo', () => {
  it('n’est pas partagé si c’est une image copiée', async () => expect(await decodeShare(await encodeShare(a))).not.toHaveProperty('logo'));
  it('disparaît quand on le retire', () => expect(edit(a, { ...a, logo: undefined })).not.toHaveProperty('logo'));
});

describe('accueil', () => {
  const cards = ['Épicerie du Marché', 'Boulangerie', 'Cinéma'].map((name) => newCard({ name, format: 'QR_CODE', payload: 'x' }));
  const initials = (cs: Card[]) => cs.map((x) => x.name[0]).join('');
  it('cherche sans accents ni casse', () => {
    expect(initials(search(cards, 'MARCHE epi'))).toBe('É');
    expect(search(cards, '  ')).toHaveLength(3);
    expect(search(cards, 'zoo')).toHaveLength(0);
  });
  it('place les cartes les plus utilisées en tête, l’usage ancien s’efface', () => {
    const day = 24 * 3600_000;
    expect(initials(sortCards(cards, {}))).toBe('BCÉ');
    let u = used(used({}, cards[2]!.id, 0), cards[2]!.id, 0);
    u = used(u, cards[0]!.id, 90 * day);
    expect(initials(sortCards(cards, u, 90 * day))).toBe('ÉCB');
  });
  it('fait toujours avancer la date d’une modification', () =>
    expect(edit(cards[0]!, cards[0]!, 0).updatedAt > cards[0]!.updatedAt).toBe(true));
});
