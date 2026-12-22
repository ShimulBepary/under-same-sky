// Rigged 3D people for Under Same Sky: Quaternius Universal Base Characters + Universal Animation Library (CC0).
// The free pack ships bodies in underwear, so clothes are built here as thin skinned shells over the body,
// picked by which bone moves each vertex (chest -> shirt, thighs -> trousers, feet -> shoes).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SKINS, HAIR_COLORS, CLOTH_COLORS, sanitizeLook } from '../lib/look.js';

const DIR = '/3d/people/';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const texLoader = new THREE.TextureLoader();
// anime face: big glossy eyes and soft blush, painted once on a canvas and stuck on the face
const animeFace = (() => {
  const c = document.createElement('canvas');
  [c.width, c.height] = [256, 128];
  const x = c.getContext('2d');
  for (const s of [-1, 1]) {
    const cx = 128 + s * 46, cy = 58;
    x.fillStyle = 'rgba(255,110,140,0.5)'; // blush
    x.beginPath(); x.ellipse(cx + s * 14, cy + 40, 22, 9, 0, 0, 7); x.fill();
    x.fillStyle = '#fff'; // white of the eye
    x.beginPath(); x.ellipse(cx, cy, 23, 31, 0, 0, 7); x.fill();
    const g = x.createLinearGradient(0, cy - 26, 0, cy + 26); // iris: dark top, light bottom, like anime eyes
    g.addColorStop(0, '#1c1220'); g.addColorStop(0.6, '#4a2c22'); g.addColorStop(1, '#a8673f');
    x.fillStyle = g;
    x.beginPath(); x.ellipse(cx, cy + 2, 20, 28, 0, 0, 7); x.fill();
    x.fillStyle = '#140c1c'; x.beginPath(); x.ellipse(cx, cy + 4, 8, 12, 0, 0, 7); x.fill(); // pupil
    x.fillStyle = '#fff'; x.beginPath(); x.ellipse(cx - 7, cy - 9, 7, 9, 0, 0, 7); x.fill(); // highlights
    x.beginPath(); x.arc(cx + 6, cy + 13, 3, 0, 7); x.fill();
    x.strokeStyle = '#1a1020'; x.lineWidth = 7; x.lineCap = 'round'; // thick upper lash line
    x.beginPath(); x.ellipse(cx, cy + 2, 26, 31, 0, Math.PI * 1.08, Math.PI * 1.92); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.05, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false });
})();
const HEAD = 1.42; // chibi-leaning proportions: big round head on a small body, like cute anime game characters
const cache = new Map();
// a failed load is forgotten, so the next look change retries it
const once = (key, make) => cache.get(key) ?? cache.set(key, make().catch((e) => (cache.delete(key), Promise.reject(e)))).get(key);
const warn = (e) => console.warn('avatar:', e);
const free = (m, keepSkeleton) => (m.removeFromParent(), m.material.dispose(), m.skeleton !== keepSkeleton && m.skeleton?.dispose());
const gltf = (file) => once(file, () => loader.loadAsync(DIR + file));
const tex = (file) =>
  once(file, () =>
    texLoader.loadAsync(DIR + file).then((t) => {
      t.flipY = false; // glTF UV convention
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }),
  );
export const preload = () => Promise.all(['male.glb', 'female.glb', 'anims.glb'].map(gltf));

// Clothing regions by bone: a vertex belongs to the bone that moves it most. The waist is cut at a fixed
// height instead (bone borders there zig-zag), and only whole triangles are kept so hems and cuffs stay clean.
const SIDES = (names) => names.flatMap((n) => [`${n}_l`, `${n}_r`]);
const TORSO = ['pelvis', 'spine_01', 'spine_02', 'spine_03'];
const REGIONS = {
  tee: { bones: [...TORSO, ...SIDES(['clavicle', 'upperarm'])], waist: 'above', off: 0.012 },
  long: { bones: [...TORSO, ...SIDES(['clavicle', 'upperarm', 'lowerarm'])], waist: 'above', off: 0.012 },
  trousers: { bones: [...TORSO, ...SIDES(['thigh', 'calf'])], waist: 'below', off: 0.008 },
  shorts: { bones: [...TORSO, ...SIDES(['thigh'])], waist: 'below', off: 0.008 },
  shoes: { bones: SIDES(['foot', 'ball', 'ball_leaf']), off: 0.012 },
};

