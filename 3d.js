/* A real-time bouquet (prototype): the same arrangement flowers.js lays out,
   built from the glTF models that blender/export.py writes, lit by one light
   so the heads shade each other, and drawn like an inked illustration: flat
   bands of colour, ink lines where surfaces meet, paper grain.

   mount(host, code, { onProgress, onReady, size, paper }) draws into `host` (sized by CSS)
   and returns { setActive, dispose }. Used for links in the "Ink" style (/ink/<code>) and on its own at
   /3d.html?c=<code>. */
import * as THREE from 'three';
import { GLTFLoader } from '/vendor/three/GLTFLoader.js';

const DEG = Math.PI / 180;
// models are fetched once and shared by every bouquet drawn on the page
const loader = new GLTFLoader();
const cache = new Map();
const load = (name) => cache.get(name) || cache.set(name, loader.loadAsync(`/models/${name}.glb`).then((g) => g.scene)).get(name);

export function mount(host, code, { status, onProgress, onReady, size, paper } = {}) {
const L = Bouquet.render(code, { rendered: true, size, paper }).layout;

// seeded randomness of our own, so a link always shows the same bouquet
let seed = [...code].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0, 0x9e3779b9);
const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5 >>> 0) / 4294967296);

const hsl = (c, dl = 0) => new THREE.Color().setHSL((((c[0] % 360) + 360) % 360) / 360, c[1] / 100,
  Math.min(0.97, Math.max(0.04, (c[2] + dl) / 100)), THREE.SRGBColorSpace);
const hex = (h) => new THREE.Color().setHex(parseInt(h, 16), THREE.SRGBColorSpace);

// ---------- renderer, camera, light ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 80);
const bunch = new THREE.Group(); // everything, turning about the tie point
scene.add(bunch);

scene.add(new THREE.HemisphereLight(0xffffff, 0xd8ccbe, 2.5));
const key = new THREE.DirectionalLight(0xffffff, 2.6); // upper left, a little in front
key.position.set(-5, 9, 9);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -7, right: 7, top: 9, bottom: -5, near: 1, far: 40 });
key.shadow.bias = -0.0006;
key.shadow.normalBias = 0.05;
scene.add(key);

// flat bands of light instead of smooth shading
const ramp = (steps) => {
  const t = new THREE.DataTexture(new Uint8Array(steps), steps.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};
const bands = ramp([188, 188, 230, 230, 255, 255]);
const paperBands = ramp([222, 222, 242, 242, 255, 255]); // paper is pale: it shades gently
const mats = new Map();
const toon = (color, shaded, paper) => {
  const k = color.getHexString() + (shaded ? 's' : '') + (paper ? 'p' : '');
  // a little of its own colour in the shade, so shadows stay coloured instead of going grey
  if (!mats.has(k)) mats.set(k, new THREE.MeshToonMaterial({ color, gradientMap: paper ? paperBands : bands, vertexColors: !!shaded, side: THREE.DoubleSide,
    emissive: color, emissiveIntensity: paper ? 0.2 : 0.12 }));
  return mats.get(k);
};
// The pass that finds the ink lines draws every surface as its direction
// (rgb) plus a number for the thing it belongs to (alpha). A line is drawn
// where the thing changes (crisp outlines), where one petal passes in front of
// another, or where a surface turns sharply.
let things = 0;
const lineMat = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { id: { value: (things++ % 200 + 20) / 255 } },
  vertexShader: 'varying vec3 n; void main(){ n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: 'uniform float id; varying vec3 n; void main(){ vec3 m = normalize(n); gl_FragColor = vec4((gl_FrontFacing ? m : -m) * .5 + .5, id); }',
});

// ---------- models ----------
// a copy of a model, coloured: `tint` parts take `color`, the rest the colour in their name
const meshes = [];
function copy(model, color, named = {}) {
  const o = model.clone(true);
  const whole = lineMat();
  o.traverse((m) => {
    if (!m.isMesh) return;
    const [kind, h] = m.name.split('_');
    m.material = named[kind] ? toon(named[kind], true, kind !== 'ribbon')
      : kind === 'tint' ? toon(color, true)
      : toon(hex(h), kind === 'leaf');
    m.userData.colour = m.material;
    m.userData.line = named[kind] ? lineMat() : whole; // each layer of the wrap is its own thing
    m.castShadow = m.receiveShadow = true;
    meshes.push(m);
  });
  return o;
}

// canvas pixels (800 x 1000, tie point at 400, 775) -> units of 100 px about the tie
const UP = new THREE.Vector3(0, 1, 0);
function place(h) {
  const x = (h.x - 400) / 100, y = (775 - h.y) / 100;
  const d = Math.hypot(x, y - 3.3) / 3.5;
  // the bunch is a dome: the middle comes forward, the rim falls back
  return new THREE.Vector3(x, y, 1.9 * Math.sqrt(Math.max(0, 1 - d * d)) + 0.15);
}

