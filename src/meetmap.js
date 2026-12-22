// "Connecting from…" moment: when your person joins, a real Earth (NASA Blue Marble by day, Black Marble
// city lights by night, lit by where the sun really is right now) turns from their city toward yours while a
// glowing arc and a heart fly between you. Places are time-zone cities, never GPS.
import * as THREE from 'three';

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function km(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
const okPlace = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const name = (p) => String(p.city || 'Somewhere').slice(0, 40) + (p.country ? `, ${String(p.country).slice(0, 40)}` : '');
// lat/lon to a point on a unit sphere, matching how three.js wraps an equirectangular map on SphereGeometry
const vec = (lat, lon, r = 1) => {
  const phi = rad(90 - lat), th = rad(lon + 180);
  return new THREE.Vector3(-Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)).multiplyScalar(r);
};
// where the sun is overhead right now (close enough for lighting: ignores the equation of time)
function subsolar(d = new Date()) {
  const doy = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60;
  return { lat: -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10)), lon: ((12 - hours) * 15 + 540) % 360 - 180 };
}

let tex;
const textures = () => {
  if (tex) return tex;
  const l = new THREE.TextureLoader();
  tex = ['/earth/earth-day.jpg', '/earth/earth-night.jpg'].map((u) => {
    const t = l.load(u);
    t.anisotropy = 4;
    return t;
  });
  return tex;
};

