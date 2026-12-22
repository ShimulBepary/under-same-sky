import { open } from './rig.mjs';
const g = await open({ tz: 'Europe/London', mode: '' });
const errs = []; g.page.on('pageerror', (e) => errs.push(e.message));
const spots = process.argv.slice(2).map((s) => s.split(',').map(Number));
for (const [i, [x, z]] of spots.entries()) { await g.ev(([x, z]) => __ss.go(x, z), [x, z]); await g.run(1.5); await g.page.screenshot({ path: `../raw/occ${i}.jpg`, type: 'jpeg', quality: 60 }); }
console.log('errors:', errs.length ? errs : 'none');
await g.close();
