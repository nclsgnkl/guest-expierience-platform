// Mockups "Umgebung": baut die Gastseiten und rendert sie als PNG.
// Aufruf: node build.mjs; ohne frontend/node_modules im Worktree: NODE_MODULES=/pfad/zu/node_modules node build.mjs
import { writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const HERE = import.meta.dirname, ROOT = '../../../..';
const nm = (process.env.NODE_MODULES ?? `${HERE}/${ROOT}/frontend/node_modules`) + '/';
const reg = await import(nm + '@ng-icons/phosphor-icons/fesm2022/ng-icons-phosphor-icons-regular.mjs');
const fil = await import(nm + '@ng-icons/phosphor-icons/fesm2022/ng-icons-phosphor-icons-fill.mjs');
const I = (n) => (reg['phosphor' + n] ?? fil['phosphor' + n]).replace('<svg ', '<svg class="icon" ');
const CARET = I('CaretDown').replace('icon', 'icon caret');

const CATS = { rest: ['Restaurants', 'ForkKnife', 'Restaurant'], cafe: ['Cafés', 'Coffee', 'Café'], sight: ['Sehenswürdigkeiten', 'CastleTurret', 'Sehenswürdigkeit'],
  hike: ['Wandern', 'PersonSimpleHike', 'Wanderung'], shop: ['Einkaufen', 'Basket', 'Einkaufen'], family: ['Familie', 'Balloon', 'Familie'] };
const P = [
  { n: 'Dorfmarkt Talbrunn', c: 'shop', x: 190, y: -170, h: '7:00–19:00' },
  { n: 'Café Wolkenlos', c: 'cafe', x: -430, y: 420, tip: 1, h: '9:00–18:00', q: 'Der Mohnkuchen ist hausgemacht, früh kommen lohnt sich.', ph: 1 },
  { n: 'Heimatmuseum', c: 'sight', x: 430, y: -120, h: 'geschlossen' },
  { n: 'Wirtshaus Fuchsgrund', c: 'rest', x: -300, y: -340, tip: 1, perk: '10 % Rabatt', h: '11:30–22:00', q: 'Fragt nach dem Tisch am Kamin.', ph: 0 },
  { n: 'Trattoria Zitrona', c: 'rest', x: 390, y: 400, h: '17:00–23:00' },
  { n: 'Waldspielplatz', c: 'family', x: -680, y: -110, q: 'Schattig, mit Seilbahn und Picknicktischen.' },
  { n: 'Strandbad Mühlsee', c: 'family', x: -500, y: 700, h: '10:00–19:00' },
  { n: 'Hofladen Kornblüte', c: 'shop', x: 880, y: 230, perk: 'Kleine Kostprobe', h: '9:00–18:00' },
  { n: 'Burgruine Talbrunn', c: 'sight', x: 830, y: -600 },
  { n: 'Birkenkopf-Runde', c: 'hike', x: -820, y: -860, tip: 1 },
];
const GROUP = 5; // Orte im Nachbardorf, auf der großen Karte zusammengefasst
const dist = (p) => { const d = Math.round(Math.hypot(p.x, p.y) / 10) * 10; return d < 1000 ? d + ' m' : (d / 1000).toFixed(1).replace('.', ',') + ' km'; };

/* ---------- Karte: Einheiten sind Meter, Unterkunft bei 0,0 ---------- */
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let houses = '';
const hut = (x, y) => { houses += `<rect x="${x.toFixed()}" y="${y.toFixed()}" width="${(26 + rnd() * 16).toFixed()}" height="${(22 + rnd() * 16).toFixed()}"/>`; };
for (let i = -3; i < 5; i++) for (let j = -3; j < 5; j++) for (let k = 0; k < 4; k++) {
  if ((i === -3 || i === 4 || j === -3 || j === 4) && rnd() < .55) continue;
  hut(i * 130 + 16 + (k % 2) * 54 + rnd() * 8, j * 130 + 18 + (k > 1 ? 54 : 0) + rnd() * 8); }
for (let i = 0; i < 7; i++) for (const y of [-75, -10, 175, 235]) if (rnd() < .75) hut(1030 + i * 58, y + i * 12);
let lanes = ''; for (let i = -2; i < 5; i++) lanes += `M${i * 130},-330V${330 + (i % 2 ? 120 : 190)}`; for (let j = -2; j < 5; j++) lanes += `M-330,${j * 130}H${j % 2 ? 560 : 520}`;
const PRIM = 'M-1900,280C-1100,170 -700,120 -380,80S100,100 300,30S700,-40 1000,70S1500,200 1900,150';
const SEC = 'M300,30C320,-300 180,-600 250,-1000S300,-1400 320,-2000M-380,80C-350,400 -230,700 -290,1000S-200,1400 -200,2000M1000,70C1050,300 1200,600 1500,900';
const RIVER = 'M1020,-1900C860,-1200 640,-750 650,-300S760,250 640,640S180,1150 120,1900';
const PATHS = 'M650,-560C740,-560 780,-600 830,-600M-380,80C-520,20 -600,-60 -680,-110S-900,-250 -1300,-300M-300,620C-380,650 -430,690 -500,700S-420,1000 -290,1000M390,520C450,800 700,900 1100,1100';
const ROUTE = 'M0,0C-60,-110 -140,-190 -300,-300S-330,-560 -400,-690S-480,-930 -620,-1000S-760,-1090 -860,-1010S-800,-900 -820,-860C-900,-820 -1040,-880 -1120,-760S-1010,-560 -1040,-450S-860,-330 -840,-230S-720,-160 -680,-110S-470,60 -380,80S-120,130 0,0';
const contour = [420, 330, 245, 165, 90].map((r) => `<path d="M${-820 - r},-860C${-820 - r},${-860 - r * .95} ${-820 + r * .4},${-860 - r * 1.05} ${-820 + r * .95},${-860 - r * .45}S${-820 + r * .55},${-860 + r * .95} ${-820 - r * .1},${-860 + r * .85}S${-820 - r},${-860 + r * .5} ${-820 - r},-860Z"/>`).join('');
const terrain = (route) => `<svg class="terrain" preserveAspectRatio="none">
<rect x="-4000" y="-4000" width="8000" height="8000" fill="#f4efe4"/>
<g fill="#eef0d2"><path d="M700,150L1300,250L1250,700L760,620ZM-1200,300L-560,190L-430,480L-900,560L-1300,520ZM-120,760L420,720L300,1150L-180,1200ZM330,-420L560,-520L620,-1100L330,-1050Z"/></g>
<g fill="#cfe2bd"><path d="M-1900,-1900L60,-1900C120,-1500 100,-1150 0,-950S-230,-700 -230,-560S-420,-480 -480,-380S-640,-250 -760,-260S-1100,-170 -1900,-180Z"/><path d="M790,-1000C950,-1080 1200,-1040 1900,-1100V-330C1500,-350 1250,-260 1040,-330S790,-420 740,-600S690,-900 790,-1000Z"/><path d="M720,820C900,740 1200,860 1500,820V1900H500C520,1500 560,1000 720,820Z"/><path d="M-560,-160q-90,-70 -190,-20t-60,130t190,20t60,-130"/></g>
<g fill="none" stroke="#a9bf90" stroke-width="5">${contour}</g>
<path d="${RIVER}" fill="none" stroke="#a8cfe4" stroke-width="58" stroke-linecap="round"/>
<path d="M-1080,760C-1080,620 -900,590 -760,620S-560,690 -540,790S-620,1010 -800,1010S-1080,920 -1080,760Z" fill="#a8cfe4"/><path d="M-560,880C-420,900 -200,1240 160,1330" fill="none" stroke="#a8cfe4" stroke-width="16"/>
<path d="M-340,-340H590V530H-340ZM1000,-100L1440,-40V360L1000,300Z" fill="#ebe3dc" opacity=".75"/>
<g fill="#d8cbc4">${houses}</g>
<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${lanes}" stroke="#d3c6bf" stroke-width="22"/><path d="${lanes}" stroke="#fff" stroke-width="16"/>
<path d="${PATHS}" stroke="#a5805f" stroke-width="9" stroke-dasharray="22 16"/>
<path d="${SEC}" stroke="#cdb9a5" stroke-width="36"/><path d="${SEC}" stroke="#fff6d8" stroke-width="27"/>
<path d="${PRIM}" stroke="#cf9f63" stroke-width="44"/><path d="${PRIM}" stroke="#fbd79b" stroke-width="34"/></g>
${route ? `<path d="${ROUTE}" fill="none" stroke="#fff" stroke-width="46" stroke-linejoin="round"/><path class="route" d="${ROUTE}" fill="none" stroke="#6a35d9" stroke-width="26" stroke-linejoin="round" stroke-linecap="round"/>` : `<path d="${ROUTE}" fill="none" stroke="#a5805f" stroke-width="9" stroke-dasharray="22 16"/>`}
</svg>`;
const lab = (x, y, t, k = '') => `<span class="lab ${k}" data-x="${x}" data-y="${y}">${t}</span>`;
const TOWN = lab(90, 330, 'Talbrunn', 'lab--town');
const LABELS = lab(-810, 800, 'Mühlsee', 'lab--water') + lab(665, 120, 'Wiesach', 'lab--water lab--v') + lab(1050, -880, 'Eulenforst', 'lab--wood') + lab(-330, -1130, 'Birkenwald', 'lab--wood') + lab(-120, 980, 'Seestraße', 'lab--road');
const pin = (p, o = {}) => `<span class="pin ${p.tip ? 'pin--tip' : ''} ${o.sel ? 'pin--sel' : ''}" data-x="${p.x}" data-y="${p.y}"><i>${I(CATS[p.c][1])}</i>${p.tip ? `<em class="pin__heart">${I('HeartFill')}</em>` : ''}${p.perk ? `<em class="pin__perk">${I('Percent')}</em>` : ''}${o.name ? `<b>${p.n}</b>` : ''}</span>`;
const HOUSE = `<span class="house" data-x="0" data-y="0"><i>${I('HouseFill')}</i><b>Eure Unterkunft</b></span>`;
const GROW = `<button class="mbtn mbtn--t mbtn--ink grow">${I('ArrowsOut')}<span>Karte vergrößern</span></button>`;
const FULL = `<button class="mbtn mbtn--t mbtn--ink tolist">${I('ListBullets')}<span>Zur Liste</span></button><div class="ctl"><button class="mbtn">${I('Plus')}</button><button class="mbtn">${I('Minus')}</button><button class="mbtn mbtn--t">${I('House')}<span>Zur Unterkunft</span></button></div>`;
const map = (cx, cy, w, inner, { route, town, ctl = GROW } = {}) => `<div class="map" data-cx="${cx}" data-cy="${cy}" data-w="${w}">${terrain(route)}${LABELS}${town ? TOWN : ''}${inner}${ctl}<small class="osm">© OpenStreetMap-Mitwirkende</small></div>`;
const tagTip = `<span class="tag tag--tip">${I('HeartFill')}Empfehlung</span>`, tagPerk = `<span class="tag tag--perk">${I('Percent')}Gästevorteil</span>`;
const tags = (p) => (p.tip || p.perk ? `<span class="tags">${p.tip ? tagTip : ''}${p.perk ? tagPerk : ''}</span>` : '');

/* QR-Platzhalter */
const qr = () => { const N = 25; let r = ''; const f = (x, y) => (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!f(x, y) && rnd() < .48) r += `<rect x="${x}" y="${y}" width="1.03" height="1.03"/>`;
  for (const [x, y] of [[0, 0], [18, 0], [0, 18]]) r += `<path fill-rule="evenodd" d="M${x},${y}h7v7h-7zM${x + 1},${y + 1}v5h5v-5zM${x + 2},${y + 2}h3v3h-3z"/>`;
  return `<svg class="qr" viewBox="-2 -2 29 29">${r}</svg>`; };
const photo = (k = 0) => `<svg class="photo" viewBox="0 0 480 220" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7d6bb0"/><stop offset=".6" stop-color="#f0a48f"/><stop offset="1" stop-color="#fbd3a2"/></linearGradient></defs><rect width="480" height="220" fill="url(#s${k})"/><path d="M0,150Q90,80 190,130T380,100T480,130V220H0Z" fill="#6d6a86"/><path d="M0,175Q120,140 260,165T480,150V220H0Z" fill="#4f5d55"/>
${k === 1 ? `<rect width="480" height="220" fill="#f3dcc4"/><rect x="110" y="0" width="260" height="105" fill="#bfe0ea"/><path d="M110,0h260v105h-260zM236,0h8v105h-8z" fill="none" stroke="#8a5a3c" stroke-width="8"/><rect y="165" width="480" height="55" fill="#a8774e"/><path d="M185,110h95v35a38,38 0 0 1 -38,38h-19a38,38 0 0 1 -38,-38Z" fill="#fff"/><path d="M280,120q34,0 34,22t-38,20" fill="none" stroke="#fff" stroke-width="10"/><ellipse cx="232" cy="190" rx="80" ry="9" fill="#fff4e6"/><ellipse cx="232" cy="112" rx="46" ry="7" fill="#6b3f2b"/>` :
  `<g><path d="M150,112L250,52L350,112Z" fill="#8c3f35"/><rect x="165" y="110" width="170" height="82" fill="#f6e6d2"/><path d="M165,110h170v14H165zM246,110h8v82h-8z" fill="#8a5a3c"/><g fill="#ffd98a"><rect x="182" y="132" width="24" height="24"/><rect x="214" y="132" width="24" height="24"/><rect x="296" y="132" width="24" height="24"/></g><rect x="262" y="140" width="26" height="52" fill="#6b3f2b"/><path d="M0,190H480V220H0Z" fill="#7f8a5c"/><path d="M335,120Q400,150 455,112" stroke="#40354f" stroke-width="2" fill="none"/><g fill="#ffe7a8"><circle cx="360" cy="131" r="4"/><circle cx="390" cy="137" r="4"/><circle cx="422" cy="130" r="4"/></g><g fill="#5a3a2a"><rect x="365" y="176" width="70" height="6"/><rect x="374" y="182" width="5" height="16"/><rect x="421" y="182" width="5" height="16"/></g><circle cx="95" cy="140" r="34" fill="#40584a"/><rect x="91" y="165" width="8" height="30" fill="#5a3a2a"/></g>`}</svg>`;

/* ---------- Kiosk-Rahmen ---------- */
const side = (l, i, a) => `<div class="side__item ${a ? 'is-active' : ''}">${I(i)}${l}</div>`;
const chips = (active) => `<nav class="chips">${[['Alle', 'SquaresFour'], ['Empfehlungen', 'Heart'], ...Object.values(CATS)].map(([l, i]) => `<button class="chip ${l === active ? 'is-on' : ''}">${I(i)}${l}</button>`).join('')}</nav>`;
const kiosk = (active, body) => `<div class="kiosk"><aside class="side"><div class="side__logo">${I('HouseFill')}</div><div class="side__items">${side('Home', 'House')}${side('Info', 'Info')}${side('Umgebung', 'MapPin', 1)}${side('Abfahrten', 'Bus')}</div>${side('Einstellungen', 'GearSix')}</aside>
<div class="status"><span>${I('Globe')}DE${CARET}</span><span>${I('Sun')}${CARET}</span><b>14:20</b></div>
<main class="main"><h1>Umgebung</h1>${chips(active)}<div class="cols">${body}</div></main></div>`;

const F = P[3], H = P[9];
const thumb = (p) => { const ic = `<i class="${p.tip ? 'is-tip' : ''}">${I(CATS[p.c][1])}</i>`; return p.ph === undefined ? `<span class="thumb thumb--ic">${ic}</span>` : `<span class="thumb thumb--ph">${photo(p.ph)}${ic}</span>`; };
const listRow = (p) => `<button class="row ${p === F ? 'is-sel' : ''}">${thumb(p)}<span class="row__t"><span class="row__n"><b>${p.n}</b>${tags(p)}</span><span class="row__m"><b>${dist(p)}</b> · ${CATS[p.c][2]}${p.h ? ` · Heute ${p.h}` : ''}</span>${p.q ? `<span class="row__q">${I('Quotes')}<span>${p.q}</span></span>` : ''}</span>${I('CaretRight')}</button>`;
const sorted = [...P].sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
const others = (names) => P.filter((p) => p !== F).map((p) => pin(p, { name: names && p.tip })).join('');

const overview = kiosk('Alle', `<section class="glass list"><p class="list__h"><b>${P.length + GROUP} Orte</b> · nächste zuerst</p><div class="list__s">${sorted.map(listRow).join('')}</div></section>` +
  map(-180, -100, 1560, others() + HOUSE + pin(F, { sel: 1, name: 1 }), { town: 1 }));

const focus = kiosk('Alle', map(-60, -130, 2950, others(1) + HOUSE + pin(F, { sel: 1 }) + `<span class="group" data-x="1180" data-y="60">${GROUP}</span>` +
  `<div class="card" style="left:30.6rem;top:5.4rem"><button class="card__x">${I('X')}</button><h2>${F.n}</h2><p>Restaurant · <b>${dist(F)}</b></p>${tags(F)}<button class="btn">Details${I('CaretRight')}</button></div>`, { town: 1, ctl: FULL }));

const phone = (t) => `<div class="phone">${qr()}<div><b>Auf dem Handy öffnen</b><span>${t}</span></div></div>`;
const quote = (t) => `<blockquote>${I('Quotes')}<p>„${t}“<cite>Familie Lindner, eure Gastgeber</cite></p></blockquote>`;
const detail = kiosk('Restaurants', `<section class="glass panel"><div class="hero">${photo()}<button class="back">${I('ArrowLeft')}Zur Liste</button></div>
  <div class="panel__b"><div class="head"><h2>${F.n}</h2><div class="tags">${tagTip}</div></div>
  <div class="metas"><p class="meta">${I('ForkKnife')}<span>Restaurant · <b>${dist(F)}</b> Luftlinie</span></p><p class="meta">${I('Clock')}<span><b>Heute 11:30–22:00</b> · Montag Ruhetag</span></p></div>
  <div class="perk"><span class="perk__i">${I('Percent')}</span><div><small>Vorteil für unsere Gäste</small><b>10 % Rabatt</b></div><p>Einfach Zimmerkarte zeigen</p></div>
  ${quote('Fragt nach dem Tisch am Kamin. Die Käsespätzle sind unser Favorit, am Wochenende bitte reservieren.')}
  ${phone('Code scannen und mit der eigenen Karten-App hinlaufen.')}</div></section>` +
  map(-150, -180, 920, P.filter((p) => p.c === 'rest' && p !== F).map((p) => pin(p)).join('') + HOUSE + pin(F, { sel: 1, name: 1 })));

const at = (k, t) => `<span style="left:calc(${k}% / ROUTELEN)">${t}</span>`;
const route = kiosk('Wandern', `<section class="glass panel"><div class="panel__b"><button class="back" style="align-self:flex-start">${I('ArrowLeft')}Zur Liste</button>
  <div class="head"><h2>${H.n}</h2><div class="tags">${tagTip}</div></div><div class="metas"><p class="meta">${I('PersonSimpleHike')}<span>Rundweg, Start an der Unterkunft</span></p></div>
  <dl class="stats"><div><dt>${I('Path')}Länge</dt><dd>ROUTEKM km</dd></div><div><dt>${I('TrendUp')}Anstieg</dt><dd>240 m</dd></div><div><dt>${I('Clock')}Gehzeit</dt><dd>ROUTETIME</dd></div><div><dt>${I('Mountains')}Schwierigkeit</dt><dd>Mittel <i class="dots"><u></u><u></u><u class="off"></u></i></dd></div></dl>
  <figure class="prof"><figcaption><b>Höhenprofil</b><span>380–612 m</span></figcaption><svg viewBox="0 0 300 70" preserveAspectRatio="none"><path d="PROFILEV70H0Z" fill="#6a35d9" opacity=".22"/><path d="PROFILE" fill="none" stroke="#6a35d9" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div class="axis">${at(0, 'Start')}${at(100, '1 km')}${at(200, '2 km')}${at(300, '3 km')}</div></figure>
  ${quote('Oben auf der Bank habt ihr abends die schönste Sicht. Nach Regen feste Schuhe anziehen.')}
  ${phone('Code scannen und den Weg mitnehmen.')}</div></section>` +
  map(-450, -330, 1520, [1, 2, 3].map((k) => `<span class="km" data-k="${k * 1000}">${k}</span>`).join('') +
  `<span class="spot" data-x="-820" data-y="-860">${I('Binoculars')}<b style="margin-left:1.1rem">Birkenkopf, 612 m</b></span><span class="spot" data-x="-300" data-y="-340">${I('ForkKnife')}<b>Wirtshaus Fuchsgrund</b></span>` + HOUSE, { route: 1 }));

const mesh = Array.from({ length: 16 }, (_, i) => `radial-gradient(ellipse 44rem 29rem at ${[0, 33.33, 66.67, 100][i % 4]}% ${[0, 33.33, 66.67, 100][i >> 2]}%,var(--color-mesh-${i + 1}) 0%,transparent 100%)`).join(',');
const css = readFileSync(HERE + '/mock.css', 'utf8').replace('MESH', mesh), js = readFileSync(HERE + '/place.js', 'utf8');
const font = (w) => `@font-face{font-family:'Plus Jakarta Sans';font-weight:${w};src:url('${ROOT}/frontend/src/assets/fonts/plus-jakarta-sans/plus-jakarta-sans-${w}.woff2')}`;
const page = (b) => `<!doctype html><html lang="de" data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="${ROOT}/frontend/src/styles/tokens.css"><style>${[400, 700, 800].map(font).join('')}html{font-size:12.8px}${css}</style><body>${b}<script>${js}</script></body></html>`;

const { chromium } = createRequire(nm)(nm + 'playwright');
const br = await chromium.launch();
// Länge der gezeichneten Route messen, damit Angabe und Karte zusammenpassen; Gehzeit nach DIN 33466
const m = await br.newPage(); await m.setContent(`<svg><path d="${ROUTE}"/></svg>`);
const km = Math.round(await m.evaluate(() => document.querySelector('path').getTotalLength()) / 100) / 10;
// Gipfel im Höhenprofil dort, wo ihn die Route auf der Karte erreicht
const top = await m.evaluate(() => { const p = document.querySelector('path'), L = p.getTotalLength(); let b = [1e9, 0]; for (let l = 0; l < L; l += 5) { const q = p.getPointAtLength(l), d = Math.hypot(q.x + 820, q.y + 860); if (d < b[0]) b = [d, l / L]; } return b[1] * 300; });
const profile = 'M0,64C20,60 40,52 62,46S105,26 128,13S152,5 166,13S184,26 200,34S240,50 262,56S290,62 300,64'.replace(/(\d+),(\d+)/g, (_, x, y) => `${(x < 147 ? x * top / 147 : 300 - (300 - x) * (300 - top) / 153).toFixed(1)},${y}`);
const flat = km / 4, up = 240 / 300 + 240 / 500, min = Math.round((Math.max(flat, up) + Math.min(flat, up) / 2) * 6) * 10;
const fill = (s) => s.replaceAll('PROFILE', profile).replaceAll('ROUTEKM', String(km).replace('.', ',')).replaceAll('ROUTELEN', km).replaceAll('ROUTETIME', `${Math.floor(min / 60)} h ${min % 60} min`);
for (const [n, b] of Object.entries({ overview, 'map-focus': focus, 'place-detail': detail, route })) {
  writeFileSync(`${HERE}/${n}.html`, page(fill(b)));
  const p = await br.newPage({ viewport: { width: 1024, height: 768 } });
  await p.goto(`file://${HERE}/${n}.html`); await p.evaluate(() => document.fonts.ready);
  const over = await p.evaluate(() => [...document.querySelectorAll('.panel__b,.chips,.row__t,.row__n,.row__q span,.head,.stats div,.card,.kiosk')].filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className} ${e.scrollWidth}/${e.clientWidth} ${e.scrollHeight}/${e.clientHeight}`));
  await p.screenshot({ path: `${HERE}/${n}.png` }); console.log(n, km, min, over);
}
await br.close();
