// probe: does headless Chrome render the park with the GPU, and how fast?
import { createRequire } from 'module';
// shortcut: borrows puppeteer from the npx cache, install puppeteer here if that cache is cleared
const require = createRequire('C:/Users/user/AppData/Local/npm-cache/_npx/4b4c857f6efdfb61/node_modules/');
const puppeteer = require('puppeteer');
const b = await puppeteer.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader=false', '--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1920, height: 1080 } });
const p = await b.newPage();
await p.emulateTimezone('Europe/London');
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto('http://localhost:5180/world.html?start=solo', { waitUntil: 'networkidle2', timeout: 60000 });
await new Promise((r) => setTimeout(r, 6000));
console.log(await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const d = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(d.UNMASKED_RENDERER_WEBGL); }));
console.log('fps', await p.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => (++n, performance.now() - t0 < 2000 ? requestAnimationFrame(f) : r(n / 2)); requestAnimationFrame(f); })));
await p.screenshot({ path: '../raw/probe.png' });
console.log(await p.evaluate(() => [...document.querySelectorAll('section,aside')].filter((e) => !e.hidden).map((e) => e.id)));
await b.close();
