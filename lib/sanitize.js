// Shared by the API and the browser: AI and peer messages are untrusted, so every item passes through here.
const num = (v, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : (lo + hi) / 2;
};
const text = (s, max) => (typeof s === 'string' ? s.replace(/[<>]/g, '').trim().slice(0, max) : '');
const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function oneEmoji(s) {
  if (typeof s !== 'string') return null;
  const first = seg.segment(s.trim())[Symbol.iterator]().next().value?.segment;
  return first && /\p{Extended_Pictographic}/u.test(first) ? first : null;
}

export function sanitizeItems(list, max = 5) {
  return (Array.isArray(list) ? list : [])
    .slice(0, max)
    .map((it) => {
      const emoji = oneEmoji(it?.emoji);
      return emoji && { emoji, name: text(it.name, 40) || 'something', x: num(it.x, 0.05, 0.95), y: num(it.y, 0.45, 0.95) };
    })
    .filter(Boolean);
}

export function sanitizeImagine(raw) {
  return { say: text(raw?.say, 160), partner_line: text(raw?.partner_line, 100), items: sanitizeItems(raw?.items) };
}

const WORDS = [
  ['cherry', '🌸'], ['blossom', '🌸'], ['tree', '🌳'], ['flower', '🌷'], ['rose', '🌹'], ['sunflower', '🌻'],
  ['bench', '🪑'], ['chair', '🪑'], ['picnic', '🧺'], ['lantern', '🏮'], ['light', '🏮'], ['fire', '🔥'],
  ['cafe', '☕'], ['café', '☕'], ['coffee', '☕'], ['tea', '🍵'], ['cake', '🍰'], ['pizza', '🍕'], ['ice cream', '🍦'],
  ['moon', '🌙'], ['star', '⭐'], ['boat', '⛵'], ['house', '🏡'], ['home', '🏡'], ['tent', '⛺'], ['dog', '🐕'],
  ['cat', '🐈'], ['guitar', '🎸'], ['music', '🎶'], ['book', '📖'], ['balloon', '🎈'], ['rainbow', '🌈'],
  ['snow', '⛄'], ['beach', '🏖️'], ['mountain', '⛰️'], ['firefl', '✨'], ['bike', '🚲'], ['umbrella', '☂️'],
  ['gift', '🎁'], ['swing', '🎠'], ['fountain', '⛲'], ['bird', '🐦'], ['butterfl', '🦋'], ['candle', '🕯️'],
];

// Used when the AI is unreachable, so the game never stops working.
export function fallbackImagine(wish, rand = Math.random) {
  const w = String(wish || '').toLowerCase();
  const found = [...new Set(WORDS.filter(([k]) => w.includes(k)).map(([, e]) => e))].slice(0, 4);
  const emojis = found.length ? found : ['✨', '🌼'];
  const cx = 0.2 + rand() * 0.6;
  const cy = 0.55 + rand() * 0.3;
  const items = emojis.map((emoji, i) => ({
    emoji,
    name: WORDS.find(([, e]) => e === emoji)?.[0] ?? 'a little magic',
    x: cx + (i - (emojis.length - 1) / 2) * 0.07,
    y: cy + (i % 2) * 0.04,
  }));
  return { say: `${String(wish).slice(0, 60)}: done ✨`, partner_line: 'Oh, I love this 💛', items: sanitizeItems(items) };
}

export function fallbackPostcard(log) {
  const count = (k) => log.filter((l) => l.startsWith(k)).length;
  const built = log.filter((l) => l.startsWith('imagined ')).map((l) => l.slice(9)).slice(-3);
  const parts = [];
  if (built.length) parts.push(`you built ${built.join(', ')}`);
  if (count('hug')) parts.push(`shared ${count('hug')} hug${count('hug') > 1 ? 's' : ''}`);
  if (count('kiss')) parts.push(`sent ${count('kiss')} kiss${count('kiss') > 1 ? 'es' : ''}`);
  if (count('hold')) parts.push('walked hand in hand');
  const day = parts.length ? `Today ${parts.join(', ')}.` : 'Today you found each other in the park.';
  return `${day} Then you sat together and watched the stars. Different cities, same sky.`;
}
