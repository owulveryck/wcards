import { describe, expect, it } from 'vitest';
import { newCard, type Content } from './card';
import { decodeShare, encodeShare, isShare, longLogo, lostLogo, shortLogo } from './share';

/** Cartes partagées par les versions précédentes : elles doivent toujours se lire. */
const v1 = (doc: unknown) => `wcards:1:${Buffer.from(JSON.stringify(doc)).toString('base64url')}`;
const v2 = (bytes: number[] | Uint8Array) => `wcards:2:${Buffer.from(bytes).toString('base64url')}`;
const raw = (doc: unknown) => v2([0, ...Buffer.from(JSON.stringify(doc))]);
const card: Content = { name: 'Épicerie 🥖', format: 'EAN_13', payload: '4006381333931' };
const ok = { n: 'A', f: 4, p: '4006381333931' };
const places = Array.from({ length: 30 }, (_, i) => ({ lat: Math.round((50.62 + Math.sin(i) * 0.08) * 1e4) / 1e4, lng: Math.round((3.06 - i * 0.021) * 1e4) / 1e4, name: `Magasin ${i + 1}` }));

describe('partage', () => {
  it.each<Content>([
    card,
    { ...card, customerNumber: '0042' },
    { ...card, name: 'Tout', note: 'Café offert\nle lundi', color: '#14616e', logo: 'https://exemple.fr/l.png', locations: [{ lat: 48.8566, lng: 2.3522, name: 'Centre-ville' }, { lat: -1, lng: 2 }] },
    { ...card, name: 'Style', color: '#0058a3', accent: '#ffdb00', logoOn: 'none' },
    { ...card, name: 'Mono', color: '#000000', logoOn: 'mono', logo: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/21/Sephora_logo.svg/250px-Sephora_logo.svg.png' },
    { ...card, name: 'Loin', locations: [{ lat: -33.8688, lng: 151.2093 }, { lat: 64.1466, lng: -21.9426 }] },
    { ...card, name: '30 lieux', locations: places },
    { name: 'GS1', format: 'CODE_128', payload: '01\x1d10', isGS1: true },
    { name: 'Binaire', format: 'QR_CODE', payload: 'AP/pQQo=', payloadEncoding: 'base64' },
    { name: 'Saisi', format: 'MANUAL_NUMBER', payload: '12 34' },
  ])('aller-retour : $name', async (c) => {
    const text = `Bonjour ! ${await encodeShare(c)}\nÀ plus`;
    expect(isShare(text)).toBe(true);
    expect(await decodeShare(text)).toEqual(c);
  });
  it('lit toujours les cartes partagées en v1', async () => {
    const c = { ...card, note: 'n', color: '#14616e', logo: 'https://exemple.fr/l.png', locations: [{ lat: 1, lng: 2, name: 'Ici' }] };
    expect(await decodeShare(v1(c))).toEqual(c);
  });
  it('est deux fois plus court que v1, et sans perte de précision des lieux', async () => {
    const c = { ...card, logo: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/aa/Supermarch%C3%A9_Match_logo_France.png/250px-Supermarch%C3%A9_Match_logo_France.png', locations: places, note: 'Code porte 1234' };
    const text = await encodeShare(c);
    expect(text.length * 2).toBeLessThan(v1(c).length);
    expect(text.length).toBeLessThan(700);
  });
  it('ne transmet ni identifiant ni dates, et la note et les lieux seulement si on le veut', async () => {
    const c = newCard({ ...card, note: 'secret', locations: [{ lat: 1, lng: 2 }] });
    expect(await decodeShare(await encodeShare(c, false))).toEqual(card);
    expect(await decodeShare(await encodeShare(c))).toEqual({ ...card, note: 'secret', locations: [{ lat: 1, lng: 2 }] });
    const inflate = async (t: string) => {
      const b = Buffer.from(t.slice(9), 'base64url');
      return b[0] === 0 ? b.subarray(1).toString() : Buffer.from(await new Response(new Blob([b.subarray(1)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()).toString();
    };
    expect(await inflate(await encodeShare(c, false))).not.toMatch(/secret|"y"|createdAt|"id"|[0-9a-f]{8}-/);
  });
  it('transmet l’adresse d’un logo copié, pas l’image', async () => {
    const logo = 'data:image/png;base64,iVBORw0KGgo=';
    const url = 'https://exemple.fr/l.png';
    expect(await decodeShare(await encodeShare({ ...card, logo, logoSource: url }))).toEqual({ ...card, logo: url });
    expect(await decodeShare(await encodeShare({ ...card, logo }))).toEqual(card);
    expect([{ logo }, { logo, logoSource: url }, { logo: url }, {}].map((c) => lostLogo({ ...card, ...c }))).toEqual([true, false, false, false]);
  });
  it('raccourcit les adresses de logos courantes sans les abîmer', () => {
    const urls = [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c5/Ikea_logo.svg/250px-Ikea_logo.svg.png',
      'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7d/Picard_Surgel%C3%A9s_Logo26.png/250px-Picard_Surgel%C3%A9s_Logo26.png',
      'https://icons.duckduckgo.com/ip3/www.picard.fr.ico',
    ];
    for (const u of urls) {
      expect(longLogo(shortLogo(u))).toBe(u);
      expect(shortLogo(u).length).toBeLessThan(u.length / 2);
    }
    for (const u of ['https://exemple.fr/l.png', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.svg/250px-Y.svg.png',
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/X.jpg/250px-X.jpg.png', 'https://icons.duckduckgo.com/ip3/x.fr.png'])
      expect(longLogo(shortLogo(u))).toBe(u);
  });
  it('ignore un texte ordinaire', async () => {
    expect(isShare('4006381333931')).toBe(false);
    expect(await decodeShare('4006381333931')).toBeUndefined();
    expect(await decodeShare('wcards:2:')).toBeUndefined();
  });
  it.each([
    ['tronquée', encodeShare({ ...card, locations: places }).then((t) => t.slice(0, -9))], ['base64 faux', 'wcards:1:a'], ['vide', v1(null)], ['liste', v1([])],
    ['format inconnu', v1({ ...card, format: 'X' })], ['contenu énorme', v1({ ...card, payload: 'a'.repeat(5000) })],
    ['nom maquillé', v1({ ...card, name: 'A\u202Etxt' })], ['nom multiligne', v1({ ...card, name: 'A\nB' })],
    ['lieu faux', v1({ ...card, locations: [{ lat: 1, lng: 2, name: 3 }] })], ['logo piégé', v1({ ...card, logo: 'javascript:x' })],
    ['mauvais types', v1({ ...card, payload: { a: 1 } })], ['style piégé en v1', v1({ ...card, color: '#000000', logoOn: 'url(x)' })],
    ['entête inconnu', v2([7, 1, 2])], ['deflate faux', v2([1, 255, 255, 0])], ['v2 liste', raw([])],
    ['v2 format hors liste', raw({ ...ok, f: 99 })], ['v2 format texte', raw({ ...ok, f: 'EAN_13' })], ['v2 style faux', raw({ ...ok, s: 'red' })],
    ['v2 pastille piégée', raw({ ...ok, s: '000000~url(x)' })], ['v2 logo piégé', raw({ ...ok, l: '=javascript:x' })],
    ['v2 préfixe de logo inconnu', raw({ ...ok, l: 'zfoo' })], ['v2 vignette mal formée', raw({ ...ok, l: 'wfoo' })],
    ['v2 lieu faux', raw({ ...ok, y: [[1.5, 2]] })], ['v2 lieux pas en liste', raw({ ...ok, y: 3 })],
    ['v2 lieu hors du globe', raw({ ...ok, y: [[2e6, 0]] })], ['v2 lieu trop long', raw({ ...ok, y: [[1, 1, 'a', 'b']] })],
    ['v2 31 lieux', raw({ ...ok, y: Array.from({ length: 31 }, () => [1, 1]) })], ['v2 nom maquillé', raw({ ...ok, n: 'A\u202Etxt' })],
  ])('refuse : %s', async (_, t) => expect(decodeShare(await t)).rejects.toThrow('abîmée'));
  it('refuse une bombe de décompression sans tout décompresser', async () => {
    const z = new Uint8Array(await new Response(new Blob([new Uint8Array(50_000_000).fill(32)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const t0 = performance.now();
    await expect(decodeShare(v2([1, ...z]))).rejects.toThrow('abîmée');
    expect(performance.now() - t0).toBeLessThan(500);
  });
  it('signale une version future', () => expect(decodeShare('wcards:3:abc')).rejects.toThrow('plus récente'));
});
