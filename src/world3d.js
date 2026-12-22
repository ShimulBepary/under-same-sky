// 3D view for Under Same Sky. main.js keeps all game logic in "logical" units (0..1000 on both axes);
// this file draws it: 1 logical unit = 5 cm, park centre = (500, 500).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, HueSaturationEffect, BrightnessContrastEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import * as SunCalcNS from 'suncalc';
import { tickSound } from './sound.js';
import { Avatar } from './avatar.js';
import { DEFAULTS } from '../lib/look.js';
const SunCalc = SunCalcNS.default ?? SunCalcNS; // CommonJS package: works with either interop

const M = 0.05;
const toM = (x, y) => [(x - 500) * M, (y - 500) * M];
const toL = (mx, mz) => [mx / M + 500, mz / M + 500];
const LOW = matchMedia('(pointer: coarse)').matches || innerWidth < 900 || location.search.includes('low'); // ?low forces phone mode for testing
// Anime look (default): toon shading, ink outlines on people, warm saturated grade, drifting petals. ?look=real keeps the photoreal park.
const ANIME = new URLSearchParams(location.search).get('look') !== 'real';
const UP = new THREE.Vector3(0, 1, 0);
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------- renderer + film look (post-processing) ----------
// Desktop: contact shadows (N8AO), 4x MSAA, bloom, AgX film colour, vignette.
// Phones: same chain without AO and MSAA, lower pixel ratio, so it stays smooth.
const canvas = document.querySelector('#gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1 : 1.75));
renderer.toneMapping = THREE.NoToneMapping; // tone mapping happens last, in the effect chain
renderer.shadowMap.enabled = !LOW; // phones: a shadow pass redraws the whole scene, too slow there
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
camera.position.set(0, 7, 12);
if (import.meta.env.DEV) window.__cam = camera; // dev-only test hook
const PAINTED = new URLSearchParams(location.search).get('look') !== 'real';
const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: LOW ? 0 : PAINTED ? 2 : 4 });
composer.addPass(new RenderPass(scene, camera));
const ao = LOW || PAINTED ? null : new N8AOPostPass(scene, camera, 1, 1); // AO adds grime and costs a lot; the painted look skips it
if (ao) {
  Object.assign(ao.configuration, { aoRadius: 1.2, distanceFalloff: 0.6, intensity: 2.2, color: new THREE.Color(0x10140c) });
  ao.setQualityMode('Medium');
  composer.addPass(ao);
}
const bloom = new BloomEffect({ luminanceThreshold: ANIME ? 0.62 : 1, luminanceSmoothing: 0.3, intensity: ANIME ? 1.25 : 0.7, mipmapBlur: true, radius: 0.7 });
composer.addPass(new EffectPass(camera, bloom, new ToneMappingEffect({ mode: ToneMappingMode.AGX }), new HueSaturationEffect({ saturation: ANIME ? 0.3 : -0.14 }), new BrightnessContrastEffect({ brightness: ANIME ? 0.06 : 0, contrast: ANIME ? 0.08 : 0.12 }), new VignetteEffect({ offset: 0.32, darkness: ANIME ? 0.3 : 0.45 })));
let vw = 1, vh = 1;
const RES = { value: new THREE.Vector2(1, 1) };
function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  [vw, vh] = [r.width, r.height];
  renderer.setSize(vw, vh, false);
  composer.setSize(vw, vh, false);
  RES.value.set(vw, vh);
  camera.aspect = vw / vh;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
// Adaptive quality: if real frames stay slower than ~45 fps, render fewer pixels (and drop AO) so motion stays smooth.
// Uses wall-clock frame gaps; gaps over 250 ms are a hidden or throttled tab and are ignored.
let lastFrame = 0, slowAvg = 1 / 60, slowFor = 0, ratio = renderer.getPixelRatio();
function adapt() {
  const now = performance.now(), gap = (now - lastFrame) / 1000;
  lastFrame = now;
  if (gap <= 0 || gap > 0.25) return;
  slowAvg += (gap - slowAvg) * 0.05;
  slowFor = slowAvg > 1 / 45 ? slowFor + gap : 0;
  if (slowFor < 1.5 || ratio <= 0.6) return;
  ratio = Math.max(0.6, ratio - 0.2);
  if (ao) ao.enabled = false;
  renderer.setPixelRatio(ratio);
  resize();
  [slowFor, slowAvg] = [0, 1 / 60];
}

// ---------- sky, sun, moon ----------
const sky = new Sky();
sky.scale.setScalar(500);
scene.add(sky);
const SU = sky.material.uniforms;
SU.mieCoefficient.value = 0.005;
SU.mieDirectionalG.value = 0.8;
const envScene = new THREE.Scene();
const envSky = new Sky();
envSky.material = sky.material;
envSky.scale.setScalar(500);
envScene.add(envSky);
const pmrem = new THREE.PMREMGenerator(renderer);
let skyEnv = null, nightEnv = null, nightTex = null, lastEnvAlt = 99;

const sun = new THREE.DirectionalLight(0xffffff, 2);
if (PAINTED) sun.shadow.intensity = 0.45; // soft storybook shadows, not hard black ones
sun.castShadow = true;
sun.shadow.mapSize.setScalar(LOW ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 120 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const moon = new THREE.DirectionalLight(0x9db4ff, 0);
scene.add(moon);
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3b4a2a, 0.3);
scene.add(hemi);
scene.fog = new THREE.FogExp2(0xc9d6e3, 0.01);

// real-world place, time and weather
const geo = { lat: 41.9, lon: 12.5, city: 'Rome' };
const weather = { cloud: 0.2, rain: 0, snow: 0, temp: null, label: "", wind: 8 };
const WEATHER = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'showers', 81: 'showers', 82: 'heavy showers', 95: 'thunderstorm' };
async function loadRealSky() {
  try {
    // Time zone city as a rough location: no location prompt, nothing precise leaves the browser.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome';
    const city = tz.split('/').pop().replace(/_/g, ' ');
    const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`)).json();
    if (g.results?.[0]) Object.assign(geo, { lat: g.results[0].latitude, lon: g.results[0].longitude, city: g.results[0].name, country: g.results[0].country });
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m`)).json();
    const c = w.current, code = c.weather_code;
    Object.assign(weather, {
      cloud: c.cloud_cover / 100,
      rain: (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95 ? 1 : 0,
      snow: (code >= 71 && code <= 77) || code === 85 || code === 86 ? 1 : 0,
      fog: code === 45 || code === 48,
      temp: Math.round(c.temperature_2m),
      wind: c.wind_speed_10m || 8,
      label: WEATHER[code] || '',
    });
    makePrecip();
  } catch {} // offline: keep the default clear Rome sky
  info();
}
function info() {
  const el = document.querySelector('#sky-info');
  if (!el) return;
  const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  el.textContent = `${geo.city} · ${t}${weather.temp != null ? ` · ${weather.temp}° ${weather.label}` : ''}`;
}
setInterval(info, 30000);

let nightK = 0, nightTarget = 0;
const sunDir = new THREE.Vector3();
function updateSky(dt, focus) {
  const cloud = weather.cloud * (PAINTED ? 0.3 : 1); // painted look: real clouds only tint the sky, they don't turn it grey
  nightK += (nightTarget - nightK) * Math.min(1, dt * 0.8);
  const now = new Date();
  const sp = SunCalc.getPosition(now, geo.lat, geo.lon);
  const DEG = Math.PI / 180; // this suncalc version returns degrees, azimuth measured from north
  const alt = sp.altitude * DEG + (-0.35 - sp.altitude * DEG) * nightK; // "watch the sky" eases the real sun below the horizon
  const az = sp.azimuth * DEG;
  sunDir.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)); // north = -z, east = +x
  SU.sunPosition.value.copy(sunDir);
  SU.turbidity.value = 3 + cloud * 8;
  SU.rayleigh.value = 1.2 + cloud * 1.5;
  const day = clamp01(alt / 0.25 + 0.15);
  const dim = 1 - 0.45 * cloud;
  sun.intensity = 3.2 * day * dim;
  sun.color.setHSL(0.09, 0.7 * (1 - day) + 0.2, 0.55 + 0.4 * day);
  sun.position.copy(focus).addScaledVector(sunDir, 50);
  sun.target.position.copy(focus);
  const night = alt < -0.08;
  // moon: real position and phase
  const mp = SunCalc.getMoonPosition(now, geo.lat, geo.lon);
  const ill = SunCalc.getMoonIllumination(now).fraction;
  moon.intensity = night && mp.altitude > 0 ? 0.25 + 0.6 * ill : night ? 0.2 : 0;
  moon.position.set(Math.sin(mp.azimuth * DEG), Math.max(0.3, Math.sin(mp.altitude * DEG)), -Math.cos(mp.azimuth * DEG)).multiplyScalar(50).add(focus);
  hemi.intensity = 0.15 + 0.35 * day;
  sky.visible = !night || !nightTex;
  if (PAINTED) {
    sky.visible = false;
    animeSky.g.visible = !night || !nightTex;
    animeSky.g.position.copy(camera.position);
    animeSky.top.copy(DUSK_TOP).lerp(DAY_TOP, day);
    animeSky.hor.copy(DUSK_HOR).lerp(DAY_HOR, day);
    animeSky.gain.value = 1.15 / Math.max(0.3, renderer.toneMappingExposure); // stays bright after the film exposure
    animeSky.clouds.forEach((s) => s.material.color.setRGB(1, 0.82 + 0.18 * day, 0.75 + 0.25 * day));
    sunsetU.value += ((sunsetOn ? 1 : 0) - sunsetU.value) * Math.min(1, dt * 1.5);
    const k = sunsetU.value; // sitting at the sunset bench: golden-hour sky over the sea
    if (k > 0.01) {
      animeSky.top.lerp(new THREE.Color(0x5a4aa8), k);
      animeSky.hor.lerp(new THREE.Color(0xffa15a), k);
      animeSky.clouds.forEach((s) => s.material.color.lerp(new THREE.Color(1, 0.62, 0.55), k));
    }
    sunsetClock = sunsetOn ? sunsetClock + dt : 0;
    const sink = Math.min(1, sunsetClock / 45); // the sun slides down into the sea, the sky deepens
    if (k > 0.01) animeSky.top.lerp(new THREE.Color(0x2a2a6e), sink * 0.6), animeSky.hor.lerp(new THREE.Color(0xff6a4a), sink * 0.5);
    sunDisk.visible = k > 0.01;
    sunDisk.position.set(camera.position.x - 330, 34 - sink * 40, camera.position.z);
    sunDisk.lookAt(camera.position);
    sunDisk.material.color.setRGB(1, 0.82, 0.48).multiplyScalar(1 + 2 * k);
    sun.color.setRGB(1, 0.93, 0.8); // warm sunlight that wraps the characters
    hemi.groundColor.setHex(0x6c5a8a); // shadows lean violet, not black
  }
  if (night && nightTex) {
    scene.background = nightTex;
    scene.backgroundIntensity = 0.5 * (1 - 0.6 * cloud);
    scene.environment = nightEnv;
    scene.environmentIntensity = 0.25;
  } else {
    scene.background = null;
    if (Math.abs(alt - lastEnvAlt) > 0.03 || !skyEnv) {
      skyEnv?.dispose();
      skyEnv = pmrem.fromScene(envScene).texture;
      lastEnvAlt = alt;
    }
    scene.environment = skyEnv;
    scene.environmentIntensity = 0.3 + 0.4 * day;
  }
  renderer.toneMappingExposure = night ? 1.1 : 0.42 + 0.25 * (1 - day);
  const fogC = night ? new THREE.Color(0x0b1026) : new THREE.Color(0xd7c4b8).lerp(new THREE.Color(0xc4d3e2), day).multiplyScalar(0.6 + 0.4 * dim);
  scene.fog.color.copy(fogC);
  if (PAINTED && !night) scene.fog.color.copy(animeSky.hor).multiplyScalar(0.9);
  if (sunsetU.value > 0.01) sun.color.lerp(new THREE.Color(1, 0.6, 0.35), sunsetU.value); // distance melts into the sky colour
  scene.fog.density = 0.004 + cloud * 0.006 + (weather.rain ? 0.008 : 0) + (weather.fog ? 0.03 : 0);
  windows.emissiveIntensity = night ? 2.2 : day < 0.5 ? 1 : 0.1;
  homeLight.intensity = night ? 6 : 0;
  lampLights.forEach((l) => (l.intensity = night ? 8 : 0));
}

