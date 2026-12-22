import { sanitizeImagine } from '../lib/sanitize.js';
import { TASKS, sanitizeGuide } from '../lib/guide.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';

const IMAGINE = `You build things inside "Under Same Sky", a cosy 2D park shared by two people who live far apart.
The player types a wish. Turn it into 1 to 5 objects placed in the park.
Reply with JSON only: {"say": string, "partner_line": string, "items": [{"emoji": string, "name": string, "x": number, "y": number}]}
- emoji: exactly one emoji that looks like the object.
- name: 1 to 4 words.
- x from 0.05 (left) to 0.95 (right). y from 0.68 (far, near the horizon) to 0.95 (front). Keep related objects close together and avoid the objects already there.
- say: one warm sentence, at most 20 words, about what appeared.
- partner_line: what their partner says when they see it, at most 12 words, casual and kind.
- Keep it wholesome. If the wish is sexual, violent or hateful, return an empty items list and a gentle "say" that suggests something cosy instead.`;

const POSTCARD = `Write a short postcard (2 or 3 sentences, at most 55 words) to two people who live far apart, about the date they just had together in Under Same Sky, a small shared park.
Use only the real events listed below and invent nothing. Address them as "you two". Warm and simple, no clichés.
Reply with JSON only: {"text": string}
Events:`;

const GUIDE = `You are the Sky guide in "Under Same Sky", a small 3D park where two people who live far apart spend time together online.
Read what they have done this session and their real-world context, then suggest the ONE next thing that would bring them closer right now.
Rules:
- Pick exactly one task id from this list (anything else is rejected): ${Object.entries(TASKS).map(([id, t]) => `${id} (${t.label})`).join(', ')}.
- Prefer something they have not done yet. Never repeat a task from "done" unless everything is done.
- Use the context: hug, hold, kiss and dance need them standing close; if they are not close, pick meet first; late evening or night for either of them suits quiet things (stars, sunset, chat); low hearts need closeness (hug, hold); if one of them is alone with an AI partner, still talk to "you two".
- If their local times differ a lot, mention it kindly (for example that it is late for one of them).
- line: one warm, specific sentence (at most 22 words), addressed to "you two", that says what to do and why it fits this moment. No clichés, no emojis spam (at most one emoji).
Reply with JSON only: {"line": string, "task": string}
Session:`;

const list = (v, n, len) => (Array.isArray(v) ? v : []).filter((s) => typeof s === 'string').slice(-n).map((s) => s.slice(0, len));

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: 'AI not configured' });

  const b = req.body || {};
  let prompt;
  if (b.kind === 'imagine' && typeof b.wish === 'string' && b.wish.trim()) {
    const have = list(b.items, 20, 40).join(', ') || 'nothing yet';
    prompt = `${IMAGINE}\nAlready in the park: ${have}\nWish: ${b.wish.slice(0, 200)}`;
  } else if (b.kind === 'postcard' && list(b.log, 30, 100).length) {
    prompt = `${POSTCARD}\n${list(b.log, 30, 100).map((s) => `- ${s}`).join('\n')}`;
  } else if (b.kind === 'guide' && b.ctx && typeof b.ctx === 'object') {
    const c = b.ctx, str = (v, n) => (typeof v === 'string' ? v.replace(/[<>]/g, '').slice(0, n) : '');
    const ctx = {
      recent: list(c.recent, 12, 80), done: list(c.done, 13, 12), hearts: Math.round(Number(c.hearts) || 0),
      minutes_together: Math.round(Number(c.minutes) || 0), seconds_apart: Math.round(Number(c.apart) || 0),
      standing_close_enough_to_touch: !!c.near,
      partner: c.solo ? 'AI partner (playing alone)' : 'their real person, online',
      you: { city: str(c.me?.city, 40), local_time: str(c.me?.time, 8), weather: str(c.me?.weather, 40) },
      them: c.solo ? null : { city: str(c.them?.city, 40), local_time: str(c.them?.time, 8) },
    };
    prompt = `${GUIDE}\n${JSON.stringify(ctx)}`;
  } else {
    return res.status(400).json({ error: 'Bad request' });
  }

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.9 },
      }),
    });
    if (!r.ok) return res.status(502).json({ error: `AI error ${r.status}` });
    const data = await r.json();
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}';
    let out = JSON.parse(raw);
    if (b.kind === 'imagine') return res.status(200).json(sanitizeImagine(out));
    if (b.kind === 'guide') return (out = sanitizeGuide(out)) ? res.status(200).json(out) : res.status(502).json({ error: 'Bad guide' });
    const text = typeof out.text === 'string' ? out.text.replace(/[<>]/g, '').slice(0, 400) : '';
    return text ? res.status(200).json({ text }) : res.status(502).json({ error: 'Empty postcard' });
  } catch {
    return res.status(502).json({ error: 'AI unavailable' });
  }
}
