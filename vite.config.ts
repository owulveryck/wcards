import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages ne permet pas de régler les en-têtes : la politique est dans la
// page. Elle n'est ajoutée qu'au build, car le serveur de dev de Vite injecte
// des scripts en ligne.
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
  "connect-src 'self' https://www.googleapis.com https://accounts.google.com/gsi/",
  'frame-src https://accounts.google.com/gsi/',
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' blob: data:",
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

export default defineConfig(({ mode }) => ({
  // Mode lan : essais depuis un téléphone. iOS n'ouvre la caméra qu'en HTTPS.
  plugins: [csp, ...(mode === 'lan' ? [basicSsl()] : [])],
  worker: { format: 'es' },
  build: { target: 'safari17', assetsInlineLimit: 0, emptyOutDir: true },
  // Identifiant factice : le parcours automatique ne contacte jamais Google.
  define: mode === 'e2e' ? { 'import.meta.env.VITE_GOOGLE_CLIENT_ID': '"e2e-client"' } : {},
}));
