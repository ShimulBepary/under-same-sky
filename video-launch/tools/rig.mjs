// Recording rig for the launch film. Drives the real game on the dev server in headless Chrome
// on a virtual clock, so every frame is captured at exactly 30 fps however slow the GPU is.
// Changes only what this browser shows: the city name is hidden, the clock and weather are set per shot,
// and the camera and AI partner can be steered. The game's own files are untouched.
import { createRequire } from 'module';
import fs from 'fs';
// shortcut: borrows puppeteer from the npx cache; run `npm i puppeteer` in this folder if that cache is cleared
const require = createRequire('C:/Users/user/AppData/Local/npm-cache/_npx/4b4c857f6efdfb61/node_modules/');
const puppeteer = require('puppeteer');

const BASE = 'http://localhost:5180';
const PATCH = {
  '/src/world3d.js': [
    ['camera.position.lerp(camGoal, 1 - Math.exp(-7 * dt));', 'if (window.__rigCam) window.__rigCam(camera, focus, dt); else camera.position.lerp(camGoal, 1 - Math.exp(-7 * dt));'],
    ['  if (sunsetOn && !close) camera.lookAt(', '  if (window.__rigCam) {} else if (sunsetOn && !close) camera.lookAt('],
    ['`${geo.city} · ${t}', '`${t}'], // no real place names on screen
    ['if (slowFor < 1.5 || ratio <= 0.6) return;', 'return;'], // the virtual clock looks like 30 fps: keep full quality
    // film quality: render at the full 2x pixel ratio (4K, shrunk to 1080p later), sharpest texture filtering, finer shadows
    ['renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1 : 1.75));', 'renderer.setPixelRatio(devicePixelRatio);'],
    ['x.anisotropy = LOW ? 2 : 8;', 'x.anisotropy = 16;'],
    ['sun.shadow.mapSize.setScalar(LOW ? 1024 : 2048);', 'sun.shadow.mapSize.setScalar(4096);'],
  ],
  '/src/main.js': [['function botStep(dt) {', 'function botStep(dt) { if (window.__bot) return window.__bot(dt, them, me, moveToward, SPEED);']],
};

// runs before any game code: one virtual clock for rAF, timers, performance.now, Date and CSS animations
const CLOCK = (cfg) => {
  const R = { now: performance.now.bind(performance), raf: requestAnimationFrame.bind(window), st: setTimeout.bind(window), Date };
  let v = 0, manual = false, q = [], timers = new Map(), tid = 1;
  const epoch0 = cfg.epoch ?? R.Date.now();
  performance.now = () => v;
  window.requestAnimationFrame = (f) => (q.push(f), q.length);
  window.cancelAnimationFrame = () => {};
  const add = (fn, ms, args, every) => { const id = tid++; timers.set(id, { fn, at: v + Math.max(0, +ms || 0), args, every }); return id; };
  window.setTimeout = (fn, ms, ...a) => (typeof fn === 'function' ? add(fn, ms, a, 0) : 0);
  window.setInterval = (fn, ms, ...a) => add(fn, ms, a, Math.max(1, +ms || 1));
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);
  class D extends R.Date { constructor(...a) { a.length ? super(...a) : super(epoch0 + v); } static now() { return epoch0 + v; } }
  window.Date = D;
  const step = (ms) => {
    v += ms;
    for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > v || !timers.has(id)) continue;
      if (t.every) t.at += t.every; else timers.delete(id);
      try { t.fn(...t.args); } catch (e) { console.error(e); }
    }
    const fs = q; q = [];
    for (const f of fs) try { f(v); } catch (e) { console.error(e); }
    if (manual) for (const a of document.getAnimations()) {
      if (a.__v == null) { a.__v = v - (a.currentTime || 0); a.pause(); }
      a.currentTime = v - a.__v;
    }
  };
  let last = R.now();
  const pump = () => { if (manual) return; const n = R.now(); step(Math.min(50, n - last)); last = n; R.raf(pump); };
  R.raf(pump);
  window.__clock = { manual: () => { manual = true; for (const a of document.getAnimations()) { a.__v = v - (a.currentTime || 0); a.pause(); } }, step, get v() { return v; } };
};

