// Sky guide: every ~90 s (sooner if you drift apart or hearts drop) the AI reads this session and picks one task.
// One side asks (host, or you when solo) and shares the card, so both see the same task; either of you can complete it.
import { TASKS, isTask, taskDone, sanitizeGuide, fallbackGuide } from '../lib/guide.js';

const $ = (s) => document.querySelector(s);
const hhmm = (tz) => {
  try {
    return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz || undefined });
  } catch {
    return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
};

export function initGuide({ state, me, them, heart, ai, send, dist, NEAR, view, games }) {
  const card = $('#guide');
  if (!card) return null;
  const g = { task: null, line: '', done: [], wait: 25, asking: false, urged: false, apart: 0, start: performance.now(), lastAsk: 0, lastTap: 0 };
  const leads = () => state.mode === 'solo' || state.mode === 'host';

  function show(line, task, done = false) {
    card.hidden = false;
    card.classList.toggle('done', done);
    card.querySelector('.guide-line').textContent = line;
    card.querySelector('.guide-task').textContent = done ? `✓ ${TASKS[task].label}` : TASKS[task].label;
  }

  async function ask() {
    if (g.asking || !leads()) return;
    g.asking = true;
    g.lastAsk = performance.now();
    card.classList.add('thinking');
    const mine = view?.whereAmI?.() || {};
    const hour = new Date().getHours();
    const ctx = {
      recent: state.log.slice(-12), done: g.done, hearts: state.heart, apart: g.apart, near: !them.el.hidden && dist(me, them) < NEAR,
      minutes: (performance.now() - g.start) / 60000, solo: state.mode === 'solo',
      me: { city: mine.city, time: hhmm(), weather: $('#sky-info')?.textContent.split(' · ')[2] || '' },
      them: state.themPlace ? { city: state.themPlace.city, time: hhmm(state.themPlace.tz) } : null,
    };
    let res;
    try {
      res = sanitizeGuide(await ai({ kind: 'guide', ctx }));
    } catch {}
    res ||= fallbackGuide({ done: g.done, apart: g.apart, far: !ctx.near, night: hour >= 20 || hour < 6 });
    card.classList.remove('thinking');
    g.asking = false;
    [g.task, g.line, g.wait] = [res.task, res.line, 90];
    show(res.line, res.task);
    send({ t: 'guide', line: res.line, task: res.task });
  }

  function complete(fromPartner = false) {
    if (!g.task) return;
    const t = g.task;
    g.task = null;
    // hearts only the first time a task is done, so repeating one can't farm them
    if (!g.done.includes(t)) g.done.push(t), heart(8, 'Sky guide');
    g.urged = false;
    show(g.line, t, true);
    if (!fromPartner) send({ t: 'guide-done', task: t });
    g.wait = 12; // the next idea comes soon after a finished one
  }

  card.querySelector('.guide-new').onclick = () => {
    if (performance.now() - g.lastTap < 4000) return;
    g.lastTap = performance.now();
    leads() ? ask() : send({ t: 'guide-ask' });
  };

  return {
    onLog(e) {
      if (g.task && taskDone(g.task, e)) complete();
    },
    share() {
      if (leads() && g.task) send({ t: 'guide', line: g.line, task: g.task });
    },
    onData(m) {
      if (m.t === 'guide') {
        const res = sanitizeGuide(m);
        if (res) [g.task, g.line] = [res.task, res.line], show(res.line, res.task);
      } else if (m.t === 'guide-done' && isTask(m.task)) {
        if (g.task === m.task) complete(true);
      } else if (m.t === 'guide-ask' && leads() && performance.now() - g.lastAsk > 20000) ask(); // the partner's taps cost AI calls: at most one per 20 s
    },
    tick(dt, log) {
      if (!state.mode || state.making) return;
      const together = !them.el.hidden;
      g.apart = together && dist(me, them) > NEAR * 2.5 ? g.apart + dt : 0;
      if (g.task === 'meet' && together && dist(me, them) < NEAR) log('met up');
      if (!leads() || games?.playing()) return; // never interrupt a mini-game: the clock waits until it ends
      g.wait -= dt;
      // drifting apart or low hearts asks once early; it doesn't keep replacing the task you're on
      const urgent = (g.apart > 30 && g.task !== 'meet') || (state.heart < 35 && !['hug', 'hold'].includes(g.task));
      if (urgent && !g.urged && performance.now() - g.lastAsk > 30000) (g.urged = true), (g.wait = 0);
      if (g.wait <= 0 && !g.asking) ask();
    },
  };
}
