import { describe, expect, it } from 'vitest';
import { newCard, type Content } from './card';
import { decodeShare, encodeShare, lostLogo } from './share';

const raw = (doc: unknown) => `wcards:1:${Buffer.from(JSON.stringify(doc)).toString('base64url')}`;
const card: Content = { name: 'Épicerie 🥖', format: 'EAN_13', payload: '4006381333931' };

describe('partage', () => {
  it.each<Content>([
    card,
    { ...card, customerNumber: '0042' },
    { ...card, name: 'Tout', note: 'Café offert\nle lundi', color: '#14616e', logo: 'https://exemple.fr/l.png', locations: [{ lat: 48.8566, lng: 2.3522, name: 'Centre-ville' }, { lat: -1, lng: 2 }] },
    { name: 'GS1', format: 'CODE_128', payload: '01\x1d10', isGS1: true },
    { name: 'Binaire', format: 'QR_CODE', payload: 'AP/pQQo=', payloadEncoding: 'base64' },
  ])('aller-retour : $name', (c) => expect(decodeShare(`Bonjour ! ${encodeShare(c)}\nÀ plus`)).toEqual(c));
  it('ne transmet ni identifiant ni dates, et la note et les lieux seulement si on le veut', () => {
    const c = newCard({ ...card, note: 'secret', locations: [{ lat: 1, lng: 2 }] });
    expect(decodeShare(encodeShare(c, false))).toEqual(card);
    expect(decodeShare(encodeShare(c))).toEqual({ ...card, note: 'secret', locations: [{ lat: 1, lng: 2 }] });
    expect(Buffer.from(encodeShare(c, false).slice(9), 'base64url').toString()).not.toMatch(/secret|locations|createdAt|"id"/);
  });
  it('transmet l’adresse d’un logo copié, pas l’image', () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const url = 'https://exemple.fr/l.png';
    expect(decodeShare(encodeShare({ ...card, logo, logoSource: url }))).toEqual({ ...card, logo: url });
    expect(decodeShare(encodeShare({ ...card, logo }))).toEqual(card);
    expect([{ logo }, { logo, logoSource: url }, { logo: url }, {}].map((c) => lostLogo({ ...card, ...c }))).toEqual([true, false, false, false]);
  });
  it('ignore un texte ordinaire', () => expect(decodeShare('4006381333931')).toBeUndefined());
  it.each([
    ['tronquée', encodeShare(card).slice(0, -9)], ['base64 faux', 'wcards:1:a'], ['vide', raw(null)], ['liste', raw([])],
    ['format inconnu', raw({ ...card, format: 'X' })], ['contenu énorme', raw({ ...card, payload: 'a'.repeat(5000) })],
    ['nom maquillé', raw({ ...card, name: 'A\u202Etxt' })], ['nom multiligne', raw({ ...card, name: 'A\nB' })],
    ['lieu faux', raw({ ...card, locations: [{ lat: 1, lng: 2, name: 3 }] })], ['logo piégé', raw({ ...card, logo: 'javascript:x' })],
    ['mauvais types', raw({ ...card, payload: { a: 1 } })],
  ])('refuse : %s', (_, t) => expect(() => decodeShare(t)).toThrow('abîmée'));
  it('signale une version future', () => expect(() => decodeShare('wcards:2:abc')).toThrow('plus récente'));
});