export function showMeetMap(mine, theirs) {
  if (!okPlace(mine) || !okPlace(theirs)) return;
  document.querySelector('.meetmap')?.remove();
  const box = document.createElement('div');
  box.className = 'meetmap';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Where you are connecting from');
  const dist = km(mine, theirs);
  box.innerHTML = `<div class="meetmap-card"><canvas></canvas>
    <p class="meetmap-from"><b class="me"></b><span aria-hidden="true">💛</span><b class="them"></b></p>
    <p class="meetmap-km"></p><button type="button">Into the park</button></div>`;
  box.querySelector('.me').textContent = `You · ${name(mine)}`;
  box.querySelector('.them').textContent = `Your person · ${name(theirs)}`;
  box.querySelector('.meetmap-km').textContent = dist < 30 ? 'Same city tonight. Same sky.' : `${dist.toLocaleString()} km apart. Same sky.`;
  document.body.append(box);

  const cv = box.querySelector('canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  } catch {
    box.classList.add('done'); // no WebGL: the names and distance still show
  }
  const close = () => {
    box.remove();
    renderer?.dispose();
  };
  box.querySelector('button').onclick = close;
  box.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  box.querySelector('button').focus();
  setTimeout(close, 10000);
  if (!renderer) return;

  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // textures go straight through as painted by NASA
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const size = () => {
    const w = cv.clientWidth || 640;
    renderer.setSize(w, w * 0.56, false);
    cam.aspect = 1 / 0.56;
    cam.updateProjectionMatrix();
  };
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1.78, 0.1, 100);
  cam.position.z = 3.2 + Math.min(1.2, dist / 9000);
  size();
  addEventListener('resize', size);

  // stars
  const sp = new Float32Array(1800);
  for (let i = 0; i < sp.length; i += 3) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 10);
    sp.set([v.x, v.y, v.z], i);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, transparent: true, opacity: 0.8 })));

  const globe = new THREE.Group();
  scene.add(globe);
  const [day, night] = textures();
  const s = subsolar();
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), new THREE.ShaderMaterial({
    uniforms: { day: { value: day }, night: { value: night }, sun: { value: vec(s.lat, s.lon) } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() { vUv = uv; vN = normalize(position); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D day, night; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        float d = dot(vN, sun);
        vec3 dc = texture2D(day, vUv).rgb, nc = texture2D(night, vUv).rgb;
        float lit = smoothstep(-0.12, 0.22, d);
        vec3 c = mix(nc * vec3(1.5, 1.25, 0.9) + dc * 0.03, dc * (0.3 + 0.9 * max(d, 0.0)), lit);
        c += mix(vec3(1.0, 0.45, 0.2), vec3(0.0), smoothstep(0.0, 0.2, abs(d))) * 0.12; // warm band where it is sunset
        float rim = pow(1.0 - max(vV.z, 0.0), 3.0);
        c = mix(c, vec3(0.45, 0.7, 1.0), rim * (0.25 + 0.6 * lit)); // thin blue air at the edge
        gl_FragColor = vec4(c, 1.0);
      }`,
  })));
  // glowing atmosphere around the planet
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.12, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vN; void main() { float i = pow(max(0.0, 0.72 + dot(vN, vec3(0.0, 0.0, 1.0))), 3.0); gl_FragColor = vec4(0.35, 0.62, 1.0, 1.0) * i; }',
  })));

  // pins with pulsing rings
  const pins = [[theirs, 0x5aa9ff], [mine, 0xff7a9c]].map(([p, col]) => {
    const g = new THREE.Group(), at = vec(p.lat, p.lon, 1.004);
    g.position.copy(at);
    g.lookAt(at.clone().multiplyScalar(2));
    g.add(new THREE.Mesh(new THREE.CircleGeometry(0.018, 24), new THREE.MeshBasicMaterial({ color: col })));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.026, 0.034, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true }));
    g.add(ring);
    g.userData.ring = ring;
    g.scale.setScalar(0);
    globe.add(g);
    return g;
  });

  // the arc: a great circle lifted off the ground, higher for longer trips
  const a = vec(theirs.lat, theirs.lon), b = vec(mine.lat, mine.lon), ang = a.angleTo(b);
  const pts = Array.from({ length: 121 }, (_, i) => {
    const t = i / 120, q = new THREE.Quaternion().setFromUnitVectors(a, b), v = a.clone();
    v.applyQuaternion(new THREE.Quaternion().slerp(q, t));
    return v.multiplyScalar(1 + (0.06 + 0.3 * (ang / Math.PI)) * Math.sin(Math.PI * t));
  });
  const curve = new THREE.CatmullRomCurve3(pts), SEG = 200, RS = 8;
  const arc = new THREE.Mesh(new THREE.TubeGeometry(curve, SEG, 0.005, RS), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const glow = new THREE.Mesh(new THREE.TubeGeometry(curve, SEG, 0.014, RS), new THREE.MeshBasicMaterial({ color: 0xff9ab8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  globe.add(arc, glow);
  const hc = document.createElement('canvas');
  hc.width = hc.height = 128;
  Object.assign(hc.getContext('2d'), { font: '96px system-ui', textAlign: 'center', textBaseline: 'middle' }).fillText('💛', 64, 70);
  const heart = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(hc), depthTest: false }));
  heart.scale.setScalar(0.11);
  globe.add(heart);

  // turn the planet so a place faces you, north kept up
  const face = (v) => {
    globe.rotation.order = 'XYZ';
    globe.rotation.y = -Math.atan2(v.x, v.z);
    globe.rotation.x = Math.asin(Math.max(-1, Math.min(1, v.y / v.length()))) - 0.38; // look from a bit south so the arc arches up
  };
  const mid = curve.getPoint(0.5).normalize();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now();
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const frame = () => {
    if (!box.isConnected) return removeEventListener('resize', size);
    const t = still ? 9 : (performance.now() - t0) / 1000;
    const k = Math.min(1, Math.max(0, (t - 0.9) / 2.2)), turn = ease(Math.min(1, t / 3.2));
    face(a.clone().lerp(mid, turn).normalize());
    globe.rotation.y += Math.max(0, t - 3.2) * 0.02; // then a slow drift
    pins.forEach((p, i) => {
      p.scale.setScalar(Math.min(1, Math.max(0, (t - 0.2 - i * 0.5) / 0.35)));
      const r = (t * 0.8 + i * 0.5) % 1;
      p.userData.ring.scale.setScalar(1 + r * 1.6);
      p.userData.ring.material.opacity = 1 - r;
    });
    const n = Math.round(k * SEG) * RS * 6;
    arc.geometry.setDrawRange(0, n);
    glow.geometry.setDrawRange(0, n);
    heart.visible = k > 0 && k < 1;
    if (heart.visible) heart.position.copy(curve.getPoint(k)).multiplyScalar(1.02);
    box.classList.toggle('done', k >= 1);
    renderer.render(scene, cam);
    requestAnimationFrame(frame);
  };
  frame();
}
