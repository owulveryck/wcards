import {
  azteccode, code128, code39, code93, datamatrix, drawingSVG, ean13, ean8,
  interleaved2of5, pdf417, qrcode, rationalizedCodabar, upca, type RenderOptions,
} from 'bwip-js/browser';
import type { Code } from '../data/card';
import type { Format } from './formats';

type Encoder = (o: RenderOptions, d: ReturnType<typeof drawingSVG>) => string;
interface Spec {
  enc: Encoder;
  linear: boolean;
  /** Unités du viewBox de bwip-js par module, à l'échelle 1. */
  unit: number;
  /** Zones calmes en modules : gauche, droite, haut et bas (SPEC §8.2). */
  quiet: [number, number, number];
  opts?: Partial<RenderOptions>;
}
const linear = (enc: unknown, left: number, right: number, opts?: Partial<RenderOptions>): Spec =>
  ({ enc: enc as Encoder, linear: true, unit: 1, quiet: [left, right, 0], opts });
const matrix = (enc: unknown, q: number, unit = 2, opts?: Partial<RenderOptions>): Spec =>
  ({ enc: enc as Encoder, linear: false, unit, quiet: [q, q, q], opts });

const SPECS: Record<Format, Spec> = {
  EAN_13: linear(ean13, 11, 7),
  EAN_8: linear(ean8, 7, 7),
  UPC_A: linear(upca, 9, 9),
  CODE_128: linear(code128, 10, 10),
  CODE_39: linear(code39, 10, 10),
  CODE_93: linear(code93, 10, 10, { includecheck: true }),
  ITF: linear(interleaved2of5, 10, 10),
  CODABAR: linear(rationalizedCodabar, 10, 10),
  QR_CODE: matrix(qrcode, 4, 2, { eclevel: 'M' } as Partial<RenderOptions>),
  AZTEC: matrix(azteccode, 2),
  DATA_MATRIX: matrix(datamatrix, 2),
  PDF_417: matrix(pdf417, 2, 1),
};

export interface Barcode {
  /** Dimensions en modules, zones calmes comprises. Pour un code 1D, la hauteur est libre. */
  width: number;
  height: number;
  linear: boolean;
  svg: string;
}

/** Lève une erreur si le contenu est invalide pour le format (clé EAN fausse, par exemple). */
export function render({ format, payload, payloadEncoding, isGS1 }: Code): Barcode {
  if (format === 'MANUAL_NUMBER') throw new Error('Ce numéro n’a pas de code à dessiner');
  const s = SPECS[format];
  // Par défaut, le texte est transmis tel quel, en UTF-8, sans échappement.
  let content: Partial<RenderOptions> = { text: payload };
  if (payloadEncoding === 'base64') content = { text: atob(payload), binarytext: true };
  else if (isGS1) {
    // « ^ » introduirait une commande ; il n'existe pas dans les données GS1.
    if (payload.includes('^')) throw new Error('Contenu GS1 invalide');
    content = { text: `^FNC1${payload.replaceAll('\x1d', '^FNC1')}`, parsefnc: true } as Partial<RenderOptions>;
  }
  const raw = s.enc({ bcid: '', scale: 1, ...s.opts, ...content } as RenderOptions, drawingSVG());
  const m = /^<svg viewBox="0 0 (\d+) (\d+)"[^>]*>([\s\S]*)<\/svg>\s*$/.exec(raw);
  if (!m) throw new Error('Sortie bwip-js inattendue');
  const [left, right, y] = s.quiet;
  const u = s.unit;
  const w = Number(m[1]) + (left + right) * u;
  const h = Number(m[2]) + 2 * y * u;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-left * u} ${-y * u} ${w} ${h}" width="${w}" height="${h}"` +
    ` preserveAspectRatio="${s.linear ? 'none' : 'xMidYMid'}" shape-rendering="crispEdges">` +
    `<rect x="${-left * u}" y="${-y * u}" width="${w}" height="${h}" fill="#FFFFFF"/>${m[3]}</svg>`;
  return { width: w / u, height: h / u, linear: s.linear, svg };
}

export const MIN_MODULE = 2; // px CSS, environ 0,33 mm sur iPhone
const MAX_LINEAR_MODULE = 4;

export interface Layout {
  /** Taille du SVG avant rotation, en px CSS. */
  width: number;
  height: number;
  module: number;
  rotated: boolean;
  tooSmall: boolean;
}

/** Choisit une largeur de module entière en pixels physiques et pivote un code 1D trop long. */
export function layout(code: Barcode, availW: number, availH: number, dpr: number): Layout {
  const fit = (modules: number, space: number) => Math.floor((space * dpr) / modules) / dpr;
  let rotated = false;
  let module: number;
  if (code.linear) {
    module = fit(code.width, availW);
    if (module < MIN_MODULE && fit(code.width, availH) > module) {
      rotated = true;
      module = fit(code.width, availH);
    }
    module = Math.min(module, MAX_LINEAR_MODULE);
  } else {
    module = Math.min(fit(code.width, availW), fit(code.height, availH));
  }
  const tooSmall = module < MIN_MODULE;
  // Dernier recours : un pixel physique par module, quitte à déborder, plutôt que des barres floues.
  module = Math.max(module, 1 / dpr);
  const height = code.linear ? Math.round(Math.min(rotated ? availW * 0.7 : availH * 0.5, 180)) : code.height * module;
  return { width: code.width * module, height, module, rotated, tooSmall };
}
