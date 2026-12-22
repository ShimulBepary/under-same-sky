import { sfx } from './sound.js';
// Mini-games in the 3D park: hide and seek, and "us as animals".
// Both players run the same rules locally; the one who starts a game sends its setup to the other.
const M = 0.05;
const L = (mx, mz) => ({ x: mx / M + 500, y: mz / M + 500 }); // metres → logical units
const $ = (s) => document.querySelector(s);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const SIGN = { x: -3.5, z: -1.2 }; // the games signpost, by the path crossing
export const POND = { x: -13, z: 13, r: 4.5 };
export const FISH = { x: -7.6, z: 13 }; // fishing spot on the pond's east bank
export const SUNSET = { x: -21.5, z: 2 }; // bench on the west edge, facing where the sun goes down
export const SWING = { x: 11, z: -9 }; // swing set (seats at x 10 and 12)
export const SLIDE = { x: 11, z: -14.5, top: 1.66 }; // slide platform; the chute runs toward +z
const SEAT = 10;
const FISHES = [['🐟', 'a carp', 3], ['🐠', 'a goldfish', 4], ['🐡', 'a pufferfish', 6], ['🦐', 'a tiny shrimp', 2], ['👢', 'an old boot', 1]];
const rnd = (a, b) => a + Math.random() * (b - a);
const Lm = (m) => 500 + m / M; // metres -> logical units

// places the AI partner hides (metres, plus height for the tower deck)
const HIDE_SPOTS = [
  { x: -12.6, z: -10.8, h: 0, where: 'inside the cottage' },
  { x: -11, z: -13.6, h: 0, where: 'behind the cottage' },
  { x: -20.6, z: -4.2, h: 0, where: 'behind the big rock' },
  { x: 16.2, z: 4.4, h: 4.7, where: 'up on the lookout tower' },
  { x: 12.4, z: -14.4, h: 0, where: 'beside the slide' },
  { x: -5.6, z: 16.4, h: 0, where: 'behind the tree by the bench' },
];

