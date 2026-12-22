import Peer from 'peerjs';
import { openRelay } from './relay.js';
import { startSound, toggleMute, isMuted } from './sound.js';
import { showMeetMap } from './meetmap.js';
import { initGuide } from './guide.js';
import { sanitizeImagine, sanitizeItems, fallbackImagine, fallbackPostcard } from '../lib/sanitize.js';
import { sanitizeLook, DEFAULTS, SKINS, HAIR_COLORS, CLOTH_COLORS, HAIR, TOPS, BOTTOMS } from '../lib/look.js';

// The same game logic drives the 2D park (play.html) and the 3D park (world.html, data-mode="3d").
const R3 = document.body.dataset.mode === '3d';
const view = R3 ? await import('./world3d.js') : null;
const W = 1000, H = R3 ? 1000 : 640, TOP = R3 ? 0 : 0.64 * H, SPEED = R3 ? 90 : 230, NEAR = R3 ? 60 : 120;
const GRAVITY = 18, JUMP_V = 6.6, SAFE_FALL = 2.2; // metres, m/s; heights only matter in 3D
const $ = (s) => document.querySelector(s);
const world = $('#world'), stage = $('#stage');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const state = { mode: null, items: [], log: [], holding: false, conn: null, scale: 1 };
const keys = {};

// ---------- avatars ----------
function makeAvatar(cls, label, x, y) {
  const el = document.createElement('div');
  el.className = `avatar ${cls}`;
  el.innerHTML = '<div class="body"><i></i><i></i></div><span class="label"></span><div class="bubble" hidden></div>';
  el.querySelector('.label').textContent = label;
  world.append(el);
  return { el, id: cls, x, y, tx: null, ty: null, h: 0, vh: 0, peak: 0, stun: 0 };
}
const me = makeAvatar('me', 'You', 420, R3 ? 560 : 500);
const them = makeAvatar('them', 'Your person', 580, R3 ? 620 : 500); // 3D: just past the picnic table, not inside it
them.el.hidden = true;

function say(a, text, ms = 4000) {
  const b = a.el.querySelector('.bubble');
  b.textContent = text;
  b.hidden = false;
  clearTimeout(b._t);
  b._t = setTimeout(() => (b.hidden = true), ms);
}

// screen point above a logical position (in 3D: projected from the camera)
const scr = (x, y, up = 70) => (R3 ? view.screen(x, y, 2.1) : { x, y: y - up });

// ---------- hearts: closeness fills them, accidents and drifting apart drain them ----------
state.heart = 80;
const heartGain = {};
function heart(delta, why) {
  const before = state.heart;
  state.heart = Math.max(0, Math.min(100, state.heart + delta));
  const el = $('#heart');
  if (el) {
    el.querySelector('b').textContent = Math.round(state.heart);
    el.style.setProperty('--h', `${state.heart}%`);
    el.classList.toggle('low', state.heart < 30);
  }
  if (Math.abs(delta) >= 3) {
    const p = scr(me.x, me.y, 90);
    float(delta > 0 ? '💗' : '💔', p.x, p.y);
    if (why) toast(`${delta > 0 ? '+' : ''}${Math.round(delta)} hearts · ${why}`);
  }
  if (state.heart <= 0 && before > 0) {
    toast('Your heart gave out. You wake up next to your person.');
    [me.x, me.y, me.h, me.vh, me.peak] = [them.x + 40, them.y, 0, 0, 0];
    me.tx = null;
    state.heart = 40;
    heart(0);
  }
}
// emotes give hearts at most once per 8 s each, so spamming does nothing
function heartFor(kind, amount, why) {
  const now = performance.now();
  if (now - (heartGain[kind] ?? -1e9) < 8000) return;
  heartGain[kind] = now;
  heart(amount, why);
}
function trip(a, why, loss) {
  a.stun = 1.3;
  a.tx = null;
  view?.anim(a.id, 'fall');
  a.el.classList.add('fallen');
  setTimeout(() => a.el.classList.remove('fallen'), 1300);
  if (a === me) heart(-loss, why);
}
function jump(a = me) {
  if (a.stun > 0 || a.h > ground(a) + 0.01 || (a === me && games?.frozen())) return;
  a.vh = JUMP_V * (a === me ? games?.jumpMul() ?? 1 : 1);
  if (a === me) games?.event('jump');
}
const ground = (a) => (R3 ? view.ground(a.x, a.y, a.h) : 0);

function float(emoji, x, y, n = 1) {
  for (let i = 0; i < n; i++) {
    const s = document.createElement('span');
    s.className = 'float';
    s.textContent = emoji;
    s.style.left = `${x + rand(-30, 30)}px`;
    s.style.top = `${y + rand(-20, 10)}px`;
    s.style.animationDelay = `${i * 90}ms`;
    s.style.zIndex = 2000;
    world.append(s);
    setTimeout(() => s.remove(), 1800 + i * 90);
  }
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(t._t);
  t._t = setTimeout(() => (t.hidden = true), 3200);
}

const status = (t) => ($('#status').textContent = t);
let guide = null; // Sky guide (3D park), set up once the park loads
const log = (e) => (state.log.push(e), guide?.onLog(e));

