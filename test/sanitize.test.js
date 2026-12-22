import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeImagine, fallbackImagine, fallbackPostcard, oneEmoji } from '../lib/sanitize.js';

test('keeps only valid emoji items, clamps positions, caps at 5', () => {
  const out = sanitizeImagine({
    say: '<b>hi</b>',
    items: [
      { emoji: '🌸', name: 'tree', x: 5, y: -1 },
      { emoji: 'abc', name: 'bad' },
      ...Array(10).fill({ emoji: '🏮', name: 'lamp', x: 0.5, y: 0.6 }),
    ],
  });
  assert.equal(out.say, 'bhi/b');
  assert.equal(out.items.length, 4);
  assert.deepEqual(out.items[0], { emoji: '🌸', name: 'tree', x: 0.95, y: 0.68 });
});

test('oneEmoji takes the first emoji only', () => {
  assert.equal(oneEmoji('🧺 picnic'), '🧺');
  assert.equal(oneEmoji('hello'), null);
  assert.equal(oneEmoji(42), null);
});

test('fallback finds wish words and stays in bounds', () => {
  const out = fallbackImagine('a picnic with lanterns', () => 0.5);
  assert.deepEqual(out.items.map((i) => i.emoji), ['🧺', '🏮']);
  for (const i of out.items) assert.ok(i.x >= 0.05 && i.x <= 0.95 && i.y >= 0.68 && i.y <= 0.95);
  assert.equal(fallbackImagine('zzz').items.length, 2);
});

test('fallback postcard uses only real events', () => {
  const t = fallbackPostcard(['imagined a picnic', 'hug', 'hug', 'kiss']);
  assert.match(t, /a picnic/);
  assert.match(t, /2 hugs/);
  assert.match(t, /1 kiss\b/);
  assert.doesNotMatch(t, /hand in hand/);
});