const CSS = `
html.rig-clean .hud, html.rig-clean .controls, html.rig-clean #minimap, html.rig-clean #mute, html.rig-clean #stick, html.rig-clean #toast, html.rig-clean .avatar .label, html.rig-clean #spot, html.rig-clean #quest, html.rig-clean #guide, html.rig-guide #quest { opacity: 0 !important; }
html.rig-clean .avatar .bubble { font-size: 30px !important; padding: 10px 18px !important; border-radius: 22px !important; }
html.rig-nolabel .avatar .label { opacity: 0 !important; }
html.rig-full #stage { position: fixed !important; inset: 0 !important; z-index: 0; }
html.rig-guide .controls, html.rig-guide #minimap, html.rig-guide #mute, html.rig-guide #stick, html.rig-guide #toast, html.rig-guide .avatar .label, html.rig-guide #spot,
html.rig-guide .hud > :not(#heart) { opacity: 0 !important; }
html.rig-guide .hud { background: transparent !important; box-shadow: none !important; }
`;

export async function open({ tz = 'Europe/London', epoch, weather = null, scale = 2, start = 'solo', body = 'him', mode = 'clean' } = {}) {
  const browser = await puppeteer.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'], defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: scale }, protocolTimeout: 600000 });
  const page = await browser.newPage();
  await page.emulateTimezone(tz);
  page.on('pageerror', (e) => console.log('  pageerror:', e.message.slice(0, 160)));
  page.on('console', (m) => m.type() === 'error' && console.log('  console:', m.text().slice(0, 200)));
  await page.setRequestInterception(true);
  page.on('request', async (r) => {
    const u = new URL(r.url());
    if (u.origin === BASE && PATCH[u.pathname]) {
      let src = await (await fetch(r.url(), { headers: r.headers() })).text();
      for (const [a, b] of PATCH[u.pathname]) { if (!src.includes(a)) console.log('  PATCH MISS', u.pathname, a.slice(0, 40)); src = src.replace(a, b); }
      return r.respond({ status: 200, contentType: 'text/javascript', body: src });
    }
    if (weather && u.hostname === 'api.open-meteo.com') {
      return r.respond({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { temperature_2m: weather.temp ?? 11, weather_code: weather.code, cloud_cover: weather.cloud ?? 90, wind_speed_10m: weather.wind ?? 12 } }) });
    }
    r.continue();
  });
  await page.evaluateOnNewDocument(CLOCK, { epoch });
  await page.goto(`${BASE}/world.html?start=${start}`, { waitUntil: 'networkidle2', timeout: 90000 });
  await page.addStyleTag({ content: CSS });
  await page.waitForSelector('#maker-done', { visible: true, timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1500));
  await page.evaluate((b) => { localStorage.clear(); document.querySelector(`[data-body=${b}]`).click(); }, body);
  await page.click('#maker-done');
  await page.evaluate((m) => { document.documentElement.classList.add('rig-full', ...m.split(' ').filter(Boolean).map((x) => 'rig-' + x)); dispatchEvent(new Event('resize')); }, mode);
  await new Promise((r) => setTimeout(r, 2500));
  const cdp = await page.createCDPSession();
  let dir = null, n = 0;
  const api = {
    page, browser,
    ev: (fn, ...a) => page.evaluate(fn, ...a),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    async manual() { await page.evaluate(() => window.__clock.manual()); },
    // advance the game by `sec` seconds; record frames if a take is open
    async run(sec, each) {
      const frames = Math.round(sec * 30);
      for (let i = 0; i < frames; i++) {
        if (each) await page.evaluate(each, i / 30);
        await page.evaluate(() => window.__clock.step(1000 / 30));
        if (dir) {
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, clip: { x: 0, y: 0, width: 1920, height: 1080, scale } });
          fs.writeFileSync(`${dir}/f${String(++n).padStart(5, '0')}.jpg`, Buffer.from(data, 'base64'));
        }
      }
    },
    mode: (m) => page.evaluate((m) => { const c = document.documentElement.classList; c.remove('rig-clean', 'rig-guide'); m && c.add('rig-' + m); }, m),
    take(name) { dir = `../raw/${name}`; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); n = 0; },
    stop() { const d = dir; dir = null; return d; },
    key: (k, down) => (down ? page.keyboard.down(k) : page.keyboard.up(k)),
    close: () => browser.close(),
  };
  return api;
}