// ---------- world items ----------
// AI gives x 0.05..0.95, y 0.68..0.95; in 3D that maps onto the open lawn around the picnic table
const itemPos = (it) => (R3 ? { x: 220 + it.x * 560, y: 520 + (it.y - 0.68) * 900 } : { x: it.x * W, y: it.y * H });
function addItem(it, pop = true) {
  if (R3) return view.addItem(it, itemPos(it));
  const el = document.createElement('div');
  el.className = 'item';
  const e = document.createElement('span');
  if (pop) e.className = 'pop';
  e.style.setProperty('--d', `${-rand(0, 4)}s`);
  e.textContent = it.emoji;
  el.append(e);
  el.title = it.name;
  el.style.transform = `translate(${it.x * W}px, ${it.y * H}px)`;
  el.style.zIndex = Math.round(it.y * H);
  world.append(el);
}
function addItems(items) {
  for (const it of items) {
    state.items.push(it);
    addItem(it);
  }
}

// ---------- joystick ----------
const stick = $('#stick'), knob = stick.querySelector('.knob');
const joy = { x: 0, y: 0, id: null };
function joyMove(e) {
  const r = stick.getBoundingClientRect(), max = r.width / 2 - 25;
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy);
  if (d > max) [dx, dy] = [(dx / d) * max, (dy / d) * max];
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  [joy.x, joy.y] = [dx / max, dy / max];
}
stick.addEventListener('pointerdown', (e) => {
  joy.id = e.pointerId;
  try { stick.setPointerCapture(e.pointerId); } catch {} // synthetic or already-released pointers throw
  stick.classList.add('on');
  joyMove(e);
});
stick.addEventListener('pointermove', (e) => e.pointerId === joy.id && joyMove(e));
const joyEnd = (e) => {
  if (e.pointerId !== joy.id) return;
  joy.id = null;
  [joy.x, joy.y] = [0, 0];
  stick.classList.remove('on');
  knob.style.transform = '';
};
stick.addEventListener('pointerup', joyEnd);
stick.addEventListener('pointercancel', joyEnd);

// ---------- layout ----------
function fit() {
  if (R3) return (state.scale = 1);
  const r = stage.getBoundingClientRect();
  state.scale = Math.min(r.width / W, r.height / H);
  world.style.transform = `translate(${(r.width - W * state.scale) / 2}px, ${(r.height - H * state.scale) / 2}px) scale(${state.scale})`;
}
addEventListener('resize', fit);

function toWorld(e) {
  const r = world.getBoundingClientRect();
  return { x: (e.clientX - r.left) / state.scale, y: (e.clientY - r.top) / state.scale };
}
// tap = walk there; drag = turn the camera around you (360°)
let drag = null;
addEventListener('pointerdown', startSound, { capture: true }); // browsers only allow sound after a tap or key
addEventListener('keydown', startSound, { capture: true });
const muteBtn = document.querySelector('#mute');
const muteLabel = () => muteBtn && ((muteBtn.textContent = isMuted() ? '🔇' : '🔊'), muteBtn.setAttribute('aria-label', isMuted() ? 'Turn sound on' : 'Turn sound off'));
muteLabel();
muteBtn?.addEventListener('click', () => (toggleMute(), muteLabel()));
stage.addEventListener('pointerdown', (e) => {
  if (!state.mode || e.target.closest('button, #stick, input')) return;
  drag = { id: e.pointerId, x: e.clientX, moved: 0 };
});
addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  drag.x = e.clientX;
  drag.moved += Math.abs(dx);
  if (drag.moved > 6) view?.turn?.(-dx * 0.009);
});
addEventListener('pointerup', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (d.moved > 6) return;
  const p = R3 ? view.pick(e) : toWorld(e);
  if (p) [me.tx, me.ty] = [p.x, p.y];
});

addEventListener('keydown', (e) => {
  if (e.target.closest?.('input')) return;
  keys[e.key.toLowerCase()] = true;
  if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
  if (e.key === ' ' && state.mode) jump();
});
addEventListener('keyup', (e) => (keys[e.key.toLowerCase()] = false));
$('#jump')?.addEventListener('click', () => state.mode && jump());

const clampPos = (a) => {
  a.x = Math.min(W - 30, Math.max(R3 ? -400 : 30, a.x)); // 3D: the west side opens onto the beach and the sea (x -45 m)
  a.y = Math.min(H - 10, Math.max(TOP + 20, a.y));
};
// move with collision: slide along walls one axis at a time
function tryMove(a, dx, dy) {
  const x0 = a.x, y0 = a.y, stuck = view?.blocked(a.x, a.y, a.h); // already inside something: let them walk out
  if (stuck || !view?.blocked(a.x + dx, a.y, a.h)) a.x += dx;
  if (stuck || !view?.blocked(a.x, a.y + dy, a.h)) a.y += dy;
  return a.x !== x0 || a.y !== y0;
}
function moveToward(a, dt, speed = SPEED) {
  if (a.tx == null) return false;
  const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
  if (d < 4) return (a.tx = null), false;
  const s = Math.min(d, speed * dt);
  if (!tryMove(a, (dx / d) * s, (dy / d) * s)) a.tx = null; // stuck on a wall: give up this target
  return true;
}
// gravity, landing and fall damage (3D surfaces; in 2D the ground is always 0)
function physics(a, dt) {
  const g = ground(a);
  if (a.h > g + 0.001 || a.vh > 0) {
    a.vh -= GRAVITY * (a === me ? games?.gravityMul() ?? 1 : 1) * dt;
    a.h += a.vh * dt;
    a.peak = Math.max(a.peak, a.h);
    if (a.h <= g) {
      const fall = a.peak - g;
      [a.h, a.vh, a.peak] = [g, 0, g];
      if (fall > SAFE_FALL && !(a === me && games?.gravityMul() < 1)) trip(a, `you fell ${fall.toFixed(1)} m`, Math.round((fall - SAFE_FALL) * 24));
    }
  } else [a.h, a.peak] = [g, g];
}

