/* The bouquet as one real scene, lit softly (prototype).

   The arrangement is flowers.js's own: every head stands where the picture has
   it. What is new is the light. A frame drawn live can afford one hard shadow;
   a bouquet at rest can afford hundreds. So the page draws the scene again and
   again, each time lit from one other point of the window, the sky or the sun
   behind, with a real shadow map, and averages the drawings. In a second or
   two that settles into soft light that truly falls through the flowers:
   petals shade and glow through each other, and the lens has depth.

   view(host, code, options) runs one in a page: it opens, turns when dragged and
   settles. mount(canvas, code, options) is the drawing underneath. */
import * as THREE from 'three';

const DEG = Math.PI / 180;
const HERE = new URL('.', import.meta.url).href;

// ---------------------------------------------------------------- models
// see blender/live.py for the format
const files = new Map();
const fetchBin = (name) => (window.LIVE_MODELS && window.LIVE_MODELS[name])
  ? Promise.resolve(Uint8Array.from(atob(window.LIVE_MODELS[name]), (c) => c.charCodeAt(0)))
  : fetch(`${HERE}models/${name}.bin`).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); }).then((b) => new Uint8Array(b));
function unpack(zipped) {
  const raw = window.fflate.gunzipSync(zipped);
  const n = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + n)));
  let at = 4 + n;
  // one column of differences, summed back up into out[from], out[from + step] ...
  const column = (out, from, step, count, bytes) => {
    let sum = 0;
    for (let i = 0, k = from; i < count; i++, k += step) {
      let d = raw[at + i];
      if (bytes > 1) d |= raw[at + count + i] << 8;
      if (bytes > 2) d |= (raw[at + 2 * count + i] << 16) | (raw[at + 3 * count + i] << 24);
      out[k] = sum = (sum + d) | 0;   // the typed array wraps it to its own size
    }
    at += count * bytes;
  };
  return head.map((p) => {
    const pos = new Int16Array(p.verts * 4), nor = new Int8Array(p.verts * 4), uv = new Uint16Array(p.verts * 2), col = new Uint8Array(p.verts * 4);
    for (let i = 0; i < 3; i++) column(pos, i, 4, p.verts, 2);
    for (let i = 0; i < 3; i++) column(nor, i, 4, p.verts, 1);
    for (let i = 0; i < 2; i++) column(uv, i, 2, p.verts, 2);
    for (let i = 0; i < 4; i++) column(col, i, 4, p.verts, 1);
    const idx = new (p.wide ? Uint32Array : Uint16Array)(p.index);
    column(idx, 0, 1, p.index, p.wide ? 4 : 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 4, true));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return { ...p, g };
  });
}
function load(name) {
  if (!files.has(name)) {
    const p = fetchBin(name).then(unpack);
    p.catch(() => files.delete(name)); // a dropped connection may be tried again
    files.set(name, p);
  }
  return files.get(name);
}

