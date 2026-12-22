import Peer from 'peerjs';
import { sanitizeImagine, sanitizeItems, fallbackImagine, fallbackPostcard } from '../lib/sanitize.js';

const W = 1000, H = 640, TOP = 0.64 * H, SPEED = 230, NEAR = 120;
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
  return { el, x, y, tx: null, ty: null };
}
const me = makeAvatar('me', 'You', 420, 500);
const them = makeAvatar('them', 'Your person', 580, 500);
them.el.hidden = true;

function say(a, text, ms = 4000) {
  const b = a.el.querySelector('.bubble');
  b.textContent = text;
  b.hidden = false;
  clearTimeout(b._t);
  b._t = setTimeout(() => (b.hidden = true), ms);
}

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
const log = (e) => state.log.push(e);

// ---------- world items ----------
function addItem(it, pop = true) {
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
  const r = stage.getBoundingClientRect();
  state.scale = Math.min(r.width / W, r.height / H);
  world.style.transform = `translate(${(r.width - W * state.scale) / 2}px, ${(r.height - H * state.scale) / 2}px) scale(${state.scale})`;
}
addEventListener('resize', fit);

function toWorld(e) {
  const r = world.getBoundingClientRect();
  return { x: (e.clientX - r.left) / state.scale, y: (e.clientY - r.top) / state.scale };
}
stage.addEventListener('pointerdown', (e) => {
  if (!state.mode || e.target.closest('button, #stick')) return;
  const p = toWorld(e);
  me.tx = p.x;
  me.ty = p.y;
});

addEventListener('keydown', (e) => {
  if (e.target.closest('input')) return;
  keys[e.key.toLowerCase()] = true;
  if (e.key.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => (keys[e.key.toLowerCase()] = false));

const clampPos = (a) => {
  a.x = Math.min(W - 30, Math.max(30, a.x));
  a.y = Math.min(H - 10, Math.max(TOP + 20, a.y));
};
function moveToward(a, dt, speed = SPEED) {
  if (a.tx == null) return false;
  const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy);
  if (d < 4) return (a.tx = null), false;
  const s = Math.min(d, speed * dt);
  a.x += (dx / d) * s;
  a.y += (dy / d) * s;
  return true;
}

// ---------- AI partner (solo mode) ----------
const IDLE = ['I missed you today 💛', 'Race you to the lake!', 'Tell me about your day?', 'This place feels like us.', 'Imagine something for us ✨', 'Come here, I want a hug 🤗'];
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
      const it = pick(state.items);
      [them.tx, them.ty] = [it.x * W + 50, it.y * H + 20];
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
  const mid = { x: (me.x + them.x) / 2, y: Math.min(me.y, them.y) - 70 };
  if (!remote && !['dance', 'sky'].includes(kind) && (them.el.hidden || dist(me, them) > NEAR)) {
    return toast(them.el.hidden ? 'Your person is not here yet' : 'Walk closer to your person first');
  }
  if (kind === 'hug') {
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
    float('🎶', from.x, from.y - 90, 2);
  } else if (kind === 'sky') {
    world.classList.add('night');
    float('⭐', mid.x, mid.y, 3);
  }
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
    const it = res.items[0];
    [them.tx, them.ty] = [it.x * W + 50, it.y * H + 20];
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
$('#pc-copy').addEventListener('click', () => navigator.clipboard?.writeText(`${$('#pc-text').textContent}\n\nSame Sky · ${location.origin}`).then(() => toast('Postcard copied')));
$('#pc-close').addEventListener('click', () => {
  $('#postcard').hidden = true;
  world.classList.remove('night');
  state.log = [];
});
$('#cards').textContent = `📮 ${JSON.parse(localStorage.getItem('samesky.postcards') || '[]').length}`;

// ---------- live rooms (PeerJS) ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => pick([...CODE_CHARS])).join('');
const peerId = (c) => `samesky-v1-${c}`;

function send(m) {
  if (state.conn?.open) state.conn.send(m);
}
function wire(conn) {
  state.conn = conn;
  conn.on('open', () => {
    them.el.hidden = false;
    status('Together 💛');
    say(them, 'Hi you 💛');
    send({ t: 'hello', items: state.items, x: me.x, y: me.y });
  });
  conn.on('data', onData);
  conn.on('close', () => {
    them.el.hidden = true;
    state.holding = false;
    status('Your person left. Share the code again to reconnect.');
  });
}
function onData(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'pos' && Number.isFinite(m.x) && Number.isFinite(m.y)) [them.tx, them.ty] = [m.x, m.y];
  else if (m.t === 'emote' && ['hug', 'kiss', 'hold', 'dance', 'sky'].includes(m.kind)) {
    emote(m.kind, them, true);
    log(m.kind === 'sky' ? 'watched the stars together' : m.kind);
  } else if (m.t === 'items') {
    addItems(sanitizeItems(m.items));
    if (typeof m.say === 'string') toast(m.say.slice(0, 160));
  } else if (m.t === 'hello') {
    if (!state.items.length) addItems(sanitizeItems(m.items, 100));
    if (Number.isFinite(m.x)) [them.x, them.y] = [m.x, m.y];
  } else if (m.t === 'postcard' && typeof m.text === 'string') showPostcard(m.text.slice(0, 400));
}

