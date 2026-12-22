// Sound for the park, all made live with Web Audio (no files to load):
// sea waves that swell with the foam, a soft breeze, birdsong, footsteps, a warm chord at sunset,
// and small effects for fishing and hearts. Starts on the first tap or key, since browsers block audio before that.
const KEY = 'samesky.mute';
let ctx, master, noise, waves, wind, pad, t = 0, nextBird = 1.5, stepT = 0;

const rnd = (a, b) => a + Math.random() * (b - a);
export const isMuted = () => localStorage.getItem(KEY) === '1';

function loop(type, freq, q) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  Object.assign(f, { type });
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = 0;
  s.connect(f).connect(g).connect(master);
  s.start(0, rnd(0, 2));
  return { f, g };
}

export function startSound() {
  if (ctx) return ctx.state === 'suspended' && ctx.resume();
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = isMuted() ? 0 : 0.9;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noise.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) d[i] = (last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02) * 3.5; // soft brown noise, like surf
  waves = loop('lowpass', 500, 0.7);
  wind = loop('bandpass', 700, 0.4);
  pad = ctx.createGain();
  pad.gain.value = 0;
  pad.connect(master);
  for (const hz of [220, 277.2, 329.6, 440]) { // A major, soft and warm
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = hz;
    o.detune.value = rnd(-6, 6);
    o.connect(pad);
    o.start();
  }
}

export function toggleMute() {
  const m = !isMuted();
  localStorage.setItem(KEY, m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.1);
  return m;
}

function tone(hz, at, len, vol, type = 'sine', to) {
  const o = ctx.createOscillator(), g = ctx.createGain(), n = ctx.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(hz, n);
  if (to) o.frequency.exponentialRampToValueAtTime(to, n + len);
  g.gain.setValueAtTime(0, n);
  g.gain.linearRampToValueAtTime(vol, n + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, n + len);
  o.connect(g).connect(master);
  o.start(n);
  o.stop(n + len + 0.05);
}

function burst(type, freq, len, vol, at = 0) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), n = ctx.currentTime + at;
  s.buffer = noise;
  Object.assign(f, { type });
  f.frequency.value = freq;
  g.gain.setValueAtTime(vol, n);
  g.gain.exponentialRampToValueAtTime(0.0001, n + len);
  s.connect(f).connect(g).connect(master);
  s.start(n, rnd(0, 2), len + 0.05);
}

function chirp() {
  const base = rnd(2400, 3600), n = 2 + Math.floor(rnd(0, 4));
  for (let i = 0; i < n; i++) tone(base * rnd(0.9, 1.1), i * rnd(0.09, 0.14), 0.07, 0.025, 'sine', base * rnd(1.2, 1.5));
}

// called every frame: sea = metres from the waterline, moving = my character walking
export function tickSound(dt, { sea, moving, sunset, night }) {
  if (!ctx || ctx.state !== 'running') return;
  t += dt;
  const now = ctx.currentTime, near = Math.max(0, 1 - sea / 34);
  const swell = 0.5 + 0.5 * Math.sin(t * 0.9); // same rhythm as the foam on the sand
  waves.g.gain.setTargetAtTime(0.02 + near * near * 0.5 * (0.35 + 0.65 * swell), now, 0.2);
  waves.f.frequency.setTargetAtTime(280 + 700 * swell * near, now, 0.2);
  wind.g.gain.setTargetAtTime(0.018 + 0.012 * Math.sin(t * 0.27), now, 0.5);
  pad.gain.setTargetAtTime(sunset * 0.022, now, 0.8);
  if ((nextBird -= dt) < 0) {
    nextBird = night ? rnd(6, 12) : rnd(1.5, 5);
    if (night) tone(1800, 0, 0.5, 0.012, 'sine', 1700); // a quiet night bird
    else chirp();
  }
  if (moving && (stepT -= dt) < 0) {
    stepT = 0.33;
    burst(sea < 9 ? 'lowpass' : 'bandpass', sea < 9 ? 600 : 1300, 0.07, sea < 9 ? 0.12 : 0.06); // sand crunches, grass swishes
  } else if (!moving) stepT = 0.05;
}

export function sfx(kind) {
  if (!ctx || ctx.state !== 'running') return;
  if (kind === 'splash') (burst('bandpass', 1400, 0.45, 0.25), tone(600, 0, 0.12, 0.05, 'sine', 220));
  else if (kind === 'bite') (tone(880, 0, 0.09, 0.08, 'triangle'), tone(1175, 0.11, 0.12, 0.08, 'triangle'), burst('bandpass', 1800, 0.2, 0.12));
  else if (kind === 'catch') [523, 659, 784, 1047].forEach((hz, i) => tone(hz, i * 0.08, 0.35, 0.07, 'triangle'));
  else if (kind === 'miss') tone(392, 0, 0.3, 0.05, 'triangle', 262);
  else if (kind === 'heart') (tone(1319, 0, 0.5, 0.04), tone(1760, 0.06, 0.5, 0.03));
  else if (kind === 'sit') [440, 554, 659].forEach((hz, i) => tone(hz, i * 0.12, 1.2, 0.035));
}