// ---------------------------------------------------------------- petal grain
// A small tiling picture: R veins (long and thin, along the petal), G cells,
// B cloudy unevenness of the pigment, A fine paper fibre. Made here, not fetched.
function grain(size = 512) {
  let s = 1234567;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5 >>> 0) / 4294967296);
  const layer = (fx, fy) => {
    const v = Float32Array.from({ length: fx * fy }, rnd);
    return (x, y) => {
      const X = x * fx / size, Y = y * fy / size, i = Math.floor(X), j = Math.floor(Y);
      let a = X - i, b = Y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const at = (p, q) => v[(q % fy) * fx + (p % fx)];
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const v1 = layer(40, 3), v2 = layer(96, 6), v3 = layer(200, 14), w = layer(5, 5);
  const c1 = layer(170, 170), c2 = layer(90, 90), b1 = layer(6, 6), b2 = layer(15, 15), b3 = layer(40, 40);
  const f1 = layer(120, 30), f2 = layer(30, 120);
  const out = new Uint8Array(size * size * 4);
  for (let y = 0, k = 0; y < size; y++) for (let x = 0; x < size; x++, k += 4) {
    const xx = (x + 14 * (w(x, y) - 0.5) + size) % size;   // veins wander a little
    const ridge = 1 - Math.abs(2 * v1(xx, y) - 1);
    out[k] = 255 * (0.45 * ridge + 0.33 * v2(xx, y) + 0.22 * v3(xx, y));
    out[k + 1] = 255 * (0.6 * c1(x, y) + 0.4 * c2(x, y));
    out[k + 2] = 255 * (0.5 * b1(x, y) + 0.3 * b2(x, y) + 0.2 * b3(x, y));
    out[k + 3] = 255 * (0.5 * f1(x, y) + 0.5 * f2(x, y));
  }
  const t = new THREE.DataTexture(out, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- shaders
const KIND = { petal: 0, leaf: 1, bud: 2, solid: 3, paper: 4, ribbon: 5, wall: 6, berry: 7 };
const MAXH = 48;

const VERT = `
  precision highp float; precision highp int;
  in vec3 position, normal; in vec2 uv; in vec4 color;
  uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform float unit;
  out vec3 wp, wn, op; out vec2 tc; out vec4 vc;
  uniform float bloom; uniform int kind;
  void main(){
    op = position * unit; vec3 nn = normal;
    if (bloom < .999 && kind == 0) {
      float r = length(op.xz), a = atan(r, op.y + .06), len = length(vec2(r, op.y + .06));
      float shut = 1. - bloom, b = a * (1. - .80 * shut * smoothstep(.0, .35, len)), d = b - a;
      vec2 dir = r > 1e-4 ? op.xz / r : vec2(1., 0.);
      op = vec3(dir * sin(b) * len, cos(b) * len - .06).xzy;
      float nr = dot(nn.xz, dir); vec2 side = nn.xz - dir * nr;
      float nr2 = nr * cos(d) + nn.y * sin(d); nn.y = nn.y * cos(d) - nr * sin(d); nn.xz = side + dir * nr2;
    }
    vec4 w = modelMatrix * vec4(op, 1.);
    wp = w.xyz; wn = mat3(modelMatrix) * nn; tc = uv; vc = color;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

// The shadow map. Petals let part of the light through: in some drawings a
// given petal is there, in others it is not, which averages to a thin petal.
const SHADE_FRAG = `
  precision highp float; precision highp int;
  in vec4 vc; in vec3 wp; out vec4 o; uniform int kind; uniform float pass; uniform float own;
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main(){
    float t = kind == ${KIND.petal} ? .36 : kind == ${KIND.leaf} ? 0. : 0.;
    if (t > 0. && hash(vec2(floor(vc.g * 255.) + own * 7.3, pass * 1.37)) < t) discard;
    o = vec4(1.);
  }`;

const FRAG = `
  precision highp float; precision highp int; precision highp sampler2DShadow;
  in vec3 wp, wn, op; in vec2 tc; in vec4 vc;
  layout(location = 0) out vec4 outL; layout(location = 1) out vec4 outA;
  uniform int kind; uniform vec3 tint; uniform float own;
  uniform vec3 eye, sunDir, sunCol; uniform float dome, amb, gate; uniform vec2 gateAt;
  uniform mat4 shadowMatrix; uniform sampler2DShadow shadowMap; uniform vec2 shadowJit; uniform float soft;
  uniform sampler2D grain;
  uniform int heads; uniform vec4 headP[${MAXH}]; uniform vec3 headN[${MAXH}], headC[${MAXH}];
  const float PI = 3.14159265;

  vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
  // tilt the normal by a height field, from screen derivatives (Mikkelsen)
  vec3 bump(vec3 n, float h){
    vec3 dx = dFdx(wp), dy = dFdy(wp), r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }
  void main(){
    vec3 V = normalize(eye - wp), N = normalize(wn);
    if (dot(N, V) < 0.) N = -N;
    vec3 G = N;
    vec3 alb, thru = vec3(0.); float rough = .5, spec = .04, sheen = 0.;
    float u = tc.x * 2. - 1., v = tc.y;
    if (kind == ${KIND.petal}) {
      float r = vc.g * 37., k = vc.r;
      vec4 g1 = texture(grain, vec2(u * vc.b * .80 + r, v * vc.a * .13 + r * 1.7));
      vec4 g2 = texture(grain, wp.xy * .0 + vec2(u * vc.b, v * vc.a) * 2.6 + r);
      // pigment is a filter: more of it (claw, veins, clouds) deepens the colour
      float conc = 1.0 + .78 * (1. - k) + .22 * (g1.r - .5) + .55 * (texture(grain, vec2(u * vc.b, v * vc.a) * .5 + r).b - .5) + .14 * (g2.g - .5);
      conc += .22 * (vc.g - .5);
      vec3 p = pow(tint, vec3(max(conc, .35)));
      float pl = dot(p, vec3(.3, .59, .11)); p = max(vec3(.004), mix(vec3(pl), p, 1.14));
      p *= mix(.06, 1., smoothstep(.06, .24, k));
      p *= min(1., .83 / max(p.r, max(p.g, p.b)));      // even a white petal keeps a quarter of the light
      alb = p; thru = pow(p, vec3(.88)) * .95;
      N = bump(N, .0036 * g1.r + .0016 * g2.g);
      rough = .60; spec = .024; sheen = .05;
    } else if (kind == ${KIND.leaf}) {
      float r = vc.g * 37.;
      vec4 g1 = texture(grain, vec2(u * vc.b * 1.2 + v * .35 * sign(u) * vc.a + r, v * vc.a * .4 + r));
      vec4 g2 = texture(grain, vec2(u * vc.b, v * vc.a) * 1.7 + r);
      float rib = exp(-pow(u / .07, 2.));
      vec3 p = tint * (.62 + .5 * g2.b) * (.78 + .4 * g1.r) * (.72 + .34 * vc.r);
      p = mix(p, p * 1.45 + vec3(.012, .018, .004), rib * .6);
      p *= mix(vec3(1.12, .98, .72), vec3(.88, 1., 1.06), vc.g);   // no two leaves the same green
      if (vc.a <= .001) p = tint;
      bool under = !gl_FrontFacing;
      alb = under ? mix(p, vec3(dot(p, vec3(.333))) * 1.35, .35) : p;
      thru = p * vec3(1.5, 1.6, .45);
      N = bump(N, .010 * g1.r - .012 * rib);
      rough = under ? .62 : .40; spec = .045;
    } else if (kind == ${KIND.bud}) {
      alb = pow(tint, vec3(1.8 - vc.r)) * (.8 + .5 * texture(grain, op.xy * 1.3).b); thru = alb * .25; rough = .6; sheen = .12;
    } else if (kind == ${KIND.berry}) {
      alb = tint * (.8 + .5 * texture(grain, op.xy).b); rough = .22; spec = .05;
    } else if (kind == ${KIND.solid}) {
      alb = lin(vc.rgb) * (.72 + .56 * texture(grain, op.xy * .9 + op.z).b); thru = alb * .12; rough = .55;
    } else if (kind == ${KIND.paper}) {
      vec4 f = texture(grain, op.xy * .55 + op.z * .1), f2 = texture(grain, op.xy * .16);
      alb = tint * vec3(.80, .77, .72) * (.95 + .07 * f.a) * (.94 + .12 * f2.b); thru = alb * vec3(.42, .34, .24);
      N = bump(N, .0016 * f.a + .006 * f2.b); rough = .62; spec = .035;
    } else if (kind == ${KIND.ribbon}) {
      float w = texture(grain, vec2(tc.y * 1.2, tc.x * .2)).r;
      alb = tint * (.92 + .14 * w); rough = .34; spec = .06; N = bump(N, .0012 * w);
    } else {
      vec4 f = texture(grain, wp.xy * .11), f2 = texture(grain, wp.xy * .023);
      alb = tint * (.965 + .035 * f.a) * (.94 + .12 * f2.b); rough = 1.; spec = 0.;
    }

    // one light: does it reach this point?
    vec3 L = sunDir;
    float nl = dot(N, L), gd = dot(G, L);
    vec3 at = wp + L * .012 + G * sign(gd) * .014;
    vec4 sp = shadowMatrix * vec4(at, 1.);
    float lit = 0.;
    if (soft > 0.) {  // in motion there is time for only a few lights, so blur each one's shadow
      sp = shadowMatrix * vec4(at + L * .035 + G * sign(gd) * .02, 1.);
      float a0 = 6.283 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
      for (int i = 0; i < 10; i++) { float a = a0 + float(i) * 2.4, r = soft * sqrt((float(i) + .5) / 10.); lit += texture(shadowMap, vec3(sp.xy + vec2(cos(a), sin(a)) * r, sp.z)); }
      lit /= 10.;
    } else lit = texture(shadowMap, vec3(sp.xy + shadowJit, sp.z));
    float front = gd > 0. ? max(nl, 0.) : 0., back = gd < 0. ? max(-nl, 0.) : 0.;
    vec3 col = (alb * (kind <= 1 ? .66 : 1.) * front + thru * .52 * back) * sunCol;
    if (spec > 0. && front > 0.) {
      vec3 H = normalize(L + V);
      float a = rough * rough, nh = max(dot(N, H), 0.), nv = max(dot(N, V), .05), d = nh * nh * (a * a - 1.) + 1.;
      float D = a * a / (PI * d * d), k2 = a * .5, vis = .25 / ((nl * (1. - k2) + k2) * (nv * (1. - k2) + k2));
      float F = spec + (1. - spec) * pow(1. - max(dot(V, H), 0.), 5.);
      vec3 gloss = kind == ${KIND.ribbon} ? mix(vec3(1.), tint * 1.6, .5) : vec3(1.);
      col += gloss * min(D * vis * F * PI, 6.) * front * sunCol;      // (sunCol is irradiance / PI)
      col += sheen * pow(1. - nv, 3.) * mix(alb, vec3(1.), .35) * front * sunCol;
    }
    if (gate > 0.) {   // where this ray crossed the window
      vec2 w = (wp + L * ((9. - wp.z) / max(L.z, .05))).xy - gateAt;
      vec2 e = smoothstep(vec2(4.3, 5.6), vec2(3.6, 4.7), abs(w));
      float bar = smoothstep(.10, .17, abs(w.x - 4.9)) ;
      lit *= mix(.05, 1., e.x * e.y * bar);
    }
    col *= lit;

    // light thrown from one flower onto its neighbours: each head as a glowing disc
    vec3 bounce = vec3(0.);
    if (amb > 0.) for (int i = 0; i < heads; i++) {
      vec3 d = headP[i].xyz - wp; float r = headP[i].w, d2 = dot(d, d);
      if (float(i) == own || d2 < 1e-4) continue;
      d /= sqrt(d2);
      float to = max(dot(N, d) * .8 + .2, 0.), from = max(.35 - .65 * dot(headN[i], d), 0.);
      bounce += headC[i] * to * from * r * r / (d2 + r * r);
    }
    // the lit room behind the viewer, on the wall
    vec3 room = kind == ${KIND.wall} && amb > 0. ? alb * vec3(.330, .285, .235) : vec3(0.);
    outL = vec4(col + alb * bounce * amb + room, 1.);
    outA = vec4(alb, dome * lit * max(kind <= 1 ? abs(nl) : front, 0.));
  }`;

// Developing the picture: light bouncing on inside a flower, then exposure,
// a film-like curve, a little glow round the brightest petals, a warm print.
const DEVELOP = `
  precision highp float;
  in vec2 q; out vec4 o;
  uniform sampler2D sumL, sumA, glow; uniform float rounds, exposure; uniform vec3 skyIrr; uniform vec2 px;
  vec3 curve(vec3 x){ // Narkowicz's fit, softened
    x *= .82; return clamp((x * (2.35 * x + .06)) / (x * (2.20 * x + .62) + .13), 0., 1.); }
  float hash(vec2 p){ vec3 r = fract(vec3(p.xyx) * .1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
  void main(){
    vec4 L = texture(sumL, q) / rounds, A = texture(sumA, q) / rounds;
    vec3 rho = clamp(A.rgb, 0., .96); float vis = clamp(A.a, 0., 1.);
    // what the folds hide from the sky, coloured petals partly give back
    vec3 more = max(vec3(vis), ((vis * (2.0404 * rho - .3324) + (-4.7951 * rho + .6417)) * vis + (2.7552 * rho + .6903)) * vis) - vis;
    vec3 c = L.rgb + rho * skyIrr * (more + rho * rho * .60 * (1. - vis));
    c = mix(c, texture(glow, q).rgb, .07);
    c *= exposure;
    float lum = dot(c, vec3(.2126, .7152, .0722));
    c = max(vec3(0.), mix(vec3(lum), c, 1.04));
    // very strong colours ease toward their own light instead of clipping flat
    c = mix(curve(c), c / (c + .25) * 1.12, 0.) ;
    vec2 e = q - vec2(.5, .52); c *= 1. - .26 * smoothstep(.12, .75, dot(e, e) * 1.5);
    c = mix(c * vec3(.985, .99, 1.02), c * vec3(1.02, 1., .97), smoothstep(.1, .8, lum));
    c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
    c += (hash(gl_FragCoord.xy) - .5) * .014;
    o = vec4(c, 1.);
  }`;
const BLUR = `precision highp float; in vec2 q; out vec4 o; uniform sampler2D t; uniform vec2 d; uniform float k;
  void main(){ vec3 s = vec3(0.); float w = 0.; for (int i = -8; i <= 8; i++) { float g = exp(-float(i * i) / 24.); s += texture(t, q + d * float(i)).rgb * g; w += g; } o = vec4(s / w * k, 1.); }`;
const FULL = `in vec3 position; out vec2 q; void main(){ q = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;

// ---------------------------------------------------------------- the bouquet
const hslC = (c, dl = 0) => new THREE.Color().setHSL((((c[0] % 360) + 360) % 360) / 360, c[1] / 100,
  Math.min(0.97, Math.max(0.03, (c[2] + dl) / 100)), THREE.SRGBColorSpace);

export function mount(canvas, code, { layout, wall = '#f7efe6', size, paper, onProgress, shadow = 2048, dpr = Math.min(devicePixelRatio || 1, 2), lens = 0.055, onError, sheet = false } = {}) {
  const L = layout || Bouquet.render(code, { rendered: true, size, paper }).layout;
  let seed = [...code].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0, 0x51ed270b);
  const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x6d2b79f5 >>> 0) / 4294967296);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  renderer.autoClear = false;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // DEVELOP writes sRGB itself
  const scene = new THREE.Scene(), bunch = new THREE.Group(), wallScene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  scene.add(bunch);
  const camera = new THREE.PerspectiveCamera(20, 1, 1, 80);
  const lamp = new THREE.OrthographicCamera(-6.2, 6.2, 6.2, -6.2, 1, 40);

  const U = {
    eye: { value: camera.position }, sunDir: { value: new THREE.Vector3() }, sunCol: { value: new THREE.Vector3() }, dome: { value: 0 }, amb: { value: 0 }, gate: { value: 0 }, soft: { value: 0 }, gateAt: { value: new THREE.Vector2() },
    shadowMatrix: { value: new THREE.Matrix4() }, shadowMap: { value: null }, shadowJit: { value: new THREE.Vector2() }, grain: { value: grain() },
    heads: { value: 0 }, headP: { value: Array.from({ length: MAXH }, () => new THREE.Vector4()) },
    headN: { value: Array.from({ length: MAXH }, () => new THREE.Vector3()) }, headC: { value: Array.from({ length: MAXH }, () => new THREE.Vector3()) },
    pass: { value: 0 },
  };
  const blend = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
  const meshes = [];
  let things = 0;
  function mesh(part, kind, colour, own) {
    const c = new THREE.Vector3(...(colour || new THREE.Color(1, 1, 1)).toArray());
    const uniforms = { ...U, kind: { value: KIND[kind] }, tint: { value: c }, own: { value: own }, bloom: { value: 1 }, unit: { value: part.scale } };
    const base = { glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT, side: THREE.DoubleSide };
    const m = new THREE.Mesh(part.g, null);
    m.frustumCulled = false;
    m.userData = {
      // depth is laid down first (first), so the light is only worked out for what shows
      bloom: uniforms.bloom,
      first: new THREE.RawShaderMaterial({ ...base, fragmentShader: 'precision highp float; layout(location=0) out vec4 a; layout(location=1) out vec4 b; void main(){ a = b = vec4(0.); }', colorWrite: false }),
      light: new THREE.RawShaderMaterial({ ...base, fragmentShader: FRAG, depthFunc: THREE.LessEqualDepth, depthWrite: false, transparent: true, ...blend }),
      shade: new THREE.RawShaderMaterial({ ...base, fragmentShader: SHADE_FRAG }),
    };
    meshes.push(m);
    return m;
  }
  const fixed = (p) => new THREE.Color().setRGB(...p.rgb, THREE.SRGBColorSpace);
  function copy(parts, tint, own, named = {}) {
    const o = new THREE.Group();
    for (const p of parts) {
      const k = p.kind;
      o.add(named[k] ? mesh(p, k === 'ribbon' ? 'ribbon' : 'paper', named[k], own)
        : k === 'petal' ? mesh(p, 'petal', tint, own) : k === 'leaf' ? mesh(p, 'leaf', fixed(p), own)
        : k === 'bud' ? mesh(p, named.berry ? 'berry' : 'bud', tint, own) : mesh(p, 'solid', null, own));
    }
    return o;
  }

  // canvas pixels (800 x 1000, tie point at 400, 775) -> units of 100 px about the tie
  const UP = new THREE.Vector3(0, 1, 0), FRONT = new THREE.Vector3(0, 0, 1);
  const EYE = new THREE.Vector3(0, 2.75, 26);
  const quat = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);
  // the point at depth z that the picture shows exactly at (x, y)
  function through(x, y, z) {
    const X = (x - 400) / 100, Y = (775 - y) / 100, t = (EYE.z - z) / EYE.z;
    return new THREE.Vector3(EYE.x + (X - EYE.x) * t, EYE.y + (Y - EYE.y) * t, z);
  }
  const depth = (x, y) => { const X = (x - 400) / 100, Y = (775 - y) / 100, d = Math.hypot(X, Y - 2.9) / 3.6; return 1.9 * Math.sqrt(Math.max(0, 1 - d * d)); };

  const movers = [];
  // how many models there are of each kind (see FLOWERS in blender/live.py); one if not listed
  const VARIANTS = { poppy: 3, sunflower: 2, cosmos: 2, orchid: 2, rose: 3, ranunculus: 2, scabiosa: 2, peony: 2, lily: 2, hydrangea: 2, anemone: 2, daisy: 2, tulip: 2, gerbera: 2, lisianthus: 2, alstroemeria: 2, calla: 2,
    iris: 2, daffodil: 2, hibiscus: 2, lotus: 2, forgetmenot: 2, cherry: 2 };
  const variants = (k) => VARIANTS[k] || 1;
  async function build() {
    let had = 0;
    const wrapName = `wrap-${L.wrap.v || 0}`, names = new Set([wrapName]);
    L.heads.concat(L.spikes).forEach((h) => { for (let i = 0; i < variants(h.key); i++) names.add(`${h.key}-${i}`); });
    L.sprays.forEach((s) => [0, 1].forEach((i) => names.add(`sprig-${s.kind}-${i}`)));
    const got = Object.fromEntries(await Promise.all([...names].map(async (n) => { const m = await load(n); if (onProgress) onProgress(++had, names.size); return [n, m]; })));
    const pick = (k, n) => got[`${k}-${Math.floor(rnd() * n)}`];

    const wrap = copy(got[wrapName], null, 900, { back: hslC(L.wrap.outer), front: hslC(L.wrap.outer), inner: hslC(L.wrap.inner), ribbon: hslC(L.wrap.ribbon, -10) });
    wrap.children.forEach((m, i) => { const k = got[wrapName][i].kind; if (k === 'front') m.scale.set(1, 0.8, 1); if (k === 'back' || k === 'inner') { m.scale.set(1.0, 1, 0.52); m.position.z = -0.12; } });
    if (!sheet) bunch.add(wrap); else wrap.traverse((m) => { const k = meshes.indexOf(m); if (k >= 0) meshes.splice(k, 1); });

    for (const s of L.sprays) {
      const o = copy(pick('sprig-' + s.kind, 2), s.c ? hslC(s.c) : null, 100 + things++, { berry: s.kind === 'berries' && new THREE.Color(1, 1, 1) });
      o.quaternion.copy(quat(FRONT, -s.th * DEG)).multiply(quat(new THREE.Vector3(1, 0, 0), -0.10 - 0.18 * rnd())).multiply(quat(UP, (rnd() - 0.5) * 1.6));
      o.scale.setScalar(s.L / 100 / 5);
      o.position.set(0, 0, -0.1 - 0.35 * rnd());
      bunch.add(o); movers.push({ o, sprig: true, q0: o.quaternion.clone(), s0: o.scale.x, at: 0.02 * movers.length, ph: rnd() * 6.283 });
    }

    const add = (h, spike, i, count) => {
      const big = h.r > 60;
      const p = through(h.x, h.y, spike ? -0.35 : h.z3 + 0.2);
      const side = h.side || spike;
      const n = sheet ? new THREE.Vector3(side ? 0.08 : -0.1, side ? 1 : 0.28, side ? 0.16 : 1).normalize() : h.side ? p.clone().sub(new THREE.Vector3(0, -1.5, -1.1)).normalize() : spike ? new THREE.Vector3(Math.sin(h.ang * DEG), Math.cos(h.ang * DEG), 0.12).normalize()
        : p.clone().sub(new THREE.Vector3(0, 1.7, -3.4)).normalize();
      if (!side && !sheet) { n.x += (rnd() - 0.5) * 0.26; n.y += (rnd() - 0.5) * 0.22 + 0.04; n.normalize(); }
      const c = hslC(h.c), sun = h.key === 'sunflower';
      const tint = sun ? hslC([42 + 4 * rnd(), 96, 52]) : c;
      const own = spike ? 60 + i : i;
      const o = copy(pick(h.key, variants(h.key)), tint, own);
      const s = (EYE.z - p.z) / EYE.z * (h.r / 100) * (spike ? 1.1 : h.key === 'tulip' ? 1.7 : h.key === 'calla' ? 0.95 : big ? 0.98 : h.key === 'orchid' ? 1.16 : 1.1);
      o.scale.setScalar(s);
      // orchids keep their lip down; everything else may turn any way round
      const q = new THREE.Quaternion().setFromUnitVectors(UP, n);
      if (h.key === 'orchid') q.multiply(quat(UP, h.ang * DEG * 0.4 + (rnd() - 0.5) * 0.5)); else q.multiply(quat(UP, rnd() * 6.283));
      o.quaternion.copy(q);
      const base = p.clone().addScaledVector(n, spike ? -2.1 * s : h.key === 'tulip' ? -0.6 * s : h.key === 'calla' ? -1.0 * s : -0.12);
      o.position.copy(side ? base : p.clone().addScaledVector(n, -0.12 * s));
      bunch.add(o);
      if (!spike && i < MAXH) {
        U.headP.value[i].set(p.x, p.y, p.z, s * 0.85); U.headN.value[i].copy(n);
        U.headC.value[i].set(tint.r, tint.g, tint.b);
        U.heads.value = i + 1;
      }
      // its stem, down to the tie
      const curve = new THREE.CubicBezierCurve3(base, base.clone().addScaledVector(n, -0.7), new THREE.Vector3(p.x * 0.22, p.y * 0.4, 0.1), new THREE.Vector3(p.x * 0.04, 0, 0));
      const g = new THREE.TubeGeometry(curve, 16, spike ? 0.022 : 0.034, 6);
      g.deleteAttribute('uv');
      const cv = new Float32Array(g.attributes.position.count * 4).fill(1);
      for (let k = 0; k < cv.length; k += 4) { cv[k] = 0.33; cv[k + 1] = 0.45; cv[k + 2] = 0.22; }
      g.setAttribute('color', new THREE.BufferAttribute(cv, 4));
      const stem = mesh({ g, scale: 1 }, 'solid', null, own);
      bunch.add(stem);
      // the stem's drawn length can grow; the head rides on its end
      const petals = []; o.traverse((m) => m.isMesh && petals.push(m.userData));
      movers.push({ o, stem, curve, base, petals, off: o.position.clone().sub(base), q0: o.quaternion.clone(), s0: s, n, ph: rnd() * 6.283,
        at: spike ? 0.10 + 0.05 * i : 0.22 + 0.62 * (0.35 * (i / count) + 0.65 * Math.min(1, Math.hypot(h.x - 400, h.y - 470) / 300)), spike });
    };
    L.heads.forEach((h, i) => {
      let z = depth(h.x, h.y) * 0.85;
      for (let j = 0; j < i; j++) {
        const o = L.heads[j], d = Math.hypot(h.x - o.x, h.y - o.y), over = (h.r + o.r) * 1.04 - d;
        if (over > 0) z = Math.max(z, o.z3 + 0.10 + 0.62 * Math.min(1, over / Math.min(h.r, o.r)) * Math.min(h.r, o.r) / 60);
      }
      h.z3 = z;
    });
    L.spikes.forEach((s, i) => add(s, true, i, 1));
    L.heads.forEach((h, i) => add(h, false, i, L.heads.length));

    const leaves = [...new Set(L.sprays.map((x) => x.kind))].filter((k) => k !== 'breath' && k !== 'berries');
    for (let i = 0; i < (sheet || !leaves.length ? 0 : 16); i++) {
      const o = copy(pick('sprig-' + leaves[i % leaves.length], 2), null, 300 + i);
      const th = ((i + 0.5) / 16 - 0.5) * 150 + (rnd() - 0.5) * 14;
      o.quaternion.copy(quat(FRONT, -th * DEG)).multiply(quat(new THREE.Vector3(1, 0, 0), -0.04 + 0.24 * rnd())).multiply(quat(UP, (rnd() - 0.5) * 2.4));
      o.scale.setScalar(0.50 + 0.17 * rnd()); o.position.set(0, 0.3, 0.02);
      bunch.add(o); movers.push({ o, sprig: true, q0: o.quaternion.clone(), s0: o.scale.x, at: 0.2 + 0.015 * i, ph: rnd() * 6.283 });
    }
    // the page's own background, a shade deeper so that white flowers stand out from it
    const wallColour = new THREE.Color(wall); { const k = wallColour, light = 0.21 * k.r + 0.72 * k.g + 0.07 * k.b; k.multiplyScalar(light < 0.2 ? 2.1 : 1); }
    const w = mesh({ g: new THREE.PlaneGeometry(90, 60), scale: 1 }, 'wall', wallColour, 950);
    w.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).fill(1), 4));
    w.position.set(0, 2, -2.6);
    w.userData.wall = true;
    scene.add(w);
    scene.updateMatrixWorld(true);
  }

  // ---------- the light ----------
  // one round: the low sun through the window, the sun behind, two pieces of sky
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const KEY = V3(-0.62, 0.62, 0.62).normalize(), RIM = V3(0.60, 0.66, -0.36).normalize();
  const keyCol = V3(2.30, 1.80, 1.22), rimCol = V3(1.50, 1.04, 0.58);
  { const t = (9 - 1.2) / KEY.z; U.gateAt.value.set(0.1 + KEY.x * t, 2.7 + KEY.y * t); }
  const sky = (d) => { // what the bouquet sees around it: a bright window to the upper left, a dim warm room
    const window_ = Math.exp(-3.2 * (1 - d.dot(V3(-0.70, 0.45, 0.55).normalize())));
    const up = 0.5 + 0.5 * d.y;
    return V3(0.145 + 0.14 * up + 0.56 * window_, 0.135 + 0.145 * up + 0.57 * window_, 0.115 + 0.165 * up + 0.60 * window_);
  };
  const skyIrr = V3(0.35, 0.34, 0.33);
  const r2 = (n, a, b) => [(a + n * 0.7548776662466927) % 1, (b + n * 0.5698402909980532) % 1];
  const around = (dir, ang, [a, b]) => {
    const x = Math.abs(dir.y) < 0.9 ? V3(0, 1, 0).cross(dir).normalize() : V3(1, 0, 0), y = dir.clone().cross(x);
    const r = Math.tan(ang) * Math.sqrt(a), t = 6.28318 * b;
    return dir.clone().addScaledVector(x, r * Math.cos(t)).addScaledVector(y, r * Math.sin(t)).normalize();
  };

  // ---------- targets ----------
  const shadowRT = new THREE.WebGLRenderTarget(shadow, shadow, { depthTexture: new THREE.DepthTexture(shadow, shadow, THREE.UnsignedIntType) });
  shadowRT.depthTexture.compareFunction = THREE.LessEqualCompare;
  shadowRT.depthTexture.minFilter = shadowRT.depthTexture.magFilter = THREE.LinearFilter;
  U.shadowMap.value = shadowRT.depthTexture;
  const floaty = renderer.extensions.has('EXT_float_blend') && renderer.extensions.has('EXT_color_buffer_float') && renderer.extensions.has('OES_texture_float_linear');
  const sum = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: floaty ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: true });
  const small = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const full = (fragmentShader, uniforms) => { const m = new THREE.Mesh(tri, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false })); m.frustumCulled = false; return new THREE.Scene().add(m); };
  const develop = full(DEVELOP, { sumL: { value: sum.textures[0] }, sumA: { value: sum.textures[1] }, glow: { value: small[0].texture }, rounds: { value: 1 }, exposure: { value: 0.98 }, skyIrr: { value: skyIrr }, px: { value: new THREE.Vector2() } });
  const blur = full(BLUR, { t: { value: null }, d: { value: new THREE.Vector2() }, k: { value: 1 } });
  const still = new THREE.Camera();

  let W = 0, H = 0, rounds = 0, passNo = 0, bright = 1;
  const P = new THREE.Matrix4();
  function resize(w = canvas.clientWidth, h = canvas.clientHeight) {
    W = Math.max(2, Math.round(w * dpr)); H = Math.max(2, Math.round(h * dpr));
    renderer.setSize(W, H, false);
    sum.setSize(W, H); small.forEach((t) => t.setSize(W >> 2, H >> 2));
    // the picture is 800 x 1000 with the tie at (400, 775); keep all of it in view
    // (on a wide writing page the wall runs on past the bouquet's own box, behind the card)
    const layer = canvas.parentElement, box = layer && layer.offsetParent;
    const fw = box && layer.offsetWidth > box.clientWidth + 1 ? box.clientWidth : w, fh = fw === w ? h : box.clientHeight;
    const need = Math.max(5.0, 4.0 / (fw / fh));
    camera.aspect = fw / fh; camera.fov = 2 * Math.atan(need / EYE.z) / DEG;
    if (fw === w) camera.clearViewOffset(); else camera.setViewOffset(fw, fh, layer.offsetLeft, layer.offsetTop, w, h);
    camera.position.copy(EYE); camera.rotation.set(0, 0, 0);
    camera.updateProjectionMatrix(); P.copy(camera.projectionMatrix);
    restart();
  }
  function restart() {
    rounds = 0; passNo = 0;
    renderer.setRenderTarget(sum); renderer.setClearColor(0, 0); renderer.clear();
  }
  // where everything stands at time t of the opening (0..1), swaying by `air`, turned by `yaw`, `pitch`
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), va = new THREE.Vector3(), X1 = new THREE.Vector3(1, 0, 0);
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  function pose({ t = 1, clock = 0, air = 0, yaw = 0, pitch = 0 } = {}) {
    for (const m of movers) {
      const g = t >= 1 ? 1 : ease((t - m.at * 0.52) / 0.40), w = air * Math.sin(clock * 1.7 + m.ph), w2 = air * Math.sin(clock * 1.1 + m.ph * 2.3);
      qa.setFromAxisAngle(FRONT, w * 0.028); qb.setFromAxisAngle(X1, w2 * 0.022); qa.multiply(qb);
      m.o.visible = g > 0.004;
      if (m.sprig) { m.o.quaternion.copy(qa).multiply(m.q0); m.o.scale.setScalar(m.s0 * Math.max(0.004, g)); continue; }
      const u = 1 - g;                                 // the head rides up its own stem
      m.curve.getPoint(u, va); m.stem.visible = g > 0.03;
      const seg = 16, ring = 6 * 6; m.stem.geometry.setDrawRange(Math.ceil(u * seg) * ring, Infinity);
      const b = t >= 1 ? 1 : ease((t - m.at * 0.52 - 0.16) / 0.46);
      const grown = 0.30 + 0.70 * ease((t - m.at * 0.52 - 0.02) / 0.5);
      const s = t >= 1 ? 1 : grown;
      m.o.scale.setScalar(m.s0 * s);
      m.o.quaternion.copy(qa).multiply(m.q0);
      m.o.position.copy(va).addScaledVector(m.off, s);
      m.o.position.x += w * 0.030 * g; m.o.position.y += w2 * 0.012 * g;
      for (const p of m.petals) p.bloom.value = b;
    }
    bunch.rotation.set(pitch, yaw, 0);
    scene.updateMatrixWorld(true);
  }
  const use = (k) => { for (const m of meshes) { m.material = m.userData[k]; m.visible = !(k === 'shade' && m.userData.wall); } };
  const SUNS = 4; // drawings in a round
  function drawing(dir, col, dome, amb, gate = 0) {
    U.gate.value = gate;
    // from the light
    lamp.position.copy(dir).multiplyScalar(20).add(V3(0, 1.9, 0)); lamp.up.set(0, 1, 0.001); lamp.lookAt(0, 1.9, 0); lamp.updateMatrixWorld(true);
    U.shadowMatrix.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(lamp.projectionMatrix).multiply(lamp.matrixWorldInverse);
    U.pass.value = passNo;
    use('shade'); renderer.setRenderTarget(shadowRT); renderer.clear(); renderer.render(scene, lamp);
    // from the eye: a hair to one side each time (smooth edges), from another point of the lens (depth)
    const [jx, jy] = r2(passNo, 0.5, 0.5), [la, lb] = r2(passNo, 0.13, 0.77);
    const lr = lens * Math.sqrt(la), lx = lr * Math.cos(6.28318 * lb), ly = lr * Math.sin(6.28318 * lb), focus = EYE.z - 2.3;
    camera.position.set(EYE.x + lx, EYE.y + ly, EYE.z);
    camera.projectionMatrix.copy(P);
    camera.projectionMatrix.elements[8] += (jx - 0.5) * 2 / W - lx * P.elements[0] / focus;
    camera.projectionMatrix.elements[9] += (jy - 0.5) * 2 / H - ly * P.elements[5] / focus;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld(true);
    U.sunDir.value.copy(dir); U.sunCol.value.copy(col); U.dome.value = dome; U.amb.value = amb;
    U.shadowJit.value.set((jx - 0.5) / shadow, (jy - 0.5) / shadow);
    renderer.setRenderTarget(sum); renderer.clearDepth();
    use('first'); renderer.render(scene, camera);
    use('light'); renderer.render(scene, camera);
    passNo++;
  }
  function round() {
    const n = rounds;
    drawing(around(KEY, 6 * DEG, r2(n, .31, .62)), keyCol.clone().multiplyScalar(bright), 0, 0.34, 1);
    drawing(around(RIM, 9 * DEG, r2(n, .11, .42)), rimCol, 0, 0);
    for (let i = 0; i < 2; i++) { // the sky, evenly over the half sphere the bouquet sees
      const [a, b] = r2(2 * n + i, .5, .25), z = a * 1.12 - 0.12, r = Math.sqrt(Math.max(0, 1 - z * z)), t = 6.28318 * b;
      const d = V3(r * Math.cos(t), r * Math.sin(t), z);
      drawing(d, sky(d).multiplyScalar(1.12), 1.12, 0);
    }
    rounds++;
  }
  function show() {
    const w = W >> 2, h = H >> 2, b = blur.children[0].material.uniforms, d = develop.children[0].material.uniforms;
    b.t.value = sum.textures[0]; b.d.value.set(1.6 / w, 0); b.k.value = 1 / rounds; renderer.setRenderTarget(small[1]); renderer.render(blur, still);
    b.t.value = small[1].texture; b.d.value.set(0, 1.6 / h); b.k.value = 1; renderer.setRenderTarget(small[0]); renderer.render(blur, still);
    d.rounds.value = rounds * SUNS; d.rounds.value = rounds;
    // every drawing in a round adds the surface's own colour once
    renderer.setRenderTarget(null); renderer.render(develop, still);
  }
  develop.children[0].material.fragmentShader = DEVELOP.replace('A = texture(sumA, q) / rounds;', `A = texture(sumA, q) / rounds; A.rgb /= ${SUNS}.;`);
  resize();
  const ready = build().catch((e) => { if (onError) onError(e); throw e; });
  return {
    ready, renderer, scene, bunch, restart, show, resize, pose, canvas,
    light(k) { bright = k; },
    soft(k) { U.soft.value = k; },
    get rounds() { return rounds; },
    step(n = 1, quiet) { for (let i = 0; i < n; i++) round(); if (!quiet) show(); },
    triangles: () => meshes.reduce((a, m) => a + m.geometry.index.count / 3, 0),
    dispose() { [sum, shadowRT, ...small].forEach((t) => t.dispose()); U.grain.value.dispose();
      for (const m of meshes) { for (const k of ['first', 'light', 'shade']) m.userData[k].dispose(); if (!m.geometry.index || m.geometry.type !== 'BufferGeometry') m.geometry.dispose(); }
      renderer.dispose(); renderer.forceContextLoss(); },
  };
}

