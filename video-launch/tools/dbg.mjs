import { open } from './rig.mjs';
const g = await open({ tz: 'Europe/London', mode: '' });
const go = async (x, z, f) => { await g.ev(([x, z]) => __ss.go(x, z), [x, z]); await g.run(1.5); await g.page.screenshot({ path: `../raw/${f}.jpg`, type: 'jpeg', quality: 70 }); };
await go(5.1, -18.2, 'fix1'); await go(5.6, -16.4, 'fix2'); await go(-5, 16.1, 'fix3');
await g.close();
