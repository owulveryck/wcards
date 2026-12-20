import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Resvg } from '@resvg/resvg-js';
import { prepareZXingModule } from 'zxing-wasm/reader';
import { beforeAll, describe, expect, it } from 'vitest';
import { decode } from './decode';
import type { Code } from '../data/card';
import { sameCode, type Format } from './formats';
import { layout, render as draw } from './render';

const render = (format: Format, payload: string) => draw({ format, payload });

beforeAll(() => {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
  prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(readFileSync(wasm)).buffer as ArrayBuffer } });
});

const CASES: [Format, string][] = [
  ['EAN_13', '3250390000006'], ['EAN_13', '0012345678905'], ['EAN_8', '12345670'], ['UPC_A', '012345678905'],
  ['CODE_128', '0012345678'], ['CODE_128', 'Ab^029-x'], ['CODE_39', '00AB-12'], ['CODE_93', '00AB12'],
  ['ITF', '00123456'], ['CODABAR', 'A00123B'], ['QR_CODE', '0012 café €'], ['QR_CODE', 'https://example.com/?a=^1&b=%20'],
  ['AZTEC', '00hello'], ['DATA_MATRIX', '00hello'], ['PDF_417', '00hello'],
];

describe('aller-retour génération puis décodage', () => {
  it.each(CASES)('%s %s', async (format, payload) => {
    const { svg } = render(format, payload);
    const png = new Resvg(svg, { fitTo: { mode: 'zoom', value: 3 } }).render().asPng();
    const [got] = await decode(png, true);
    expect(got?.format).toBeDefined();
    expect(sameCode({ format: got!.format!, payload: got!.payload }, { format, payload }), JSON.stringify(got)).toBe(true);
  });
});

const bin = { payload: btoa('\x00\xff\xe9A\n'), payloadEncoding: 'base64' as const };
const gs1 = { payload: '0109501101530003\x1d10AB', isGS1: true as const };
const SPECIAL: Code[] = [
  ...(['QR_CODE', 'AZTEC', 'DATA_MATRIX', 'PDF_417'] as const).map((format) => ({ format, ...bin })),
  ...(['CODE_128', 'QR_CODE', 'AZTEC', 'DATA_MATRIX'] as const).map((format) => ({ format, ...gs1 })),
  { format: 'QR_CODE', payload: btoa('caf\xe9'), payloadEncoding: 'base64' }, // latin-1 : ne pas convertir
  { format: 'QR_CODE', payload: '\ufeffBOM' },
  { format: 'CODE_128', payload: 'plain\x1dx' }, // séparateur sans GS1
  { format: 'CODE_128', payload: 'l1\nl2\t^FNC1' },
];
describe('contenus particuliers, à l’octet près', () => {
  it.each(SPECIAL.map((c) => [`${c.format} ${JSON.stringify(c.payload)}${c.isGS1 ? ' GS1' : ''}`, c] as const))('%s', async (_, code) => {
    const png = new Resvg(draw(code).svg, { fitTo: { mode: 'zoom', value: 3 } }).render().asPng();
    const [got] = await decode(png, true);
    expect(got).toEqual({ ...code, rawFormat: got?.rawFormat });
  });
  it('refuse une commande cachée dans un contenu GS1', () =>
    expect(() => draw({ format: 'CODE_128', payload: '01^FNC3', isGS1: true })).toThrow());
});

describe('rendu', () => {
  it('refuse une clé EAN fausse', () => expect(() => render('EAN_13', '3250390000007')).toThrow());
  it('réserve les zones calmes', () => {
    expect(render('EAN_13', '3250390000006').svg).toContain('viewBox="-11 0 ');
    expect(render('QR_CODE', 'x').svg).toContain('viewBox="-8 -8 ');
    expect(render('QR_CODE', 'x').width).toBe(21 + 8);
  });
  it.each([1, 2, 3])('donne des modules entiers en pixels physiques, densité %i', (dpr) => {
    for (const [f, p] of CASES) {
      const l = layout(render(f, p), 393, 600, dpr);
      expect(Math.abs(l.module * dpr - Math.round(l.module * dpr))).toBeLessThan(1e-9);
      expect(l.width).toBeLessThanOrEqual(393);
    }
  });
  it('pivote un code 1D trop long, puis prévient', () => {
    const long = layout(render('CODE_128', 'ABCDEFGHIJKLMNOPQ'), 393, 600, 3);
    expect(long).toMatchObject({ rotated: true, tooSmall: false });
    expect(layout(render('CODE_128', 'ABCDEFGHIJ'.repeat(4)), 393, 600, 3).tooSmall).toBe(true);
  });
});
