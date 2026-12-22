import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeLook, DEFAULTS } from '../lib/look.js';

test('garbage becomes the default him look', () => {
  assert.deepEqual(sanitizeLook(null), DEFAULTS.him);
  assert.deepEqual(sanitizeLook({ body: 'her' }), DEFAULTS.her);
});

test('keeps valid choices, drops bad ones', () => {
  const l = sanitizeLook({ body: 'her', skin: 4, hair: 'buns', hairColor: 99, beard: true, top: '<script>', height: 5, extra: 'x' });
  assert.equal(l.skin, 4);
  assert.equal(l.hair, 'buns');
  assert.equal(l.hairColor, DEFAULTS.her.hairColor);
  assert.equal(l.beard, false); // beards only on the him body
  assert.equal(l.top, DEFAULTS.her.top);
  assert.equal(l.height, 1.06);
  assert.equal('extra' in l, false);
});

test('hair must fit the body', () => {
  assert.equal(sanitizeLook({ body: 'him', hair: 'buns' }).hair, DEFAULTS.him.hair);
});
