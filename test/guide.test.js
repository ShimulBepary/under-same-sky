import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeGuide, taskDone, fallbackGuide } from '../lib/guide.js';

test('sanitizeGuide keeps only known tasks and strips markup', () => {
  assert.deepEqual(sanitizeGuide({ line: 'Go <b>fish</b>', task: 'fish' }), { line: 'Go bfish/b', task: 'fish' });
  assert.equal(sanitizeGuide({ line: 'hi', task: 'rm -rf' }), null);
  assert.equal(sanitizeGuide({ task: 'hug' }), null);
  assert.equal(sanitizeGuide({ line: 'x', task: 'constructor' }), null);
  assert.equal(sanitizeGuide({ line: 'x', task: '__proto__' }), null);
});

test('taskDone matches the game log lines', () => {
  assert.ok(taskDone('sunset', 'sat together at sunset'));
  assert.ok(taskDone('stars', 'watched the stars together'));
  assert.ok(taskDone('hug', 'hug'));
  assert.ok(!taskDone('hug', 'hold'));
  assert.ok(!taskDone('swing', 'imagined a slide by the lake'));
  assert.ok(!taskDone('constructor', 'hug'));
});

test('fallbackGuide reacts to the session', () => {
  assert.equal(fallbackGuide({ apart: 60 }).task, 'meet');
  assert.equal(fallbackGuide({ far: true }).task, 'meet');
  assert.equal(fallbackGuide({ done: ['hug'] }).task, 'sunset');
  assert.equal(fallbackGuide({ night: true }).task, 'stars');
});
