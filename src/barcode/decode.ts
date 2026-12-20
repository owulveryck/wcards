import { readBarcodes } from 'zxing-wasm/reader';
import { fromZXing, type Format } from './formats';

export interface Decoded {
  payload: string;
  /** undefined : lu, mais non pris en charge. */
  format?: Format;
  rawFormat: string;
}

export async function decode(input: ImageData | Blob | Uint8Array, thorough = false): Promise<Decoded[]> {
  const found = await readBarcodes(input, {
    tryHarder: thorough, tryRotate: true, tryInvert: thorough, tryDownscale: thorough,
    maxNumberOfSymbols: thorough ? 8 : 1,
  });
  return found.filter((r) => r.isValid).map((r) => ({ payload: r.text, format: fromZXing(r.format), rawFormat: r.format }));
}
