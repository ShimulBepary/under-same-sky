// "Connecting from…" moment: when your person joins, a little world map shows where each of you is,
// a dotted line flies between you with a heart, then the distance. Places are time-zone cities, never GPS.
const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function km(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
const okPlace = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const name = (p) => String(p.city || 'Somewhere').slice(0, 40) + (p.country ? `, ${String(p.country).slice(0, 40)}` : '');

let landP;
const land = () => (landP ??= Promise.all([import('topojson-client'), import('world-atlas/land-110m.json')]).then(([t, w]) => t.feature(w.default || w, (w.default || w).objects.land)));

export async function showMeetMap(mine, theirs) {
  if (!okPlace(mine) || !okPlace(theirs)) return;
  document.querySelector('.meetmap')?.remove();
  const box = document.createElement('div');
  box.className = 'meetmap';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Where you are connecting from');
  const dist = km(mine, theirs);
  box.innerHTML = `<div class="meetmap-card"><canvas width="1280" height="640"></canvas>
    <p class="meetmap-from"><b class="me"></b><span aria-hidden="true">💛</span><b class="them"></b></p>
    <p class="meetmap-km"></p><button type="button">Into the park</button></div>`;
  box.querySelector('.me').textContent = `You · ${name(mine)}`;
  box.querySelector('.them').textContent = `Your person · ${name(theirs)}`;
  box.querySelector('.meetmap-km').textContent = dist < 30 ? 'Same city tonight. Same sky.' : `${dist.toLocaleString()} km apart. Same sky.`;
  document.body.append(box);
  const close = () => box.remove();
  box.querySelector('button').onclick = close;
  box.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  box.querySelector('button').focus();
  setTimeout(close, 9000);

  const cv = box.querySelector('canvas'), c = cv.getContext('2d'), W = cv.width, H = cv.height;
  const X = (lon) => ((lon + 180) / 360) * W, Y = (lat) => ((90 - lat) / 180) * H;
  let shape;
  try { shape = await land(); } catch { shape = null; } // no map data: pins and line on the ocean still work
  const drawLand = () => {
    c.fillStyle = '#1f2a5c';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,255,255,0.06)';
    c.lineWidth = 2;
    for (let l = -150; l <= 180; l += 30) (c.beginPath(), c.moveTo(X(l), 0), c.lineTo(X(l), H), c.stroke());
    for (let l = -60; l <= 60; l += 30) (c.beginPath(), c.moveTo(0, Y(l)), c.lineTo(W, Y(l)), c.stroke());
    if (!shape) return;
    c.fillStyle = '#8fd06a';
    c.beginPath();
    for (const f of shape.features || [shape])
      for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
        for (const ring of poly) {
          if (ring.some(([, la]) => la < -84)) continue; // skip Antarctica's ring: it wraps the whole map edge
          ring.forEach(([lo, la], i) => (i && Math.abs(lo - ring[i - 1][0]) < 180 ? c.lineTo(X(lo), Y(la)) : c.moveTo(X(lo), Y(la)))); // no line across the date line
        }
    c.fill('evenodd');
  };
  // great-circle points between the two places, so the line curves like a flight path
  const A = [rad(mine.lat), rad(mine.lon)], B = [rad(theirs.lat), rad(theirs.lon)];
  const toV = ([la, lo]) => [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  const va = toV(B), vb = toV(A), om = Math.acos(Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2])) || 1e-6;
  const path = Array.from({ length: 81 }, (_, i) => {
    const t = i / 80, s1 = Math.sin((1 - t) * om) / Math.sin(om), s2 = Math.sin(t * om) / Math.sin(om);
    const v = va.map((x, k) => s1 * x + s2 * vb[k]);
    return [(Math.atan2(v[1], v[0]) * 180) / Math.PI, (Math.asin(Math.max(-1, Math.min(1, v[2]))) * 180) / Math.PI];
  });
  const pin = (p, col, k) => {
    const r = 14 * Math.min(1, k * 1.4);
    if (r <= 0) return;
    c.fillStyle = col + '55';
    c.beginPath(); c.arc(X(p.lon), Y(p.lat), r * (1.8 + 0.4 * Math.sin(performance.now() / 250)), 0, 7); c.fill();
    c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 4;
    c.beginPath(); c.arc(X(p.lon), Y(p.lat), r, 0, 7); c.fill(); c.stroke();
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
  const frame = () => {
    if (!box.isConnected) return;
    const t = still ? 9 : (performance.now() - t0) / 1000, k = Math.min(1, Math.max(0, (t - 0.6) / 1.8));
    drawLand();
    pin(theirs, '#5aa9ff', t / 0.4);
    pin(mine, '#ff7a9c', (t - 0.3) / 0.4);
    const n = Math.round(k * 80);
    c.setLineDash([14, 12]); c.lineDashOffset = -t * 40; c.strokeStyle = '#fff'; c.lineWidth = 5;
    c.beginPath();
    path.slice(0, n + 1).forEach(([lo, la], i) => {
      const prev = path[i - 1];
      if (!i || Math.abs(lo - prev[0]) > 180) c.moveTo(X(lo), Y(la)); // wraps past the date line
      else c.lineTo(X(lo), Y(la));
    });
    c.stroke(); c.setLineDash([]);
    if (k > 0 && k < 1) (c.font = '44px system-ui', c.textAlign = 'center', c.textBaseline = 'middle', c.fillText('💛', X(path[n][0]), Y(path[n][1])));
    box.classList.toggle('done', k >= 1);
    requestAnimationFrame(frame);
  };
  frame();
}