// ---------------------------------------------------------------- in a page
/* Puts a living bouquet in `host`: the flowers open, a drag turns them, and
   whenever they come to rest the light settles. Drags are taken from `hand`
   (host by default); one that turned the bouquet does not also count as a tap.
   Returns { ready, dispose, stats }. */
export function view(host, code, { hand = host, open = true, onReady, onFail, ...opts } = {}) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const phone = Math.min(innerWidth, innerHeight) < 600;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let b;
  try { b = mount(canvas, code, { shadow: phone ? 1536 : 2048, ...opts }); } catch (e) { canvas.remove(); throw e; }
  const OPEN = 3600, HOLD = 8, stats = { frames: 0, ms: 0 };
  let MAX = phone ? 64 : 96, t0 = 0, last = 0, asked = 0, gone = false, ready = false, resting = false;
  let yaw = 0, pitch = 0, wantY = 0, wantP = 0, held = null, turned = false, air = still ? 0 : 1, opening = open && !still;
  // (time is counted from one frame to the next; `last` is 0 after a pause)
  const wake = () => { if (!asked && !gone && ready && !document.hidden) asked = requestAnimationFrame(frame); };
  function frame(now) {
    asked = 0;
    if (gone) return;
    const raw = last ? Math.max(0, now - last) : 16, dt = Math.min(0.05, raw / 1000);
    last = now;
    if (!t0) t0 = now;   // the opening starts when it is first seen
    if (opening) {
      stats.frames++; stats.ms += raw;
      // a slow device: skip to the open bouquet and let it settle, with fewer drawings
      if (stats.frames === 14 && stats.ms / 14 > 160) { t0 = -1e9; air = 0; MAX = 24; }
    }
    const t = opening ? Math.min(1, (now - t0) / OPEN) : 1;
    if (t >= 1) opening = false;
    yaw += (wantY - yaw) * (1 - Math.exp(-dt * 7)); pitch += (wantP - pitch) * (1 - Math.exp(-dt * 7));
    if (!held) { const calm = Math.min(0.5, raw / 1000); wantY *= Math.exp(-calm * 1.1); wantP *= Math.exp(-calm * 1.1); if (t >= 1) air *= Math.exp(-calm * 1.6); }
    if (t < 1 || held || Math.abs(yaw - wantY) > 5e-4 || Math.abs(wantY) > 1.5e-3 || Math.abs(wantP) > 1.5e-3 || air > 0.02) {
      resting = false;
      b.soft(0.0045);
      b.pose({ t, clock: now / 1000, air, yaw: yaw - 0.5 * Math.pow(1 - t, 3), pitch }); b.restart(); b.step(1);
      wake();
    } else { // at rest: exactly where the picture has it. The last moving frame stays up until the light has begun to settle
      if (!resting) { resting = true; yaw = pitch = wantY = wantP = air = 0; b.soft(0); b.pose({}); b.restart(); }
      if (b.rounds < MAX) { b.step(1, b.rounds + 1 < HOLD); wake(); }
      if (!asked) last = 0;
    }
  }
  const down = (e) => { if (e.button) return; held = { id: e.pointerId, x: e.clientX, y: e.clientY, a: wantY, b: wantP }; turned = false; };
  const move = (e) => {
    if (!held || e.pointerId !== held.id) return;
    const dx = e.clientX - held.x, dy = e.clientY - held.y;
    if (!turned && Math.hypot(dx, dy) < 7) return;
    if (!turned) { turned = true; if (!still) air = Math.max(air, 0.5); try { hand.setPointerCapture(e.pointerId); } catch (x) { /* gone already */ } }
    wantY = Math.max(-0.45, Math.min(0.45, held.a + dx * 0.005));
    if (e.pointerType !== 'touch') wantP = Math.max(-0.16, Math.min(0.2, held.b + dy * 0.002));
    wake();
  };
  const up = () => { held = null; wake(); };
  const tap = (e) => { if (turned) { e.stopPropagation(); e.preventDefault(); turned = false; } };
  const lost = (e) => { e.preventDefault(); stop(); if (onFail) onFail(new Error('the drawing was interrupted')); };
  hand.addEventListener('pointerdown', down); hand.addEventListener('pointermove', move);
  hand.addEventListener('pointerup', up); hand.addEventListener('pointercancel', up);
  hand.addEventListener('click', tap, true);
  const seen = () => { last = 0; wake(); };
  document.addEventListener('visibilitychange', seen);
  canvas.addEventListener('webglcontextlost', lost);
  let w0 = canvas.clientWidth, h0 = canvas.clientHeight;
  const watch = new ResizeObserver(() => {
    if (gone || !canvas.clientWidth || (canvas.clientWidth === w0 && canvas.clientHeight === h0)) return;
    w0 = canvas.clientWidth; h0 = canvas.clientHeight; b.resize(); resting = false; wake();
  });
  watch.observe(canvas);
  function stop() {
    if (gone) return;
    gone = true; cancelAnimationFrame(asked); watch.disconnect();
    hand.removeEventListener('pointerdown', down); hand.removeEventListener('pointermove', move);
    hand.removeEventListener('pointerup', up); hand.removeEventListener('pointercancel', up);
    hand.removeEventListener('click', tap, true);
    document.removeEventListener('visibilitychange', seen);
    canvas.removeEventListener('webglcontextlost', lost);
    b.dispose(); canvas.remove();
  }
  const done = b.ready.then(() => {
    if (gone) return;
    ready = true;
    if (!opening) { air = 0; }
    b.pose({ t: opening ? 0 : 1 });
    if (onReady) onReady();
    wake();
  }).catch((e) => { stop(); if (onFail) onFail(e); });
  return { ready: done, dispose: stop, stats, bouquet: b };
}
