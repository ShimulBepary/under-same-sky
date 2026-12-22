// Free fallback when two players can't reach each other directly (different networks, mobile data):
// game messages go through a free public MQTT broker over a normal secure websocket, encrypted with the room code.
// shortcut: public brokers have no uptime promise; if they prove flaky, run our own broker or add a paid TURN relay.
const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const enc = new TextEncoder(),
  dec = new TextDecoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

// --- the few MQTT 3.1.1 packets we need ---
const varint = (n) => {
  const o = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n) b |= 128;
    o.push(b);
  } while (n);
  return o;
};
const str = (s) => {
  const b = enc.encode(s);
  return [b.length >> 8, b.length & 255, ...b];
};
const packet = (type, body) => new Uint8Array([type, ...varint(body.length), ...body]);
const connectPkt = (id) => packet(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str(id)]); // clean session, 30 s keep-alive
const subscribePkt = (topic) => packet(0x82, [0, 1, ...str(topic), 0]);
const publishPkt = (topic, payload) => packet(0x30, [...str(topic), ...payload]);
// split a websocket chunk into whole packets: [{ type, body }]
export function parsePackets(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    let len = 0,
      mul = 1,
      j = i + 1;
    for (;;) {
      if (j >= buf.length) return { out, rest: buf.slice(i) };
      const b = buf[j++];
      len += (b & 127) * mul;
      mul *= 128;
      if (!(b & 128)) break;
    }
    if (j + len > buf.length) return { out, rest: buf.slice(i) };
    out.push({ type: buf[i] >> 4, body: buf.slice(j, j + len) });
    i = j + len;
  }
  return { out, rest: new Uint8Array(0) };
}
export function readPublish(body) {
  const n = (body[0] << 8) | body[1];
  return { topic: dec.decode(body.slice(2, 2 + n)), payload: body.slice(2 + n) };
}

// --- encryption: key and topic come from one slow hash of the room code, so reading the topic
// on the public broker doesn't let anyone cheaply guess the code (it would take ~1e9 slow hashes) ---
async function keys(code) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode('samesky-relay-v2'), iterations: 150000, hash: 'SHA-512' }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, topic: 'samesky/v2/' + hex(bits.slice(32)) };
}
// one id per page load, so a reconnecting player is still recognised as the same partner
const me = 'ss' + hex(crypto.getRandomValues(new Uint8Array(8)));
let n = 0; // message counter, also kept across reconnects

function connectTo(url, id, topic, timeout = 3500) {
  return new Promise((ok, fail) => {
    const ws = new WebSocket(url, 'mqtt');
    ws.binaryType = 'arraybuffer';
    const t = setTimeout(() => (ws.close(), fail(new Error('timeout'))), timeout);
    ws.onerror = () => (clearTimeout(t), fail(new Error('ws error')));
    ws.onopen = () => ws.send(connectPkt(id));
    ws.onmessage = (e) => {
      const p = parsePackets(new Uint8Array(e.data)).out[0];
      if (p?.type !== 2) return; // wait for CONNACK
      clearTimeout(t);
      if (p.body[1] !== 0) return (ws.close(), fail(new Error('refused')));
      ws.send(subscribePkt(topic));
      ws.onerror = null;
      ok(ws);
    };
  });
}

// openRelay(code, onMessage) → { send, prepare, sendRaw, ready, close }. onMessage(m, from) gets the other player's messages.
// It keeps a connection to every broker, retrying each one that fails or drops, and publishes to all live ones,
// so two players always meet on whichever brokers are up; the duplicate copies are dropped by message number.
export async function openRelay(code, onMessage) {
  const { key, topic } = await keys(code);
  const socks = new Set();
  let closed = false,
    inQ = Promise.resolve(),
    outQ = Promise.resolve(); // queues keep message order
  const got = new Map(); // per sender: { max, seen } to drop copies and replays
  const fresh = (f, k) => {
    const g = got.get(f) ?? got.set(f, { max: 0, seen: new Set() }).get(f);
    if (g.seen.has(k) || k < g.max - 2000) return false;
    g.seen.add(k);
    if (g.seen.size > 4000) g.seen = new Set([...g.seen].filter((x) => x > g.max - 2000));
    g.max = Math.max(g.max, k);
    return true;
  };
  const receive = (payload) =>
    (inQ = inQ.then(async () => {
      try {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, key, payload.slice(12));
        const { f, n: k, m } = JSON.parse(dec.decode(plain));
        if (f === me || typeof f !== 'string' || !Number.isSafeInteger(k) || !fresh(f, k)) return;
        onMessage(m, f);
      } catch {
        /* not ours or tampered: ignore */
      }
    }));
  const keep = (url) => {
    if (closed) return;
    connectTo(url, me, topic).then(
      (ws) => {
        if (closed) return ws.close();
        socks.add(ws);
        let rest = new Uint8Array(0);
        ws.onmessage = (e) => {
          const buf = new Uint8Array(rest.length + e.data.byteLength);
          buf.set(rest);
          buf.set(new Uint8Array(e.data), rest.length);
          const r = parsePackets(buf);
          rest = r.rest;
          for (const p of r.out) if (p.type === 3) receive(readPublish(p.body).payload);
        };
        ws.onclose = () => (socks.delete(ws), setTimeout(() => keep(url), 5000));
      },
      () => setTimeout(() => keep(url), 8000),
    );
  };
  BROKERS.forEach(keep);
  const live = () => [...socks].filter((w) => w.readyState === 1);
  const ping = setInterval(() => live().forEach((w) => w.send(new Uint8Array([0xc0, 0]))), 20000);
  const seal = async (m, k) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify({ f: me, n: k, m }))));
    const payload = new Uint8Array(12 + ct.length);
    payload.set(iv);
    payload.set(ct, 12);
    return publishPkt(topic, payload);
  };
  const sendRaw = (pkt) => live().forEach((w) => w.send(pkt));
  return {
    send(m) {
      const k = ++n;
      outQ = outQ.then(async () => sendRaw(await seal(m, k)));
    },
    // sealed ahead of time (with its own number) and sent synchronously, for pagehide when there is no time to encrypt
    prepare: (m) => seal(m, ++n),
    sendRaw,
    ready: () => live().length > 0,
    close() {
      closed = true;
      clearInterval(ping);
      for (const w of socks) {
        if (w.readyState === 1) w.send(new Uint8Array([0xe0, 0])); // DISCONNECT
        w.onclose = null;
        w.close();
      }
    },
  };
}
