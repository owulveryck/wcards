import { describe, expect, it } from 'vitest';
import { choose, commonsFiles, type Hit } from './logo-search';

const claim = (value: unknown, more = {}) => ({ rank: 'normal', mainsnak: { datavalue: { value } }, ...more });
const entity = (name: string, logo?: string, site?: string) => ({
  labels: { fr: { value: name } }, descriptions: { fr: { value: `à propos de ${name}` } },
  claims: { ...(logo && { P154: [claim(logo)] }), ...(site && { P856: [claim(site)] }) },
});
const hit = (id: string, label: string, text = label): Hit => ({ id, label, match: { text } });
const names = (q: string, hits: Hit[], e: Parameters<typeof choose>[2]) => choose(q, hits, e).map((f) => f.name);

describe('recherche de logo', () => {
  it('ignore accents, casse et ponctuation, et accepte un autre nom connu', () => {
    const e = { Q1: entity('Decathlon', 'D.svg'), Q2: entity('Nature et Découvertes', undefined, 'https://n.fr/x'), Q3: entity('E.Leclerc', 'L.svg') };
    expect(names('décathlon', [hit('Q1', 'Decathlon')], e)).toEqual(['Decathlon']);
    expect(choose('Nature & Découvertes', [hit('Q2', 'Nature et Découvertes')], e)).toMatchObject([{ host: 'n.fr', file: undefined }]);
    expect(names('Leclerc', [hit('Q3', 'E.Leclerc', 'Leclerc')], e)).toEqual(['E.Leclerc']);
  });
  it('écarte les noms qui ne font que commencer pareil', () =>
    expect(names('Super U', [hit('Q1', 'sudo', 'super user do'), hit('Q2', 'Suica')], { Q1: entity('sudo', 'S.svg'), Q2: entity('Suica', 'T.svg') })).toEqual([]));
  it('place le nom exact puis le vrai logo en tête, quatre au plus', () => {
    const e = { A: entity('Fnac Darty', 'a.svg'), B: entity('Fnac', undefined, 'https://b.fr'), C: entity('Fnac', 'c.svg'), D: entity('Fnac X', 'd.svg'), E: entity('Fnac Y', 'e.svg') };
    expect(choose('Fnac', [hit('A', 'Fnac Darty'), hit('B', 'Fnac'), hit('C', 'Fnac'), hit('D', 'Fnac X'), hit('E', 'Fnac Y')], e).map((f) => f.file ?? f.host))
      .toEqual(['c.svg', 'b.fr', 'a.svg', 'd.svg']);
  });
  it('ignore les anciens logos, les valeurs absentes et les entités sans image', () => {
    const e = {
      Q1: { ...entity('A'), claims: { P154: [claim('vieux.svg', { qualifiers: { P582: [] } }), claim('faux.svg', { rank: 'deprecated' }), claim(undefined), claim('bon.svg'), claim('mieux.svg', { rank: 'preferred' })] } },
      Q2: entity('A'), Q3: entity('A', undefined, 'pas une adresse'),
    };
    expect(choose('A', [hit('Q1', 'A'), hit('Q2', 'A'), hit('Q3', 'A'), hit('Q4', 'A')], e).map((f) => f.file)).toEqual(['mieux.svg']);
    expect(choose(' ', [hit('Q1', 'A')], e)).toEqual([]);
  });
  it('ne garde de Commons que les fichiers au nom de l’enseigne et marqués logo', () => {
    const page = (title: string, url?: string) => ({ title, imageinfo: url ? [{ thumburl: `${url}?x=1` }] : [] });
    expect(commonsFiles('Picard', [
      page('File:Picard Surgelés Logo26.png', 'https://u/p.png'), page('File:Picard_logo.svg', 'https://u/q.png'),
      page('File:Jean Picard portrait.jpg', 'https://u/r.png'), page('File:Picardie logo.svg', 'https://u/s.png'), page('File:Picard logo.svg'),
    ])).toEqual([{ name: 'Picard Surgelés Logo26.png', url: 'https://u/p.png' }, { name: 'Picard logo.svg', url: 'https://u/q.png' }]);
    expect(commonsFiles(' ', [page('File:logo.svg', 'https://u/l.png')])).toEqual([]);
  });
});