// ---------- anime sky (painted look, daytime): clear blue gradient, big soft cumulus clouds ----------
const animeSky = (() => {
  const g = new THREE.Group(), top = new THREE.Color(), hor = new THREE.Color(), gain = { value: 1 };
  g.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: top }, hor: { value: hor }, gain },
    vertexShader: 'varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top, hor; uniform float gain; varying vec3 vP; void main() { gl_FragColor = vec4(mix(hor, top, pow(clamp(vP.y, 0.0, 1.0), 0.55)) * gain, 1.0); }',
  })));
  const c = document.createElement('canvas');
  [c.width, c.height] = [256, 128];
  const x = c.getContext('2d');
  for (const [cx, cy, r] of [[70, 82, 36], [112, 60, 48], [160, 70, 40], [200, 88, 28], [42, 96, 24], [128, 96, 34], [92, 98, 30], [176, 98, 26]]) {
    const gr = x.createRadialGradient(cx, cy - r * 0.35, r * 0.15, cx, cy, r);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.75, '#eef3ff');
    gr.addColorStop(1, 'rgba(225,235,255,0)');
    x.fillStyle = gr;
    x.beginPath();
    x.arc(cx, cy, r, 0, 7);
    x.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const clouds = [];
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true }));
    const a = Math.PI + rnd(0.7, 2 * Math.PI - 0.7), r = rnd(200, 320); // none in the west: the sunset sun sets there, clear of clouds
    s.position.set(Math.cos(a) * r, rnd(40, 130), Math.sin(a) * r);
    s.scale.set(rnd(130, 220), rnd(80, 130), 1);
    g.add(s);
    clouds.push(s);
  }
  g.visible = PAINTED;
  scene.add(g);
  return { g, top, hor, gain, clouds };
})();
const DAY_TOP = new THREE.Color(0x1665e0), DAY_HOR = new THREE.Color(0xa9dcff), DUSK_TOP = new THREE.Color(0x6a68c9), DUSK_HOR = new THREE.Color(0xffb08a);

// ---------- seashore (west, behind the sunset bench): sand, foam waves, glittering sun path ----------
const seaT = { value: 0 }, sunsetU = { value: 0 };
let sunsetOn = false;
if (PAINTED) {
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(22, 120), new THREE.MeshToonMaterial({ color: 0xf6dfae }));
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(-35, 0.025, 0);
  sand.receiveShadow = true;
  scene.add(sand);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.ShaderMaterial({
    uniforms: { t: seaT, sunset: sunsetU },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float t, sunset; varying vec3 vW;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        float d = -38.0 - vW.x; // distance out to sea from the shoreline
        float shore = 0.9 * sin(t * 0.9 + vW.z * 0.08) + 0.4 * sin(t * 1.7 + vW.z * 0.21);
        float edge = d + shore;
        if (edge < 0.0) discard; // waves run up the sand and pull back
        vec3 shallow = mix(vec3(0.35, 0.85, 0.9), vec3(1.0, 0.62, 0.45), sunset);
        vec3 deep = mix(vec3(0.1, 0.42, 0.78), vec3(0.42, 0.26, 0.55), sunset);
        vec3 c = mix(shallow, deep, smoothstep(0.0, 40.0, d));
        float foam = 1.0 - smoothstep(0.0, 0.9, edge) + step(0.92, sin(edge * 2.2 - t * 2.4)) * (1.0 - smoothstep(0.0, 6.0, edge)) * 0.8;
        c = mix(c, vec3(1.0), clamp(foam, 0.0, 1.0));
        vec2 cell = floor(vec2(vW.x * 0.7, vW.z * 1.6) + vec2(t * 0.6, 0.0));
        float glint = step(0.93, h(cell)) * (0.6 + 0.4 * sin(t * 6.0 + h(cell) * 30.0));
        float path = exp(-pow(vW.z / (4.0 + d * 0.12), 2.0)) * sunset; // the sun's path of light toward you
        c += vec3(1.0, 0.85, 0.55) * glint * (0.25 + 1.4 * path) + vec3(1.0, 0.7, 0.35) * path * 0.35;
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(-388, 0.04, 0);
  scene.add(sea);
}
const sunDisk = new THREE.Mesh(new THREE.CircleGeometry(22, 48), new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false, toneMapped: false }));
sunDisk.visible = false;
scene.add(sunDisk);
let sunsetClock = 0; // seconds sitting at the bench: the sun sinks into the sea over ~45 s
// birds gliding over the sea, flapping as they cross the sky
const birdTex = (() => {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 48;
  const x = c.getContext('2d');
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.lineCap = 'round';
  x.beginPath(); x.moveTo(6, 30); x.quadraticCurveTo(34, 4, 64, 34); x.quadraticCurveTo(94, 4, 122, 30); x.stroke();
  return new THREE.CanvasTexture(c);
})();
const birds = PAINTED ? Array.from({ length: LOW ? 5 : 9 }, (_, i) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: birdTex, color: 0x3a2a4a, fog: false, depthWrite: false }));
  s.userData = { x: -60 - (i % 3) * 14 - Math.random() * 20, y: 9 + (i % 4) * 2.5 + Math.random() * 3, o: Math.random() * 240, v: 5 + Math.random() * 3, f: 5 + Math.random() * 3 };
  scene.add(s);
  return s;
}) : [];
let camYaw = 0; // drag or Q/E turns the camera all the way round you
export const turn = (a) => (camYaw += a);
export const yaw = () => camYaw;
export function setSunset(on) {
  sunsetOn = !!on;
}

// ---------- precipitation ----------
let precip = null;
function makePrecip() {
  if (!weather.rain && !weather.snow) return;
  const n = LOW ? 600 : 1500, pos = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [rnd(-15, 15), rnd(0, 14), rnd(-15, 15)];
    pos.set([x, y, z, x, y + (weather.snow ? 0.05 : 0.45), z], i * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  precip = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfd8e6, transparent: true, opacity: weather.snow ? 0.9 : 0.35 }));
  precip.frustumCulled = false;
  scene.add(precip);
}
function updatePrecip(dt, focus) {
  if (!precip) return;
  const p = precip.geometry.attributes.position.array, fall = (weather.snow ? 1.5 : 14) * dt;
  for (let i = 0; i < p.length; i += 6) {
    p[i + 1] -= fall;
    p[i + 4] -= fall;
    if (p[i + 1] < 0) {
      const h = 14 + rnd(0, 2);
      p[i + 4] += h;
      p[i + 1] += h;
    }
  }
  precip.geometry.attributes.position.needsUpdate = true;
  precip.position.set(focus.x, 0, focus.z);
}

// ---------- textures and materials ----------
const tl = new THREE.TextureLoader();
function pbr(name, rx, ry, extra = {}) {
  const t = (s, color) => {
    const x = tl.load(`/3d/tex/${name}_${s}.jpg`);
    x.wrapS = x.wrapT = THREE.RepeatWrapping;
    x.repeat.set(rx, ry);
    x.anisotropy = LOW ? 2 : 8;
    if (color) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  // phones: colour map only; normal and roughness maps are ~5 MB of downloads and extra GPU work the painted look barely shows
  return new THREE.MeshStandardMaterial({ map: t('diff', true), ...(LOW ? { roughness: 0.9 } : { normalMap: t('nor'), roughnessMap: t('rough') }), ...extra });
}
const mat = {
  grass: pbr("aerial_grass_rock", 80, 80, { color: 0xe2dcc4 }),
  path: pbr('cobblestone_01', 1, 8),
  pathX: pbr('cobblestone_01', 9, 1),
  brick: pbr('brick_wall_02', 2.5, 1.2),
  brickFront: pbr('brick_wall_02', 1, 1.2, { transparent: true }),
  roof: pbr('clay_roof_tiles', 3, 1.5, { side: THREE.DoubleSide }),
  wood: pbr('brown_planks_05', 2, 2),
  metal: pbr('rusty_metal_02', 1, 1, { metalness: 0.6 }),
  stone: pbr('cobblestone_01', 1, 1),
};
const windows = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffb45e, emissiveIntensity: 0.1 });