const heads = [];
async function build() {
  const names = new Set(['wrap', ...L.heads.map((h) => h.key), ...L.spikes.map((s) => s.key), ...L.sprays.map((s) => 'sprig-' + s.kind)]);
  let loaded = 0;
  const got = Object.fromEntries(await Promise.all([...names].map(async (n) => {
    const model = await load(n);
    if (onProgress) onProgress(++loaded, names.size);
    return [n, model];
  })));
  const stemMat = toon(hsl(L.greens[0], -8), false), stemLine = lineMat();

  // the wrap: paper behind and in front, tissue, ribbon, the cut stems
  const wrap = copy(got.wrap, null, { back: hsl(L.wrap.outer), front: hsl(L.wrap.outer), inner: hsl(L.wrap.inner), ribbon: hsl(L.wrap.ribbon, -6) });
  wrap.traverse((m) => m.name === 'front' && m.scale.set(1, 0.8, 1)); // the front fold sits lower, so the flowers spill over it
  bunch.add(wrap);

  // greenery fans out behind the flowers, leaning back
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.32);
  for (const s of L.sprays) {
    const o = copy(got['sprig-' + s.kind], s.c ? hsl(s.c) : null);
    o.quaternion.copy(lean).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s.th * DEG))
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, (rnd() - 0.5) * 1.2));
    o.scale.setScalar(s.L / 100 / 5);
    o.position.set(0, 0, -0.25);
    bunch.add(o);
  }

  const add = (h, spike, i = 0, count = 1) => {
    const p = place(h);
    if (spike) p.z -= 0.9; // spires stand behind the dome
    else p.z += 0.5 * (i / count); // heads laid in later sit further forward, so big ones overlap instead of colliding
    const side = spike || h.side;
    // a head faces out from a point behind and below the middle of the bunch;
    // tulips, callas and spires point along their stems instead
    const n = side ? p.clone().sub(new THREE.Vector3(0, -1.5, -0.6)).normalize()
      : p.clone().sub(new THREE.Vector3(0, 0.9, -3.2)).normalize();
    const o = copy(got[h.key], hsl(h.c));
    const s = (h.r / 100) * (spike ? 1.1 : h.key === 'tulip' ? 1.7 : h.key === 'calla' ? 0.95 : h.r > 60 ? 0.96 : 1.12);
    o.scale.setScalar(s);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, n).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rnd() * 6.283));
    const pivot = new THREE.Group(); // sways and leans about the top of the stem
    const base = p.clone().sub(n.clone().multiplyScalar(spike ? 2.1 * s : h.key === 'tulip' ? 0.6 * s : h.key === 'calla' ? 1.0 * s : 0.12));
    pivot.position.copy(base);
    o.quaternion.copy(q);
    pivot.add(o);
    bunch.add(pivot);
    pivot.scale.setScalar(0.001);
    heads.push({ pivot, at: p, phase: rnd() * 6.283, speed: 0.5 + rnd() * 0.6, lean: new THREE.Vector2(), born: 0.25 + heads.length * 0.07 });
    // its stem, curving down to the tie
    const curve = new THREE.QuadraticBezierCurve3(base, new THREE.Vector3(p.x * 0.3, p.y * 0.45, p.z * 0.35), new THREE.Vector3(p.x * 0.04, 0, 0));
    const stem = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, spike ? 0.022 : 0.03, 5), stemMat);
    stem.castShadow = stem.receiveShadow = true;
    stem.userData = { colour: stemMat, line: stemLine };
    meshes.push(stem);
    bunch.add(stem);
  };
  L.spikes.forEach((s) => add(s, true));
  L.heads.forEach((h, i) => add(h, false, i, L.heads.length));
  if (status) status.style.opacity = 0;
}

