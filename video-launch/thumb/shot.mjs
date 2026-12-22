import { createRequire } from 'module';
const require = createRequire('C:/Users/user/AppData/Local/npm-cache/_npx/4b4c857f6efdfb61/node_modules/');
const p = require('puppeteer');
const b = await p.launch(); const pg = await b.newPage();
await pg.setViewport({ width: 1280, height: 720 });
await pg.goto('file:///' + process.argv[2].replace(/\\/g, '/'), { waitUntil: 'networkidle0' });
await pg.evaluate(() => document.fonts.ready);
await pg.screenshot({ path: process.argv[3], type: 'jpeg', quality: 92 });
await b.close();
