// imagine: do the emoji sprites exist, and does the emoji canvas draw anything?
import { open } from './rig.mjs';
const g = await open({ tz: 'Europe/London', mode: '', scale: 1 });
await g.ev(() => { __ss.go(3, 9.5); document.querySelector('#wish').value = 'a picnic with fairy lights'; document.querySelector('#imagine').requestSubmit(); });
await g.run(3);
console.log(await g.ev(() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.font = '100px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('🧺', 64, 70);
  const d = x.getImageData(0, 0, 128, 128).data; let ink = 0; for (let i = 3; i < d.length; i += 4) ink += d[i] > 0;
  return { items: __ss.state.items.map((i) => [i.emoji, i.x.toFixed(2), i.y.toFixed(2)]), emojiInkPixels: ink };
}));
await g.page.screenshot({ path: '../raw/imag_test.jpg', type: 'jpeg', quality: 70 });
await g.close();
