// Mini-games in the 3D park: hide and seek, and "us as animals".
// Both players run the same rules locally; the one who starts a game sends its setup to the other.
const M = 0.05;
const L = (mx, mz) => ({ x: mx / M + 500, y: mz / M + 500 }); // metres → logical units
const $ = (s) => document.querySelector(s);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const SIGN = { x: -3.5, z: -1.2 }; // the games signpost, by the path crossing
export const POND = { x: -13, z: 13, r: 4.5 };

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
  const { me, them, state, heart, toast, say, send, status, log, dist, view } = c;
  const g = { mode: null, t: 0 };
  const panel = $('#games'), quest = $('#quest'), cover = $('#cover');
  const meM = () => [(me.x - 500) * M, (me.y - 500) * M];
  const near = (a, x, z, r) => Math.hypot((a.x - 500) * M - x, (a.y - 500) * M - z) < r;

  view.addSign(SIGN.x, SIGN.z);
  view.addPond(POND.x, POND.z, POND.r);
  BUSHES.forEach(([x, z]) => view.addBush?.(x, z));

  // ---------- games sign: walk up to it to choose a game ----------
  panel.querySelectorAll('[data-game]').forEach((b) =>
    b.addEventListener('click', () => {
      if (them.el.hidden) return toast('Your person is not here yet');
      start(b.dataset.game === 'hide' ? { game: 'hide', seeker: 'me' } : { game: 'animals', animal: pick(ROLL) }, true);
    }),
  );

  function start(setup, local) {
    end(false);
    if (local) send({ t: 'game', ...setup, seeker: setup.seeker === 'me' ? 'you' : setup.seeker });
    if (setup.game === 'hide') hideStart(setup.seeker === 'me');
    else becomeAnimal(setup.animal);
  }
  function end(say = true) {
    g.mode = null;
    g.animal = null;
    quest.hidden = true;
    cover.hidden = true;
    them.el.style.opacity = '';
    view.setAnimal('me', null);
    view.setAnimal('them', null);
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
    render();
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
    if (g.mode === 'hide') {
      quest.innerHTML = '';
      const h = document.createElement('h3');
      h.textContent = g.iSeek ? '🙈 You are seeking' : '🫣 You are hiding';
      const p = document.createElement('p');
      p.textContent = g.phase === 'hide' ? (g.iSeek ? 'Eyes closed…' : `Hide! ${Math.ceil(g.t)} s`) : `${Math.ceil(g.t)} s left`;
      quest.append(h, p, endBtn());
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

  let renderT = 0, lastM = meM(), lastT = performance.now();
  return {
    tick(dt) {
      const [mx, mz] = meM();
      panel.hidden = !!g.mode || Math.hypot(mx - SIGN.x, mz - SIGN.z) > 2.6;
      const moving = Math.hypot(mx - lastM[0], mz - lastM[1]) > 0.001;
      lastM = [mx, mz];
      const now = performance.now(), real = Math.min(1, (now - lastT) / 1000); // timers follow the clock, not the frame rate
      lastT = now;
      if (g.mode === 'hide') hideTick(real);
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
    frozen: () => g.mode === 'hide' && g.iSeek && g.phase === 'hide',
    speedMul: () => (g.animal ? ANIMALS[g.animal].speed : 1),
    jumpMul: () => (g.animal ? ANIMALS[g.animal].jump : 1),
    gravityMul: () => (g.animal ? ANIMALS[g.animal].gravity ?? 1 : 1),
    // returns true when the game drives the AI partner this frame
    bot(dt, moveToward) {
      if (g.mode === 'hide') return g.iSeek ? true : aiSeek(dt, moveToward);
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
      else if (m.game === 'animals' && ANIMALS[m.animal]) start({ game: 'animals', animal: m.animal }, false);
      else if (m.game === 'hide-over' && g.mode === 'hide') hideOver(!!m.found, true);
      else if (m.game === 'stop') end();
    },
  };
}
