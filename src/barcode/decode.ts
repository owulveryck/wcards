import { readBarcodes } from 'zxing-wasm/reader';
import type { Code } from '../data/card';
import { fromZXing, type Format } from './formats';

export interface Decoded extends Omit<Code, 'format'> {
  /** undefined : lu, mais non pris en charge. */
  format?: Format;
  rawFormat: string;
}

/** Les octets font foi : le texte proposé par le décodeur a pu être converti. */
export function fromBytes(bytes: Uint8Array): Pick<Code, 'payload' | 'payloadEncoding'> {
  try {
    return { payload: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { payload: btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')), payloadEncoding: 'base64' };
  }
}

export async function decode(input: ImageData | Blob | Uint8Array, thorough = false): Promise<Decoded[]> {
  const found = await readBarcodes(input, {
    tryHarder: thorough, tryRotate: true, tryInvert: thorough, tryDownscale: thorough,
    maxNumberOfSymbols: thorough ? 8 : 1, textMode: 'Plain',
  });
  return found.filter((r) => r.isValid).map((r) => ({
    ...fromBytes(r.bytes), ...(r.contentType === 'GS1' && { isGS1: true as const }), format: fromZXing(r.format), rawFormat: r.format,
  }));
}
