import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error module JavaScript sans types, partagé avec le parcours
import { FakeDrive } from '../../e2e/fake-drive.mjs';
import { newCard, parse, serialize, type Card } from '../data/card';
import { plan } from '../data/sync';
import { parseFragment, SCOPE } from './auth';
import { Drive, ExpiredError } from './drive';

let fake: any;
let drive: Drive;
const png = new Blob([new Uint8Array([137, 80, 13, 10, 255, 0])], { type: 'image/png' });
beforeEach(() => {
  fake = new FakeDrive();
  drive = new Drive(() => 'jeton-test', async (url, init) => {
    const body = init?.body == null ? undefined : Buffer.from(await new Response(init.body).arrayBuffer());
    const headers = Object.fromEntries([...new Headers(init?.headers)]);
    const r = await fake.handle(init?.method ?? 'GET', String(url), headers, body);
    return new Response(r.body, { status: r.status });
  });
});

describe('Drive', () => {
  it('crée MesCartes/<enseigne>/carte.json et code.png, puis relit', async () => {
    const cards = ['Boulangerie d’été', 'B', 'C'].map((n) => newCard(n, 'CODE_128', ' 00é1 '));
    for (const c of cards) await drive.save(c, png);
    const [root] = fake.named('MesCartes');
    const [dir] = fake.named('Boulangerie d’été');
    expect(dir.parents).toEqual([root.id]);
    expect(fake.named('MesCartes')).toHaveLength(1);
    expect(fake.named('carte.json').some((f: any) => f.parents[0] === dir.id)).toBe(true);
    expect([...fake.named('code.png')[0].content]).toEqual([137, 80, 13, 10, 255, 0]);
    const { cards: got } = await new Drive((drive as any).token, (drive as any).http).pull();
    expect(got.sort((a, b) => a.id.localeCompare(b.id))).toEqual(cards.sort((a, b) => a.id.localeCompare(b.id)));
  });
  it('met à jour sans doublon, même après un envoi interrompu', async () => {
    const c = newCard('A', 'EAN_8', '12345670');
    const real = (drive as any).http;
    (drive as any).http = async (u: string, i: any) => {
      if (u.includes('/upload/')) throw new TypeError('réseau coupé');
      return real(u, i);
    };
    await expect(drive.save(c, png)).rejects.toThrow('réseau');
    expect((await drive.pull()).cards).toEqual([]);
    (drive as any).http = real;
    await drive.save(c, png);
    await drive.save({ ...c, name: 'Renommée' }, png);
    expect(fake.files.size).toBe(4); // racine, dossier, png, json
    expect(fake.named('Renommée')).toHaveLength(1);
  });
  it('met à la corbeille', async () => {
    const c = newCard('A', 'QR_CODE', 'x');
    await drive.save(c, png);
    await drive.trash(c.id);
    expect((await drive.pull()).cards).toEqual([]);
    expect([...fake.files.values()].filter((f: any) => f.trashed)).toHaveLength(1);
  });
  it('signale un fichier abîmé sans bloquer les autres', async () => {
    const [a, b] = [newCard('A', 'QR_CODE', 'x'), newCard('B', 'QR_CODE', 'y')];
    await drive.save(a, undefined);
    await drive.save(b, undefined);
    fake.named('carte.json')[0].content = '{';
    expect(await drive.pull()).toEqual({ cards: [b], unreadable: [a.id] });
  });
  it('distingue une connexion expirée', async () => {
    fake.expired = true;
    await expect(drive.pull()).rejects.toBeInstanceOf(ExpiredError);
  });
});

describe('carte.json', () => {
  const card = newCard('A', 'CODE_128', '001');
  it('conserve tout', () => expect(parse(serialize(card))).toEqual(card));
  it.each([
    ['autre application', { app: 'x', schema: 1, card }],
    ['version future', { app: 'wcards', schema: 2, card }],
    ['payload numérique', { app: 'wcards', schema: 1, card: { ...card, payload: 1 } }],
    ['format inconnu', { app: 'wcards', schema: 1, card: { ...card, format: 'X' } }],
    ['identifiant piégé', { app: 'wcards', schema: 1, card: { ...card, id: "a' or trashed = true or 'a'='a12345" } }],
    ['vide', null],
  ])('refuse : %s', (_, doc) => expect(() => parse(JSON.stringify(doc))).toThrow());
});

describe('synchronisation', () => {
  const at = (id: string, updatedAt: string): Card => ({ id, name: id, format: 'QR_CODE', payload: 'x', createdAt: '', updatedAt });
  it.each([
    ['ajout local', [{ card: at('a', '1'), pending: 'save' as const }], [], { save: ['a'], remove: [], result: ['a1'] }],
    ['ajout distant', [], [at('a', '1')], { save: [], remove: [], result: ['a1'] }],
    ['cache effacé', [], [at('a', '1'), at('b', '1')], { save: [], remove: [], result: ['a1', 'b1'] }],
    ['modif locale récente', [{ card: at('a', '2'), pending: 'save' as const }], [at('a', '1')], { save: ['a'], remove: [], result: ['a2'] }],
    ['modif distante récente', [{ card: at('a', '1'), pending: 'save' as const }], [at('a', '2')], { save: [], remove: [], result: ['a2'] }],
    ['supprimée ici', [{ card: at('a', '1'), pending: 'delete' as const }], [at('a', '1')], { save: [], remove: ['a'], result: [] }],
    ['supprimée dans Drive', [{ card: at('a', '1') }], [at('b', '1')], { save: [], remove: [], result: ['b1'] }],
    ['autre compte, Drive vide', [{ card: at('a', '1') }], [], { save: [], remove: [], result: ['a1'] }],
  ])('%s', (_, local, remote, want) => {
    const p = plan(local, remote);
    expect({ save: p.save.map((c) => c.id), remove: p.remove, result: p.result.map((c) => c.id + c.updatedAt) }).toEqual(want);
  });
});

describe('retour de Google', () => {
  const saved = { state: 's', at: 1000 };
  const ok = `#state=s&access_token=t&expires_in=3600&scope=${encodeURIComponent(`openid ${SCOPE}`)}`;
  it('accepte', () => expect(parseFragment(ok, saved, 2000)).toEqual({ value: 't', expiresAt: 2000 + 3540_000 }));
  it('ignore une URL ordinaire', () => expect(parseFragment('#aide', saved, 2000)).toBeUndefined());
  it.each([
    ['sans demande', ok, undefined, 2000, 'state_missing'],
    ['trop tard', ok, saved, 1000 + 11 * 60_000, 'state_missing'],
    ['autre state', ok.replace('state=s', 'state=x'), saved, 2000, 'state_mismatch'],
    ['refus', '#state=s&error=access_denied', saved, 2000, 'refusé'],
    ['Drive décoché', '#state=s&access_token=t&expires_in=3600&scope=openid', saved, 2000, 'accordé'],
  ])('refuse : %s', (_, hash, s, now, msg) => expect(() => parseFragment(hash, s, now)).toThrow(msg));
});