// ---------- AI partner (solo mode) ----------
const IDLE = ['I missed you today 💛', R3 ? 'Race you to the swings!' : 'Race you to the lake!', 'Tell me about your day?', 'This place feels like us.', 'Imagine something for us ✨', 'Come here, I want a hug 🤗'];
const bot = { timer: 2, line: 6 };
function botStep(dt) {
  if (state.holding) {
    them.tx = me.x + (them.x < me.x ? -55 : 55);
    them.ty = me.y;
  } else if ((bot.timer -= dt) <= 0) {
    bot.timer = rand(3, 6);
    const r = Math.random();
    if (r < 0.55) [them.tx, them.ty] = [me.x + pick([-70, 70]), me.y + rand(-15, 15)];
    else if (r < 0.8 && state.items.length) {
      const p = itemPos(pick(state.items));
      [them.tx, them.ty] = [p.x + 50, p.y + 20];
    } else [them.tx, them.ty] = [rand(60, W - 60), rand(TOP + 40, H - 30)];
  }
  moveToward(them, dt, SPEED * 0.85);
  if ((bot.line -= dt) <= 0) {
    say(them, pick(IDLE));
    bot.line = rand(14, 24);
  }
}

// ---------- emotes ----------
function emote(kind, from = me, remote = false) {
  const mid = scr((me.x + them.x) / 2, Math.min(me.y, them.y));
  const above = (a) => scr(a.x, a.y, 90);
  if (!remote && !['dance', 'sky'].includes(kind) && (them.el.hidden || dist(me, them) > NEAR)) {
    return toast(them.el.hidden ? 'Your person is not here yet' : 'Walk closer to your person first');
  }
  games?.event('emote', kind);
  [from, ...(kind === 'hug' ? [from === me ? them : me] : [])].forEach((a) => view?.anim(a.id, kind));
  if (kind === 'hug') {
    // step in close first, so the arms wrap around your person instead of reaching across the gap
    const gap = dist(me, them);
    if (!them.el.hidden && gap > 14) [me.tx, me.ty] = [me.x + (them.x - me.x) * (1 - 12 / gap), me.y + (them.y - me.y) * (1 - 12 / gap)];
    [me, them].forEach((a) => a.el.classList.add('hug'));
    setTimeout(() => [me, them].forEach((a) => a.el.classList.remove('hug')), 1300);
    float('🤗', mid.x, mid.y);
    float('💛', mid.x, mid.y, 3);
  } else if (kind === 'kiss') {
    from.el.classList.add('kiss');
    setTimeout(() => from.el.classList.remove('kiss'), 900);
    float('💗', mid.x, mid.y, 6);
  } else if (kind === 'hold') {
    state.holding = !state.holding;
    float(state.holding ? '🤝' : '👋', mid.x, mid.y);
  } else if (kind === 'dance') {
    from.el.classList.add('dance');
    setTimeout(() => from.el.classList.remove('dance'), 2000);
    float('🎶', above(from).x, above(from).y, 2);
  } else if (kind === 'sky') {
    world.classList.add('night');
    view?.night(true);
    float('⭐', mid.x, mid.y, 3);
  }
  const gain = { hug: [12, 'a hug'], kiss: [8, 'a kiss'], dance: [4, 'dancing'], sky: [10, 'stars together'] }[kind];
  if (kind === 'hold' && state.holding) heartFor('hold', 5, 'holding hands');
  else if (gain) heartFor(kind, ...gain);
  if (remote) return;
  log(kind === 'sky' ? 'watched the stars together' : kind);
  send({ t: 'emote', kind });
  if (kind === 'sky') setTimeout(postcard, 2200);
  if (state.mode === 'solo' && ['hug', 'kiss', 'dance'].includes(kind)) {
    setTimeout(() => {
      emote(kind, them, true);
      say(them, { hug: 'Never letting go 🤗', kiss: 'Mwah 💗', dance: 'Look at us go!' }[kind], 2500);
    }, 700);
  }
  if (state.mode === 'solo' && kind === 'sky') [them.tx, them.ty] = [me.x + 50, me.y];
}
document.querySelectorAll('[data-emote]').forEach((b) => b.addEventListener('click', () => emote(b.dataset.emote)));

// ---------- free actions: sit or lie anywhere, pick and give flowers, wade into water ----------
const POSES = ['rest', 'lie', 'pick', 'drown'];
function pose(kind) {
  if (!R3 || !state.mode || me.drown) return;
  me.tx = null;
  view.anim('me', kind);
  send({ t: 'pose', kind });
  if (kind === 'lie') log('lay down');
}
document.querySelectorAll('[data-pose]').forEach((b) => b.addEventListener('click', () => pose(b.dataset.pose)));
const flowerBtn = $('#flower');
flowerBtn?.addEventListener('click', () => {
  if (!R3 || !state.mode || me.drown) return;
  if (!me.flower) {
    if (view.inWater(me.x, me.y)) return toast('No flowers in the water');
    pose('pick');
    me.flower = ['🌷', '🌸', '🌼', '🌹'][Math.floor(Math.random() * 4)];
    setTimeout(() => float(me.flower, scr(me.x, me.y, 90).x, scr(me.x, me.y, 90).y), 700);
    flowerBtn.textContent = `${me.flower} Give the flower`;
    return toast(`You picked a ${me.flower}. Walk to your person and give it.`);
  }
  if (them.el.hidden || dist(me, them) > NEAR) return toast('Walk closer to your person first');
  const f = me.flower;
  me.flower = null;
  flowerBtn.textContent = '🌷 Pick a flower';
  view.anim('me', 'pick');
  float(f, scr(them.x, them.y, 90).x, scr(them.x, them.y, 90).y, 3);
  heartFor('flower', 6, 'a flower');
  send({ t: 'flower', f });
  log('gave a flower');
  if (state.mode === 'solo') setTimeout(() => say(them, `For me? ${f} I love it`, 3000), 600);
});
// people can't swim: wade too deep and you go under, then wash up on the shore
function drown(where) {
  me.drown = true;
  me.stun = 2.4;
  me.tx = null;
  pose('drown');
  float('💦', scr(me.x, me.y, 30).x, scr(me.x, me.y, 30).y, 4);
  toast(where === 'sea' ? "The waves are too strong. You can't swim!" : "You can't swim!");
  setTimeout(() => {
    [me.x, me.y] = view.shore(me.x, me.y);
    me.drown = false;
    view.anim('me', null);
    send({ t: 'pose', kind: null });
    heart(-20, 'nearly drowned');
  }, 2200);
}

