import { open } from './rig.mjs';
const g = await open({ tz: 'Europe/London', mode: '' });
const errs = []; g.page.on('pageerror', (e) => errs.push(e.message));
await g.ev(() => __ss.go(0, 0)); await g.run(2);
await g.ev(() => { const b = document.querySelector('#spot button'); b.click(); return document.querySelector('#spot').hidden; });
await g.run(1);
console.log('errors after stray tap:', errs.length ? errs : 'none');
await g.close();