// ---------- world layout (metres) ----------
const solids = []; // { x0, x1, z0, z1, top } boxes and { cx, cz, r, top } circles
const addBox = (x0, x1, z0, z1, top) => solids.push({ x0, x1, z0, z1, top });
const addCircle = (cx, cz, r, top = 99) => solids.push({ cx, cz, r, top });

function mesh(geo, m, x, y, z, parent = scene) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}

mat.grass.onBeforeCompile = (sh) => {
  sh.vertexShader = 'varying vec2 vWxz;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWxz = (modelMatrix * vec4(transformed, 1.0)).xz;');
  sh.fragmentShader = `varying vec2 vWxz;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
${sh.fragmentShader}`.replace('#include <map_fragment>', `#include <map_fragment>
  float n1 = vn(vWxz * 0.06) * 0.6 + vn(vWxz * 0.21) * 0.3 + vn(vWxz * 0.9) * 0.1;
  vec3 tint = mix(vec3(0.7, 0.86, 0.55), vec3(1.1, 1.0, 0.7), smoothstep(0.35, 0.75, n1));
  tint = mix(tint, vec3(0.75, 0.62, 0.48), smoothstep(0.68, 0.85, vn(vWxz * 0.13 + 7.0)) * 0.85);
  diffuseColor.rgb *= tint;`);
};
if (ANIME) mat.grass.color.setRGB(0.92, 1.45, 0.5); // anime lawn: fresh green, not dry olive
const lawn = mesh(new THREE.PlaneGeometry(300, 300), mat.grass, 0, 0, 0);
lawn.rotation.x = -Math.PI / 2;
lawn.castShadow = false;
const path1 = mesh(new THREE.PlaneGeometry(2.4, 27), mat.path, 0, 0.01, 9);
const path2 = mesh(new THREE.PlaneGeometry(24, 2.4), mat.pathX, 0, 0.012, -4);
const path3 = mesh(new THREE.PlaneGeometry(1.4, 2.2), mat.path, -11, 0.011, -5.6);
[path1, path2, path3].forEach((p) => ((p.rotation.x = -Math.PI / 2), (p.castShadow = false)));
const onPath = (x, z) => (Math.abs(x) < 2 && z > -6 && z < 23) || (Math.abs(z + 4) < 2 && Math.abs(x) < 13);

// cottage you can walk into (door faces the camera, +z)
const HOUSE = { x: -11, z: -9, w: 7, d: 6, h: 3 };
const house = new THREE.Group();
scene.add(house);
{
  const { x, z, w, d, h } = HOUSE, t = 0.25, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  mesh(new THREE.BoxGeometry(w, h, t), mat.brick, x, h / 2, z0, house);
  mesh(new THREE.BoxGeometry(t, h, d), mat.brick, x0, h / 2, z, house);
  mesh(new THREE.BoxGeometry(t, h, d), mat.brick, x1, h / 2, z, house);
  const side = (w - 1.4) / 2;
  house.front = [
    mesh(new THREE.BoxGeometry(side, h, t), mat.brickFront, x0 + side / 2, h / 2, z1, house),
    mesh(new THREE.BoxGeometry(side, h, t), mat.brickFront, x1 - side / 2, h / 2, z1, house),
    mesh(new THREE.BoxGeometry(1.4, h - 2.2, t), mat.brickFront, x, 2.2 + (h - 2.2) / 2, z1, house),
  ];
  mesh(new THREE.PlaneGeometry(0.9, 0.8), windows, x0 + side / 2, 1.6, z1 + 0.13, house);
  mesh(new THREE.PlaneGeometry(0.9, 0.8), windows, x1 - side / 2, 1.6, z1 + 0.13, house);
  mesh(new THREE.BoxGeometry(w, 0.08, d), mat.wood, x, 0.04, z, house).castShadow = false;
  house.roof = new THREE.Group();
  house.add(house.roof);
  const slope = 0.62, half = d / 2 + 0.4, len = half / Math.cos(slope);
  for (const s of [-1, 1]) {
    const r = mesh(new THREE.BoxGeometry(w + 0.8, 0.12, len), mat.roof, x, h + Math.tan(slope) * half / 2, z + (s * half) / 2, house.roof);
    r.rotation.x = s * slope;
  }
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, Math.tan(slope) * d / 2)]);
  for (const gx of [x0, x1]) {
    const g = mesh(new THREE.ShapeGeometry(tri), mat.brick, gx, h, z, house.roof);
    g.rotation.y = Math.PI / 2;
    g.material = mat.brick.clone();
    g.material.side = THREE.DoubleSide;
  }
  const W2 = 0.3;
  addBox(x0 - W2, x1 + W2, z0 - W2, z0 + W2, h);
  addBox(x0 - W2, x0 + W2, z0, z1, h);
  addBox(x1 - W2, x1 + W2, z0, z1, h);
  addBox(x0, x - 0.7, z1 - W2, z1 + W2, h);
  addBox(x + 0.7, x1, z1 - W2, z1 + W2, h);
}
if (PAINTED) {
  const { x, z, w, d } = HOUSE, x0 = x - w / 2, z0 = z - d / 2;
  const tm = (c) => new THREE.MeshToonMaterial({ color: c });
  const box = (sx, sy, sz, c, px, py, pz, solid) => {
    const m = mesh(new THREE.BoxGeometry(sx, sy, sz), tm(c), px, py, pz, house);
    if (solid) addBox(px - sx / 2, px + sx / 2, pz - sz / 2, pz + sz / 2, py + sy / 2);
    return m;
  };
  const disc = (r, c, px, py, pz) => { const m = mesh(new THREE.CylinderGeometry(r, r, 0.04, 32), tm(c), px, py, pz, house); m.castShadow = false; return m; };
  // cream plaster on the inside of the walls, warm wood floor
  box(w - 0.3, 2.9, 0.02, 0xfff1dc, x, 1.45, z0 + 0.14);
  box(0.02, 2.9, d - 0.3, 0xfff1dc, x0 + 0.14, 1.45, z);
  box(0.02, 2.9, d - 0.3, 0xfff1dc, x0 + w - 0.14, 1.45, z);
  box(w - 0.3, 0.02, d - 0.3, 0xd9a066, x, 0.09, z).castShadow = false;
  // bedroom (back left): bed with pink quilt, pillows, bedside lamp, round rug
  box(2.0, 0.35, 1.5, 0xb7865a, x0 + 1.3, 0.28, z0 + 1.15, true);
  box(1.9, 0.14, 1.4, 0xffb3cb, x0 + 1.35, 0.52, z0 + 1.15);
  box(0.45, 0.16, 0.6, 0xffffff, x0 + 0.55, 0.62, z0 + 0.85);
  box(0.45, 0.16, 0.6, 0xffffff, x0 + 0.55, 0.62, z0 + 1.45);
  box(0.45, 0.5, 0.45, 0xc99a6b, x0 + 0.45, 0.25, z0 + 2.2, true);
  mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), x0 + 0.45, 0.68, z0 + 2.2, house);
  disc(0.9, 0xf6c6d8, x0 + 1.5, 0.11, z0 + 2.7);
  // living room (middle): low round table, cushions, bookshelf with books, plants
  mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 28), tm(0xc99a6b), x - 0.2, 0.42, z + 0.6, house);
  mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.38, 12), tm(0xb7865a), x - 0.2, 0.2, z + 0.6, house);
  for (const [cx, cz, c] of [[-0.95, 0.6, 0xa8d8ff], [0.55, 0.6, 0xfff1b8]]) box(0.5, 0.14, 0.5, c, x + cx, 0.16, z + cz);
  box(0.35, 1.7, 1.4, 0xb7865a, x0 + 0.35, 0.85, z + 1.2, true);
  [0x7fb3e8, 0xf28db8, 0xfff1b8, 0x8fd06a, 0xc9a2ff].forEach((c, i) => box(0.22, 0.3, 0.16, c, x0 + 0.38, 0.45 + (i % 3) * 0.5, z + 0.75 + i * 0.2));
  for (const [px, pz] of [[x0 + 0.4, z + 2.6], [x + 3.0, z - 0.6]]) {
    mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.35, 12), tm(0xe6a07a), px, 0.27, pz, house);
    mesh(new THREE.IcosahedronGeometry(0.32, 1), tm(0x5fb85a), px, 0.65, pz, house);
  }
  // kitchen (right front): counter with sink and stove, mint fridge, hanging pans
  box(0.65, 0.9, 1.9, 0xfff6ea, x + 3.05, 0.45, z + 1.6, true);
  box(0.7, 0.05, 1.95, 0xd9a066, x + 3.05, 0.92, z + 1.6);
  box(0.4, 0.02, 0.4, 0x2b2b33, x + 3.05, 0.95, z + 2.15);
  box(0.4, 0.03, 0.45, 0x9fd8f0, x + 3.05, 0.95, z + 1.25);
  box(0.7, 1.8, 0.7, 0xb8efd9, x + 3.0, 0.9, z + 0.2, true);
  // washroom (back right): low tiled half wall, bathtub with water, sink, round mirror
  box(0.1, 1.1, 2.3, 0xdff2fb, x + 1.5, 0.55, z0 + 1.15, true);
  box(1.7, 0.02, 2.4, 0xdff2fb, x + 2.55, 0.1, z0 + 1.2).castShadow = false;
  box(1.5, 0.55, 0.8, 0xffffff, x + 2.6, 0.28, z0 + 0.55, true);
  box(1.3, 0.04, 0.6, 0x8fd8f0, x + 2.6, 0.5, z0 + 0.55);
  box(0.5, 0.8, 0.4, 0xffffff, x + 3.15, 0.4, z0 + 1.6, true);
  const mirror = mesh(new THREE.CircleGeometry(0.28, 28), new THREE.MeshBasicMaterial({ color: 0xcfefff }), x + 3.33, 1.45, z0 + 1.6, house);
  mirror.rotation.y = -Math.PI / 2;
}
{ // walls, roof and furniture open up when they stand between the camera and you, like the trees; floors and rugs stay
  const cut = new Set();
  house.traverse((o) => o.isMesh && o.castShadow && cut.add(o.material));
  cut.forEach((m) => Object.assign(m, { onBeforeCompile: (sh) => seeThrough(sh), customProgramCacheKey: () => 'cut' })); // seeThrough is defined further down
}
const homeLight = new THREE.PointLight(0xffb070, 0, 9, 1.6);
homeLight.position.set(HOUSE.x, 2.4, HOUSE.z);
scene.add(homeLight);
const inHouse = (mx, mz) => Math.abs(mx - HOUSE.x) < HOUSE.w / 2 && Math.abs(mz - HOUSE.z) < HOUSE.d / 2 + 0.2;

