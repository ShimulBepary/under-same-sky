// Every gameplay shot in SCRIPT.md. Run: node shots.mjs <name> [still]
// "still" saves one frame per second (raw/<name>-still/) to check framing before a full take.
import { open } from './rig.mjs';

const Z = (iso) => Date.parse(iso); // London is UTC+0 in December
const LONDON_NIGHT = Z('2026-12-22T22:30:00Z'), LONDON_DUSK = Z('2026-12-22T15:50:00Z'), LONDON_MORNING = Z('2026-12-22T08:10:00Z');
const LA_MIDNIGHT = Z('2026-12-23T08:10:00Z'); // 00:10 in Los Angeles, the same moment as 08:10 in London
const RAIN = { code: 63, cloud: 95, temp: 9, wind: 18 };

// page-side helpers, installed once per shot
function helpers() {
  const L = (m) => 500 + m / 0.05;
  const ss = window.__ss;
  const ease = (k) => (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k));
  Object.assign(window, {
    put(who, x, z) { const a = ss[who]; [a.x, a.y, a.tx, a.vx, a.vy] = [L(x), L(z), null, 0, 0]; },
    goTo(who, x, z) { const a = ss[who]; [a.tx, a.ty] = [L(x), L(z)]; },
    hideThem(h = true) { ss.them.el.hidden = h; },
    click(sel) { document.querySelector(sel)?.click(); },
    // camera move: positions and look targets, absolute or relative to the player; eased over dur seconds
    cam(s) {
      const t0 = performance.now();
      window.__rigCam = (c, f) => {
        const k = ease((performance.now() - t0) / 1000 / (s.dur || 1));
        const lerp = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
        const w = s.follow && ss[s.follow], o = w ? [(w.x - 500) * 0.05, 0, (w.y - 500) * 0.05] : s.rel ? [f.x, f.y, f.z] : [0, 0, 0]; // follow: track that character by its game position
        const p = lerp(s.p0, s.p1 || s.p0), l = lerp(s.l0, s.l1 || s.l0);
        c.position.set(o[0] + p[0], o[1] + p[1], o[2] + p[2]);
        c.lookAt(o[0] + l[0], o[1] + l[1], o[2] + l[2]);
        if (s.fov && c.fov !== s.fov) (c.fov = s.fov), c.updateProjectionMatrix();
      };
    },
    gameCam() { window.__rigCam = null; },
    deepNight() { ss.view.night(true); document.querySelector('#world')?.classList.add('night'); },
  });
  // the AI partner only walks where a shot sends it, and walks beside you when holding hands
  window.__bot = (dt, them, me, mv, S) => {
    if (window.__pin) return false;
    if (ss.state.holding) [them.tx, them.ty] = [me.x + (them.x < me.x ? -(window.__side || 22) : window.__side || 22), me.y];
    return mv(them, dt, S * 0.85);
  };
}

// run the game for a few seconds without recording, so night or a new place settles in
async function pre(g, fn, sec = 3) {
  const n = g.name; g.stop();
  await g.ev(fn); await g.run(sec);
  g.take(n);
}

