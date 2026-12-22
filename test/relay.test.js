import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePackets, readPublish } from '../src/relay.js';

// a PUBLISH of 200 bytes needs a 2-byte length, the case most likely to go wrong
const topic = 'samesky/v1/abc';
const payload = new Uint8Array(200).fill(7);
const body = [0, topic.length, ...new TextEncoder().encode(topic), ...payload];
const len = body.length; // 216 → 0xd8 0x01
const pub = new Uint8Array([0x30, (len % 128) | 128, len >> 7, ...body]);

test('parses a PUBLISH split across chunks and joined with a PINGRESP', () => {
  const joined = new Uint8Array([0xd0, 0, ...pub]);
  const a = parsePackets(joined.slice(0, 50));
  assert.equal(a.out.length, 1);
  assert.equal(a.out[0].type, 13);
  const rest = new Uint8Array([...a.rest, ...joined.slice(50)]);
  const b = parsePackets(rest);
  assert.equal(b.out.length, 1);
  assert.equal(b.rest.length, 0);
  const p = readPublish(b.out[0].body);
  assert.equal(p.topic, topic);
  assert.deepEqual(p.payload, payload);
});
