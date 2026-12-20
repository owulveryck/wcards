/** Formats de la spec §5.2 qui se dessinent (MANUAL_NUMBER n'en fait pas partie). */
export const FORMATS = [
  'EAN_13', 'EAN_8', 'UPC_A', 'CODE_128', 'CODE_39', 'CODE_93', 'ITF', 'CODABAR',
  'QR_CODE', 'AZTEC', 'DATA_MATRIX', 'PDF_417',
] as const;
export type Format = (typeof FORMATS)[number];

const FROM_ZXING: Record<string, Format> = {
  EAN13: 'EAN_13', EAN8: 'EAN_8', UPCA: 'UPC_A', Code128: 'CODE_128', Code93: 'CODE_93',
  Code39: 'CODE_39', ITF: 'ITF', Codabar: 'CODABAR', QRCode: 'QR_CODE', Aztec: 'AZTEC',
  DataMatrix: 'DATA_MATRIX', PDF417: 'PDF_417',
};

/** undefined si le format lu n'est pas pris en charge : ne jamais convertir en silence. */
export const fromZXing = (name: string): Format | undefined => FROM_ZXING[name];

/** UPC-A et EAN-13 commençant par 0 ont exactement les mêmes barres. */
export function sameCode(a: { format: Format; payload: string }, b: { format: Format; payload: string }): boolean {
  const norm = (c: { format: Format; payload: string }) =>
    c.format === 'UPC_A' ? `EAN_13:${c.payload.padStart(13, '0')}` : `${c.format}:${c.payload}`;
  return norm(a) === norm(b);
}
