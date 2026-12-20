import type { Code } from '../data/card';
import { sameCode } from './formats';
import { render } from './render';
import { read } from './scanner';

/**
 * Dessine le code puis le relit, comme le ferait une douchette. false : ce qui
 * serait présenté en caisse ne correspond pas. Lève une erreur si le contenu est
 * impossible à dessiner dans ce format.
 */
export async function verify(code: Code): Promise<boolean> {
  if (code.format === 'MANUAL_NUMBER') return true;
  const { svg, width, height, linear } = render(code);
  const k = linear ? 3 : 5;
  const w = Math.round(width * k);
  const h = linear ? 150 : Math.round(height * k);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/ width="[^"]*" height="[^"]*"/, ` width="${w}" height="${h}"`))}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w + 40;
  canvas.height = h + 40;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 20, 20, w, h);
  const found = await read(ctx.getImageData(0, 0, canvas.width, canvas.height));
  return found.some((d) => d.format !== undefined && sameCode({ ...d, format: d.format }, code));
}