// ---------- drawing: colour pass, normals pass, then ink the edges ----------
const target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const colourRT = target(), normalRT = target();
normalRT.depthTexture = new THREE.DepthTexture(4, 4);
const ink = new THREE.ShaderMaterial({
  transparent: true, depthTest: false,
  uniforms: { tColour: { value: colourRT.texture }, tLine: { value: normalRT.texture }, tDepth: { value: normalRT.depthTexture },
    px: { value: new THREE.Vector2() }, near: { value: 0.5 }, far: { value: 80 } },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `
    uniform sampler2D tColour, tLine, tDepth; uniform vec2 px; uniform float near, far; varying vec2 v;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
    float dist(vec2 uv){ float d = texture2D(tDepth, uv).r * 2. - 1.; return 2. * near * far / (far + near - d * (far - near)); }
    void main(){
      vec4 c = texture2D(tColour, v);
      vec4 a = texture2D(tLine, v);
      float z = dist(v), facing = max(.3, abs(a.b * 2. - 1.));
      float outline = 0., fold = 0.;
      for (int i = 0; i < 4; i++) {
        vec2 o = (i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1)) * px;
        vec4 b = texture2D(tLine, v + o);
        outline = max(outline, smoothstep(.002, .012, abs(a.a - b.a)));                              // a different thing
        fold = max(fold, smoothstep(.07, .16, abs(z - dist(v + o)) * facing));                        // a petal in front of another
        fold = max(fold, .55 * smoothstep(.75, 1.2, length(a.rgb - b.rgb)) * step(.001, a.a * b.a)); // a sharp turn
      }
      float line = max(outline, fold * .8);
      float alpha = max(c.a, outline);
      vec3 col = toSRGB(c.rgb / max(c.a, 1e-3));
      // the line is a deep shade of whatever it runs across, not flat black
      vec3 pen = mix(col * .28, vec3(.17, .15, .2), .45);
      col = mix(col, pen, line * .92);
      col *= .985 + .03 * hash(floor(gl_FragCoord.xy / 2.));
      gl_FragColor = vec4(col * alpha, alpha);
    }`,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ink);
const flat = new THREE.Scene().add(quad), still = new THREE.Camera();

function resize() {
  const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight), dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  colourRT.setSize(w * dpr, h * dpr);
  normalRT.setSize(w * dpr, h * dpr);
  ink.uniforms.px.value.set(0.9 / w, 0.9 / h);
  camera.aspect = w / h;
  // far enough back to hold the whole bouquet (10.6 tall, 9 wide)
  const t = Math.tan(15 * DEG);
  camera.position.set(0, 2.3, Math.max(4.7 / t, 4.3 / (t * camera.aspect)));
  camera.lookAt(0, 2.15, 0);
  camera.updateProjectionMatrix();
}
const watch = new ResizeObserver(resize);
watch.observe(host);
resize();

// the pointer turns the bouquet a little and the nearest heads lean away from it
const ptr = new THREE.Vector2(0, 0), turn = new THREE.Vector2(0, 0);
let near = null;
const onMove = (e) => {
  const r = host.getBoundingClientRect();
  ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2).clampScalar(-1.2, 1.2);
  near = ptr.clone();
};
addEventListener('pointermove', onMove);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const proj = new THREE.Vector3();

let t0 = null, active = true, ready = false;
function frame(ms) {
  if (!active) return;
  const t = ms / 1000;
  if (t0 === null) t0 = t;
  turn.lerp(ptr, 0.06);
  bunch.rotation.set(-turn.y * 0.14, turn.x * 0.42, 0);
  for (const h of heads) {
    const want = new THREE.Vector2();
    if (near) {
      proj.copy(h.at).applyMatrix4(bunch.matrixWorld).project(camera);
      const dx = proj.x - near.x, dy = proj.y - near.y, dd = Math.hypot(dx * camera.aspect, dy);
      if (dd < 0.35) want.set(dx, dy).normalize().multiplyScalar((0.35 - dd) * 0.9);
    }
    h.lean.lerp(want, 0.08);
    const sway = reduced ? 0 : Math.sin(t * h.speed + h.phase) * 0.025;
    h.pivot.rotation.set(-h.lean.y + sway * 0.6, 0, -h.lean.x + sway);
    // the heads open one after another when the page loads
    const g = reduced ? 1 : Math.min(1, Math.max(0, (t - t0 - h.born) / 0.7));
    h.pivot.scale.setScalar(Math.max(0.001, 1 - Math.pow(1 - g, 3) * (1 + 0.25 * Math.sin(g * 3.1416))));
  }
  renderer.setRenderTarget(colourRT);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  for (const m of meshes) m.material = m.userData.line;
  renderer.setRenderTarget(normalRT);
  renderer.clear();
  renderer.render(scene, camera);
  for (const m of meshes) m.material = m.userData.colour;
  renderer.setRenderTarget(null);
  renderer.clear();
  renderer.render(flat, still);
  requestAnimationFrame(frame);
}
build().then(() => { ready = true; window.bouquetReady = true; if (onReady) onReady(); requestAnimationFrame(frame); })
  .catch((e) => { if (status) status.textContent = 'The flowers could not be loaded.'; console.error(e); });
// drawing stops while the bouquet is not on show
return {
  setActive(on) { const was = active; active = on; if (on && !was && ready) { t0 = null; requestAnimationFrame(frame); } },
  dispose() {
    active = false;
    removeEventListener('pointermove', onMove);
    watch.disconnect();
    for (const m of meshes) if (m.geometry.type === 'TubeGeometry') m.geometry.dispose();
    [colourRT, normalRT].forEach((t) => t.dispose());
    renderer.dispose();
    renderer.domElement.remove();
  },
};
}
