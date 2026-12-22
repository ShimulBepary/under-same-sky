// Sky guide: the AI picks ONE next thing for the couple to do, from tasks the game can check itself.
// Shared by the API (cleaning AI output) and the browser (checking a task was done, offline fallback).
const text = (s, max) => (typeof s === 'string' ? s.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');

// id → what the player sees, and the game-log line that proves it happened
export const TASKS = {
  meet: { label: 'Walk over to each other', done: /^met up$/ },
  hug: { label: 'Hug', done: /^hug$/ },
  hold: { label: 'Hold hands', done: /^hold$/ },
  kiss: { label: 'Kiss on the cheek', done: /^kiss$/ },
  dance: { label: 'Dance together', done: /^dance$/ },
  chat: { label: 'Send a message in 💬 Chat', done: /^chatted$/ },
  sunset: { label: 'Sit at the sunset bench by the sea', done: /^sat together at sunset$/ },
  fish: { label: 'Go fishing at the pond', done: /^went fishing together$/ },
  swing: { label: 'Try the swings or the slide', done: /^went (on the swings|down the slide)$/ },
  hide: { label: 'Play hide and seek', done: /^played hide and seek$/ },
  animals: { label: 'Play Us as animals', done: /^became / },
  imagine: { label: 'Imagine something for the park', done: /^imagined / },
  flower: { label: 'Pick a flower and give it', done: /^gave a flower$/ },
  lie: { label: 'Lie on the grass together', done: /^lay down$/ },
  stars: { label: 'Press 🌙 Watch the sky', done: /^watched the stars together$/ },
};

// own keys only: a peer could send '__proto__' or 'constructor'
export const isTask = (id) => typeof id === 'string' && Object.hasOwn(TASKS, id);
export const taskDone = (id, event) => isTask(id) && typeof event === 'string' && TASKS[id].done.test(event);

export function sanitizeGuide(raw) {
  const task = isTask(raw?.task) ? raw.task : null;
  const line = text(raw?.line, 160);
  return line && task ? { line, task } : null;
}

// Offline / AI-down fallback: still reads the session, just with written lines.
const LINES = {
  meet: 'You two are far apart. Walk over to each other first.',
  hug: 'A hug says hello better than words. Go give one.',
  hold: 'Hold hands and take a slow walk around the park.',
  kiss: 'A small kiss on the cheek, just because.',
  dance: 'Nobody is watching. Dance for a moment.',
  chat: 'Tell your person one good thing about your day.',
  sunset: 'Sit together at the bench by the sea and watch the sun go down.',
  fish: 'Fish side by side at the pond. Quiet time counts too.',
  swing: 'Be kids for a minute: swings or slide?',
  hide: 'Play hide and seek. Whoever is found owes a hug.',
  animals: 'Turn into a pair of animals and try their little tasks.',
  imagine: 'Imagine something you would love to share, and add it to the park.',
  stars: 'Look up together. Press Watch the sky.',
  flower: 'Pick a flower from the meadow and give it to your person.',
  lie: 'Lie down on the grass next to each other and watch the clouds.',
};
export function fallbackGuide({ done = [], apart = 0, far = false, night = false } = {}) {
  const order = far || apart > 25 ? ['meet'] : [];
  order.push(...(night ? ['stars', 'hug', 'chat'] : ['hug', 'sunset', 'fish', 'chat']), 'flower', 'hold', 'lie', 'swing', 'hide', 'imagine', 'animals', 'dance', 'kiss', 'stars');
  const task = order.find((t) => !done.includes(t)) ?? 'hug';
  return { line: LINES[task], task };
}
