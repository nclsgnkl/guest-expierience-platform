/**
 * Mockup of the guest WiFi screen (docs/design/screens-inhouse/wlan.md): the
 * real built app supplies shell, title and tokens, this script swaps the
 * module screen in and writes screenshots to docs/design/assets/wlan/.
 *
 *   cd frontend && npm run build && cd .. && node tools/design-canvas/wlan-mockup.mjs
 *
 * The QR codes are real (scan them off the PNG), drawn with the encoder npm
 * itself bundles, so the mockup adds no dependency to the project.
 */
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { content } from './fixture.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
const ROOT = join(REPO, 'frontend/dist/frontend/browser');
const OUT = join(REPO, 'docs/design/assets/wlan');
const { chromium } = await import(join(REPO, 'frontend/node_modules/playwright/index.mjs'));

const npm = createRequire(join(dirname(process.execPath), '../lib/node_modules/npm/index.js'));
const QRCode = npm('qrcode-terminal/vendor/QRCode/index.js');
const LEVEL = npm('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js');

const TEXTS = {
  de: {
    network: 'Netzwerk',
    password: 'Passwort',
    open: 'Offenes Netz, kein Passwort nötig.',
    hidden:
      'Verstecktes Netz: Es erscheint nicht in der WLAN-Liste. Von Hand über „Netzwerk hinzufügen“ verbinden und den Namen genau so eingeben.',
    scan: 'Mit der Handykamera scannen',
    qr: 'QR-Code zum Verbinden mit dem WLAN',
  },
  en: {
    network: 'Network',
    password: 'Password',
    open: 'Open network, no password needed.',
    hidden:
      'Hidden network: it is not shown in the Wi-Fi list. To connect manually, use “Add network” and enter the name exactly as shown.',
    scan: 'Scan with your phone camera',
    qr: 'QR code to connect to the Wi-Fi',
  },
};

const note = {
  de: 'Das WLAN reicht bis auf die Terrasse. Falls die Verbindung abbricht, den Router im Flur kurz vom Strom trennen und eine Minute warten.',
  en: 'The Wi-Fi reaches the terrace. If the connection drops, unplug the router in the hallway and wait a minute.',
};
/* Exactly 240 characters, the bound the design asks Block D for. */
const longNote = {
  de: 'Das WLAN reicht bis in den Garten und auf die Terrasse. Bitte keine großen Downloads am Abend, da sich alle Wohnungen die Leitung teilen. Bei Störungen den Router im Flur neben der Garderobe für zehn Sekunden vom Strom trennen. Danke sehr!!',
  en: 'The Wi-Fi reaches the garden and the terrace. Please avoid large downloads in the evening, as all flats share one line. If it stops working, unplug the router in the hallway next to the coat rack for ten seconds, then plug it in again!!!!',
};

const base = { security: 'WPA', hidden: false, ssid: 'Seeblick-Gäste', password: 'Möwen&Meer;2026!' };
const STATES = {
  wpa: base,
  open: { security: 'OPEN', hidden: false, ssid: 'Seeblick-Gäste' },
  hidden: { ...base, hidden: true, note: true },
  note: { ...base, note: true },
  /* Worst case: 32 bytes of SSID, 63 characters of password, widest glyphs,
     the longest note and the hidden hint at once. */
  long: {
    security: 'WPA',
    hidden: true,
    ssid: 'W'.repeat(32),
    password: 'W;'.repeat(31) + 'W',
    note: 'long',
  },
};

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeWifi = (s) => s.replace(/[\\;,:"]/g, '\\$&');

function qrSvg(state, label) {
  const type = state.security === 'OPEN' ? 'nopass' : 'WPA';
  const password = state.security === 'OPEN' ? '' : `P:${escapeWifi(state.password)};`;
  const payload = `WIFI:T:${type};S:${escapeWifi(state.ssid)};${password}${state.hidden ? 'H:true;' : ''};`;
  const qr = new QRCode(-1, LEVEL.M);
  qr.addData(Buffer.from(payload, 'utf8').toString('latin1'));
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.isDark(y, x)) path += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }
  }
  const size = n + 2 * quiet;
  return {
    modules: size,
    svg: `<svg class="wlan__qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect class="wlan__qr-back" width="${size}" height="${size}"/><path class="wlan__qr-dots" d="${path}"/></svg>`,
  };
}

function markup(state, lang) {
  const t = TEXTS[lang];
  const qr = qrSvg(state, t.qr);
  const row = (label, value) =>
    `<div class="wlan__row"><dt class="wlan__label">${label}</dt><dd class="wlan__value">${escapeHtml(value)}</dd></div>`;
  const text = state.note === 'long' ? longNote[lang] : state.note ? note[lang] : null;
  const html = `<div class="wlan">
    <div class="wlan__details">
      <dl class="wlan__credentials">
        ${row(t.network, state.ssid)}
        ${state.security === 'OPEN' ? '' : row(t.password, state.password)}
      </dl>
      ${state.security === 'OPEN' ? `<p class="wlan__open">${t.open}</p>` : ''}
      ${state.hidden ? `<p class="wlan__hidden">${t.hidden}</p>` : ''}
      ${text ? `<p class="wlan__note">${escapeHtml(text)}</p>` : ''}
    </div>
    <figure class="wlan__connect">${qr.svg}<figcaption class="wlan__caption">${t.scan}</figcaption></figure>
  </div>`;
  return { html, modules: qr.modules };
}