const SHOTS = {
  // 0-7: alone at night, the camera rises from behind into the stars
  async night_alone(g) {
    await pre(g, () => { put('me', -24.5, 7); put('them', 30, 30); hideThem(); deepNight(); });
    await g.ev(() => { __ss.view.face?.('me', -Math.PI / 2); cam({ p0: [3.4, 1.3, 0.9], p1: [2.4, 1.1, 0.6], l0: [0, 1.5, 0], l1: [-8, 6.5, -1], dur: 7.5, rel: true, fov: 50 }); });
    return 7.5;
  },
  // 7-10.5: rain on the empty sunset bench
  async rain_empty(g) {
    await pre(g, () => { put('me', -14.5, 4.6); put('them', -13.8, 4.9); });
    await g.ev(() => cam({ p0: [-16.2, 1.25, 3.7], p1: [-17.3, 1.15, 3.2], l0: [-21.5, 0.8, 2], dur: 5, fov: 45 }));
    return 5;
  },
  // split screen, left: you in the morning, sending "good morning"
  async you_morning(g) {
    await g.ev(() => { put('me', 5, 12); put('them', 30, 30); hideThem(); __ss.view.face?.('me', 0.5); cam({ p0: [-2.0, 1.6, 3.4], p1: [-1.4, 1.55, 2.5], l0: [0, 1.35, 0], dur: 17, rel: true, fov: 42 }); });
    await g.run(7.5);
    await g.ev(() => { const i = document.querySelector('#chat-msg'); i.value = 'good morning ☀️'; document.querySelector('#chat-form').requestSubmit(); });
    return 9.5;
  },

  // split screen, right: them at midnight, lying on the grass under the stars
  async them_night(g) {
    // the beach: the only open ground with no randomly placed bushes; camera straight above her, following her
    await pre(g, () => { put('me', 9, 17); put('them', -28, 3); window.__pin = true; deepNight(); __ss.view.face('them', 0); __ss.view.anim('them', 'lie'); }); // she lies along +x
    await g.ev(() => { __ss.view.anim('them', 'lie'); cam({ p0: [0.68, 4.2, 0], p1: [0.7, 3.1, 0], l0: [0.8, 0, 0], dur: 17.5, follow: 'them', fov: 44 }) /* camera turned so her body runs top to bottom */; }); // the edit skips her first second (lying down)
    return 17.5;
  },

  // the walk to each other, the hug, then holding hands
  async approach_hug(g) {
    await g.ev(() => { put('me', -7, 8); put('them', 7, 8); goTo('me', -0.36, 8); goTo('them', 0.36, 8); cam({ p0: [0, 1.5, 14.5], p1: [0, 1.35, 10.6], l0: [0, 1.15, 8], dur: 13, fov: 40 }); });
    await g.run(6.3);
    await g.ev(() => click('[data-emote="hug"]'));
    return 6.7;
  },

  // walking hand in hand down the path, camera backing away in front of them
  async hold_walk(g) {
    await pre(g, () => { put('me', -0.55, 2); put('them', 0.55, 2); window.__side = 22; __ss.state.holding = true; }, 1);
    await g.ev(() => { goTo('me', -0.55, 14); cam({ p0: [0.3, 1.5, 4.2], p1: [0.3, 1.4, 4.5], l0: [0, 1.0, 0], dur: 6, rel: true, fov: 42 }); });
    return 6;
  },

  // the Sky guide suggests the sunset bench, they sit, the card ticks green (+8 hearts)
  async guide_bench(g) {
    g.stop(); // don't record the waits
    await g.ev(() => { put('me', -19.6, 4.7); put('them', -19.0, 5.0); });
    const card = () => g.ev(() => (document.querySelector('#guide').hidden ? '' : document.querySelector('#guide').innerText.replace(/\s+/g, ' ')));
    for (let i = 0; i < 40 && !(await card()); i++) await g.run(1);
    console.log('  guide 1:', await card());
    await g.ev(() => click('[data-emote="hug"]'));
    for (let i = 0; i < 30 && !/bench/i.test(await card()); i++) await g.run(1);
    console.log('  guide 2:', await card());
    await g.ev(() => { put('me', -19.6, 4.7); put('them', -19.0, 5.0); cam({ p0: [-21.8, 1.9, 10.2], p1: [-21.4, 1.8, 9.0], l0: [-20.6, 0.9, 3.0], dur: 4.5, fov: 46 }) /* from the shoreline, clear of the trees */; });
    await g.run(0.3);
    g.take(g.name);
    return async () => {
      await g.run(2.5);
      await g.ev(() => goTo('me', -21.4, 2.6));
      await g.run(2);
      await g.ev(() => { click('#spot button'); gameCam(); });
      await g.run(8);
      console.log('  guide 3:', await card());
    };
  },

  // fishing side by side at the pond
  async fishing(g) {
    await pre(g, () => { put('me', -7.4, 11.8); put('them', -7.4, 13.9); }, 1);
    await g.ev(() => { click('#spot button'); cam({ p0: [-3.4, 1.7, 12.9], p1: [-4.1, 1.6, 12.9], l0: [-9, 0.6, 12.9], dur: 8, fov: 44 }); });
    await g.run(8, () => { if ([...document.querySelectorAll('#world *')].some((e) => e.textContent.trim() === '❗')) document.querySelector('#spot button')?.click(); });
    return 0;
  },

  // pick a flower, walk over, give it
  async flower(g) {
    await pre(g, () => { put('me', 5.5, 9); put('them', 8, 10.5); }, 1);
    await g.ev(() => { __ss.view.face?.('them', -1.2); click('#flower'); cam({ p0: [6.5, 2.3, 14.4], p1: [6.6, 2.1, 13.4], l0: [6.6, 1.0, 9.6], dur: 8, fov: 42 }); });
    await g.run(2.2);
    await g.ev(() => goTo('me', 7.4, 10.2));
    await g.run(2.6);
    await g.ev(() => click('#flower'));
    return 3.2;
  },

  // "Us as animals": two foxes running through the meadow
  async foxes(g) {
    await pre(g, () => { __ss.view.setAnimal('me', 'fox'); __ss.view.setAnimal('them', 'fox'); put('me', -2, 16); put('them', -3, 17); }, 2);
    await g.ev(() => { goTo('me', 8, 10); goTo('them', 7.2, 11.2); cam({ p0: [2.8, 1.0, 17.5], p1: [6.5, 0.9, 15.5], l0: [-1, 0.4, 15.5], l1: [7, 0.4, 10.8], dur: 5, fov: 46 }); });
    return 5;
  },

  // rain, together, holding hands under a lamp
  async rain_together(g) {
    await pre(g, () => { put('me', -0.5, 0.5); put('them', 0.2, 0.5); window.__pin = true; }, 1);
    await g.ev(() => cam({ p0: [-0.15, 1.5, 5.2], p1: [-0.15, 1.45, 4.0], l0: [-0.15, 1.3, 0.5], dur: 9, fov: 42 }));
    return 9;
  },

  // lying side by side under the stars, then Watch the sky and the night's postcard
  async lie_stars(g) {
    await pre(g, () => { put('me', 8.4, 17); put('them', 9.5, 17); window.__pin = true; deepNight(); click('[data-pose="lie"]'); __ss.view.anim('them', 'lie'); });
    await g.ev(() => { __ss.view.anim('them', 'lie'); cam({ p0: [8.95, 5.4, 17.6], p1: [8.95, 3.2, 17.4], l0: [8.95, 0, 17], dur: 9, fov: 44 }); });
    return 9;
  },
  // Watch the sky: night falls and the evening's postcard appears
  async postcard(g) {
    await pre(g, () => { put('me', -0.5, 6); put('them', 0.5, 6); window.__pin = true; }, 1);
    await g.ev(() => { cam({ p0: [0, 1.3, 9.5], p1: [0, 1.25, 8.6], l0: [0, 2.2, 0], dur: 9, fov: 46 }); click('[data-emote="sky"]'); });
    return 9;
  },

  // pull back and up over the night park
  async night_wide(g) {
    await pre(g, () => { put('me', 0.2, 9); put('them', 0.9, 9); window.__pin = true; deepNight(); });
    await g.ev(() => cam({ p0: [0.6, 2.2, 14], p1: [0.6, 9, 24], l0: [0.6, 1, 9], l1: [0.6, 3, -4], dur: 7, fov: 46 }));
    return 7;
  },

  // the real lobby card: wait (unrecorded) until the room code arrives from the PeerJS server
  async lobby(g) {
    g.stop();
    const code = () => g.ev(() => document.querySelector('#room-code').textContent);
    for (let i = 0; i < 80 && (await code()).includes('·'); i++) await g.run(0.25);
    console.log('  lobby code shown:', !(await code()).includes('·'));
    g.take(g.name);
    return 4.5;
  },
};

