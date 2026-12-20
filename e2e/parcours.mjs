// Parcours complet dans Chromium : caméra factice, Google et Drive imités.
// Ne remplace pas l'iPhone : ni application installée, ni vrai Google.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import * as bwip from 'bwip-js/node';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { FakeDrive } from './fake-drive.mjs';

const EAN = '4006381333931';
const dir = mkdtempSync(join(tmpdir(), 'wcards-e2e-'));
const shots = process.env.SHOTS;
const drive = new FakeDrive();
let server, browser;
try {
  const svg = bwip.ean13({ bcid: 'ean13', text: EAN, scale: 4, backgroundcolor: 'FFFFFF', paddingwidth: 50, paddingheight: 50 }, bwip.drawingSVG());
  const png = join(dir, 'code.png');
  const cam = join(dir, 'cam.y4m');
  writeFileSync(png, new Resvg(svg).render().asPng());
  execFileSync('ffmpeg', ['-v', 'error', '-loop', '1', '-i', png, '-t', '1', '-r', '10', '-vf',
    'scale=900:600:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,format=yuv420p', cam]);

  server = await preview({ mode: 'e2e', build: { outDir: 'node_modules/.cache/e2e' }, preview: { port: 0, host: 'localhost' } });
  const origin = `http://localhost:${server.httpServer.address().port}`;
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${cam}`] });
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3 });
  const problems = [];
  const external = [];
  await ctx.route((u) => u.origin !== origin && /^https?:$/.test(u.protocol), async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    if (u.origin === 'https://accounts.google.com' && u.pathname === '/o/oauth2/v2/auth') {
      const q = u.searchParams;
      assert.equal(q.get('redirect_uri'), `${origin}/`);
      const f = new URLSearchParams({ state: q.get('state'), access_token: 'jeton-test', token_type: 'Bearer', expires_in: '3600', scope: q.get('scope') });
      return route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`${origin}/#${f}`)})</script>` });
    }
    if (u.origin === 'https://www.googleapis.com') {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, content-type', 'access-control-allow-methods': '*' };
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const res = await drive.handle(r.method(), r.url(), r.headers(), r.postDataBuffer() ?? undefined);
      return route.fulfill({ ...res, headers: cors });
    }
    external.push(r.url());
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && problems.push(m.text()));
  page.on('dialog', (d) => d.accept());

  // Sans connexion : scan, enregistrement, affichage.
  await page.goto(origin);
  await page.getByText('Aucune carte sur ce téléphone.').waitFor();
  await page.click('#scan');
  await page.getByText(`EAN_13 : ${EAN}`).waitFor({ timeout: 15000 });
  await page.fill('#name', 'Boulangerie');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByText('1 changement à envoyer vers Drive.').waitFor();

  const reread = async (name, format, payload) => {
    await page.locator('#checkout[open]').waitFor();
    const path = join(shots ?? dir, `${name}.png`);
    await page.screenshot({ path });
    await page.click('#close');
    await page.setInputFiles('#photo', path); // relit l'écran, comme une douchette
    await page.getByText(`${format} : ${payload}`).waitFor({ timeout: 15000 });
  };
  await ctx.setOffline(true);
  await page.locator('#cards .open').click();
  await ctx.setOffline(false);
  await reread('carte', 'EAN_13', EAN);
  for (const [name, format, payload] of [['pivote', 'CODE_128', 'ABCDEFGHIJKLMNOPQ'], ['qr', 'QR_CODE', 'fidelite:00123']]) {
    await page.selectOption('#format', format);
    await page.fill('#payload', payload);
    await page.click('#preview');
    await reread(name, format, payload);
  }
  await page.selectOption('#format', 'EAN_13');
  await page.fill('#name', 'X');
  await page.fill('#payload', '123');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await page.getByText('Contenu invalide').waitFor();
  assert.equal(drive.calls.length, 0, 'aucun appel à Drive sans connexion');

  // Connexion, envoi, et jeton absent de l'URL comme du stockage.
  await page.click('#redirect');
  await page.getByText('Synchronisé avec Drive.').waitFor();
  assert.equal(page.url(), `${origin}/`);
  assert.ok(!JSON.stringify(await page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }])).includes('jeton-test'));
  assert.equal(drive.named('MesCartes').length, 1);
  assert.equal(JSON.parse(drive.named('carte.json')[0].content).card.payload, EAN);
  if (shots) await page.screenshot({ path: join(shots, 'accueil.png'), fullPage: true });

  // L'image déposée dans Drive suffit à retrouver le code sans l'application.
  const saved = join(shots ?? dir, 'drive-code.png');
  writeFileSync(saved, drive.named('code.png')[0].content);
  await page.setInputFiles('#photo', saved);
  await page.getByText(`EAN_13 : ${EAN}`).waitFor({ timeout: 15000 });

  // Cache effacé, puis restauration.
  await page.click('#wipe');
  await page.getByText('Aucune carte sur ce téléphone.').waitFor();
  await page.click('#redirect');
  await page.locator('#cards .open', { hasText: 'Boulangerie' }).waitFor();

  // Connexion expirée : rien n'est perdu.
  drive.expired = true;
  await page.click('#sync');
  await page.getByText('Connexion à Google expirée. Vos cartes').waitFor();
  await page.locator('#cards .open', { hasText: 'Boulangerie' }).waitFor();
  drive.expired = false;
  await page.click('#redirect');
  await page.getByText('Synchronisé avec Drive.').waitFor();

  await page.getByRole('button', { name: 'Supprimer Boulangerie' }).click();
  await page.getByText('1 supprimée(s)').waitFor();
  await page.locator('#cards li').waitFor({ state: 'detached' });
  assert.equal(drive.named('carte.json').length, 0);

  await page.goto(`${origin}/confidentialite.html`);
  await page.getByRole('heading', { name: 'Confidentialité' }).waitFor();
  assert.deepEqual(problems, [], 'erreurs dans la page');
  assert.deepEqual(external, [], 'requêtes vers un tiers');
  console.log('Parcours : OK');
} finally {
  await browser?.close();
  await server?.close();
  rmSync(dir, { recursive: true, force: true });
}