const CSS = `
:root {
  --color-qr-foreground: var(--ink-900);
  --color-qr-background: var(--ink-on-dark);
}
.wlan {
  width: calc(4 * var(--size-panel) + 3 * var(--space-4));
  display: flex;
  align-items: flex-start;
  gap: var(--space-7);
  padding: var(--space-6);
  background: var(--color-surface-glass);
  border: var(--border-glass);
  border-radius: var(--radius-2xl);
  box-shadow: var(--shadow-panel);
  backdrop-filter: var(--blur-glass);
}
.wlan__details {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}
.wlan p, .wlan dl, .wlan dd, .wlan figure { margin: 0; }
.wlan__credentials { display: flex; flex-direction: column; gap: var(--space-6); }
.wlan__row { display: flex; flex-direction: column; gap: var(--space-1); }
.wlan__label,
.wlan__hidden,
.wlan__caption {
  font-size: var(--text-body);
  font-weight: var(--text-body-weight);
  line-height: var(--text-body-line-height);
  color: var(--color-text-secondary);
}
.wlan__value {
  font-size: var(--text-title);
  font-weight: var(--text-title-weight);
  line-height: var(--text-title-line-height);
  color: var(--color-text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.wlan__open,
.wlan__note {
  font-size: var(--text-body-lg);
  font-weight: var(--text-body-lg-weight);
  line-height: var(--text-body-lg-line-height);
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}
.wlan__note {
  max-height: 8lh;
  overflow-y: auto;
  padding-top: var(--space-6);
  border-top: 1px solid var(--color-divider);
}
.wlan__connect {
  width: calc(1.5 * var(--size-panel));
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  text-align: center;
}
.wlan__qr { display: block; width: 100%; aspect-ratio: 1; border-radius: var(--radius-md); }
.wlan__qr-back { fill: var(--color-qr-background); }
.wlan__qr-dots { fill: var(--color-qr-foreground); }
`;

const MIME = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const file = url !== '/' && extname(url) ? url : 'index.html';
  try {
    const body = await readFile(join(ROOT, file));
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const logo = await readFile(join(REPO, 'frontend/src/assets/branding/logo-placeholder.svg'));

/* The fixture's menu with the WiFi entry in Info's place. It keeps the key
   `info` so that the real section host renders its title and frame around the
   swapped-in screen, not the app's own `wlan` module. */
function payload(theme, lang, authored) {
  const c = content();
  const dummy = { rows: [{ label: { de: '-', en: '-' }, value: { de: '-', en: '-' } }] };
  const wlan = {
    key: 'info', label: { de: 'WLAN', en: 'Wi-Fi' }, icon: 'phosphorWifiHigh',
    route: '/wlan', sortIndex: 1, ...(authored ? { module: dummy } : {}),
  };
  c.menu.items = c.menu.items.filter((i) => i.key !== 'wlan').map((i) => (i.key === 'info' ? wlan : i));
  c.home.actionCards = [];
  c.settings = { ...c.settings, defaultAppearance: theme, defaultLanguage: lang };
  return c;
}

const browser = await chromium.launch();

async function shot(name, { theme, lang = 'de', state = null, size = [1024, 768], save = true }) {
  const context = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  await context.addInitScript(() => localStorage.setItem('gxp.device-token', 'mockup'));
  await context.route('**/api/guest/**', (r) => r.fulfill({ status: 204, body: '' }));
  await context.route('**/api/guest/assets/**', (r) =>
    r.fulfill({ status: 200, contentType: 'image/svg+xml', body: logo }),
  );
  await context.route('**/api/guest/content', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { etag: '"mockup"' },
      body: JSON.stringify(payload(theme, lang, state !== null)),
    }),
  );
  const page = await context.newPage();
  await page.goto(`${origin}/wlan`);
  await page.waitForSelector(state ? 'app-info-module' : 'app-section-placeholder h1');
  let modules = null;
  if (state) {
    const screen = markup(state, lang);
    modules = screen.modules;
    await page.addStyleTag({ content: CSS });
    await page.evaluate((html) => (document.querySelector('app-info-module').outerHTML = html), screen.html);
  }
  await page.evaluate(() => document.fonts.ready);
  const measured = await page.evaluate(() => {
    const root = document.scrollingElement;
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    const panel = rect('.wlan');
    return {
      scrolls: root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth,
      panel: panel && `${panel.width.toFixed(0)}x${panel.height.toFixed(0)} bottom ${panel.bottom.toFixed(0)}`,
      qr: rect('.wlan__qr')?.width,
    };
  });
  console.log(
    `${name.padEnd(28)} ${size.join('x')} scroll=${measured.scrolls} panel=${measured.panel ?? '-'}` +
      (modules ? ` qr=${measured.qr.toFixed(0)}px/${modules} modules` : ''),
  );
  if (save) await page.screenshot({ path: join(OUT, `${name}.png`) });
  await context.close();
}

await mkdir(OUT, { recursive: true });
for (const theme of ['light', 'dark']) {
  for (const [name, state] of Object.entries(STATES)) {
    await shot(`wlan-${name}-${theme}`, { theme, state });
  }
  await shot(`wlan-empty-${theme}`, { theme });
}
for (const size of [[1024, 768], [1280, 832]]) {
  for (const lang of ['de', 'en']) {
    await shot(`check-long-${lang}`, { theme: 'light', lang, state: STATES.long, size, save: false });
  }
}
await shot('wlan-note-en-light', { theme: 'light', lang: 'en', state: STATES.note });

await browser.close();
server.close();