const CFG = {
  lobby: { epoch: LONDON_DUSK, weather: { code: 1, cloud: 15 }, start: 'invite', mode: '' },
  night_alone: { epoch: LONDON_NIGHT, weather: { code: 0, cloud: 5 } },
  rain_empty: { epoch: Z('2026-12-22T16:25:00Z'), weather: RAIN },
  you_morning: { epoch: Z('2026-12-22T10:40:00Z'), weather: { code: 1, cloud: 20, temp: 7 } },
  them_night: { epoch: LA_MIDNIGHT, tz: 'America/Los_Angeles', weather: { code: 0, cloud: 5, temp: 12 } },
  approach_hug: { epoch: LONDON_DUSK, weather: { code: 1, cloud: 15 } },
  hold_walk: { epoch: LONDON_DUSK, weather: { code: 1, cloud: 15 } },
  guide_bench: { epoch: Z('2026-12-22T14:30:00Z'), weather: { code: 1, cloud: 15 }, mode: 'guide' },
  fishing: { epoch: Z('2026-12-22T14:40:00Z'), weather: { code: 1, cloud: 15 } },
  flower: { epoch: Z('2026-12-22T14:50:00Z'), weather: { code: 1, cloud: 15 } },
  foxes: { epoch: Z('2026-12-22T15:00:00Z'), weather: { code: 1, cloud: 15 } },
  rain_together: { epoch: Z('2026-12-22T16:20:00Z'), weather: RAIN },
  lie_stars: { epoch: LONDON_NIGHT, weather: { code: 0, cloud: 5 } },
  postcard: { epoch: Z('2026-12-22T17:30:00Z'), weather: { code: 0, cloud: 5 } },
  night_wide: { epoch: LONDON_NIGHT, weather: { code: 0, cloud: 5 } },
};

const [name, still] = process.argv.slice(2);
for (const n of name === 'all' ? Object.keys(SHOTS) : name.split(',')) {
  const t0 = Date.now();
  const g = await open({ tz: 'Europe/London', ...CFG[n] });
  await g.ev(helpers);
  await g.manual();
  await g.run(0.5);
  g.name = still ? `${n}-still` : n;
  await g.run(4.5); // the partner's opening line fades
  g.take(g.name);
  const rest = await SHOTS[n](g);
  if (typeof rest === 'function') await rest();
  else await g.run(still ? 1 : rest); // still: a one-second test take
  console.log('  them at', await g.ev(() => [(__ss.them.x - 500) * 0.05, (__ss.them.y - 500) * 0.05].map((v) => v.toFixed(2)).join(', ')));
  console.log(n, 'done in', Math.round((Date.now() - t0) / 1000), 's');
  await g.close();
}