// playground: swings and a slide
function bar(a, b, r, m) {
  const len = a.distanceTo(b), o = mesh(new THREE.CylinderGeometry(r, r, len, 10), m, 0, 0, 0);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return o;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const swings = [];
{
  const px = 11, pz = -9, top = 2.6;
  bar(V(px - 2.5, top, pz), V(px + 2.5, top, pz), 0.06, mat.metal);
  for (const ex of [px - 2.5, px + 2.5]) {
    bar(V(ex, 0, pz - 1), V(ex, top, pz), 0.05, mat.metal);
    bar(V(ex, 0, pz + 1), V(ex, top, pz), 0.05, mat.metal);
    addCircle(ex, pz - 0.9, 0.3);
    addCircle(ex, pz + 0.9, 0.3);
  }
  for (const sx of [px - 1, px + 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, top, pz);
    scene.add(pivot);
    for (const dx of [-0.28, 0.28]) mesh(new THREE.CylinderGeometry(0.012, 0.012, 2.05, 6), mat.metal, dx, -1.02, 0, pivot);
    mesh(new THREE.BoxGeometry(0.7, 0.05, 0.28), mat.wood, 0, -2.05, 0, pivot);
    swings.push({ pivot, phase: Math.random() * 6, amp: 0, ph: 0 });
  }
  // slide: platform you can jump onto, metal chute down to the grass
  const sx = 11, sz = -14.5, h = 1.6;
  mesh(new THREE.BoxGeometry(1.2, 0.12, 1.2), mat.wood, sx, h, sz);
  for (const [dx, dz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) bar(V(sx + dx, 0, sz + dz), V(sx + dx, h, sz + dz), 0.04, mat.metal);
  const chute = mesh(new THREE.BoxGeometry(0.8, 0.06, 3.4), mat.metal, sx, h / 2 + 0.05, sz + 2.1);
  chute.rotation.x = Math.atan2(h, 3.1);
  addBox(sx - 0.6, sx + 0.6, sz - 0.6, sz + 0.6, h + 0.06);
}

// lookout tower: stone steps up to a wooden deck, no railing (falls hurt)
{
  const tx = 16, tz = 4;
  const steps = [[tx - 3.2, tz + 2.2, 0.8], [tx - 3.2, tz + 0.6, 1.6], [tx - 3.2, tz - 1, 2.4], [tx - 1.6, tz - 1.8, 3.2], [tx, tz - 1.8, 4.0]];
  for (const [x, z, top] of steps) {
    mesh(new THREE.BoxGeometry(1.4, top, 1.4), mat.stone, x, top / 2, z);
    addBox(x - 0.7, x + 0.7, z - 0.7, z + 0.7, top);
  }
  const deckTop = 4.7;
  mesh(new THREE.BoxGeometry(2.6, 0.18, 2.6), mat.wood, tx + 0.2, deckTop - 0.09, tz + 0.4);
  for (const [dx, dz] of [[-1.1, -0.9], [1.5, -0.9], [-1.1, 1.7], [1.5, 1.7]]) bar(V(tx + dx, 0, tz + dz), V(tx + dx, deckTop - 0.1, tz + dz), 0.07, mat.wood);
  addBox(tx - 1.1, tx + 1.5, tz - 0.9, tz + 1.7, deckTop);
}

// ---------- Poly Haven models ----------
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = (n) => loader.loadAsync(`/3d/models/${n}.glb`).then((g) => g.scene).catch(() => null);
// animated fox (Khronos glTF sample, clips: Survey, Walk, Run); loaded once, cloned per player
let foxGltf = null;
const foxReady = loader.loadAsync('/3d/models/fox.glb').then((g) => (foxGltf = g)).catch(() => null);
function shadows(o, cast = true) {
  o.traverse((c) => c.isMesh && ((c.castShadow = cast), (c.receiveShadow = true)));
  return o;
}
function place(src, x, z, rot = 0, s = 1, y = 0) {
  if (!src) return null;
  const o = shadows(src.clone());
  o.position.set(x, y, z);
  o.rotation.y = rot;
  o.scale.setScalar(s);
  scene.add(o);
  return o;
}
const T = (x, z, s = 1, r = Math.random() * 6.28) =>
  new THREE.Matrix4().compose(V(x, 0, z), new THREE.Quaternion().setFromAxisAngle(UP, r), V(s, s, s));
// wind: plants bend more the higher a vertex is; each plant gets its own phase from where it stands.
// Speed follows the real wind from Open-Meteo.
const wind = { value: 0 };
// where the player's chest is: tree leaves between the camera and this point fade out (dithered), so a tree never hides you
const see = new THREE.Vector3(), seeRay = { value: new THREE.Vector3(0, -1, 0) }, seeLen = { value: 0 }; // ray camera→chest, set once a frame
const seeThrough = (sh) => {
  Object.assign(sh.uniforms, { uRay: seeRay, uLen: seeLen });
  sh.vertexShader = `varying vec3 vCutW;\n${sh.vertexShader}`.replace('#include <project_vertex>', `#include <project_vertex>
  {
    vec4 cw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      cw = instanceMatrix * cw;
    #endif
    vCutW = (modelMatrix * cw).xyz;
  }`);
  sh.fragmentShader = `uniform vec3 uRay;\nuniform float uLen;\nvarying vec3 vCutW;\n${sh.fragmentShader}`.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  {
    vec3 rel = vCutW - cameraPosition; float t = dot(rel, uRay), d = length(rel - uRay * t);
    float hole = (1.0 - smoothstep(0.75, 1.35, d)) * step(0.0, t) * (1.0 - smoothstep(uLen - 1.0, uLen - 0.1, t));
    if (hole > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard; // cheap screen dither
  }`);
};
function sway(material, amp, push = 0, cut = false) {
  const m = material.clone();
  m.onBeforeCompile = (sh) => {
    if (cut) seeThrough(sh);
    sh.uniforms.uWind = wind;
    sh.vertexShader = `uniform float uWind;\n${sh.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      ${push ? `transformed += normal * ${push.toFixed(3)};` : ''}
      #ifdef USE_INSTANCING
        vec2 wp = instanceMatrix[3].xz;
      #else
        vec2 wp = vec2(0.0);
      #endif
      float k = max(transformed.y, 0.0) * ${amp.toFixed(3)};
      transformed.x += sin(uWind * 1.6 + wp.x * 0.35 + wp.y * 0.2) * k;
      transformed.z += cos(uWind * 1.1 + wp.y * 0.3) * k * 0.6;`,
    );
  };
  m.customProgramCacheKey = () => `sway${amp}_${push}${cut ? '_cut' : ''}`;
  return m;
}
function instances(src, list, cast = true, amp = 0, cut = false) {
  if (!src || !list.length) return;
  src.updateMatrixWorld(true);
  src.traverse((o) => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, amp ? sway(o.material, amp, 0, cut) : o.material, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m.clone().multiply(o.matrixWorld)));
    im.castShadow = cast;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    scene.add(im);
  });
}
const free = (x, z) => !onPath(x, z) && !(Math.abs(x - HOUSE.x) < 5.5 && Math.abs(z - HOUSE.z) < 5) && !(Math.abs(x - 11) < 4.5 && z < -5 && z > -17) && !(Math.abs(x - 15) < 4.5 && Math.abs(z - 4) < 4.5);
function scatter(n, rMin, rMax) {
  const out = [];
  for (let k = 0; out.length < n && k < n * 20; k++) {
    const a = rnd(0, 6.28), r = rnd(rMin, rMax), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (free(x, z)) out.push([x, z]);
  }
  return out;
}

const lampLights = [];
// ---------- painted nature: soft round trees, some blossom, rounded hedge, flowers (light enough for phones) ----------
const toonMat = (c) => new THREE.MeshToonMaterial({ color: c, gradientMap: RAMP });
const inkOf = (mesh, amp, push = 0.05, cut = false) => { // back-face shell = hand-drawn outline that bends with the wind
  const h = new THREE.InstancedMesh(mesh.geometry, sway(new THREE.MeshBasicMaterial({ color: 0x243b2a, side: THREE.BackSide }), amp, push, cut), mesh.count);
  h.instanceMatrix = mesh.instanceMatrix;
  h.computeBoundingSphere();
  scene.add(h);
};
const clump = (r, x, y, z) => { const g = mergeVertices(new THREE.IcosahedronGeometry(r, 1)); g.deleteAttribute('uv'); g.computeVertexNormals(); return g.translate(x, y, z); };
function paintLeaves(g, y0, y1) { // sunlit gold tops, cool blue-green undersides
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), lo = new THREE.Color(0.34, 0.5, 0.7), hi = new THREE.Color(1.3, 1.22, 0.62), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) c.copy(lo).lerp(hi, THREE.MathUtils.smoothstep(pos.getY(i) + Math.sin(pos.getX(i) * 3 + pos.getZ(i) * 2) * 0.12 * (y1 - y0) + pos.getX(i) * 0.1, y0, y1)).toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const leafMat = (c, amp) => sway(Object.assign(toonMat(c), { vertexColors: true }), amp, 0, true);
function blobTree() {
  const bark = (g) => g.toNonIndexed();
  const trunk = mergeGeometries([
    bark(new THREE.CylinderGeometry(0.1, 0.22, 2.2, 7).translate(0, 1.1, 0)),
    bark(new THREE.CylinderGeometry(0.04, 0.08, 1.1, 5).rotateZ(0.9).translate(0.45, 1.9, 0)),
    bark(new THREE.CylinderGeometry(0.04, 0.08, 1, 5).rotateX(-0.9).translate(0, 1.95, 0.4)),
  ]);
  // canopy: a dozen leaf clumps on a dome, like hand-painted anime trees
  const clumps = [[0, 3.1, 0, 0.95]];
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4, ring = i < 6 ? 1.05 : 0.6, y = i < 6 ? 2.55 : 3.45;
    clumps.push([Math.cos(a) * ring, y + Math.sin(i * 1.7) * 0.2, Math.sin(a) * ring, i < 6 ? 0.72 : 0.62]);
  }
  const crown = paintLeaves(mergeGeometries(clumps.map(([x, y, z, r]) => clump(r, x, y, z))), 1.9, 4.1);
  return { trunk, crown };
}
function instTree(list, cast) {
  const { trunk, crown } = blobTree(), n = list.length;
  const bark = Object.assign(toonMat(0x8a5a3c), { onBeforeCompile: seeThrough, customProgramCacheKey: () => 'barkcut' });
  const tm = new THREE.InstancedMesh(trunk, bark, n), cm = new THREE.InstancedMesh(crown, leafMat(0xffffff, 0.03), n);
  const greens = [0x6cc84a, 0x58b84c, 0x8ad44f, 0x4fae5a], blossom = [0xffa3c4, 0xffbcd6];
  list.forEach((m, i) => {
    tm.setMatrixAt(i, m);
    cm.setMatrixAt(i, m);
    cm.setColorAt(i, new THREE.Color(i % 5 === 0 ? blossom[i % 2] : greens[i % greens.length]));
  });
  for (const o of [tm, cm]) Object.assign(o, { castShadow: cast, receiveShadow: true }), o.computeBoundingSphere(), scene.add(o);
  if (cast) inkOf(cm, 0.03, 0.06, true);
}
// places that must stay open: pond and its fishing bank, the sunset bench, the games sign
const CLEAR = [[-13, 13, 8], [-21.5, 2, 4], [-3.5, -1.2, 2.5]];
const clear = ([x, z]) => CLEAR.every(([cx, cz, r]) => Math.hypot(x - cx, z - cz) > r);
async function paintedNature(bushModel) {
  const trees = [...scatter(LOW ? 14 : 22, 12, 29), [-17, 7], [5, -17], [-5, 15], [-22, -14], [22, 10], [-8, 22]].filter(clear);
  instTree(trees.map(([x, z]) => T(x, z, rnd(1.05, 1.45))), true);
  trees.forEach(([x, z]) => addCircle(x, z, 0.45));
  const far = [];
  for (let k = 0; k < (LOW ? 30 : 60); k++) { const a = rnd(0, 6.28), r = rnd(36, 60); if (Math.cos(a) * r > -30) far.push(T(Math.cos(a) * r, Math.sin(a) * r, rnd(1.8, 2.8))); } // none on the sea
  instTree(far, false);
  const E = 31.5, hedge = []; // rounded hedge all around the park
  for (let t = -E; t <= E; t += 1.6) hedge.push([t, -E], [t, E], [E, t], ...(t > -14 && t < 18 ? [] : [[-E, t]])); // west side opens onto the sea
  const hg = new THREE.InstancedMesh(paintLeaves(mergeGeometries([clump(0.8, 0, 0.1, 0), clump(0.55, 0.6, 0.35, 0.2), clump(0.55, -0.55, 0.3, -0.2)]), -0.6, 0.9), leafMat(0x62b850, 0.02), hedge.length);
  hedge.forEach(([x, z], i) => hg.setMatrixAt(i, new THREE.Matrix4().compose(V(x, 0.5, z), new THREE.Quaternion(), V(1.05, rnd(0.8, 1.1), 1.05))));
  hg.receiveShadow = true;
  scene.add(hg);
  inkOf(hg, 0.02, 0.05);
  const bush = new THREE.InstancedMesh(paintLeaves(mergeGeometries([clump(0.5, 0, 0, 0), clump(0.36, 0.38, 0.1, 0.12), clump(0.34, -0.36, 0.08, -0.1), clump(0.3, 0.05, 0.32, -0.25)]), -0.4, 0.6), leafMat(0x6cc456, 0.04), LOW ? 14 : 26);
  scatter(bush.count * 2, 4, 26).filter(clear).slice(0, bush.count).forEach(([x, z], i) => bush.setMatrixAt(i, new THREE.Matrix4().compose(V(x, 0.3, z), new THREE.Quaternion(), V(rnd(0.9, 1.5), rnd(0.7, 1), rnd(0.9, 1.5)))));
  Object.assign(bush, { castShadow: !LOW, receiveShadow: true });
  scene.add(bush);
  inkOf(bush, 0.04, 0.035);
  const [dand, celan, peri] = await Promise.all(['dandelion_01', 'celandine_01', 'periwinkle_plant'].map(load));
  const plants = (src, n, s0, s1) => instances(src, scatter(LOW ? Math.ceil(n * 0.4) : n, 2.5, 29).map(([x, z]) => T(x, z, rnd(s0, s1))), false, 0.12);
  plants(dand, 60, 0.9, 1.3);
  plants(celan, 60, 0.9, 1.4);
  plants(peri, 40, 0.8, 1.2);
  const onPath = (x, z) => (Math.abs(x) < 1.7 && z > -5.5 && z < 23) || (Math.abs(x) < 12.6 && z > -5.8 && z < -2.2);
  const blooms = [], beds = [[-6, 2, 1.6], [6.5, 12, 1.4], [-4, 19, 1.5], [-12, -8, 1.8], [13, -8, 1.6], [16, 4, 1.3], [-14, 4, 1.4], [2.8, -9, 1.5]];
  const colors = [0xff7fae, 0xffd23f, 0xffffff, 0xc9a2ff, 0xff9a5c, 0xff5f8f];
  const add = (x, z, k) => !onPath(x, z) && free(x, z) && blooms.push([x, z, colors[k % colors.length]]);
  for (const [bx, bz, r] of beds) for (let i = 0; i < (LOW ? 80 : 200); i++) { const a = rnd(0, 6.28), d = Math.sqrt(Math.random()) * r; add(bx + Math.cos(a) * d, bz + Math.sin(a) * d, (bx * 7 + i) | 0); }
  for (let z = -4; z < 22; z += LOW ? 0.7 : 0.35) for (const side of [-1, 1]) add(side * rnd(1.8, 2.4), z, (z * 5) | 0); // path borders
  for (let i = 0; i < (LOW ? 90 : 220); i++) { const a = rnd(0, 6.28), r = rnd(3, 28); add(Math.cos(a) * r, Math.sin(a) * r, i); } // wildflowers
  const fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.075, 0), Object.assign(toonMat(0xffffff), { emissive: new THREE.Color(0x222222) }), blooms.length);
  blooms.forEach(([x, z, c], i) => {
    fl.setMatrixAt(i, T(x, z, rnd(0.8, 1.4)).multiply(new THREE.Matrix4().makeTranslation(0, rnd(0.12, 0.3), 0)));
    fl.setColorAt(i, new THREE.Color(c));
  });
  scene.add(fl);
  const leaf = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.14, 0), toonMat(0x3f9a45), Math.ceil(blooms.length / 3)); // dark leaves under the blooms
  for (let i = 0; i < leaf.count; i++) { const [x, z] = blooms[i * 3]; leaf.setMatrixAt(i, new THREE.Matrix4().compose(V(x, 0.08, z), new THREE.Quaternion(), V(1.3, 0.6, 1.3))); }
  scene.add(leaf);
  // warm beige paving, like anime park paths
  for (const m of [mat.path, mat.pathX]) m.color.setRGB(1.25, 1.08, 0.88);
  bushSrc = bushModel;
}
const ready = (async () => {
  const skip = (n) => (PAINTED && ['searsia_lucida', 'shrub_01', 'shrub_03', 'shrub_04', 'grass_medium_01'].includes(n) ? null : load(n)); // painted look doesn't need these
  const [tree, s1, s2, s3, s4, bench, table, lamp, lantern, pit, boulder, grass] = await Promise.all(
    ['searsia_lucida', 'shrub_01', 'shrub_02', 'shrub_03', 'shrub_04', 'painted_wooden_bench', 'wooden_picnic_table', 'street_lamp_01', 'wooden_lantern_01', 'stone_fire_pit', 'boulder_01', 'grass_medium_01'].map(skip),
  );
  for (const z of [-31.5, 31.5]) addBox(-32.5, 32.5, z - 0.8, z + 0.8, 99); // park edge
  for (const x of [-31.5, 31.5]) addBox(x - 0.8, x + 0.8, -32.5, 32.5, 99);
  if (PAINTED) await paintedNature(s2);
  else {
    const trees = scatter(16, 19, 30);
    const heroSpots = [[-17, 7], [5, -17], [-5, 15], [-22, -14], [22, 10], [-8, 22]].slice(0, LOW ? 3 : 6);
    bushSrc = s2;
    // detail pass: one leafy hero tree (heavy, so few), flowers, ferns, mossy rocks and stumps
    const [hero, dand, celan, peri, fern, moss, stump] = await Promise.all(['tree_small_02', 'dandelion_01', 'celandine_01', 'periwinkle_plant', 'fern_02', 'rock_moss_set_01', 'tree_stump_01'].map(load));
    hero?.traverse((o) => {
      if (!o.isMesh || !o.material.transparent) return;
      Object.assign(o.material, { transparent: false, alphaTest: 0.45, depthWrite: true }); // leaf cards: cut-out, no sorting cost
      if (LOW && o.geometry.index) { // phones: keep about 40% of the leaf cards (2 triangles each)
        const src = o.geometry.index.array, keep = [];
        for (let i = 0; i < src.length; i += 6) if (i % 30 < 12) keep.push(...src.subarray(i, i + 6));
        o.geometry.setIndex(keep);
      }
    });
    instances(hero, heroSpots.map(([x, z]) => T(x, z, rnd(1.1, 1.35))), true, 0.006);
    heroSpots.forEach(([x, z]) => addCircle(x, z, 0.45));
    const plants = (src, n, s0, s1) => instances(src, scatter(LOW ? Math.ceil(n * 0.4) : n, 2.5, 30).map(([x, z]) => T(x, z, rnd(s0, s1))), false, 0.12);
    plants(dand, 70, 0.8, 1.2);
    plants(celan, 60, 0.8, 1.3);
    plants(peri, 40, 0.7, 1.1);
    plants(fern, 45, 0.8, 1.4);
    for (const [x, z, r] of [[-15, -3, 0.4], [9, 17, 2], [20, -12, 4], [-24, 4, 1], [3, 24, 3]]) place(moss, x, z, r, 1.2);
    for (const [x, z] of [[-9, 9], [14, 22], [-21, -20]]) (place(stump, x, z, rnd(0, 6), 1.1), addCircle(x, z, 0.35, 0.4));
    // the tree's leaf texture reads grey-silver; push it towards a fuller summer green
    tree?.traverse((o) => o.material?.name?.includes('leaves') && o.material.color.setRGB(0.55, 0.78, 0.42));
    instances(tree, trees.map(([x, z]) => T(x, z, rnd(1.6, 2.4))), true, 0.012, true);
    trees.forEach(([x, z]) => addCircle(x, z, 0.5));
    [s1, s2, s3, s4].forEach((s) => instances(s, scatter(LOW ? 6 : 10, 5, 24).map(([x, z]) => T(x, z, rnd(0.9, 1.6))), !LOW, 0.04));
    instances(grass, scatter(LOW ? 350 : 1400, 2, 31).map(([x, z]) => T(x, z, rnd(0.8, 1.5))), false, 0.18);
    const hedge = [], E = 31.5, step = LOW ? 2.3 : 1.5;
    for (let t = -E; t <= E; t += step) hedge.push([t, -E], [t, E], [-E, t], [E, t]);
    [s1, s3].forEach((s, k) => instances(s, hedge.filter((_, i) => i % 2 === k).map(([x, z]) => T(x + rnd(-0.3, 0.3), z + rnd(-0.3, 0.3), rnd(1.6, 2.2))), !LOW, 0.04));
    const far = [];
    for (let k = 0; k < (LOW ? 40 : 90); k++) { const a = rnd(0, 6.28), r = rnd(38, 70); far.push(T(Math.cos(a) * r, Math.sin(a) * r, rnd(2.4, 3.6))); }
    instances(tree, far, false, 0.008);
    instances(boulder, scatter(LOW ? 15 : 40, 3, 30).map(([x, z]) => T(x, z, rnd(0.08, 0.25))), false);
  }
  for (const [x, z, s] of [[-19, -3, 1.4], [18, 15, 1.1], [8, 20, 1.6]]) {
    place(boulder, x, z, rnd(0, 6), s);
    addBox(x - 0.8 * s, x + 0.8 * s, z - 0.6 * s, z + 0.6 * s, 0.75 * s);
  }
  place(table, 5, 4, 0.4);
  addBox(3.9, 6.1, 3.0, 5.0, 0.8);
  place(lantern, 5, 4, 0, 1, 0.78);
  place(lantern, HOUSE.x - 2.6, HOUSE.z - 2, 0.5);
  place(pit, -5, 5);
  addCircle(-5, 5, 0.75, 0.4);
  benchSrc = bench;
  place(bench, 2.6, 10, -Math.PI / 2);
  place(bench, -2.6, 15, Math.PI / 2);
  place(bench, HOUSE.x, HOUSE.z - 2.3, 0);
  for (const [x, z] of [[1.9, 1], [-1.9, 9], [1.9, 18], [-8, -2.4], [8, -2.4]]) {
    place(lamp, x, z, x > 0 ? Math.PI : 0);
    addCircle(x, z, 0.2);
    const l = new THREE.PointLight(0xffc27a, 0, 12, 1.8);
    l.position.set(x, 3.2, z);
    scene.add(l);
    lampLights.push(l);
  }
  const hdr = new HDRLoader();
  hdr.loadAsync('/3d/sky/qwantani_night_puresky.hdr').then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    nightTex = t;
    nightEnv = pmrem.fromEquirectangular(t).texture;
  });
})();
loadRealSky();

// ---------- people ----------
// Rigged, animated people (src/avatar.js); main.js sets each one's look.
function person(look) {
  const g = new THREE.Group(), body = new THREE.Group(), av = new Avatar(look);
  body.add(av.root);
  g.add(body);
  scene.add(g);
  return { g, body, av, human: av.root, yaw: 0, anim: null, t: 0, px: 0, pz: 0, beast: null };
}
const P = { me: person(DEFAULTS.him), them: person(DEFAULTS.her) };
export const setLook = (who, look) => P[who].av.setLook(look);
// Character creator: camera comes close and the player faces it.
let close = false;
export function closeUp(on) {
  close = on;
}

// ---------- animals for "us as animals" (built from shapes; forward is +z) ----------
const fur = (c, r = 0.95) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const EYE = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });
function eyes(parent, x, y, z, r = 0.025) {
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(r, 10, 8), EYE, s * x, y, z, parent);
}
function quadruped(g, color, s, ear) {
  const m = fur(color), legs = [];
  mesh(new THREE.CapsuleGeometry(0.2 * s, 0.55 * s, 6, 14), m, 0, 0.45 * s, 0, g).rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.17 * s, 16, 12), m, 0, 0.62 * s, 0.44 * s, g);
  mesh(new THREE.ConeGeometry(0.08 * s, 0.2 * s, 10), m, 0, 0.58 * s, 0.63 * s, g).rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.03 * s, 8, 6), EYE, 0, 0.6 * s, 0.73 * s, g); // nose
  eyes(g, 0.07 * s, 0.68 * s, 0.57 * s, 0.022 * s);
  for (const dx of [-0.09, 0.09]) mesh(new THREE.ConeGeometry(0.05 * s, ear * s, 6), m, dx * s, (0.76 + ear / 2) * s, 0.4 * s, g);
  for (const [dx, dz] of [[-0.1, 0.24], [0.1, 0.24], [-0.1, -0.24], [0.1, -0.24]]) {
    const hip = new THREE.Group();
    hip.position.set(dx * s, 0.36 * s, dz * s);
    mesh(new THREE.CylinderGeometry(0.045 * s, 0.035 * s, 0.36 * s, 6), m, 0, -0.18 * s, 0, hip);
    g.add(hip);
    legs.push(hip);
  }
  mesh(new THREE.CylinderGeometry(0.025 * s, 0.065 * s, 0.45 * s, 6), m, 0, 0.58 * s, -0.5 * s, g).rotation.x = -0.9;
  return { legs };
}
function buildAnimal(kind, who) {
  const g = new THREE.Group(), shade = (c) => new THREE.Color(c).offsetHSL(0, 0, who === 'them' ? 0.07 : 0);
  let rig = {};
  if (kind === 'wolf') rig = quadruped(g, shade(0x8a857e), 1.1, 0.17);
  else if (kind === 'cat') rig = quadruped(g, shade(0xd4873e), 0.62, 0.15);
  else if (kind === 'otter') (rig = quadruped(g, shade(0x5b3f2a), 0.8, 0.04)), g.scale.set(1, 0.75, 1.25);
  else if (kind === 'swan') {
    const white = fur(shade(0xf2f0ea), 0.6);
    mesh(new THREE.SphereGeometry(0.3, 20, 14), white, 0, 0.3, -0.05, g).scale.set(0.85, 0.6, 1.3);
    const neck = new THREE.CatmullRomCurve3([V(0, 0.35, 0.22), V(0, 0.65, 0.3), V(0, 0.9, 0.18), V(0, 1.02, 0.3)]);
    mesh(new THREE.TubeGeometry(neck, 16, 0.045, 8), white, 0, 0, 0, g);
    mesh(new THREE.SphereGeometry(0.075, 12, 10), white, 0, 1.03, 0.33, g);
    mesh(new THREE.ConeGeometry(0.03, 0.13, 8), fur(0xe8752a, 0.5), 0, 1.01, 0.45, g).rotation.x = Math.PI / 2;
    eyes(g, 0.05, 1.06, 0.36, 0.015);
  } else if (kind === 'caterpillar') {
    const green = fur(shade(0x7fb83a), 0.7);
    rig.segs = [];
    for (let i = 0; i < 7; i++) rig.segs.push(mesh(new THREE.SphereGeometry(i ? 0.1 : 0.12, 14, 10), green, 0, 0.1, 0.32 - i * 0.12, g));
    eyes(g, 0.05, 0.16, 0.43, 0.02);
    for (const dx of [-0.04, 0.04]) mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 4), EYE, dx, 0.27, 0.34, g);
  } else if (kind === 'butterfly') {
    mesh(new THREE.CapsuleGeometry(0.03, 0.25, 4, 8), EYE, 0, 0.6, 0, g).rotation.x = Math.PI / 2;
    const wingMat = new THREE.MeshStandardMaterial({ color: who === 'them' ? 0x5aa9ff : 0xff8a3d, roughness: 0.5, side: THREE.DoubleSide });
    rig.wings = [-1, 1].map((sd) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.6, 0);
      const w = mesh(new THREE.CircleGeometry(0.22, 20), wingMat, sd * 0.2, 0, 0, pivot);
      w.rotation.x = -Math.PI / 2;
      w.scale.set(1, 1.3, 1);
      g.add(pivot);
      return { pivot, sd };
    });
  }
  if (kind === 'fox' && foxGltf) {
    const m = cloneSkinned(foxGltf.scene);
    m.traverse((o) => o.material && (o.material.userData.real = true)); // toon shading on the fox blacked out the whole screen: keep its own material
    const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
    m.scale.setScalar(0.75 / size.y); // about 75 cm tall at the ears
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (who === 'them') (o.material = o.material.clone()), o.material.color.setRGB(1, 0.85, 0.72);
    });
    g.add(m);
    const mixer = new THREE.AnimationMixer(m), clip = (n) => mixer.clipAction(THREE.AnimationClip.findByName(foxGltf.animations, n));
    rig = { mixer, idle: clip('Survey'), walk: clip('Walk'), run: clip('Run') };
    rig.idle.play();
  }
  return { g, ...rig };
}


// ---------- imagined items ----------
const items = [];
function emojiSprite(emoji) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.font = '100px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(emoji, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true }));
}

// ---------- API used by main.js ----------
export function addItem(it, pos) {
  const s = emojiSprite(it.emoji);
  const [x, z] = toM(pos.x, pos.y);
  s.position.set(x, 0.6, z);
  s.scale.setScalar(0.001);
  scene.add(s);
  items.push({ s, t: 0, x, z });
}
export function night(on) {
  nightTarget = on ? 1 : 0;
}
export function screen(x, y, h = 0) {
  const [mx, mz] = toM(x, y);
  const v = V(mx, h, mz).project(camera);
  return { x: ((v.x + 1) / 2) * vw, y: ((1 - v.y) / 2) * vh, hidden: v.z > 1 };
}
const ray = new THREE.Raycaster(), plane = new THREE.Plane(UP, 0), hit = new THREE.Vector3();
export function pick(e) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 }, camera);
  if (!ray.ray.intersectPlane(plane, hit)) return null;
  const [x, y] = toL(hit.x, hit.z);
  return { x, y };
}
// Tallest surface under (x,y) that you can stand on from height h (steps up to 0.45 m happen on their own).
export function ground(x, y, h = 0) {
  const [mx, mz] = toM(x, y);
  let g = 0;
  for (const s of solids) {
    if (s.top > h + 0.45 || s.top > 50) continue;
    const inside = s.r ? Math.hypot(mx - s.cx, mz - s.cz) < s.r : mx > s.x0 && mx < s.x1 && mz > s.z0 && mz < s.z1;
    if (inside) g = Math.max(g, s.top);
  }
  return g;
}
export function blocked(x, y, h = 0) {
  const [mx, mz] = toM(x, y), R = 0.3;
  if (mx < -45 || mx > 34 || Math.abs(mz) > 34) return true; // west edge runs out into the sea
  for (const s of solids) {
    if (s.top <= h + 0.45) continue;
    if (s.r ? Math.hypot(mx - s.cx, mz - s.cz) < s.r + R : mx > s.x0 - R && mx < s.x1 + R && mz > s.z0 - R && mz < s.z1 + R) return true;
  }
  return false;
}
export function setAnimal(who, kind) {
  const p = P[who];
  p.want = kind;
  if (kind === 'fox' && !foxGltf) return void foxReady.then(() => p.want === 'fox' && setAnimal(who, 'fox'));
  if (p.beast) p.body.remove(p.beast.g);
  p.beast = kind ? buildAnimal(kind, who) : null;
  if (p.beast) p.body.add(p.beast.g);
  p.human.visible = !kind;
}
// games signpost + pond (positions come from games.js)
export function addSign(x, z) {
  mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.7, 8), mat.wood, x, 0.85, z);
  const c = document.createElement('canvas');
  [c.width, c.height] = [256, 128];
  const k = c.getContext('2d');
  k.fillStyle = '#6b4a2f';
  k.fillRect(0, 0, 256, 128);
  k.fillStyle = '#fff3e0';
  k.font = 'bold 40px Nunito, sans-serif';
  k.textAlign = 'center';
  k.fillText('Games', 128, 58);
  k.font = '38px "Segoe UI Emoji","Apple Color Emoji",sans-serif';
  k.fillText('🙈 🐾', 128, 106);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const board = mesh(new THREE.BoxGeometry(1.1, 0.55, 0.06), [mat.wood, mat.wood, mat.wood, mat.wood, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), mat.wood], x, 1.5, z + 0.05);
  board.rotation.y = 0.35;
  addCircle(x, z, 0.15);
}
export function addPond(x, z, r) {
  const water = mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshStandardMaterial({ color: 0x24505e, roughness: 0.06, metalness: 0.2 }), x, 0.03, z);
  water.rotation.x = -Math.PI / 2;
  water.castShadow = false;
  pond = { cx: x, cz: z, r }; // anyone can wade in; people who can't swim drown (main.js)
  const rim = mesh(new THREE.TorusGeometry(r, 0.22, 8, 56), mat.stone, x, 0.04, z);
  rim.rotation.x = -Math.PI / 2;
  rim.scale.z = 0.5;
}
let bushSrc, benchSrc, pond;
export const setPondOpen = () => {}; // water is always open now; swimming is decided in main.js
// 'sea' past the waterline, 'pond' inside the pond, else null
export function inWater(x, y) {
  const [mx, mz] = toM(x, y);
  if (mx < -38.8) return 'sea';
  return pond && Math.hypot(mx - pond.cx, mz - pond.cz) < pond.r - 0.35 ? 'pond' : null;
}
// nearest dry spot: up the beach, or just outside the pond rim
export function shore(x, y) {
  const [mx, mz] = toM(x, y);
  if (mx < -38.8 || !pond) return toL(-34, mz);
  const a = Math.atan2(mz - pond.cz, mx - pond.cx);
  return toL(pond.cx + Math.cos(a) * (pond.r + 1.2), pond.cz + Math.sin(a) * (pond.r + 1.2));
}
export function addBench(x, z, rot) {
  ready.then(() => place(benchSrc, x, z, rot));
}
export function addBush(x, z) {
  ready.then(() => place(bushSrc, x, z, rnd(0, 6), 1.4));
}
export function swingSeat(who, i) {
  P[who].ride = i;
}
export function swingPush(i) {
  const s = swings[i];
  if (s.amp < 0.03) s.ph = 0; // a first push starts it moving forward
  s.amp = Math.min(0.85, s.amp + 0.2);
}
export const face = (who, yaw) => P[who] && ((P[who].yaw = yaw), (P[who].g.rotation.y = yaw));
export function anim(who, kind) {
  Object.assign(P[who], { anim: kind, t: 0 });
}
export const loaded = ready;
export const whereAmI = () => ({ ...geo }); // time-zone city only, shared with your partner for the "connecting from" map

const focus = new THREE.Vector3(), camGoal = new THREE.Vector3();
let time = 0, frontFade = 1;
// ---------- anime look ----------
const RAMP = new THREE.DataTexture(new Uint8Array([150, 200, 238, 255]), 4, 1, THREE.RedFormat);
RAMP.minFilter = RAMP.magFilter = THREE.NearestFilter;
RAMP.needsUpdate = true;
const TOON = new WeakMap(), glow = [], LEAF = new THREE.Color(0.55, 0.72, 0.5);
function toToon(o) {
  let t = TOON.get(o);
  if (o.userData.real) return o; // models that break under toon shading (the fox)
  if (t) return t;
  if (o.alphaTest > 0) { // leaf and grass cards: toon bands turn their back faces black, so they keep soft shading,
    o.color.multiply(LEAF); //  toned down once to match the brighter fill light
    TOON.set(o, o);
    return o;
  }
  t = new THREE.MeshToonMaterial({ gradientMap: RAMP });
  // colours are shared, not copied, so tints set on either material show on both
  for (const k of ['name', 'color', 'map', 'alphaMap', 'alphaTest', 'transparent', 'opacity', 'side', 'emissive', 'emissiveMap', 'emissiveIntensity', 'vertexColors', 'depthWrite', 'fog', 'alphaToCoverage']) if (o[k] !== undefined) t[k] = o[k];
  // keep the wind sway and grass tint shaders, then flatten photo textures toward their blurred colour: painted, not photographic
  t.onBeforeCompile = (sh, r) => {
    o.onBeforeCompile(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    #if defined(USE_MAP) && !defined(USE_ALPHATEST) // leaf cards blur into their see-through edges, so leave them sharp
      vec3 blur = texture2D(map, vMapUv, 6.0).rgb * diffuse;
      diffuseColor.rgb = mix(blur, diffuseColor.rgb, 0.18); // mostly flat painted colour, a hint of texture
    #endif
    { // olive and dry foliage → fresh green (brick, wood and stone are redder, so they're left alone)
      vec3 c = diffuseColor.rgb;
      float leafy = smoothstep(0.03, 0.1, c.g - c.b) * step(c.r, c.g * 1.25);
      diffuseColor.rgb = mix(c, c * vec3(0.72, 1.12, 0.62), leafy);
    }`);
  };
  t.customProgramCacheKey = () => 'toon' + o.customProgramCacheKey();
  if (o.emissiveIntensity && o.emissive.getHex()) glow.push([o, t]); // e.g. house windows, whose glow is set at night
  TOON.set(o, t);
  return t;
}
// Ink outline: a back-face shell of each skinned mesh, pushed out a fixed number of pixels on screen.
const INK = new THREE.MeshBasicMaterial({ color: 0x2b1f24, side: THREE.BackSide });
INK.onBeforeCompile = (sh) => {
  sh.uniforms.uRes = RES;
  sh.vertexShader = 'uniform vec2 uRes;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
  vec2 inkDir = normalize((projectionMatrix * vec4(normalize(normalMatrix * objectNormal), 0.0)).xy + 1e-5);
  gl_Position.xy += inkDir * 1.6 * gl_Position.w * 2.0 / uRes;`);
};
const noHit = () => {};
function animeify() {
  scene.traverse((m) => {
    if (!m.isMesh || m.userData.ink) return;
    if (Array.isArray(m.material)) m.material = m.material.map((x) => (x.isMeshStandardMaterial ? toToon(x) : x));
    else if (m.material?.isMeshStandardMaterial) m.material = toToon(m.material);
    if (m.isSkinnedMesh && !m.userData.inked && !/eye/i.test(m.name)) {
      m.userData.inked = true;
      const h = new THREE.SkinnedMesh(m.geometry, INK);
      h.bind(m.skeleton, m.bindMatrix);
      Object.assign(h, { castShadow: false, receiveShadow: false, frustumCulled: false, raycast: noHit });
      h.userData.ink = true;
      m.add(h);
    }
  });
}
const petals = (() => {
  if (!ANIME) return null;
  const n = LOW ? 90 : 220, p = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) [p[i * 3], p[i * 3 + 1], p[i * 3 + 2], seed[i]] = [rnd(-14, 14), rnd(0, 9), rnd(-14, 14), rnd(0, 6.28)];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.beginPath();
  x.ellipse(16, 16, 13, 7, 0.6, 0, Math.PI * 2);
  x.fill();
  const m = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), color: 0xffc4d6, size: 0.13, transparent: true, depthWrite: false, alphaTest: 0.1 });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  scene.add(pts);
  return { g, p, seed, n, m };
})();
function updatePetals(dt, at) {
  const { p, seed, n, g, m } = petals;
  m.color.setHex(sun.intensity < 0.4 ? 0xfff1a8 : 0xffc4d6); // after dark they read as fireflies
  for (let i = 0; i < n; i++) {
    const k = i * 3, s = seed[i];
    p[k] += (Math.sin(time * 0.9 + s) * 0.5 + 0.25) * dt;
    p[k + 1] -= (0.35 + (s % 1) * 0.3) * dt;
    p[k + 2] += Math.cos(time * 0.7 + s * 1.3) * 0.4 * dt;
    if (p[k + 1] < 0) [p[k], p[k + 1], p[k + 2]] = [at.x + rnd(-14, 14), rnd(6, 9), at.z + rnd(-14, 14)];
    for (const [j, c] of [[k, at.x], [k + 2, at.z]]) if (Math.abs(p[j] - c) > 14) p[j] -= Math.sign(p[j] - c) * 28; // stay around you
  }
  g.attributes.position.needsUpdate = true;
}
let animeTick = 0;

export function update(me, them, showThem, dt) {
  time += dt;
  for (const [key, a] of [['me', me], ['them', them]]) {
    const p = P[key], [x, z] = toM(a.x, a.y);
    p.g.visible = key === 'me' || showThem;
    const dx = x - p.px, dz = z - p.pz, moving = Math.hypot(dx, dz) > 0.002;
    // speed is smoothed so the walk/run animation and facing don't flicker on uneven frames
    const raw = Math.hypot(dx, dz) / Math.max(dt, 1e-3);
    p.spd = (p.spd || 0) + (raw - (p.spd || 0)) * (1 - Math.exp(-10 * dt));
    if (moving && raw > 0.4) p.yaw = Math.atan2(dx, dz);
    let d = p.yaw - p.g.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (close && key === 'me') d = Math.atan2(Math.sin(-p.g.rotation.y), Math.cos(p.g.rotation.y));
    else if (p.anim === 'hug') {
      const o = P[key === 'me' ? 'them' : 'me'].g.position, face = Math.atan2(o.x - x, o.z - z) - p.g.rotation.y;
      d = Math.atan2(Math.sin(face), Math.cos(face));
    }
    p.g.rotation.y += d * (1 - Math.exp(-10 * dt));
    p.g.position.set(x, a.h || 0, z);
    if (p.ride != null) { // on a swing: hang from the pivot, tilt with the chains, sit
      const pv = swings[p.ride].pivot, ang = pv.rotation.x;
      p.g.position.set(pv.position.x, pv.position.y - 2.05 * Math.cos(ang) - 0.42, pv.position.z - 2.05 * Math.sin(ang));
      p.g.rotation.set(ang, 0, 0);
      p.anim = 'sit';
    } else p.g.rotation.x = 0;
    [p.px, p.pz] = [x, z];
    // body animation: mocap clips in avatar.js; kiss lean and falling over stay simple body tilts
    p.t += dt;
    let rx = 0;
    if (p.anim === 'kiss' && p.t < 0.9) rx = 0.18 * Math.sin((p.t / 0.9) * Math.PI);
    else if (p.anim === 'fall' && p.t < 1.4) rx = Math.PI / 2 * Math.min(1, Math.sin(Math.min(1, p.t / 1.4) * Math.PI) * 1.6);
    else if (p.anim === 'lie' && !moving) rx = -Math.PI / 2 * Math.min(1, p.t / 0.6); // on your back, looking at the sky
    else if (!((p.anim === 'hug' && p.t < 1.3) || (p.anim === 'dance' && p.t < 3) || ((p.anim === 'sit' || p.anim === 'rest') && !moving) || (p.anim === 'slide' && p.t < 2.5) || (p.anim === 'pick' && p.t < 1.6) || (p.anim === 'drown' && p.t < 2.2))) p.anim = null;
    p.body.rotation.set(rx, 0, 0);
    const act = ['sit', 'slide', 'rest'].includes(p.anim) ? 'sit' : close && key === 'me' ? 'talk' : p.anim;
    // sitting on the grass: the bench pose, lowered to the ground; lying: lifted so the body rests on the grass; drowning: sink
    p.body.position.y = p.anim === 'rest' ? -0.36 * Math.min(1, p.t / 0.4) : p.anim === 'lie' ? 0.14 : p.anim === 'drown' ? -Math.min(1.7, p.t * 1.1) : 0;
    if (!p.beast) p.av.update(dt, p.spd, Math.abs(a.vh || 0) > 0.5, act);
    const b = p.beast; // animal limbs: legs swing, wings flap, caterpillar ripples
    if (b) {
      if (b.mixer) {
        const next = !moving ? b.idle : Math.hypot(dx, dz) / dt > 3 ? b.run : b.walk;
        if (next !== b.cur) (b.cur && b.cur.fadeOut(0.2), next.reset().fadeIn(0.2).play(), (b.cur = next));
        b.mixer.update(dt);
      }
      b.legs?.forEach((l, i) => (l.rotation.x = moving ? Math.sin(time * 14 + (i % 3 ? Math.PI : 0)) * 0.6 : 0));
      b.wings?.forEach((w) => (w.pivot.rotation.z = w.sd * Math.sin(time * 18) * 0.8));
      b.segs?.forEach((sg, i) => (sg.position.y = 0.1 + (moving ? Math.max(0, Math.sin(time * 9 - i * 0.9)) * 0.06 : 0)));
      if (b.wings) p.body.position.y += 0.3 + Math.sin(time * 3) * 0.08;
    }
  }
  const mp = P.me.g.position;
  adapt();
  focus.lerp(mp, 1 - Math.exp(-12 * dt));
  const inside = inHouse(mp.x, mp.z);
  const wide = vw > vh * 1.1, side = close && wide ? 0.55 : 0;
  if (close) camGoal.set(focus.x + side, focus.y + 1.35, focus.z + (wide ? 2.6 : 3.4));
  else if (sunsetOn) camGoal.set(focus.x + 4.2, focus.y + 1.9, focus.z + 1.2);
  else { const r = inside ? 4.2 : 7; camGoal.set(focus.x + Math.sin(camYaw) * r, focus.y + (inside ? 4.5 : 4.4), focus.z + Math.cos(camYaw) * r); }
  camera.position.lerp(camGoal, 1 - Math.exp(-7 * dt)); // keep the character centred, no rubber-band lag
  if (sunsetOn && !close) camera.lookAt(focus.x - 8, focus.y + 1.4, focus.z);
  else camera.lookAt(focus.x + side, focus.y + (close ? (wide ? 1.0 : 0.62) : 1.1), focus.z);
  house.roof.visible = !inside;
  seeRay.value.subVectors(see.set(mp.x, mp.y + 1.0, mp.z), camera.position);
  seeLen.value = seeRay.value.length();
  seeRay.value.divideScalar(seeLen.value || 1);
  frontFade += ((inside ? 0.18 : 1) - frontFade) * Math.min(1, dt * 6);
  mat.brickFront.opacity = frontFade;
  mat.brickFront.depthWrite = frontFade > 0.9;
  // swings are pendulums (2 m chains: about 2.2 rad/s); pushes add swing, air slowly takes it away; empty ones drift in the wind
  swings.forEach((s) => {
    s.ph += dt * 2.19;
    s.amp *= Math.exp(-0.12 * dt);
    s.pivot.rotation.x = s.amp > 0.03 ? s.amp * Math.sin(s.ph) : Math.sin(time * 1.7 + s.phase) * 0.05;
  });
  for (const it of items) {
    it.t += dt;
    const k = Math.min(1, it.t / 0.5), back = 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2; // ease-out-back pop
    it.s.scale.setScalar(1.1 * back);
    it.s.position.y = 0.6 + Math.sin(time * 1.5 + it.x) * 0.05;
  }
  updateSky(dt, focus);
  if (ANIME) {
    if (animeTick++ % 15 === 0) animeify(); // new avatar parts and animals get the look within a quarter second
    for (const [o, t] of glow) t.emissiveIntensity = o.emissiveIntensity;
    hemi.intensity *= 2.4; // toon materials ignore the sky reflections, so the soft fill light does that job
    updatePetals(dt, focus);
  }
  updatePrecip(dt, focus);
  wind.value += dt * (0.7 + Math.min(2, weather.wind / 20));
  seaT.value += dt;
  for (const b of birds) {
    const d = b.userData, z = ((seaT.value * d.v + d.o) % 260) - 130;
    b.position.set(d.x, d.y + Math.sin(seaT.value * 0.7 + d.o) * 0.8, z);
    b.scale.set(2.6, 1.0 * (0.35 + 0.65 * Math.abs(Math.sin(seaT.value * d.f + d.o))), 1); // wings beat
  }
  {
    const p = P.me.g.position, sp = Math.hypot(p.x - (tickSound.lx ?? p.x), p.z - (tickSound.lz ?? p.z)) / Math.max(dt, 1e-3);
    [tickSound.lx, tickSound.lz] = [p.x, p.z];
    tickSound(dt, { sea: Math.max(0, p.x + 38), moving: sp > 0.6 && sp < 20, sunset: sunsetU.value, night: !birds.length || animeSky.top.getHSL({}).l < 0.15 });
  }
  composer.render(dt);
}
