import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages ne permet pas de régler les en-têtes : la politique est dans la
// page. Elle n'est ajoutée qu'au build, car le serveur de dev de Vite injecte
// des scripts en ligne.
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  // https: sert aux logos, que l'utilisateur peut prendre sur n'importe quel site.
  "connect-src 'self' https:",
  "img-src 'self' blob: data: https:",
  "style-src 'self' 'unsafe-inline'",
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp: Plugin = {
  name: 'wcards-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
};

let out = '';
let base = '/';
const worker: Plugin = {
  name: 'wcards-sw',
  apply: 'build',
  configResolved(c) {
    out = resolve(c.root, c.build.outDir);
    base = c.base;
  },
  closeBundle() {
    const paths = readdirSync(out, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== 'sw.js')
      .map((f) => join(f.parentPath, f.name))
      .sort();
    // La version change avec le contenu : un déploiement identique ne dérange personne.
    const hash = createHash('sha256').update(readFileSync('src/pwa/sw.js'));
    for (const p of paths) hash.update(p.slice(out.length)).update(readFileSync(p));
    const files = paths.map((p) => relative(out, p)).map((p) => base + (p === 'index.html' ? '' : p));
    writeFileSync(join(out, 'sw.js'), readFileSync('src/pwa/sw.js', 'utf8')
      .replace('__VERSION__', hash.digest('hex').slice(0, 12))
      .replace('__FILES__', JSON.stringify(files)));
  },
};

export default defineConfig(({ mode, command, isPreview }) => ({
  // https://owulveryck.github.io/wcards/ ; à la racine pendant le développement.
  base: command === 'build' || isPreview ? '/wcards/' : '/',
  // Mode lan : essais depuis un téléphone. iOS n'ouvre la caméra qu'en HTTPS.
  plugins: [csp, worker, ...(mode === 'lan' ? [basicSsl()] : [])],
  worker: { format: 'es' },
  build: { target: 'safari17', assetsInlineLimit: 0, emptyOutDir: true },
}));
