// does the games panel (hide and seek) show at the signpost?
import { open } from './rig.mjs';
const g = await open({ tz: 'Europe/London', mode: '', scale: 1 });
await g.ev(() => __ss.go(-3.5, 0.2)); await g.run(1.5);
console.log(await g.ev(() => { const p = document.querySelector('[data-game="hide"]')?.closest('[hidden], div'); const b = [...document.querySelectorAll('[data-game]')]; return { buttons: b.map((x) => x.textContent.trim() + (x.offsetParent ? ' (visible)' : ' (hidden)')) }; }));
await g.page.screenshot({ path: '../raw/sign.jpg', type: 'jpeg', quality: 60 });
await g.close();
