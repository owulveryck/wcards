// Dessine les icônes de public/ : npm run icons
import { writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

// Barres : [position, largeur] en modules. Peu nombreuses, pour rester nettes à 60 px.
const BARS = [[0, 2], [3, 1], [5, 3], [9, 1], [11, 2], [14, 1], [16, 1], [18, 3]];
const MODULE = 11;

/** scale : place occupée par la pile ; radius : 0 quand le système arrondit lui-même. */
function icon({ scale, radius }) {
  const card = (y, h, fill) => `<rect x="86" y="${y}" width="340" height="${h}" rx="36" fill="${fill}" filter="url(#s)"/>`;
  const left = 256 - (21 * MODULE) / 2;
  const bars = BARS.map(([x, w]) => `<rect x="${left + x * MODULE}" y="290" width="${w * MODULE}" height="92"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs>
<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34618f"/><stop offset="1" stop-color="#152a47"/></linearGradient>
<filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="-3" stdDeviation="7" flood-color="#0b1626" flood-opacity=".38"/></filter>
</defs>
<rect width="512" height="512" rx="${radius}" fill="url(#b)"/>
<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
${card(92, 240, '#e9573f')}
${card(148, 240, '#f6b73c')}
${card(204, 216, '#2fa58e')}
<rect x="108" y="268" width="296" height="130" rx="18" fill="#fff"/>
<g fill="#14213a">${bars}</g>
<circle cx="136" cy="237" r="13" fill="#fff"/><rect x="162" y="229" width="112" height="16" rx="8" fill="#fff"/>
</g></svg>`;
}
const png = (file, size, options) => writeFileSync(`public/${file}`, new Resvg(icon(options), { fitTo: { mode: 'width', value: size } }).render().asPng());

writeFileSync('public/icon.svg', icon({ scale: 1.12, radius: 112 }));
png('icon-180.png', 180, { scale: 1.06, radius: 0 }); // iPhone
png('icon-192.png', 192, { scale: 1.12, radius: 112 });
png('icon-512.png', 512, { scale: 1.12, radius: 112 });
png('icon-maskable-512.png', 512, { scale: 0.84, radius: 0 }); // Android découpe un cercle