// ---------- AI calls ----------
async function ai(body) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 9000);
  try {
    const r = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal });
    if (!r.ok) throw new Error(`AI ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

$('#imagine').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#wish'), btn = e.submitter || $('#imagine button');
  const wish = input.value.trim();
  if (!wish) return toast('Type something to imagine first');
  btn.disabled = true;
  btn.textContent = 'Imagining…';
  let res;
  try {
    res = sanitizeImagine(await ai({ kind: 'imagine', wish, items: state.items.map((i) => i.name) }));
    if (!res.items.length && !res.say) throw new Error('empty');
  } catch {
    res = fallbackImagine(wish);
  }
  btn.disabled = false;
  btn.textContent = '✨ Imagine';
  input.value = '';
  if (!res.items.length) return toast(res.say);
  addItems(res.items);
  send({ t: 'items', items: res.items, say: res.say });
  log(`imagined ${wish}`);
  toast(res.say);
  if (state.mode === 'solo' && res.partner_line) {
    const p = itemPos(res.items[0]);
    [them.tx, them.ty] = [p.x + 50, p.y + 20];
    setTimeout(() => say(them, res.partner_line), 1200);
  }
});

async function postcard() {
  let text = '';
  try {
    text = (await ai({ kind: 'postcard', log: state.log })).text;
  } catch {}
  text ||= fallbackPostcard(state.log);
  showPostcard(text);
  send({ t: 'postcard', text });
}
function showPostcard(text) {
  $('#pc-text').textContent = text;
  $('#pc-date').textContent = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  $('#postcard').hidden = false;
  const saved = JSON.parse(localStorage.getItem('samesky.postcards') || '[]');
  saved.push({ text, at: Date.now() });
  localStorage.setItem('samesky.postcards', JSON.stringify(saved.slice(-50)));
  $('#cards').textContent = `📮 ${saved.length}`;
}
$('#pc-copy').addEventListener('click', () => navigator.clipboard?.writeText(`${$('#pc-text').textContent}\n\nUnder Same Sky · ${location.origin}`).then(() => toast('Postcard copied')));
$('#pc-close').addEventListener('click', () => {
  $('#postcard').hidden = true;
  world.classList.remove('night');
  view?.night(false);
  state.log = [];
});
$('#cards').textContent = `📮 ${JSON.parse(localStorage.getItem('samesky.postcards') || '[]').length}`;

// ---------- live rooms (PeerJS) ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => pick([...CODE_CHARS])).join('');
const peerId = (c) => `samesky-v1-${c}`;
const FORCE_RELAY = new URLSearchParams(location.search).get('relay') === '1';
// STUN finds a direct route; TURN (from /api/turn) relays when phones sit behind mobile-data or strict NATs
let ice;
const iceConfig = () => (ice ??= Promise.race([
  fetch('/api/turn').then((r) => r.json()).then((j) => j.iceServers || []),
  new Promise((ok) => setTimeout(() => ok([]), 3000)),
]).catch(() => []).then((turn) => ({ config: { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }, ...turn] } })));

// state.via: 'p2p' (direct WebRTC) or 'relay' (encrypted fallback through a public broker); the first one to work wins
function send(m) {
  if (state.via === 'relay') state.relay?.send(m);
  else if (state.conn?.open) state.conn.send(m);
}
function together(via) {
  if (state.via) return;
  state.via = via;
  if (!state.mode) begin('host'); // host waited in the lobby until now
  them.el.hidden = false;
  status('Together 💛');
  say(them, 'Hi you 💛');
  send({ t: 'hello', items: state.items, x: me.x, y: me.y, place: view?.whereAmI && { ...view.whereAmI(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone } });
  send({ t: 'look', look: myLook });
}
function apart() {
  state.via = null;
  them.el.hidden = true;
  state.holding = false;
  status('Your person left. Share the code again to reconnect.');
  endCall();
}
function wire(conn) {
  state.conn = conn;
  setTimeout(() => conn.open || state.via || status("Couldn't reach your person. Check the code and try again."), 30000);
  conn.on('open', () => (state.via === 'relay' || state.noP2P ? conn.close() : together('p2p')));
  conn.on('data', (m) => state.via === 'p2p' && conn === state.conn && onData(m));
  conn.on('close', () => state.via === 'p2p' && conn === state.conn && apart());
}
// relay: the guest knocks, the host answers; each side locks onto the first partner id it hears.
// Once the guest falls back it drops its direct attempt, so both players always end up on the same channel.
let relayRole = null;
async function startRelay(code, role) {
  if (relayRole) return;
  relayRole = role;
  let partner = null, seen = 0, bye = null;
  const t0 = performance.now();
  if (role === 'guest') {
    state.noP2P = true;
    if (state.conn && !state.conn.open) state.conn.close();
    status('Connecting through the relay…');
  }
  const drop = () => ((partner = null), state.via === 'relay' && apart());
  try {
    state.relay = await openRelay(code, (m, from) => {
      if (!m || typeof m !== 'object' || (partner && from !== partner)) return;
      seen = performance.now();
      if (role === 'host' && m.t === 'knock') {
        if (state.via === 'p2p') return;
        partner = from;
        state.relay.send({ t: 'welcome' }); // also re-sent when a dropped guest comes back
        return together('relay');
      }
      if (role === 'guest' && m.t === 'welcome') return state.via !== 'p2p' && ((partner = from), together('relay'));
      if (m.t === 'bye') return drop();
      if (state.via === 'relay' && partner) onData(m);
    });
  } catch {
    return status('This browser can’t use the relay. Try Chrome or Safari.'); // no WebCrypto
  }
  const sealBye = () => state.relay.prepare({ t: 'bye' }).then((b) => (bye = b));
  sealBye();
  setInterval(sealBye, 30000); // a fresh number each time, so an old goodbye can't mute a player who came back
  addEventListener('pagehide', () => bye && state.via === 'relay' && state.relay.sendRaw(bye));
  setInterval(() => {
    if (state.via === 'relay') {
      state.relay.send({ t: 'hb' }); // timers keep running in a background tab; the game loop doesn't
      if (performance.now() - seen > 45000) drop();
    } else if (role === 'guest') {
      state.relay.send({ t: 'knock' });
      if (performance.now() - t0 > 20000 && !state.relay.ready()) status('Can’t reach the relay yet. Still trying…');
    }
  }, 2000);
}
function onData(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'pos' && Number.isFinite(m.x) && Number.isFinite(m.y)) {
    [them.tx, them.ty] = [m.x, m.y];
    if (Number.isFinite(m.h)) them.h = Math.min(6, Math.max(0, m.h));
  }
  else if (m.t === 'pose' && (m.kind === null || POSES.includes(m.kind))) view?.anim?.('them', m.kind);
  else if (m.t === 'flower' && typeof m.f === 'string') {
    const f = ['🌷', '🌸', '🌼', '🌹'].includes(m.f) ? m.f : '🌷';
    float(f, scr(me.x, me.y, 90).x, scr(me.x, me.y, 90).y, 3);
    heartFor('flower', 6, 'a flower from your person');
    toast(`Your person gave you a ${f}`);
  } else if (m.t === 'emote' && ['hug', 'kiss', 'hold', 'dance', 'sky'].includes(m.kind)) {
    emote(m.kind, them, true);
    log(m.kind === 'sky' ? 'watched the stars together' : m.kind);
  } else if (m.t === 'items') {
    addItems(sanitizeItems(m.items));
    if (typeof m.say === 'string') toast(m.say.slice(0, 160));
  } else if (m.t === 'hello') {
    if (!state.items.length) addItems(sanitizeItems(m.items, 100));
    if (Number.isFinite(m.x) && Number.isFinite(m.y)) [them.x, them.y] = [m.x, m.y];
    guide?.share(); // a guest who joins late gets the current card
    if (m.place) state.themPlace = { city: String(m.place.city || '').slice(0, 40), tz: String(m.place.tz || '').slice(0, 40) };
    if (m.place && view?.whereAmI) showMeetMap(view.whereAmI(), { lat: +m.place.lat, lon: +m.place.lon, city: m.place.city, country: m.place.country });
  } else if (m.t === 'postcard' && typeof m.text === 'string') showPostcard(m.text.slice(0, 400));
  else if (m.t === 'look') view?.setLook('them', sanitizeLook(m.look));
  else if (m.t === 'game') games?.onData(m);
  else if (typeof m.t === 'string' && m.t.startsWith('guide')) guide?.onData(m);
  else if (m.t === 'chat' && typeof m.text === 'string') addChat('them', m.text.slice(0, 200));
  else if (m.t === 'hangup') endCall('Call ended');
}

async function host() {
  const code = newCode();
  const peer = (state.peer = new Peer(peerId(code), await iceConfig()));
  peer.on('call', onCall);
  peer.on('open', () => {
    const link = `${location.origin}${location.pathname}?room=${code}`;
    status(`Room ${code} · waiting for your person`);
    startRelay(code, 'host'); // listens for a guest whose direct connection fails
    if ($('#room-code')) {
      $('#room-code').textContent = code;
      $('#copy-link').onclick = () => navigator.clipboard?.writeText(link).then(() => toast('Invite link copied'));
    } else {
      navigator.clipboard?.writeText(link).catch(() => {});
      toast(`Invite link copied. Room code: ${code}`);
    }
  });
  peer.on('connection', (conn) => (state.conn?.open ? conn.close() : wire(conn)));
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id') return peer.destroy(), host();
    toast(`Connection problem (${e.type}). Try again.`);
  });
}
async function join(code) {
  me.x = 580;
  if (R3) me.y = 620; // beside the picnic table, not inside it
  status(`Joining ${code}…`);
  const peer = (state.peer = new Peer(await iceConfig()));
  peer.on('call', onCall);
  // ?relay=1 skips the direct try, for testing the fallback
  let fallback;
  peer.on('open', () => {
    if (FORCE_RELAY) return startRelay(code, 'guest');
    wire(peer.connect(peerId(code), { reliable: true }));
    fallback = setTimeout(() => state.via || startRelay(code, 'guest'), 7000);
  });
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable') return clearTimeout(fallback), status(''), toast('No room with that code. Check it and try again.');
    if (!state.via) startRelay(code, 'guest'); // signalling trouble: the relay may still get through
  });
}

// ---------- chat and voice call (world.html only) ----------
// shortcut: the AI partner answers chat with canned lines, not the Gemini API; wire a 'chat' api kind if solo chat matters
const REPLIES = ['Aww 💛', 'Tell me more!', 'I was just thinking about you.', 'Haha, you always make me smile 😄', 'Same here 💛', 'Come stand next to me?', 'I wish you were really here.'];
function addChat(who, text) {
  if (!$('#chat')) return;
  const li = document.createElement('li');
  li.className = who;
  li.textContent = text;
  $('#chat-log').append(li);
  while ($('#chat-log').children.length > 40) $('#chat-log').firstChild.remove();
  $('#chat-log').scrollTop = 1e6;
  say(who === 'me' ? me : them, text, 6000);
  if (who === 'them' && $('#chat').hidden) $('#chat-btn').classList.add('unread');
}
$('#chat-btn')?.addEventListener('click', () => {
  const c = $('#chat');
  c.hidden = !c.hidden;
  if (!c.hidden) $('#chat-btn').classList.remove('unread'), $('#chat-msg').focus();
});
$('#chat-form')?.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#chat-msg').value.trim().slice(0, 200);
  if (!text || !state.mode) return;
  if (state.mode !== 'solo' && !state.via) return toast('Your person is not here yet');
  $('#chat-msg').value = '';
  addChat('me', text);
  log('chatted');
  if (state.mode === 'solo') setTimeout(() => addChat('them', pick(REPLIES)), rand(900, 1800));
  else send({ t: 'chat', text });
});

const voice = { call: null, incoming: null, mic: null, audio: new Audio(), asking: false, attempt: 0 };
function callBtn(icon, text, cls = '') {
  const b = $('#call-btn');
  if (!b) return;
  b.innerHTML = `${icon} <span>${text}</span>`;
  b.className = `look-btn ${cls}`;
}
function endCall(why) {
  const had = voice.call || voice.incoming;
  voice.attempt++; // a mic prompt still open is now stale
  voice.call?.close();
  voice.incoming?.close();
  voice.call = voice.incoming = null;
  voice.mic?.getTracks().forEach((t) => t.stop());
  voice.mic = null;
  voice.audio.srcObject = null;
  callBtn('📞', 'Call');
  if (had && why) toast(why);
}
async function getMic() {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    toast('Allow the microphone to talk with your person');
    return null;
  }
}
function wireCall(call) {
  voice.call = call;
  call.on('stream', (s) => {
    voice.audio.srcObject = s;
    voice.audio.play().catch(() => {});
    callBtn('🔴', 'Hang up', 'live');
    toast('Voice on. You can hear each other 💛');
  });
  call.on('close', () => voice.call === call && endCall('Call ended'));
  call.on('error', () => voice.call === call && endCall('Call dropped. Try again.'));
}
function onCall(call) {
  // only the partner on this room's data connection may ring us
  if (!state.conn?.open || call.peer !== state.conn.peer || voice.call || voice.incoming || voice.asking) return call.close();
  voice.incoming = call;
  callBtn('📞', 'Answer', 'ring');
  say(them, '📞 Calling you…', 6000);
  toast('Your person is calling. Tap Answer to talk.');
}
$('#call-btn')?.addEventListener('click', async () => {
  if (state.mode === 'solo') return toast('Voice calls work with your person in a live room');
  if (voice.call) return send({ t: 'hangup' }), endCall('Call ended');
  if (state.via === 'relay') return toast('Voice calls need a direct connection, and yours is going through the relay');
  if (!state.conn?.open || !state.peer) return toast('Your person is not here yet');
  if (voice.asking) return; // mic prompt already open
  const inc = voice.incoming, attempt = ++voice.attempt;
  voice.asking = true;
  const mic = await getMic();
  voice.asking = false;
  if (!mic) return;
  // hung up, left, or a newer attempt while we waited for the mic: never leave it on
  if (attempt !== voice.attempt || !state.conn?.open || (inc && (voice.incoming !== inc || inc.peer !== state.conn.peer))) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  voice.mic = mic;
  if (inc) {
    voice.incoming = null;
    inc.answer(mic);
    wireCall(inc);
  } else {
    wireCall(state.peer.call(state.conn.peer, mic));
    callBtn('📞', 'Calling… tap to cancel', 'live');
  }
});

// ---------- start ----------
function begin(mode) {
  state.mode = mode;
  $('#start').hidden = true;
  heart(0);
  fit();
  if (mode === 'solo') {
    them.el.hidden = false;
    them.el.querySelector('.label').textContent = 'AI partner';
    status('Playing with an AI partner');
    view?.setLook('them', partnerFor(myLook));
    setTimeout(() => say(them, 'Hey! Come find me 💛'), 600);
  }
}
// ---------- character creator (3D): first visit opens it before the park; 👤 Look reopens it ----------
const LOOK_KEY = 'samesky.look.anime';
let myLook;
try {
  myLook = sanitizeLook(JSON.parse(localStorage.getItem(LOOK_KEY)) ?? DEFAULTS.him);
} catch {
  myLook = sanitizeLook(DEFAULTS.him);
}
const partnerFor = (l) => DEFAULTS[l.body === 'him' ? 'her' : 'him'];
const LABEL = { simpleparted: 'Parted', buzzed: 'Buzzed', long: 'Long', none: 'None', buns: 'Buns', buzzedfemale: 'Pixie', tee: 'T-shirt', longsleeve: 'Long sleeves', trousers: 'Trousers', shorts: 'Shorts' };
const SW_NAME = { skin: 'Skin tone', hairColor: 'Hair colour', topColor: 'Top colour', bottomColor: 'Bottoms colour', shoes: 'Shoe colour' };
const swatches = (k, list) => list.map((c, i) => `<button type="button" class="sw" style="--c:${c}" data-k="${k}" data-v="${i}" aria-label="${SW_NAME[k]} ${i + 1}" aria-pressed="${myLook[k] === i}"></button>`).join('');
const chips = (k, list, label = (v) => LABEL[v]) => list.map((v) => `<button type="button" class="chip" data-k="${k}" data-v='${JSON.stringify(v)}' aria-pressed="${myLook[k] === v}">${label(v)}</button>`).join('');
const row = (title, inner) => `<fieldset><legend>${title}</legend><div class="pick">${inner}</div></fieldset>`;
function renderMaker() {
  document.querySelectorAll('[data-body]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.body === myLook.body));
  $('#maker-opts').innerHTML = [
    row('Skin', swatches('skin', SKINS)),
    row('Hair', chips('hair', HAIR[myLook.body])),
    row('Hair colour', swatches('hairColor', HAIR_COLORS)),
    myLook.body === 'him' ? row('Beard', chips('beard', [false, true], (v) => (v ? 'Beard' : 'Clean')) ) : '',
    row('Top', chips('top', TOPS, (v) => LABEL[v === 'long' ? 'longsleeve' : v]) + swatches('topColor', CLOTH_COLORS)),
    row('Bottoms', chips('bottom', BOTTOMS) + swatches('bottomColor', CLOTH_COLORS)),
    row('Shoes', swatches('shoes', CLOTH_COLORS)),
    row('Height', `<input type="range" min="0.9" max="1.06" step="0.01" value="${myLook.height}" data-k="height" aria-label="Height" />`),
  ].join('');
}
function setMyLook(next) {
  myLook = sanitizeLook(next);
  view?.setLook('me', myLook);
  if (state.mode === 'solo' || !state.mode) view?.setLook('them', partnerFor(myLook));
  send({ t: 'look', look: myLook });
  renderMaker();
}
let afterMaker = null;
function openMaker(then) {
  afterMaker = then ?? afterMaker;
  state.making = true;
  $('#maker').hidden = false;
  document.body.classList.add('making');
  view?.closeUp(true);
  renderMaker();
  $('#maker-done').focus();
}
$('#maker')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-k], [data-body]');
  if (!b) return;
  if (b.dataset.body) {
    const d = DEFAULTS[b.dataset.body];
    return setMyLook({ ...myLook, body: d.body, hair: d.hair, beard: d.beard, height: d.height });
  }
  if (b.type !== 'range') setMyLook({ ...myLook, [b.dataset.k]: JSON.parse(b.dataset.v) });
});
$('#maker')?.addEventListener('change', (e) => e.target.dataset.k === 'height' && setMyLook({ ...myLook, height: Number(e.target.value) }));
$('#maker-done')?.addEventListener('click', () => {
  $('#maker').hidden = true;
  document.body.classList.remove('making');
  state.making = false;
  view?.closeUp(false);
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(myLook));
  } catch {} // private mode or full storage: the look just isn't remembered
  const then = afterMaker;
  afterMaker = null;
  then?.();
});
$('#look-btn')?.addEventListener('click', () => openMaker());
view?.setLook('me', myLook);
view?.setLook('them', partnerFor(myLook));
// 3D page: home → partner → lobby steps; the 2D page has one card and creates the room straight away
const step = (name) => document.querySelectorAll('[data-step]').forEach((c) => (c.hidden = c.dataset.step !== name));
document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => step(b.dataset.go)));
function createRoom() {
  if ($('[data-step="lobby"]')) step('lobby');
  else begin('host');
  host();
}

// 3D: pick him or her (last look pre-selected) before every entry: park, lobby or joining.
const go = (then) => {
  if (!R3) return then();
  $('#start').hidden = true;
  openMaker(() => (($('#start').hidden = false), then()));
};
$('#try').addEventListener('click', () => go(() => begin('solo')));
$('#invite').addEventListener('click', () => go(createRoom));
$('#join').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('#code').value.trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) return ($('#start-error').textContent = 'Enter the 6-character room code');
  go(() => (begin('guest'), join(code)));
});
$('#code').addEventListener('input', () => ($('#start-error').textContent = ''));
const params = new URLSearchParams(location.search);
const roomParam = params.get('room');
if (roomParam) ($('#code').value = roomParam.toUpperCase().slice(0, 6)), step('home');
else if (params.get('start') === 'solo') go(() => begin('solo'));
else if (params.get('start') === 'invite') go(createRoom);

// phones play sideways: Android goes fullscreen and locks landscape on the first tap; iPhone can't lock, so CSS shows a "turn your phone" screen
if (R3 && matchMedia('(pointer: coarse)').matches) {
  addEventListener('pointerdown', () => document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}), { once: true });
}

// mini-games (3D park only)
const games = R3
  ? (await import('./games.js')).init({ me, them, state, heart, toast, say, send, status, log, dist, float, scr, NEAR, view })
  : null;
if (import.meta.env.DEV) window.__ss = { me, them, state, view, go: (x, z) => ([me.x, me.y, me.tx] = [500 + x / 0.05, 500 + z / 0.05, null]) }; // dev-only test hook, stripped from builds
guide = R3 ? initGuide({ state, me, them, heart, ai, send, dist, NEAR, view, games }) : null;

// ---------- loop ----------
let last = performance.now(), sendT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.mode && !state.making) {
    let dx = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0);
    let dy = (keys.arrowdown || keys.s ? 1 : 0) - (keys.arrowup || keys.w ? 1 : 0);
    const l = Math.hypot(dx, dy);
    if (l) [dx, dy] = [dx / l, dy / l];
    else if (Math.hypot(joy.x, joy.y) > 0.12) [dx, dy] = [joy.x, joy.y]; // joystick is analog: push further to go faster
    if (keys.q) view?.turn?.(2 * dt);
    if (keys.e) view?.turn?.(-2 * dt);
    const cy = view?.yaw?.() || 0; // "up" always means away from the camera, wherever it has turned
    if ((dx || dy) && cy) [dx, dy] = [dx * Math.cos(cy) + dy * Math.sin(cy), -dx * Math.sin(cy) + dy * Math.cos(cy)];
    // sprint: Shift, or the joystick pushed all the way
    const sprint = (dx || dy) && (keys.shift || Math.hypot(joy.x, joy.y) > 0.95);
    me.stun = Math.max(0, me.stun - dt);
    if (me.stun > 0 || games?.frozen()) [dx, dy, me.tx] = [0, 0, null];
    // momentum: velocity eases toward where you steer (about 0.2 s to full speed and to a stop)
    if (dx || dy) me.tx = null;
    else if (me.tx != null && me.stun <= 0) {
      const tx = me.tx - me.x, ty = me.ty - me.y, d = Math.hypot(tx, ty);
      if (d < 4) me.tx = null;
      else [dx, dy] = [(tx / d) * Math.min(1, d / 40), (ty / d) * Math.min(1, d / 40)]; // slow down on arrival
    }
    const top = SPEED * (sprint ? 1.75 : 1) * (games?.speedMul() ?? 1), ease = 1 - Math.exp(-15 * dt); // snappy start and stop
    me.vx = (me.vx || 0) + (dx * top - (me.vx || 0)) * ease;
    me.vy = (me.vy || 0) + (dy * top - (me.vy || 0)) * ease;
    if (Math.hypot(me.vx, me.vy) < 1) me.vx = me.vy = 0;
    else if (!tryMove(me, me.vx * dt, me.vy * dt)) [me.vx, me.vy, me.tx] = [0, 0, null]; // walked into a wall
    clampPos(me);
    physics(me, dt);
    if (state.mode === 'solo') games?.bot(dt, moveToward) || botStep(dt);
    else if (them.tx != null) {
      // live partner: positions arrive ~15 times a second; glide toward the latest instead of dashing and stopping
      const gx = them.tx - them.x, gy = them.ty - them.y, k = 1 - Math.exp(-9 * dt);
      if (Math.hypot(gx, gy) > 200) [them.x, them.y] = [them.tx, them.ty]; // far jump (respawn): snap
      else [them.x, them.y] = [them.x + gx * k, them.y + gy * k];
    }
    clampPos(them);
    if (state.mode === 'solo') physics(them, dt);
    games?.tick(dt);
    if (R3 && !me.drown && me.h < 0.3 && !games?.swims()) { const w = view.inWater?.(me.x, me.y); if (w) drown(w); }
    guide?.tick(dt, log);
    if (state.holding && dist(me, them) > NEAR * 3) {
      state.holding = false;
      heart(-5, 'you let go of each other');
    }
    // being near your person keeps hearts steady; long stretches apart slowly drain them
    if (!them.el.hidden) {
      const d = dist(me, them);
      state.apart = d > NEAR * 6 ? (state.apart || 0) + dt : 0;
      if (d < NEAR * 2) heart(0.7 * dt);
      else if (state.apart > 12) heart(-0.5 * dt);
      if (state.apart > 12 && !state.warned) (state.warned = true), toast('You miss your person. Hearts drain while you are apart.');
      if (d < NEAR * 2) state.warned = false;
    }
    if ((sendT += dt) > (state.via === 'relay' ? 0.15 : 0.066)) (sendT = 0), send({ t: 'pos', x: Math.round(me.x), y: Math.round(me.y), h: +me.h.toFixed(2) });
  }
  for (const a of [me, them]) {
    const moved = Math.abs(a.x - (a.px ?? a.x)) + Math.abs(a.y - (a.py ?? a.y)) > 0.5;
    if (moved !== a.walking) a.el.classList.toggle('walking', (a.walking = moved));
    [a.px, a.py] = [a.x, a.y];
    if (R3) {
      const p = view.screen(a.x, a.y, a.h);
      a.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      a.el.style.visibility = p.hidden ? 'hidden' : '';
    } else {
      a.el.style.transform = `translate3d(${a.x}px, ${a.y - a.h * 40}px, 0)`;
      a.el.style.zIndex = Math.round(a.y);
    }
  }
  view?.update(me, them, !them.el.hidden, dt);
  const hl = $('#handline');
  hl.hidden = R3 || !state.holding || them.el.hidden;
  if (!hl.hidden) {
    const [ax, ay, bx, by] = [me.x, me.y - 26, them.x, them.y - 26];
    hl.style.width = `${Math.hypot(bx - ax, by - ay)}px`;
    hl.style.transform = `translate(${ax}px, ${ay}px) rotate(${Math.atan2(by - ay, bx - ax)}rad)`;
    hl.style.zIndex = Math.round(Math.max(me.y, them.y)) + 1;
  }
  requestAnimationFrame(frame);
}
fit();
requestAnimationFrame(frame);