// Animals that pair for life (plus the meme everyone knows). Tasks are things the real animal does.
const ANIMALS = {
  wolf: {
    name: 'wolves', one: 'wolf', emoji: '🐺', speed: 1.5, jump: 1.15,
    intro: 'Wolf pairs stay together for years and run as a team.',
    tasks: [
      { text: 'Run side by side for 8 seconds', kind: 'together', secs: 8, cond: (c) => c.moving && c.close },
      { text: 'Track the scent to the big rock', kind: 'reach', at: { x: -19, z: -2 }, r: 3 },
      { text: 'Howl at the moon together (Watch the sky)', kind: 'emote', emote: 'sky' },
    ],
  },
  swan: {
    name: 'swans', one: 'swan', emoji: '🦢', speed: 0.9, jump: 0.7,
    intro: 'Swans pick one partner and build a nest together every spring.',
    tasks: [
      { text: 'Swim to the pond together', kind: 'reach', at: POND, r: 4, both: true },
      { text: 'Float side by side for 6 seconds', kind: 'together', secs: 6, cond: (c) => c.close && c.inPond },
      { text: 'Make a heart with your necks (Kiss)', kind: 'emote', emote: 'kiss' },
    ],
  },
  otter: {
    name: 'sea otters', one: 'otter', emoji: '🦦', speed: 1, jump: 0.9,
    intro: 'Sea otters hold paws while they sleep so they do not drift apart.',
    tasks: [
      { text: 'Slide into the pond', kind: 'reach', at: POND, r: 4 },
      { text: 'Hold paws while you float (Hold hands)', kind: 'emote', emote: 'hold' },
      { text: 'Crack a shell on a rock: jump 3 times', kind: 'count', event: 'jump', n: 3 },
    ],
  },
  fox: {
    name: 'foxes', one: 'fox', emoji: '🦊', speed: 1.35, jump: 1.2,
    intro: 'Red fox parents raise their cubs together.',
    tasks: [
      { text: 'Sneak up on the picnic table', kind: 'reach', at: { x: 5, z: 4 }, r: 2.5 },
      { text: 'Pounce in the long grass: jump 3 times', kind: 'count', event: 'jump', n: 3 },
      { text: 'Curl up in a den by the big rock (6 s)', kind: 'together', secs: 6, cond: (c) => c.close && c.near(-19, -3, 3.5) && !c.moving },
    ],
  },
  cat: {
    name: 'cats', one: 'cat', emoji: '🐈', speed: 1.3, jump: 1.25,
    intro: 'Cats climb anything and nap wherever it is warm.',
    tasks: [
      { text: 'Jump up onto the picnic table', kind: 'height', h: 0.7, at: { x: 5, z: 4 }, r: 1.6 },
      { text: 'Climb to the top of the lookout tower', kind: 'height', h: 4.5 },
      { text: 'Nap together by the fire pit for 6 seconds', kind: 'together', secs: 6, cond: (c) => c.close && c.near(-5, 5, 2.5) && !c.moving },
    ],
  },
  caterpillar: {
    name: 'caterpillars', one: 'caterpillar', emoji: '🐛', speed: 0.45, jump: 0.3,
    intro: '"Would you still love me if I was a worm?" Today you find out.',
    tasks: [
      { text: 'Munch leaves: visit 3 different bushes', kind: 'count', event: 'leaf', n: 3 },
      { text: 'Make cocoons side by side (stay still 6 s)', kind: 'together', secs: 6, cond: (c) => c.close && !c.moving },
    ],
    then: 'butterfly',
  },
  butterfly: {
    name: 'butterflies', one: 'butterfly', emoji: '🦋', speed: 1.4, jump: 1, gravity: 0.25,
    intro: 'You came out of your cocoons as butterflies.',
    tasks: [
      { text: 'Flutter up to the tower top', kind: 'height', h: 4.5 },
      { text: 'Dance in the air together', kind: 'emote', emote: 'dance' },
    ],
  },
};
const ROLL = ['wolf', 'fox', 'swan', 'otter', 'cat', 'caterpillar'];
const BUSHES = [[-16, 9], [8, 12], [-8, -16], [14, 16], [-20, 12], [20, -6]];