function shellGeometry(body, region) {
  const g = body.geometry, bones = body.skeleton.bones, R = REGIONS[region];
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position, nor = g.attributes.normal;
  const want = new Set(R.bones);
  // waist height: a little above the pelvis-to-spine joint in the rest pose; trousers reach 4 cm higher, under the top
  const at = (name) => new THREE.Matrix4().copy(body.skeleton.boneInverses[bones.findIndex((b) => b.name === name)]).invert().elements[13];
  const waist = at('spine_01') + 0.03;
  const inRegion = new Uint8Array(pos.count);
  for (let v = 0; v < pos.count; v++) {
    let best = 0, bi = 0;
    for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > best) [best, bi] = [sw.getComponent(v, k), si.getComponent(v, k)];
    const name = bones[bi]?.name;
    let ok = want.has(name);
    if (ok && TORSO.includes(name) && R.waist) ok = R.waist === 'above' ? pos.getY(v) > waist : pos.getY(v) < waist + 0.04;
    inRegion[v] = ok ? 1 : 0;
  }
  const src = g.index.array, keep = [];
  for (let i = 0; i < src.length; i += 3) {
    if (inRegion[src[i]] + inRegion[src[i + 1]] + inRegion[src[i + 2]] === 3) keep.push(src[i], src[i + 1], src[i + 2]);
  }
  const out = new THREE.BufferGeometry();
  for (const name of ['normal', 'uv', 'skinIndex', 'skinWeight']) out.setAttribute(name, g.attributes[name]);
  const p = new Float32Array(pos.count * 3), off = REGIONS[region].off;
  for (let v = 0; v < pos.count; v++) {
    p[v * 3] = pos.getX(v) + nor.getX(v) * off;
    p[v * 3 + 1] = pos.getY(v) + nor.getY(v) * off;
    p[v * 3 + 2] = pos.getZ(v) + nor.getZ(v) * off;
  }
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  out.setIndex(keep);
  return out;
}
const shellCache = new Map();
const shell = (bodyKey, body, region) => {
  const k = `${bodyKey}:${region}`;
  if (!shellCache.has(k)) shellCache.set(k, shellGeometry(body, region));
  return shellCache.get(k);
};

// Soft woven-fabric bump so clothes don't look like plastic.
let fabricMap;
function fabric() {
  if (fabricMap) return fabricMap;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'), img = x.createImageData(64, 64);
  for (let i = 0; i < 64 * 64; i++) {
    const u = i % 64, v = (i / 64) | 0, w = 128 + 40 * Math.sin(u * 1.6) * Math.sin(v * 1.6) + (Math.random() - 0.5) * 30;
    img.data.set([w, w, w, 255], i * 4);
  }
  x.putImageData(img, 0, 0);
  fabricMap = new THREE.CanvasTexture(c);
  fabricMap.wrapS = fabricMap.wrapT = THREE.RepeatWrapping;
  fabricMap.repeat.set(24, 24);
  return fabricMap;
}
const cloth = (hex, rough = 0.92) => new THREE.MeshStandardMaterial({ color: hex, roughness: rough, bumpMap: fabric(), bumpScale: 0.6 });

// Hair textures are neutral grey (~0.27 linear), so tinting by colour / 0.27 gives the chosen colour.
const hairTint = (hex) => new THREE.Color(hex).multiplyScalar(1 / 0.27);

// Speeds (m/s) the clips were animated at, so feet don't slide.
const GAIT = { Walk_Loop: 1.4, Jog_Fwd_Loop: 3.6, Sprint_Loop: 6.2 };

