// Parcours complet dans Chromium, caméra factice. Ne remplace pas l'iPhone :
// ni application installée, ni feuille de partage iOS, ni vraie caméra.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import * as bwip from 'bwip-js/node';
import { chromium } from 'playwright';
import { preview } from 'vite';

const OUT = 'node_modules/.cache/e2e';
const EAN = '4006381333931';
const dir = mkdtempSync(join(tmpdir(), 'wcards-e2e-'));
const shots = process.env.SHOTS;
const logoPng = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><circle cx="150" cy="150" r="120" fill="#d22"/><rect x="320" y="60" width="240" height="180" fill="#26c"/></svg>').render().asPng();
let server, browser;
try {
  const svg = bwip.ean13({ bcid: 'ean13', text: EAN, scale: 4, backgroundcolor: 'FFFFFF', paddingwidth: 50, paddingheight: 50 }, bwip.drawingSVG());
  const png = join(dir, 'code.png');
  const cam = join(dir, 'cam.y4m');
  writeFileSync(png, new Resvg(svg).render().asPng());
  execFileSync('ffmpeg', ['-v', 'error', '-loop', '1', '-i', png, '-t', '1', '-r', '10', '-vf',
    'scale=900:600:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:gray,format=yuv420p', cam]);

  server = await preview({ build: { outDir: OUT }, preview: { port: 0, host: 'localhost' } });
  const origin = `http://localhost:${server.httpServer.address().port}`;
  const app = `${origin}/`;
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${cam}`] });
  const permissions = ['camera', 'clipboard-read', 'clipboard-write', 'geolocation'];
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, permissions, geolocation: { latitude: 48.8566, longitude: 2.3522, accuracy: 10 } });
  const problems = [];
  const external = [];
  // Seul logos.test existe : toute autre requête sortante est une erreur.
  const lookups = [];
  const network = (c) => c.route((u) => u.origin !== origin && /^https?:$/.test(u.protocol), async (route) => {
    const r = route.request();
    const { hostname, pathname, searchParams } = new URL(r.url());
    const json = (body) => route.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } });
    if (hostname === 'www.wikidata.org' && searchParams.get('action') === 'wbsearchentities') {
      lookups.push(searchParams.get('search'));
      return json({ search: searchParams.get('search') === 'Jardinerie' ? ['Q1', 'Q2'].map((id) => ({ id, label: 'Jardinerie', match: { text: 'Jardinerie' } })) : [] });
    }
    if (hostname === 'www.wikidata.org') {
      const of = (p, value) => ({ claims: { [p]: [{ rank: 'normal', mainsnak: { datavalue: { value } } }] }, labels: { fr: { value: 'Jardinerie' } } });
      return json({ entities: {
        Q1: { ...of('P856', 'https://logos.test/accueil'), descriptions: { fr: { value: 'journal' } } },
        Q2: { ...of('P154', 'Jardinerie logo.svg'), descriptions: { fr: { value: 'chaîne de magasins' } } },
      } });
    }
    const jardinerie = { title: 'File:Jardinerie logo.svg', imageinfo: [{ thumburl: 'https://logos.test/libre.png?utm_source=x' }] };
    // Recherche de fichiers : le même logo que Wikidata, qui ne doit pas être proposé deux fois.
    if (hostname === 'commons.wikimedia.org' && searchParams.get('generator') === 'search')
      return json({ query: { pages: searchParams.get('gsrsearch') === 'Jardinerie logo' ? [jardinerie] : [] } });
    if (hostname === 'commons.wikimedia.org') return json({ query: { pages: [jardinerie] } });
    // Comme le vrai service : affichable, mais copie refusée.
    if (hostname === 'icons.duckduckgo.com') return r.resourceType() === 'image' ? route.fulfill({ body: logoPng, contentType: 'image/png' }) : route.abort();
    if (hostname !== 'logos.test') {
      external.push(r.url());
      return route.abort();
    }
    const headers = { 'access-control-allow-origin': '*' };
    if (pathname === '/libre.png') return route.fulfill({ body: logoPng, contentType: 'image/png', headers });
    if (pathname === '/page') return route.fulfill({ body: '<p>non</p>', contentType: 'text/html', headers });
    // Copie interdite par le site : seul l'affichage direct est possible.
    if (pathname === '/bloque.png' && r.resourceType() === 'image') return route.fulfill({ body: logoPng, contentType: 'image/png' });
    return route.abort();
  });
  await network(ctx);
  const page = await ctx.newPage();
  const watch = (p) => {
    p.on('pageerror', (e) => problems.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/ERR_FAILED|ERR_INTERNET_DISCONNECTED/.test(m.text()) && problems.push(m.text()));
  };
  watch(page);
  page.on('dialog', (d) => d.accept());

  const tiles = page.locator('#cards button');
  const tile = (name) => tiles.filter({ hasText: name });
  // Dans la pile, seul l'en-tête d'une carte est visible.
  const openCard = (name) => tile(name).click({ position: { x: 150, y: 30 } });
  const count = (n, p = page) => p.waitForFunction((k) => document.querySelectorAll('#cards button').length === k, n);
  const shot = (name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : undefined);
  const add = async (name, format, payload) => {
    await page.click('#add');
    await page.fill('#name', name);
    await page.click('#code-box summary'); // le code est replié d'ordinaire
    await page.selectOption('#format', format);
    await page.fill('#payload', payload);
    await page.click('#save');
  };

  // Scan, puis enregistrement.
  await page.goto(app);
  await page.getByText('Aucune carte sur ce téléphone.').waitFor();
  await page.click('#add');
  await page.click('#scan');
  await page.getByText(`lu : ${EAN}`).waitFor({ timeout: 15000 });
  await page.fill('#name', 'Boulangerie');
  await page.click('#save');
  await page.getByText('1 carte non sauvegardée').waitFor();
  await add('Erreur', 'EAN_13', '123');
  await page.getByText('Ce contenu ne convient pas').waitFor();
  await page.click('#editor-close');
  await add('Épicerie du Marché', 'CODE_128', 'ABCDEFGHIJKLMNOPQ');
  await add('Cinéma', 'QR_CODE', 'fidelite:00123');
  await add('Piscine', 'MANUAL_NUMBER', '0042');
  await count(4);

  // Logos : fichier, adresse copiable, adresse protégée, adresse fausse.
  const logoFile = join(dir, 'logo.png');
  writeFileSync(logoFile, logoPng);
  const editing = async (name, work) => {
    await openCard(name);
    await page.click('#edit');
    await work();
    await page.click('#save');
    await page.locator('#editor').waitFor({ state: 'hidden' });
  };
  const logoStatus = page.locator('#logo-status');
  const useUrl = async (u) => {
    await page.fill('#logo-url', u);
    await page.click('#logo-fetch');
  };
  await editing('Boulangerie', async () => {
    await page.setInputFiles('#logo-file', logoFile);
    await logoStatus.getByText('Logo copié').waitFor();
    await shot('modifier');
  });
  await editing('Cinéma', async () => {
    await useUrl('https://logos.test/page');
    await logoStatus.getByText('pas une image lisible').waitFor();
    await useUrl('http://logos.test/libre.png');
    await logoStatus.getByText('doit commencer par https').waitFor();
    await useUrl('https://logos.test/absent.png');
    await logoStatus.getByText('Aucune image à cette adresse').waitFor();
    await useUrl('logos.test/libre.png');
    await logoStatus.getByText('Logo copié').waitFor();
  });
  await editing('Piscine', async () => {
    await useUrl('https://logos.test/bloque.png');
    await logoStatus.getByText('interdit la copie').waitFor();
  });
  await page.waitForFunction(() => [...document.querySelectorAll('#cards img')].filter((i) => i.complete && i.naturalWidth).length === 3);
  // Logo trouvé d'après le nom : proposé pendant la saisie, appliqué au toucher seulement.
  await page.click('#add');
  await page.fill('#name', 'Jardinerie');
  const proposals = page.locator('#logo-candidates button');
  await proposals.nth(1).waitFor();
  assert.match(await proposals.first().innerText(), /chaîne de magasins/, 'le vrai logo passe devant l’icône de site');
  await page.waitForFunction(() => [...document.querySelectorAll('#logo-candidates img')].filter((i) => i.complete && i.naturalWidth).length === 2);
  assert.equal(await page.locator('#logo-preview img').count(), 0, 'rien n’est choisi sans accord');
  await shot('logos-proposes');
  await proposals.nth(1).click(); // icône de site : affichable, non copiable
  await logoStatus.getByText('interdit la copie').waitFor();
  await page.click('#logo-search');
  await proposals.first().click();
  await logoStatus.getByText('Logo copié').waitFor();
  assert.equal(await proposals.count(), 0);
  assert.match(await page.locator('#logo-preview img').getAttribute('src'), /^data:image/);
  // Couleurs tirées du logo : proposées, appliquées au toucher seulement.
  await page.locator('#brand-preview .tile').waitFor();
  assert.equal(await page.locator('#colors :checked').inputValue(), '', 'rien n’est appliqué sans accord');
  await shot('couleurs-proposees');
  await page.click('#brand-apply');
  assert.match(await page.locator('#colors :checked').inputValue(), /^#[0-9a-f]{6}$/);
  assert.equal(await page.locator('#brand').isVisible(), false);
  await page.fill('#name', 'Inconnue');
  await page.click('#logo-search');
  await logoStatus.getByText('Aucun logo trouvé').waitFor();
  await page.click('#editor-close');
  await shot('accueil');

  // Hors ligne : rechargement, présentation, ajout, recherche, logos copiés.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await page.reload();
  await count(4);
  await page.waitForFunction(() => [...document.querySelectorAll('#cards img')].filter((i) => i.complete && i.naturalWidth).length >= 2);
  for (const [name, payload] of [['Boulangerie', EAN], ['Épicerie du Marché', 'ABCDEFGHIJKLMNOPQ'], ['Cinéma', 'fidelite:00123']]) {
    await openCard(name);
    await page.locator('#checkout[open] #code svg').waitFor();
    await page.waitForFunction(() => !document.getAnimations().length); // la carte s'élève de la pile
    const path = join(shots ?? dir, `caisse-${name.split(' ')[0]}.png`);
    await page.screenshot({ path });
    await page.click('#checkout-close');
    await page.click('#add');
    await page.setInputFiles('#photo', path); // relit l'écran, comme une douchette
    await page.getByText(`lu : ${payload}`).waitFor({ timeout: 15000 });
    await page.click('#editor-close');
  }
  await openCard('Piscine');
  await page.getByText('Numéro à dicter en caisse.').waitFor();
  await page.click('#checkout-close');
  await add('Librairie', 'CODE_39', 'AB-12');
  await add('Zoo', 'ITF', '001234');
  await count(6);
  await shot('pile');
  await page.fill('#search', 'marche EPI');
  await count(1);
  await page.fill('#search', '');

  // Sauvegarde, sans réseau non plus.
  await page.click('#backup');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const backup = join(dir, 'sauvegarde.wcards');
  await download.saveAs(backup);
  assert.match(download.suggestedFilename(), /^wcards-\d{4}-\d\d-\d\d\.wcards$/);
  const saved = JSON.parse(readFileSync(backup, 'utf8')).cards;
  assert.equal(saved.length, 6);
  const get = (name) => saved.find((c) => c.name === name);
  assert.match(get('Boulangerie').logo, /^data:image\/png;base64,/);
  assert.match(get('Cinéma').logo, /^data:image\/png;base64,/);
  assert.equal(get('Cinéma').logoSource, 'https://logos.test/libre.png');
  assert.equal(get('Piscine').logo, 'https://logos.test/bloque.png');
  await page.getByText('6 cartes dans le fichier').waitFor();
  await shot('reglages');
  await page.click('#settings-close');
  assert.equal(await page.locator('#pending').isVisible(), false);
  await ctx.setOffline(false);

  // Après la sauvegarde : une suppression et un renommage, puis import.
  await openCard('Zoo');
  await page.click('#edit');
  await page.click('#delete');
  await count(5);
  await editing('Librairie', () => page.fill('#name', 'Librairie du Port'));
  await page.getByText('1 carte non sauvegardée').waitFor();
  const status = page.locator('#backup-status');
  await page.click('#open-settings');
  await page.setInputFiles('#import', backup);
  await status.getByText('1 carte ajoutée, 0 mise à jour, 5 déjà présentes.').waitFor();
  assert.equal(await tile('Librairie du Port').count(), 1, 'la version récente est gardée');
  await page.setInputFiles('#import', logoFile);
  await status.getByText('pas une sauvegarde wcards').waitFor();

  // Téléphone effacé, puis restauré.
  assert.equal(await page.locator('#wipe').isVisible(), false, 'effacer reste replié');
  await page.click('#advanced summary');
  await shot('reglages');
  await page.click('#wipe');
  await count(0);
  await page.setInputFiles('#import', backup);
  await status.getByText('6 cartes ajoutées').waitFor();
  await page.click('#settings-close');
  await count(6);
  assert.equal(await page.locator('#pending').isVisible(), false, 'le fichier importé est déjà la sauvegarde');

  // Magasin mémorisé, puis carte en tête quand on s'en approche.
  await openCard('Librairie');
  await page.locator('#place-hint').waitFor();
  await page.click('#remember');
  await page.getByText('Aucun lieu pour cette carte.').waitFor();
  await page.click('#place-add');
  await page.getByText('Lieu enregistré.').waitFor();
  await page.locator('#places-list input').pressSequentially('Centre-ville'); // au clavier : fill() ne passe pas par keydown
  await page.locator('#places-list input').press('Enter');
  await page.getByText('Nom enregistré.').waitFor();
  await page.click('#place-add');
  await page.getByText('lieu déjà enregistré').waitFor();
  await ctx.setGeolocation({ latitude: 48.9, longitude: 2.3522, accuracy: 10 });
  await page.click('#place-add');
  await page.waitForFunction(() => document.querySelectorAll('#places-list li').length === 2);
  await shot('lieux');
  await page.getByRole('button', { name: 'Supprimer le lieu 2' }).click();
  await page.getByText('Lieu supprimé.').waitFor();
  await ctx.setGeolocation({ latitude: 48.8566, longitude: 2.3522, accuracy: 10 });
  await page.click('#place-add');
  await page.getByText('lieu déjà enregistré').waitFor();
  await page.click('#places-close');
  await page.locator('#place-hint').waitFor({ state: 'hidden' }); // lieu connu : plus de proposition
  await page.click('#edit');
  await page.getByText('1 lieu enregistré', { exact: true }).waitFor();
  await page.click('#manage-places');
  assert.equal(await page.locator('#places-list input').inputValue(), 'Centre-ville');
  await page.click('#places-close');
  await page.click('#more summary');
  await page.fill('#memo', 'Café offert');
  await page.locator('#colors label[title="Violet"]').click();
  await page.click('#save');
  await page.waitForFunction(() => document.querySelector('#cards button').style.getPropertyValue('--tile') === '#4b3b78');
  assert.match(await tiles.first().innerText(), /Librairie[^]*À proximité/);
  await ctx.setGeolocation({ latitude: 45.764, longitude: 4.8357, accuracy: 10 });
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#cards button').length === 6 && /à \d+ km/.test(document.querySelector('#cards button').innerText) && !document.querySelector('#cards').innerText.includes('proximité'));
  // À 500 m : la carte est en tête, mais ne s'ouvre pas seule (on peut habiter à côté).
  await ctx.setGeolocation({ latitude: 48.8611, longitude: 2.3522, accuracy: 10 });
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#cards button')?.innerText.includes('proximité'));
  assert.equal(await page.locator('#checkout').isVisible(), false, 'pas d’ouverture seule à 500 m');
  await ctx.setGeolocation({ latitude: 48.857, longitude: 2.3522, accuracy: 10 });
  await page.reload();
  // Dans le magasin : sa carte s'ouvre seule, les autres pliées dessous.
  await page.locator('#checkout[open] #code svg').waitFor();
  assert.equal(await page.locator('#checkout-name').innerText(), 'Librairie');
  assert.equal(await page.locator('#others-list button').count(), 5);
  assert.ok(await page.locator('#others-list button').first().isVisible(), 'le haut de la carte suivante dépasse');
  await page.waitForFunction(() => !document.getAnimations().length);
  await shot('magasin');
  // Défiler déroule les autres cartes ; en toucher une l'affiche à son tour.
  await page.locator('#others-list button', { hasText: 'Boulangerie' }).click({ position: { x: 150, y: 30 } }); // seul le haut dépasse
  await page.waitForFunction(() => document.querySelector('#checkout-name')?.textContent === 'Boulangerie' && document.querySelector('#checkout').scrollTop === 0);
  // Mauvaise carte ouverte : la bonne reçoit le lieu actuel.
  assert.equal(await page.locator('#fix-place').isVisible(), true, 'correction proposée après changement de carte');
  await page.click('#fix-place');
  await page.getByText('Lieu ajouté à cette carte.').waitFor();
  assert.equal(await page.locator('#fix-box').isVisible(), false);
  await page.locator('#checkout[open] #code svg').waitFor();
  await page.click('#checkout-close');
  await page.locator('#checkout').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#cards button')?.innerText.includes('proximité'));
  // Autorisation retirée : l'application marche, oublie l'accord et rend le bouton.
  await ctx.clearPermissions();
  await page.reload();
  await page.locator('#nearby').waitFor();
  await ctx.grantPermissions(permissions);

  // Partage : le QR affiché est scanné par une « autre personne », qui vérifie puis enregistre.
  await openCard('Boulangerie');
  await page.click('#share');
  await page.locator('#share-code svg').waitFor();
  const qr = join(shots ?? dir, 'partage.png');
  await page.screenshot({ path: qr });
  await page.click('#send');
  await page.getByText('Carte copiée').waitFor();
  await page.click('#sharing-close');
  await page.click('#checkout-close');
  const other = await browser.newContext({ viewport: { width: 393, height: 852 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await network(other);
  const friend = await other.newPage();
  watch(friend);
  await friend.goto(app);
  await friend.click('#add');
  await friend.setInputFiles('#photo', qr);
  await friend.getByText('Carte « Boulangerie » reçue').waitFor({ timeout: 15000 });
  assert.equal(await friend.inputValue('#payload'), EAN);
  assert.equal(await friend.locator('#cards button').count(), 0, 'rien n’est enregistré sans accord');
  await friend.click('#save');
  await friend.locator('#cards button', { hasText: 'Boulangerie' }).waitFor();
  // Toutes les informations suivent : note, couleur, lieux nommés.
  await openCard('Librairie');
  await page.click('#share');
  await page.locator('#share-code svg').waitFor();
  const full = join(shots ?? dir, 'partage-complet.png');
  await page.screenshot({ path: full });
  await page.click('#sharing-close');
  await page.click('#checkout-close');
  await friend.click('#add');
  await friend.setInputFiles('#photo', full);
  await friend.getByText('Carte « Librairie » reçue').waitFor({ timeout: 15000 });
  assert.equal(await friend.inputValue('#memo'), 'Café offert');
  await friend.getByText('1 lieu enregistré', { exact: true }).waitFor();
  assert.equal(await friend.locator('#colors :checked').inputValue(), '#4b3b78');
  await friend.click('#save');
  await friend.locator('#cards button', { hasText: 'Librairie' }).waitFor();
  // L'adresse du logo est transmise, et l'image téléchargée à la réception.
  await openCard('Cinéma');
  await page.click('#share');
  await page.locator('#share-code svg').waitFor();
  const withLogo = join(shots ?? dir, 'partage-logo.png');
  await page.screenshot({ path: withLogo });
  await page.click('#sharing-close');
  await page.click('#checkout-close');
  await friend.click('#add');
  await friend.setInputFiles('#photo', withLogo);
  await friend.locator('#logo-status').getByText('Logo copié').waitFor({ timeout: 15000 });
  await friend.click('#save');
  await friend.locator('#cards button', { hasText: 'Cinéma' }).locator('img[src^="data:image"]').waitFor();
  // Même carte collée depuis un message : le doublon est signalé.
  await friend.click('#add');
  await friend.fill('#name', await page.evaluate(() => navigator.clipboard.readText()));
  await friend.getByText('Carte « Boulangerie » reçue').waitFor();
  const asked = new Promise((r) => friend.once('dialog', (d) => { r(d.message()); void d.dismiss(); }));
  await friend.click('#save');
  assert.match(await asked, /déjà enregistré sous « Boulangerie »/);
  await friend.fill('#name', 'wcards:1:abc');
  await friend.getByText('Carte partagée incomplète ou abîmée').waitFor();
  await friend.click('#editor-close');
  // Code GS1 : contenu gardé à part, non modifiable, stocké à l'identique.
  const gs1 = join(dir, 'gs1.png');
  writeFileSync(gs1, new Resvg(bwip.code128({ bcid: 'code128', text: '^FNC10109501101530003^FNC110AB', parsefnc: true, scale: 3, backgroundcolor: 'FFFFFF', paddingwidth: 40, paddingheight: 40 }, bwip.drawingSVG())).render().asPng());
  await friend.click('#add');
  await friend.setInputFiles('#photo', gs1);
  await friend.getByText('Code 128 lu').waitFor({ timeout: 15000 });
  assert.equal(await friend.locator('#payload').getAttribute('readonly'), '');
  await friend.fill('#name', 'Pharmacie');
  await friend.click('#save');
  await friend.locator('#cards button', { hasText: 'Pharmacie' }).click({ position: { x: 150, y: 30 } });
  await friend.locator('#checkout[open] #code svg').waitFor();
  const stored = await friend.evaluate(() => new Promise((r) => {
    indexedDB.open('wcards').onsuccess = (e) => { e.target.result.transaction('cards').objectStore('cards').getAll().onsuccess = (f) => r(f.target.result); };
  }));
  assert.deepEqual(stored.find((e) => e.card.name === 'Librairie').card.locations, [{ lat: 48.8566, lng: 2.3522, name: 'Centre-ville' }]);
  const pharmacy = stored.find((e) => e.card.name === 'Pharmacie').card;
  assert.equal(pharmacy.payload, '0109501101530003\x1d10AB');
  assert.equal(pharmacy.isGS1, true);
  await other.close();

  // Base d'une version liée à Drive : cartes gardées, suppressions en attente appliquées.
  const old = await browser.newContext();
  await network(old);
  const before = await old.newPage();
  watch(before);
  await before.goto(`${app}confidentialite.html`);
  await before.evaluate((cards) => new Promise((resolve) => {
    const req = indexedDB.open('wcards', 2);
    req.onupgradeneeded = () => {
      const s = req.result.createObjectStore('cards', { keyPath: 'card.id' });
      req.result.createObjectStore('kv');
      s.put({ card: cards[0], pending: 'save' });
      s.put({ card: cards[1], pending: 'delete' });
      s.put({ card: cards[2] });
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
  }), saved);
  await before.goto(app);
  await count(2, before);
  await old.close();

  // Nouvelle version : proposée, jamais imposée.
  appendFileSync(join(OUT, 'sw.js'), '\n// nouvelle version\n');
  await page.reload();
  // Toujours dans le magasin : la carte s'ouvre par-dessus le bandeau, qu'on retrouve en la refermant.
  await page.locator('#checkout[open]').waitFor();
  await page.click('#checkout-close');
  await page.locator('#update').waitFor();
  await Promise.all([page.waitForEvent('load'), page.click('#apply-update')]);
  await tiles.first().waitFor();
  assert.equal(await page.locator('#update').isVisible(), false);

  await page.emulateMedia({ colorScheme: 'dark' });
  await shot('sombre');
  await page.goto(`${app}confidentialite.html`);
  await page.getByRole('heading', { name: 'Confidentialité' }).waitFor();
  assert.deepEqual(problems, [], 'erreurs dans la page');
  assert.ok(lookups.includes('Jardinerie'));
  assert.deepEqual(external, [], 'requêtes imprévues vers un tiers');
  console.log('Parcours : OK');
} finally {
  await browser?.close();
  await server?.close();
  rmSync(dir, { recursive: true, force: true });
}