function host() {
  const code = newCode();
  const peer = new Peer(peerId(code));
  peer.on('open', () => {
    const link = `${location.origin}${location.pathname}?room=${code}`;
    status(`Room ${code} · waiting for your person`);
    navigator.clipboard?.writeText(link).catch(() => {});
    toast(`Invite link copied. Room code: ${code}`);
  });
  peer.on('connection', (conn) => (state.conn?.open ? conn.close() : wire(conn)));
  peer.on('error', (e) => {
    if (e.type === 'unavailable-id') return peer.destroy(), host();
    toast(`Connection problem (${e.type}). Try again.`);
  });
}
function join(code) {
  me.x = 580;
  const peer = new Peer();
  status(`Joining ${code}…`);
  peer.on('open', () => wire(peer.connect(peerId(code), { reliable: true })));
  peer.on('error', (e) => {
    status('');
    toast(e.type === 'peer-unavailable' ? 'No room with that code. Check it and try again.' : `Connection problem (${e.type}).`);
  });
}

// ---------- start ----------
function begin(mode) {
  state.mode = mode;
  $('#start').hidden = true;
  fit();
  if (mode === 'solo') {
    them.el.hidden = false;
    them.el.querySelector('.label').textContent = 'AI partner';
    status('Playing with an AI partner');
    setTimeout(() => say(them, 'Hey! Come find me 💛'), 600);
  }
}
$('#try').addEventListener('click', () => begin('solo'));
$('#invite').addEventListener('click', () => (begin('host'), host()));
$('#join').addEventListener('submit', (e) => {
  e.preventDefault();
  const code = $('#code').value.trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) return ($('#start-error').textContent = 'Enter the 6-character room code');
  begin('guest');
  join(code);
});
$('#code').addEventListener('input', () => ($('#start-error').textContent = ''));
const params = new URLSearchParams(location.search);
const roomParam = params.get('room');
if (roomParam) $('#code').value = roomParam.toUpperCase().slice(0, 6);
else if (params.get('start') === 'solo') begin('solo');
else if (params.get('start') === 'invite') (begin('host'), host());

// ---------- loop ----------
let last = performance.now(), sendT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.mode) {
    let dx = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0);
    let dy = (keys.arrowdown || keys.s ? 1 : 0) - (keys.arrowup || keys.w ? 1 : 0);
    const l = Math.hypot(dx, dy);
    if (l) [dx, dy] = [dx / l, dy / l];
    else if (Math.hypot(joy.x, joy.y) > 0.12) [dx, dy] = [joy.x, joy.y]; // joystick is analog: push further to go faster
    if (dx || dy) {
      me.tx = null;
      me.x += dx * SPEED * dt;
      me.y += dy * SPEED * dt;
    } else moveToward(me, dt);
    clampPos(me);
    if (state.mode === 'solo') botStep(dt);
    else moveToward(them, dt, SPEED * 1.4);
    clampPos(them);
    if (state.holding && state.mode !== 'solo' && dist(me, them) > NEAR * 2) state.holding = false;
    if ((sendT += dt) > 0.066) (sendT = 0), send({ t: 'pos', x: Math.round(me.x), y: Math.round(me.y) });
  }
  for (const a of [me, them]) {
    const moved = Math.abs(a.x - (a.px ?? a.x)) + Math.abs(a.y - (a.py ?? a.y)) > 0.5;
    if (moved !== a.walking) a.el.classList.toggle('walking', (a.walking = moved));
    [a.px, a.py] = [a.x, a.y];
    a.el.style.transform = `translate3d(${a.x}px, ${a.y}px, 0)`;
    a.el.style.zIndex = Math.round(a.y);
  }
  const hl = $('#handline');
  hl.hidden = !state.holding || them.el.hidden;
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