export class Avatar {
  constructor(look) {
    this.root = new THREE.Group();
    this.look = sanitizeLook(look);
    this.state = '';
    this.hug = 0;
    this.ready = this.apply().catch(warn);
  }

  // Looks are applied one at a time, always the newest, so fast taps in the creator can't race.
  setLook(raw) {
    this.look = sanitizeLook(raw);
    // many changes while one is loading collapse into a single re-dress with the newest look
    if (!this.pending) this.pending = this.ready = this.ready.then(() => ((this.pending = null), this.apply())).catch(warn);
    return this.ready;
  }

  async apply() {
    const look = this.look, sig = JSON.stringify(look);
    if (sig === this.applied) return;
    const key = look.body === 'her' ? 'female' : 'male';
    if (this.parts?.key !== key) await this.build(key);
    await this.dress(look);
    this.applied = sig;
  }

  async build(key) {
    const [src, anims] = await Promise.all([gltf(`${key}.glb`), gltf('anims.glb')]);
    const model = cloneSkinned(src.scene);
    const bones = new Map();
    let body;
    model.traverse((o) => {
      if (o.isBone) bones.set(o.name, o);
      if (o.isSkinnedMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // bounds don't follow the animated skeleton
        if (/superhero/i.test(o.name)) body = o;
        if (o.name === 'Eyebrows') o.material = o.material.clone(); // tinted per person
      }
    });
    body.material = body.material.clone();
    const old = this.parts; // previous body after a him/her switch
    if (old) {
      old.extra.forEach((m) => free(m, old.body.skeleton));
      old.body.material.dispose();
      this.mixer.uncacheRoot(old.model);
      this.root.remove(old.model);
    }
    this.parts = { model, body, bones, key, extra: [], darkMap: body.material.map };
    this.model = model;
    this.root.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    this.clips = Object.fromEntries(anims.animations.map((c) => [c.name, c]));
    this.actions = {};
    this.state = '';
    this.arms = ['upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r'].map((n) => bones.get(n));
    this.play('Idle_Loop');
    // anime face, placed in the rest pose: in front of the eyes, facing forward, riding on the head bone
    const head = bones.get('Head'), eyes = model.getObjectByName('Eyes');
    model.updateMatrixWorld(true);
    eyes.geometry.computeBoundingBox();
    const bb = eyes.geometry.boundingBox, mid = bb.getCenter(new THREE.Vector3()), w = (bb.max.x - bb.min.x) * 1.75;
    const m0 = mid, front = bb.max; // the eye mesh's box is already in model space (model faces +z)
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.45, w * 0.725), animeFace);
    face.position.copy(head.worldToLocal(model.localToWorld(new THREE.Vector3(m0.x, m0.y - w * 0.12, Math.max(front.z, m0.z) + w * 0.06))));
    face.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(model.getWorldQuaternion(new THREE.Quaternion())));
    face.renderOrder = 2;
    head.add(face);
    eyes.visible = false;
  }

  async dress(look) {
    const { model, body, bones, key, extra, darkMap } = this.parts;
    // load everything first, then swap in one go (no flicker)
    const light = look.skin < 3;
    const hairs = [look.hair, look.beard && 'beard'].filter((x) => x && x !== 'none');
    const [map, ...hairFiles] = await Promise.all([light ? tex(`skin_${key}_light.webp`) : darkMap, ...hairs.map((h) => gltf(`hair_${h}.glb`))]);
    extra.forEach((m) => free(m, body.skeleton));
    extra.length = 0;
    // skin: the pack has a light and a dark texture; tones in between are tinted
    const tone = new THREE.Color(SKINS[look.skin]), ref = new THREE.Color(light ? SKINS[1] : SKINS[4]);
    body.material.map = map;
    body.material.color.setRGB(tone.r / ref.r, tone.g / ref.g, tone.b / ref.b);
    body.material.needsUpdate = true;
    const attach = (m) => {
      m.castShadow = true;
      m.frustumCulled = false;
      body.parent.add(m);
      extra.push(m);
    };
    // clothes
    const add = (region, color, rough) => {
      const m = new THREE.SkinnedMesh(shell(key, body, region), cloth(color, rough));
      m.bind(body.skeleton, body.bindMatrix);
      attach(m);
    };
    add(look.top, CLOTH_COLORS[look.topColor]);
    add(look.bottom, CLOTH_COLORS[look.bottomColor], 0.96);
    add('shoes', CLOTH_COLORS[look.shoes], 0.6);
    // hair (and beard) share the body's skeleton
    const tint = hairTint(HAIR_COLORS[look.hairColor]);
    model.traverse((o) => o.name === 'Eyebrows' && o.material.color.copy(tint));
    for (const hs of hairFiles) {
      let srcMesh;
      hs.scene.traverse((o) => o.isSkinnedMesh && (srcMesh = o));
      const m = srcMesh.clone();
      m.material = srcMesh.material.clone();
      m.material.color.copy(tint);
      m.bind(new THREE.Skeleton(srcMesh.skeleton.bones.map((b) => bones.get(b.name)), srcMesh.skeleton.boneInverses), srcMesh.bindMatrix);
      attach(m);
    }
    this.root.scale.setScalar(look.height);
  }

  play(name, fade = 0.25, speed = 1) {
    const clip = this.clips?.[name];
    if (!clip) return;
    const a = (this.actions[name] ||= this.mixer.clipAction(clip));
    a.timeScale += (speed - a.timeScale) * 0.2; // ease playback rate too
    if (this.state === name) return;
    a.timeScale = speed;
    const prev = this.actions[this.state];
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (/Enter|Start|Land/.test(name)) a.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
    prev?.fadeOut(fade);
    this.state = name;
  }

  // speed in m/s, air = off the ground, act = one-shot from the game ('dance', 'hug', 'sit'...).
  update(dt, speed, air, act) {
    if (!this.mixer) return;
    if (act === 'hug') this.hug = Math.min(1, this.hug + dt * 5);
    else this.hug = Math.max(0, this.hug - dt * 3);
    if (air) this.play('Jump_Loop', 0.15);
    else if (act === 'dance') this.play('Dance_Loop', 0.3);
    else if (act === 'sit') this.play('Sitting_Idle_Loop', 0.4);
    else if (act === 'talk') this.play('Idle_Talking_Loop', 0.4);
    else if (act === 'pick') this.play('Interact', 0.25);
    else if (act === 'drown') this.play('Jump_Loop', 0.2); // arms up, kicking
    else {
      // gait with hysteresis: switching up needs a bit more speed than switching down, so it never flickers
      const g = this.gait || 0, up = (n, a, b) => (g >= n ? a : b);
      this.gait = speed > up(3, 4.2, 5.0) ? 3 : speed > up(2, 1.9, 2.5) ? 2 : speed > up(1, 0.15, 0.35) ? 1 : 0;
      const clamp = (v) => Math.min(1.5, Math.max(0.7, v));
      if (this.gait === 3) this.play('Sprint_Loop', 0.25, clamp(speed / GAIT.Sprint_Loop));
      else if (this.gait === 2) this.play('Jog_Fwd_Loop', 0.25, clamp(speed / GAIT.Jog_Fwd_Loop));
      else if (this.gait === 1) this.play('Walk_Loop', 0.25, clamp(speed / GAIT.Walk_Loop));
      else this.play('Idle_Loop', 0.35);
    }
    this.mixer.update(dt);
    this.parts.bones.get('Head').scale.setScalar(HEAD);
    // hug: arms reach forward and wrap, layered on whatever the body is doing
    if (this.hug > 0) {
      // bone axes in this rig: X lifts the arm forward, Y swings it inward (tuned by eye)
      const k = this.hug, [ul, ur, ll, lr] = this.arms;
      ul.rotateX(0.85 * k).rotateY(0.45 * k);
      ur.rotateX(0.85 * k).rotateY(-0.45 * k);
      ll.rotateY(0.7 * k);
      lr.rotateY(-0.7 * k);
    }
  }
}