export function init(c) {
  const { me, them, state, heart, toast, say, send, status, log, dist, view, float } = c;
  const g = { mode: null, t: 0 };
  const panel = $('#games'), quest = $('#quest'), cover = $('#cover');
  // the panel is rebuilt while games run; don't swap its buttons out mid-tap, or the tap never becomes a click
  let pressing = false;
  quest.addEventListener('pointerdown', () => (pressing = true));
  addEventListener('pointerup', () => (pressing = false));
  addEventListener('pointercancel', () => (pressing = false));
  const meM = () => [(me.x - 500) * M, (me.y - 500) * M];
  const near = (a, x, z, r) => Math.hypot((a.x - 500) * M - x, (a.y - 500) * M - z) < r;

  view.addSign(SIGN.x, SIGN.z);
  view.addPond(POND.x, POND.z, POND.r);
  view.addBench?.(SUNSET.x, SUNSET.z, -Math.PI / 2);
  const spot = $('#spot'), spotP = spot.querySelector('p'), spotB = spot.querySelector('button');
  let spotKind = null;
  const SPOTS = [ // [game, where, how close, what you see, button]
    ['fish', FISH, 2.6, 'The pond is full of fish', '🎣 Fish together'],
    ['sunset', SUNSET, 2.8, 'A bench facing the sunset', '🌅 Sit and watch the sunset'],
    ['slide', { x: SLIDE.x, z: SLIDE.z + 3.6 }, 1.3, 'A slide, a little small for grown-ups', '🛝 Go down the slide'], // at the foot of the chute
    ['swing', SWING, 2.8, 'The old swing set', '🌤️ Sit on the swing, get pushed'],
  ];
  spotB.addEventListener('click', () => {
    if (!spotKind) return; // tapped as the button faded out: you already walked away
    if (them.el.hidden) return toast('Your person is not here yet');
    start({ game: spotKind }, true);
  });

  // ---------- corner map ----------
  const map = $('#minimap'), mc = map.getContext('2d');
  function drawMap() {
    const S = map.width, k = S / 68, X = (m) => S / 2 + m * k;
    mc.clearRect(0, 0, S, S);
    mc.fillStyle = '#8fd06a';
    mc.fillRect(0, 0, S, S);
    mc.fillStyle = '#5fae5a'; // hedge
    mc.fillRect(X(-33), X(-33), 66 * k, 2.6 * k);
    mc.fillRect(X(-33), X(30.4), 66 * k, 2.6 * k);
    mc.fillRect(X(-33), X(-33), 2.6 * k, 66 * k);
    mc.fillRect(X(30.4), X(-33), 2.6 * k, 66 * k);
    mc.fillStyle = '#f1dcb4'; // paths
    mc.fillRect(X(-1.2), X(-4.5), 2.4 * k, 27 * k);
    mc.fillRect(X(-12), X(-5.2), 24 * k, 2.4 * k);
    mc.fillStyle = '#5bb8e8'; // pond
    mc.beginPath(); mc.arc(X(POND.x), X(POND.z), POND.r * k, 0, 7); mc.fill();
    mc.fillStyle = '#c26a4a'; // house
    mc.fillRect(X(-14.5), X(-12), 7 * k, 6 * k);
    mc.font = `${S * 0.09}px system-ui`;
    mc.textAlign = 'center';
    mc.textBaseline = 'middle';
    mc.fillStyle = '#f6dfae'; // beach and sea on the west side
    mc.fillRect(0, X(-14), X(-31), 32 * k);
    mc.fillStyle = '#5bb8e8';
    mc.fillRect(0, X(-14), X(-34), 32 * k);
    const label = (t, x, y) => { mc.lineWidth = S * 0.02; mc.strokeStyle = '#fff'; mc.fillStyle = '#2b2140'; mc.strokeText(t, x, y); mc.fillText(t, x, y); };
    mc.font = `800 ${S * 0.052}px system-ui`;
    for (const [t, x, z] of [['House', -11, -13.5], ['Pond', POND.x, POND.z + 6.5], ['Swings', 11, -16], ['Sea', -30, 15]]) label(t, X(x), X(z));
    for (const [e, t, p, dz] of [['🎲', 'Games', SIGN, 3], ['🎣', 'Fishing', FISH, 3], ['🌅', 'Sunset', SUNSET, 3.2]]) {
      mc.font = `${S * 0.085}px system-ui`;
      mc.fillText(e, X(p.x), X(p.z));
      mc.font = `800 ${S * 0.052}px system-ui`;
      label(t, X(p.x), X(p.z + dz));
    }
    const dot = (a, c) => {
      mc.fillStyle = c; mc.strokeStyle = '#fff'; mc.lineWidth = S * 0.018;
      mc.beginPath(); mc.arc(X((a.x - 500) * M), X((a.y - 500) * M), S * 0.035, 0, 7); mc.fill(); mc.stroke();
    };
    if (!them.el.hidden) dot(them, '#4a7cf0');
    dot(me, '#ff4f8b');
  }
  BUSHES.forEach(([x, z]) => view.addBush?.(x, z));

  // ---------- games sign: walk up to it to choose a game ----------
  panel.querySelectorAll('[data-game]').forEach((b) =>
    b.addEventListener('click', () => {
      if (them.el.hidden) return toast('Your person is not here yet');
      start(b.dataset.game === 'hide' ? { game: 'hide', seeker: 'me' } : { game: 'animals', animal: pick(ROLL) }, true);
    }),
  );

  function start(setup, local) {
    if (setup.game === 'animals' ? !Object.hasOwn(ANIMALS, setup.animal) : !['hide', 'fish', 'sunset', 'swing', 'slide'].includes(setup.game)) return;
    end(false);
    if (local) send({ t: 'game', ...setup, seeker: setup.seeker === 'me' ? 'you' : setup.seeker });
    if (setup.game === 'hide') hideStart(setup.seeker === 'me');
    else if (setup.game === 'fish') fishStart();
    else if (setup.game === 'sunset') sunsetStart(local ? -0.45 : 0.45); // the other person takes the other seat
    else if (setup.game === 'swing') swingStart(local ? 'ride' : 'push'); // whoever sits, the other one pushes
    else if (setup.game === 'slide') slideStart();
    else becomeAnimal(setup.animal);
  }

  // ---------- fishing together ----------
  function fishStart() {
    sfx('splash');
    Object.assign(g, { mode: 'fish', t: rnd(2, 5), bite: false, caught: 0, ai: rnd(6, 10) });
    [me.tx, me.ty] = [Lm(FISH.x), Lm(FISH.z - 0.6)];
    if (state.mode === 'solo') [them.tx, them.ty] = [Lm(FISH.x), Lm(FISH.z + 0.8)];
    log('went fishing together');
    render();
  }
  function reel() {
    if (!g.bite) {
      g.t = rnd(2, 5);
      sfx('miss');
      return toast('Too early, the fish swam off');
    }
    const [e, name, n] = pick(FISHES);
    g.bite = false;
    g.t = rnd(2.5, 6);
    g.caught += 1;
    float(e, me.x, me.y - 40, 2);
    sfx('catch');
    heart(n, `caught ${name}`);
    send({ t: 'game', game: 'fish-catch', fish: e, name });
    render();
  }
  function fishTick(real) {
    g.t -= real;
    if (!g.bite && g.t <= 0) {
      Object.assign(g, { bite: true, t: 1.4 });
      sfx('bite');
      float('❗', me.x, me.y - 40, 1);
      render();
    } else if (g.bite && g.t <= 0) {
      Object.assign(g, { bite: false, t: rnd(2, 5) });
      toast('It got away… wait for the next bite');
      render();
    }
    if (state.mode === 'solo' && (g.ai -= real) <= 0) {
      g.ai = rnd(7, 12);
      const [e, name] = pick(FISHES);
      float(e, them.x, them.y - 40, 2);
      toast(`Your partner caught ${name} ${e}`);
    }
  }

  // ---------- swing: one sits, the other pushes ----------
  function swingStart(role) {
    Object.assign(g, { mode: 'swing', role, next: 2.5, pushes: 0 });
    if (role === 'ride') {
      view.swingSeat('me', 0);
      if (state.mode === 'solo') [them.tx, them.ty] = [Lm(SEAT), Lm(SWING.z - 1.3)];
    } else {
      view.swingSeat('them', 0);
      [me.tx, me.ty] = [Lm(SEAT), Lm(SWING.z - 1.3)];
    }
    log('went on the swings');
    render();
  }
  function push(who) {
    view.swingPush(0);
    view.anim(who, 'hug'); // both arms forward
    if (g.pushes++ < 12) heart(1.5);
  }
  function swingTick(real) {
    if (g.role === 'ride') {
      Object.assign(me, { x: Lm(SEAT), y: Lm(SWING.z), vx: 0, vy: 0, tx: null, h: 0, vh: 0 });
      if (state.mode === 'solo' && them.tx == null && (g.next -= real) < 0) {
        push('them');
        g.next = rnd(1.6, 2.4);
        if (Math.random() < 0.3) say(them, pick(['Higher? 😄', 'Hold on tight!', 'Wheee!', 'You look so happy up there']), 1800);
      }
    }
  }
  // ---------- slide: climb up, slide down (the AI partner goes right after you) ----------
  function slideStart() {
    Object.assign(g, { mode: 'slide', sl: [{ a: me, who: 'me', t: 0 }, ...(state.mode === 'solo' ? [{ a: them, who: 'them', t: -1.3 }] : [])] });
    log('went down the slide');
    render();
  }
  function slideTick(real) {
    let done = true;
    for (const s of g.sl) {
      if ((s.t += real) < 0) { done = false; continue; } // waiting for their turn
      const k = Math.min(1, Math.max(0, (s.t - 0.5) / 1.1)), e = k * k; // half a second at the top, then speeding up
      const h = SLIDE.top * (1 - e);
      Object.assign(s.a, { x: Lm(SLIDE.x), y: Lm(SLIDE.z + 0.3 + e * 3.7), h, vh: 0, peak: h, vx: 0, vy: 0, tx: null });
      if (!s.on) (s.on = true), view.anim(s.who, 'slide');
      if (k < 1) done = false;
      else if (!s.off && (s.off = true) && s.who === 'me') heart(3, 'went down the slide');
    }
    if (done) end();
  }

  // ---------- sunset bench: sit together ----------
  function sunsetStart(seat) {
    Object.assign(g, { mode: 'sunset', sat: false, t: 0, seat });
    view.setSunset?.(true);
    [me.x, me.y, me.tx, me.vx, me.vy] = [Lm(SUNSET.x), Lm(SUNSET.z + seat), null, 0, 0]; // straight onto the seat
    if (state.mode === 'solo') [them.x, them.y, them.tx] = [Lm(SUNSET.x), Lm(SUNSET.z + 0.45), null];
    render();
  }
  function sunsetTick(real) {
    if ((g.t += real) < 0.15) return; // let the teleport settle before sitting
    if (!g.sat) {
      g.sat = true;
      sfx('sit');
      heart(10, 'watching the sunset together');
      log('sat together at sunset');
    }
    const still = Math.hypot(me.vx || 0, me.vy || 0) < 1;
    if (still) (view.face?.('me', -Math.PI / 2), view.anim('me', 'sit')); // face west, toward the sunset
    if (state.mode === 'solo') (view.face?.('them', -Math.PI / 2), view.anim('them', 'sit'));
    if (g.sat && Math.hypot(me.x - Lm(SUNSET.x), me.y - Lm(SUNSET.z + g.seat)) > 12) end(); // walked off the bench
  }
  function end(say = true) {
    g.mode = null;
    g.animal = null;
    quest.hidden = true;
    cover.hidden = true;
    them.el.style.opacity = '';
    view.setAnimal('me', null);
    view.setAnimal('them', null);
    view.setPondOpen?.(false);
    view.setSunset?.(false);
    view.swingSeat?.('me', null);
    view.swingSeat?.('them', null);
    me.el.querySelector('.label').textContent = 'You';
    if (say) status(state.mode === 'solo' ? 'Playing with an AI partner' : 'Together 💛');
  }

  // ---------- hide and seek ----------
  const HIDE_SECS = 12, SEEK_SECS = 60;
  function hideStart(iSeek) {
    Object.assign(g, { mode: 'hide', iSeek, phase: 'hide', t: HIDE_SECS, spots: [...HIDE_SPOTS].sort(() => Math.random() - 0.5) });
    log('played hide and seek');
    if (iSeek) {
      cover.hidden = false;
      if (state.mode === 'solo') {
        const s = pick(HIDE_SPOTS); // the AI slips away while your eyes are closed
        Object.assign(them, L(s.x, s.z), { h: s.h, tx: null });
        g.hiddenAt = s.where;
      }
    } else toast(`Hide! Your ${state.mode === 'solo' ? 'AI partner' : 'person'} counts to ${HIDE_SECS}.`);
    them.el.style.opacity = '0'; // no name tag giving the hider away
    render();
  }
  function hideTick(dt) {
    g.t -= dt;
    if (g.phase === 'hide') {
      cover.querySelector('p').textContent = g.iSeek ? `Eyes closed… ${Math.ceil(g.t)}` : '';
      if (g.t <= 0) {
        Object.assign(g, { phase: 'seek', t: SEEK_SECS });
        cover.hidden = true;
        toast(g.iSeek ? 'Ready or not! Go find them.' : 'They are looking for you. Stay hidden!');
      }
    } else if (g.phase === 'seek') {
      const found = dist(me, them) < 45 && Math.abs((me.h || 0) - (them.h || 0)) < 1.5;
      if (g.iSeek && found) return hideOver(true);
      if (!g.iSeek && state.mode === 'solo' && found) return hideOver(true);
      if (g.t <= 0) return hideOver(false);
    }
    const shown = g.phase + Math.ceil(g.t);
    if (shown !== g.shown) (g.shown = shown), render(); // only when the countdown number changes
  }
  function hideOver(found, remote = false) {
    if (!remote) send({ t: 'game', game: 'hide-over', found });
    them.el.style.opacity = '';
    if (found) {
      heart(10, g.iSeek ? 'found you!' : 'you got found');
      say(them, g.iSeek ? 'You found me! 🙈' : 'Gotcha! 💛', 3000);
    } else heart(5, g.iSeek ? `they hid ${g.hiddenAt || 'well'}` : 'best hiding spot ever');
    const swapTo = !g.iSeek;
    g.mode = null;
    quest.hidden = true;
    toast(found ? 'Found! Swap roles in 3 seconds.' : 'Time is up! Swap roles in 3 seconds.');
    if (state.mode === 'solo') setTimeout(() => !g.mode && hideStart(swapTo), 3000);
  }
  // the AI partner searching for you: checks hiding spots one by one
  function aiSeek(dt, moveToward) {
    if (g.phase !== 'seek') return true;
    if (them.tx == null) {
      const s = g.spots.shift() || pick(HIDE_SPOTS);
      Object.assign(them, { tx: L(s.x, s.z).x, ty: L(s.x, s.z).y });
      if (Math.random() < 0.4) say(them, pick(['Are you in here?', 'I can hear you giggling…', 'Hmm, not here…']), 2000);
    }
    moveToward(them, dt, 90 * 1.1);
    if (dist(me, them) < 70) [them.tx, them.ty] = [me.x, me.y]; // close enough to spot you
    return true;
  }

  // ---------- us as animals ----------
  function becomeAnimal(id) {
    const a = ANIMALS[id];
    Object.assign(g, { mode: 'animals', animal: id, done: a.tasks.map(() => false), prog: a.tasks.map(() => 0), seen: new Set() });
    view.setAnimal('me', id);
    view.setAnimal('them', id);
    view.setPondOpen?.(['swan', 'otter', 'fox', 'wolf', 'cat', 'caterpillar', 'butterfly'].includes(id)); // animals may swim
    me.el.querySelector('.label').textContent = `You · ${a.one}`;
    log(`became ${a.name}`);
    toast(`${a.emoji} You are both ${a.name}! ${a.intro}`);
    say(them, pick(['Would you still love me like this?', 'Look at us! 🥹', 'Okay this is the best day ever']), 3500);
    render();
  }
  function animalTick(dt, ctx) {
    const a = ANIMALS[g.animal];
    a.tasks.forEach((t, i) => {
      if (g.done[i]) return;
      let ok = false;
      if (t.kind === 'reach') ok = near(me, t.at.x, t.at.z, t.r) && (!t.both || near(them, t.at.x, t.at.z, t.r));
      else if (t.kind === 'height') ok = (me.h || 0) >= t.h && (!t.at || near(me, t.at.x, t.at.z, t.r));
      else if (t.kind === 'together') ok = t.cond(ctx) && (g.prog[i] += dt) >= t.secs;
      else if (t.kind === 'count') ok = g.prog[i] >= t.n;
      if (ok) complete(i);
    });
    // caterpillars "munch" a bush when they reach it
    if (g.animal === 'caterpillar') BUSHES.forEach(([x, z], k) => near(me, x, z, 1.8) && !g.seen.has(k) && (g.seen.add(k), event('leaf')));
  }
  function complete(i) {
    const a = ANIMALS[g.animal];
    g.done[i] = true;
    heart(8, a.tasks[i].text.split(' (')[0].toLowerCase());
    log(`as ${a.name}: ${a.tasks[i].text.split(' (')[0].toLowerCase()}`);
    render();
    if (g.done.every(Boolean)) {
      if (a.then) return setTimeout(() => becomeAnimal(a.then), 1500);
      toast(`${a.emoji} You finished the day as ${a.name}. Pick another game at the sign.`);
      setTimeout(() => end(), 4000);
    }
  }
  function event(kind, arg) {
    if (g.mode !== 'animals') return;
    ANIMALS[g.animal].tasks.forEach((t, i) => {
      if (g.done[i]) return;
      if (t.kind === 'emote' && kind === 'emote' && arg === t.emote) complete(i);
      if (t.kind === 'count' && t.event === kind) (g.prog[i] += 1), render();
    });
  }

  // ---------- panel text ----------
  function render() {
    quest.hidden = !g.mode;
    if (pressing && g.mode) return; // mid-tap: keep the button under the finger; the next tick catches up
    if (g.mode === 'hide') {
      quest.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = g.iSeek ? '🙈 You are seeking' : '🫣 You are hiding';
      const p = document.createElement('p');
      p.textContent = g.phase === 'hide' ? (g.iSeek ? 'Eyes closed…' : `Hide! ${Math.ceil(g.t)} s`) : `${Math.ceil(g.t)} s left`;
      quest.append(h, p, endBtn());
    } else if (g.mode === 'fish') {
      quest.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = g.bite ? '❗ A bite!' : '🎣 Fishing together';
      const p = document.createElement('p');
      p.textContent = g.bite ? 'Reel it in, quick!' : `Wait for a bite… ${g.caught} caught`;
      const b = document.createElement('button');
      b.textContent = g.bite ? '🎣 Reel in!' : '🎣 Reel in';
      b.className = g.bite ? 'bite' : '';
      b.onclick = reel;
      quest.append(h, p, b, endBtn());
    } else if (g.mode === 'sunset') {
      quest.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = '🌅 Sunset bench';
      const p = document.createElement('p');
      p.textContent = 'Sitting together, looking west where the sun goes down. Walk away to stand up.';
      quest.append(h, p, endBtn());
    } else if (g.mode === 'swing' || g.mode === 'slide') {
      quest.innerHTML = '';
      const h = document.createElement('h3'), p = document.createElement('p');
      if (g.mode === 'slide') [h.textContent, p.textContent] = ['🛝 Wheee!', 'Down the slide you go.'];
      else if (g.role === 'ride') [h.textContent, p.textContent] = ['🌤️ On the swing', state.mode === 'solo' ? 'Your partner is pushing you. Stop to get off.' : 'Wait for your person to push you. Stop to get off.'];
      else [h.textContent, p.textContent] = ['🫸 Push your person', 'Stand behind the swing and push. More pushes, higher swing.'];
      quest.append(h, p);
      if (g.mode === 'swing' && g.role === 'push') {
        const b = document.createElement('button');
        b.textContent = '🫸 Push!';
        b.onclick = () => (push('me'), send({ t: 'game', game: 'swing-push' }));
        quest.append(b);
      }
      quest.append(endBtn());
    } else if (g.mode === 'animals') {
      const a = ANIMALS[g.animal];
      quest.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = `${a.emoji} You are ${a.name}`;
      const ul = document.createElement('ul');
      a.tasks.forEach((t, i) => {
        const li = document.createElement('li');
        li.textContent = t.text + (t.kind === 'count' && !g.done[i] ? ` (${g.prog[i]}/${t.n})` : '');
        li.className = g.done[i] ? 'done' : '';
        ul.append(li);
      });
      quest.append(h, ul, endBtn());
    }
  }
  function endBtn() {
    const b = document.createElement('button');
    b.textContent = 'Stop game';
    b.onclick = () => (send({ t: 'game', game: 'stop' }), end());
    return b;
  }

  let renderT = 0, mapT = 1, lastM = meM(), lastT = performance.now();
  return {
    tick(dt) {
      const [mx, mz] = meM();
      panel.hidden = !!g.mode || Math.hypot(mx - SIGN.x, mz - SIGN.z) > 2.6;
      const at = SPOTS.find(([, p, r]) => Math.hypot(mx - p.x, mz - p.z) < r);
      spot.hidden = !!g.mode || !at;
      if (!at) spotKind = null;
      else if (spotKind !== at[0]) [spotKind, spotP.textContent, spotB.textContent] = [at[0], at[3], at[4]];
      map.hidden = g.mode === 'hide'; // no map in hide and seek: no peeking
      if (!map.hidden && (mapT += dt) > 0.1) (mapT = 0), drawMap();
      const moving = Math.hypot(mx - lastM[0], mz - lastM[1]) > 0.001;
      lastM = [mx, mz];
      const now = performance.now(), real = Math.min(1, (now - lastT) / 1000); // timers follow the clock, not the frame rate
      lastT = now;
      if (g.mode === 'hide') hideTick(real);
      else if (g.mode === 'fish') fishTick(real);
      else if (g.mode === 'sunset') sunsetTick(real);
      else if (g.mode === 'swing') swingTick(real);
      else if (g.mode === 'slide') slideTick(real);
      else if (g.mode === 'animals') {
        animalTick(dt, {
          close: dist(me, them) < 50,
          inPond: near(me, POND.x, POND.z, POND.r) && near(them, POND.x, POND.z, POND.r),
          moving,
          near: (x, z, r) => near(me, x, z, r) && near(them, x, z, r),
        });
        if ((renderT += dt) > 0.5) (renderT = 0), render();
      }
    },
    event,
    frozen: () => (g.mode === 'hide' && g.iSeek && g.phase === 'hide') || (g.mode === 'swing' && g.role === 'ride') || g.mode === 'slide',
    speedMul: () => (g.animal ? ANIMALS[g.animal].speed : 1),
    jumpMul: () => (g.animal ? ANIMALS[g.animal].jump : 1),
    playing: () => !!g.mode,
    swims: () => ['swan', 'otter', 'fox', 'wolf', 'cat', 'caterpillar', 'butterfly'].includes(g.animal),
    gravityMul: () => (g.animal ? ANIMALS[g.animal].gravity ?? 1 : 1),
    // returns true when the game drives the AI partner this frame
    bot(dt, moveToward) {
      if (g.mode === 'hide') return g.iSeek ? true : aiSeek(dt, moveToward);
      if (g.mode === 'fish' || g.mode === 'sunset' || g.mode === 'swing' || g.mode === 'slide') return moveToward(them, dt), true;
      if (g.mode === 'animals') {
        // the AI animal sticks close to you so "together" tasks work
        [them.tx, them.ty] = [me.x + 35, me.y + 10];
        moveToward(them, dt, 90 * ANIMALS[g.animal].speed * 1.1);
        them.h = Math.max(them.h || 0, 0);
        return true;
      }
      return false;
    },
    onData(m) {
      if (m.game === 'hide') start({ game: 'hide', seeker: m.seeker === 'you' ? 'me' : 'them' }, false);
      else if (m.game === 'animals') start({ game: 'animals', animal: m.animal }, false);
      else if (m.game === 'hide-over' && g.mode === 'hide') hideOver(!!m.found, true);
      else if (m.game === 'fish' || m.game === 'sunset' || m.game === 'swing') start({ game: m.game }, false);
      else if (m.game === 'swing-push' && g.mode === 'swing') push('them');
      else if (m.game === 'fish-catch' && g.mode === 'fish') toast(`Your person caught ${String(m.name).slice(0, 30)} ${String(m.fish).slice(0, 4)}`);
      else if (m.game === 'stop') end();
    },
  };
}
