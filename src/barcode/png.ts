import type { Card } from '../data/card';
import { render } from './render';

/** Image prête à présenter depuis Drive, si l'application n'existe plus. */
export async function toPng(card: Card): Promise<Blob | undefined> {
  if (card.format === 'MANUAL_NUMBER') return undefined;
  const code = render(card.format, card.payload);
  const k = code.linear ? 6 : Math.max(4, Math.floor(600 / code.width));
  const w = Math.round(code.width * k);
  const h = code.linear ? 360 : Math.round(code.height * k);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code.svg.replace(/ width="[^"]*" height="[^"]*"/, ` width="${w}" height="${h}"`))}`;
  await img.decode();
  const text = card.payload.length <= 40 ? card.payload : '';
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(w, 600) + 80;
  canvas.height = h + 220;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, Math.round((canvas.width - w) / 2), 110, w, h);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.fillText(card.name, canvas.width / 2, 64, canvas.width - 40);
  ctx.font = '36px ui-monospace, monospace';
  ctx.fillText(text, canvas.width / 2, h + 170, canvas.width - 40);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image impossible'))), 'image/png'));
}
