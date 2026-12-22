// What a character can look like. Shared by the creator, the 3D view and peer messages:
// a partner's look arrives over the network, so it always passes through sanitizeLook.
export const SKINS = ['#f6dccb', '#eac3a6', '#d6a17c', '#b07650', '#8a5536', '#5e3a26'];
export const HAIR_COLORS = ['#1f1a17', '#3d2a1e', '#6b4429', '#a8743f', '#d9b26c', '#b5462e', '#9a9a9a', '#2b3f8f', '#f28db8', '#f1e3c2', '#e0703a'];
export const CLOTH_COLORS = ['#f4f1ea', '#22252b', '#3c5a86', '#7a8c5c', '#c0504d', '#e3b23c', '#d98ca6', '#6c4f8f', '#a77b56', '#bfe0ff', '#ffd6e4', '#fff1b8'];
export const HAIR = { him: ['simpleparted', 'buzzed', 'long', 'none'], her: ['long', 'buns', 'simpleparted', 'buzzedfemale'] };
export const TOPS = ['tee', 'long'];
export const BOTTOMS = ['trousers', 'shorts'];

export const DEFAULTS = {
  him: { body: 'him', skin: 1, hair: 'simpleparted', hairColor: 7, beard: false, top: 'tee', topColor: 9, bottom: 'trousers', bottomColor: 1, shoes: 0, height: 0.92 }, // cute anime boy: navy hair, pastel blue tee
  her: { body: 'her', skin: 0, hair: 'long', hairColor: 8, beard: false, top: 'tee', topColor: 10, bottom: 'shorts', bottomColor: 11, shoes: 0, height: 0.9 }, // cute anime girl: pink hair, pastel pink tee
};

const idx = (v, list, d) => (Number.isInteger(v) && v >= 0 && v < list.length ? v : d);
const one = (v, list, d) => (list.includes(v) ? v : d);

export function sanitizeLook(raw) {
  const body = raw?.body === 'her' ? 'her' : 'him';
  const d = DEFAULTS[body];
  const h = Number(raw?.height);
  return {
    body,
    skin: idx(raw?.skin, SKINS, d.skin),
    hair: one(raw?.hair, HAIR[body], d.hair),
    hairColor: idx(raw?.hairColor, HAIR_COLORS, d.hairColor),
    beard: body === 'him' && (typeof raw?.beard === 'boolean' ? raw.beard : d.beard),
    top: one(raw?.top, TOPS, d.top),
    topColor: idx(raw?.topColor, CLOTH_COLORS, d.topColor),
    bottom: one(raw?.bottom, BOTTOMS, d.bottom),
    bottomColor: idx(raw?.bottomColor, CLOTH_COLORS, d.bottomColor),
    shoes: idx(raw?.shoes, CLOTH_COLORS, d.shoes),
    height: Number.isFinite(h) ? Math.min(1.06, Math.max(0.9, h)) : d.height,
  };
}
