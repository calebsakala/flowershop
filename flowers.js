/* Bouquet engine: turns a short code into a deterministic illustrated bouquet (SVG). */
(function (global) {
  'use strict';

  // ---------- seeded randomness ----------
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }
  function sfc32(a, b, c, d) {
    return function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }
  function makeRng(seed) {
    const h = xmur3(seed);
    const r = sfc32(h(), h(), h(), h());
    for (let i = 0; i < 12; i++) r();
    const R = {
      f: r,
      range: (a, b) => a + (b - a) * r(),
      int: (a, b) => Math.floor(a + (b - a + 1) * r()),
      pick: (arr) => arr[Math.floor(r() * arr.length)],
      chance: (p) => r() < p,
      jit: (v, amt) => v + (r() * 2 - 1) * amt,
      shuffle: (arr) => {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(r() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      },
    };
    return R;
  }

  // ---------- small helpers ----------
  const n1 = (v) => Math.round(v * 10) / 10;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const css = (c, a) =>
    a === undefined
      ? `hsl(${n1(c[0])},${n1(c[1])}%,${n1(c[2])}%)`
      : `hsla(${n1(c[0])},${n1(c[1])}%,${n1(c[2])}%,${a})`;
  const adj = (c, dh, ds, dl) => [
    (c[0] + dh + 360) % 360,
    clamp(c[1] + ds, 0, 100),
    clamp(c[2] + dl, 4, 97),
  ];
  const DEG = Math.PI / 180;

  // drawing context: collects gradient defs with deterministic ids
  function makeCtx(prefix) {
    let id = 0;
    const defs = [];
    return {
      defs,
      lin(stops) {
        const name = prefix + id++;
        defs.push(
          `<linearGradient id="${name}" x1=".5" y1="1" x2=".5" y2="0">` +
            stops.map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"/>`).join('') +
            `</linearGradient>`
        );
        return name;
      },
      rad(stops) {
        const name = prefix + id++;
        defs.push(
          `<radialGradient id="${name}">` +
            stops.map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"/>`).join('') +
            `</radialGradient>`
        );
        return name;
      },
    };
  }

  // petal outline: base at 0,0 — tip at 0,-len
  function petalPath(kind, len, w) {
    const L = len;
    if (kind === 'round')
      return `M0,0C${n1(-w * 0.7)},${n1(-L * 0.15)} ${n1(-w * 1.2)},${n1(-L * 0.98)} 0,${n1(-L)}C${n1(w * 1.2)},${n1(-L * 0.98)} ${n1(w * 0.7)},${n1(-L * 0.15)} 0,0Z`;
    if (kind === 'heart')
      return `M0,0C${n1(-w)},${n1(-L * 0.2)} ${n1(-w * 1.25)},${n1(-L)} ${n1(-w * 0.4)},${n1(-L)}C${n1(-w * 0.12)},${n1(-L)} 0,${n1(-L * 0.95)} 0,${n1(-L * 0.9)}C0,${n1(-L * 0.95)} ${n1(w * 0.12)},${n1(-L)} ${n1(w * 0.4)},${n1(-L)}C${n1(w * 1.25)},${n1(-L)} ${n1(w)},${n1(-L * 0.2)} 0,0Z`;
    // 'point'
    return `M0,0C${n1(-w)},${n1(-L * 0.3)} ${n1(-w * 0.8)},${n1(-L * 0.75)} 0,${n1(-L)}C${n1(w * 0.8)},${n1(-L * 0.75)} ${n1(w)},${n1(-L * 0.3)} 0,0Z`;
  }

  function petal(kind, len, w, grad, o) {
    o = o || {};
    let s = `<path d="${petalPath(kind, len, w)}" fill="url(#${grad})"` +
      (o.edge ? ` stroke="${o.edge}" stroke-width="${o.sw || 1}"` : '') + `/>`;
    if (o.vein) {
      const b = o.bend || 0;
      s += `<path d="M0,${n1(-len * 0.1)}Q${n1(w * b)},${n1(-len * 0.5)} 0,${n1(-len * 0.84)}" fill="none" stroke="${o.vein}" stroke-width="${o.vw || 0.9}" stroke-linecap="round"/>`;
      if (o.sideVeins) {
        s += `<path d="M0,${n1(-len * 0.12)}Q${n1(-w * 0.5)},${n1(-len * 0.45)} ${n1(-w * 0.42)},${n1(-len * 0.74)}M0,${n1(-len * 0.12)}Q${n1(w * 0.5)},${n1(-len * 0.45)} ${n1(w * 0.42)},${n1(-len * 0.74)}" fill="none" stroke="${o.vein}" stroke-width="${(o.vw || 0.9) * 0.8}" stroke-linecap="round"/>`;
      }
    }
    return s;
  }

  // ring of n items rotated around the centre
  function ring(rng, n, rot0, jitterDeg, scaleJit, fn) {
    let s = '';
    for (let i = 0; i < n; i++) {
      const a = rot0 + (i * 360) / n + rng.jit(0, jitterDeg);
      const sc = 1 + rng.jit(0, scaleJit);
      s += `<g transform="rotate(${n1(a)}) scale(${n1(1 + rng.jit(0, scaleJit * 0.6))},${n1(sc)})">${fn(i)}</g>`;
    }
    return s;
  }

  function shadeDisc(ctx, c, r, strength) {
    const dark = adj(c, -6, 10, -38);
    const g = ctx.rad([
      [0, css(dark, strength)],
      [0.62, css(dark, strength)],
      [1, css(dark, 0)],
    ]);
    return `<circle r="${n1(r)}" fill="url(#${g})"/>`;
  }

  // ---------- flowers (top view, centred at 0,0, radius ~r) ----------

  function rosette(ctx, rng, r, c, o) {
    // shared by rose / peony / ranunculus / camellia-like blooms
    const rings = o.rings;
    let s = '';
    const light = c[2] > 60;
    for (let k = 0; k < rings; k++) {
      const t = k / (rings - 1);
      const len = r * (1 - o.step * k);
      const n = o.count(k);
      const w = len * o.width * (1 + t * 0.25);
      const depth = light ? -t * o.deepen : -t * o.deepen * 0.6;
      const base = adj(c, -4, 8, depth - 16);
      const mid = adj(c, 0, 2, depth - 3);
      const tip = adj(c, 3, -4, depth + (light ? 7 : 12));
      const grad = ctx.lin([[0, css(base)], [0.55, css(mid)], [1, css(tip)]]);
      if (k > 0) s += shadeDisc(ctx, c, len * 1.08, 0.3);
      s += ring(rng, n, k * o.twist + rng.range(0, 40), 5, 0.07, () =>
        petal(o.kind, len, w, grad, {
          edge: css(adj(c, -6, 6, depth - 26), 0.35),
          sw: 0.9,
          vein: o.veins ? css(adj(c, -4, 4, depth - 20), 0.25) : null,
        })
      );
    }
    return s;
  }

  function rose(ctx, rng, r, c) {
    let s = rosette(ctx, rng, r, c, {
      rings: 6, step: 0.145, width: 0.6, deepen: 16, twist: 37, kind: 'round',
      count: (k) => (k < 4 ? 5 : 4),
    });
    // furled heart
    const d = adj(c, -6, 10, c[2] > 60 ? -32 : -18);
    const cr = r * 0.2;
    s += `<circle r="${n1(cr)}" fill="${css(adj(c, -4, 8, c[2] > 60 ? -22 : -10))}"/>`;
    s += `<path d="M${n1(-cr * 0.7)},0A${n1(cr * 0.7)},${n1(cr * 0.7)} 0 1 1 ${n1(cr * 0.5)},${n1(cr * 0.45)}M${n1(-cr * 0.35)},${n1(cr * 0.1)}A${n1(cr * 0.38)},${n1(cr * 0.38)} 0 1 1 ${n1(cr * 0.2)},${n1(cr * 0.3)}" fill="none" stroke="${css(d, 0.7)}" stroke-width="1.3" stroke-linecap="round"/>`;
    return s;
  }

  function peony(ctx, rng, r, c) {
    let s = rosette(ctx, rng, r, c, {
      rings: 6, step: 0.135, width: 0.42, deepen: 12, twist: 23, kind: 'heart',
      count: (k) => [8, 8, 7, 7, 6, 5][k],
    });
    // golden stamens peeking out
    const gold = [44, 90, 60];
    s += `<circle r="${n1(r * 0.13)}" fill="${css(adj(gold, -8, 0, -14))}"/>`;
    for (let i = 0; i < 16; i++) {
      const a = rng.range(0, 360) * DEG, d = rng.range(0.02, 0.15) * r;
      s += `<circle cx="${n1(Math.cos(a) * d)}" cy="${n1(Math.sin(a) * d)}" r="${n1(rng.range(1.2, 2.2))}" fill="${css(adj(gold, rng.jit(0, 6), 0, rng.jit(4, 8)))}"/>`;
    }
    return s;
  }

  function ranunculus(ctx, rng, r, c) {
    let s = rosette(ctx, rng, r, c, {
      rings: 8, step: 0.108, width: 0.5, deepen: 14, twist: 29, kind: 'round',
      count: (k) => (k < 5 ? 7 : 6),
    });
    const g = [88, 45, 48];
    s += `<circle r="${n1(r * 0.1)}" fill="${css(g)}"/><circle r="${n1(r * 0.045)}" fill="${css(adj(g, 0, 0, -16))}"/>`;
    return s;
  }

  function dahlia(ctx, rng, r, c) {
    let s = '';
    const rings = 6;
    const light = c[2] > 60;
    for (let k = 0; k < rings; k++) {
      const t = k / (rings - 1);
      const len = r * (1 - 0.15 * k);
      const n = [14, 14, 13, 11, 9, 7][k];
      const depth = -t * (light ? 14 : 8);
      const grad = ctx.lin([
        [0, css(adj(c, -6, 8, depth - 18))],
        [0.6, css(adj(c, 0, 0, depth - 2))],
        [1, css(adj(c, 4, -6, depth + 10))],
      ]);
      if (k > 0) s += shadeDisc(ctx, c, len * 1.06, 0.26);
      s += ring(rng, n, k * 13 + (k % 2) * (180 / n), 3, 0.05, () =>
        petal('point', len, len * 0.19, grad, {
          edge: css(adj(c, -6, 6, depth - 26), 0.3), sw: 0.8,
          vein: css(adj(c, -4, 6, depth - 22), 0.4),
        })
      );
    }
    s += `<circle r="${n1(r * 0.08)}" fill="${css(adj(c, -8, 6, light ? -26 : -12))}"/>`;
    return s;
  }

  function seedDisc(ctx, rng, r, c, dots) {
    const g = ctx.rad([[0, css(adj(c, 6, 0, 8))], [0.7, css(c)], [1, css(adj(c, -8, 4, -14))]]);
    let s = `<circle r="${n1(r)}" fill="url(#${g})" stroke="${css(adj(c, -8, 0, -24), 0.5)}" stroke-width="1"/>`;
    for (let i = 1; i < dots; i++) {
      const a = i * 137.508 * DEG, d = Math.sqrt(i / dots) * r * 0.9;
      s += `<circle cx="${n1(Math.cos(a) * d)}" cy="${n1(Math.sin(a) * d)}" r="${n1(r * 0.06 + 0.4)}" fill="${css(adj(c, 4, 0, i % 3 ? -12 : 14), 0.75)}"/>`;
    }
    return s;
  }

  function daisy(ctx, rng, r, c) {
    const n = rng.int(15, 20);
    const back = ctx.lin([[0, css(adj(c, 0, 4, -20))], [1, css(adj(c, 0, 0, -6))]]);
    const front = ctx.lin([[0, css(adj(c, -4, 6, -16))], [0.45, css(c)], [1, css(adj(c, 2, -2, 4))]]);
    const o = { edge: css(adj(c, 0, 8, -30), 0.3), sw: 0.8, vein: css(adj(c, 0, 8, -24), 0.35) };
    let s = ring(rng, n, 180 / n, 4, 0.08, () => petal('point', r * 0.96, r * 0.13, back, o));
    s += ring(rng, n, 0, 4, 0.08, () => petal('point', r, r * 0.135, front, o));
    s += shadeDisc(ctx, [40, 60, 50], r * 0.36, 0.3);
    s += seedDisc(ctx, rng, r * 0.25, [44, 92, 58], 34);
    return s;
  }

  function cosmos(ctx, rng, r, c) {
    const n = 8;
    const grad = ctx.lin([[0, css(adj(c, -8, 10, -20))], [0.3, css(adj(c, -2, 4, -6))], [1, css(adj(c, 4, -4, 8))]]);
    const o = { edge: css(adj(c, -4, 8, -28), 0.3), sw: 0.8, vein: css(adj(c, -6, 8, -18), 0.4), sideVeins: true };
    let s = ring(rng, n, rng.range(0, 40), 5, 0.06, () => petal('heart', r, r * 0.3, grad, o));
    s += shadeDisc(ctx, c, r * 0.3, 0.3);
    s += seedDisc(ctx, rng, r * 0.16, [46, 92, 56], 22);
    return s;
  }

  function sunflower(ctx, rng, r, c) {
    const y = [rng.range(40, 48), 94, 58];
    const n = rng.int(17, 21);
    const back = ctx.lin([[0, css(adj(y, -14, 0, -22))], [1, css(adj(y, -6, 0, -8))]]);
    const front = ctx.lin([[0, css(adj(y, -16, 0, -16))], [0.5, css(y)], [1, css(adj(y, 4, 0, 8))]]);
    const o = { edge: css(adj(y, -16, 0, -30), 0.35), sw: 0.9, vein: css(adj(y, -14, 0, -22), 0.4) };
    let s = ring(rng, n, 180 / n, 4, 0.1, () => petal('point', r * 0.97, r * 0.14, back, o));
    s += ring(rng, n, 0, 4, 0.1, () => petal('point', r, r * 0.15, front, o));
    s += shadeDisc(ctx, [30, 60, 40], r * 0.56, 0.4);
    s += seedDisc(ctx, rng, r * 0.44, [24, 48, 22], 90);
    s += `<circle r="${n1(r * 0.17)}" fill="${css([70, 30, 26], 0.75)}"/>`;
    return s;
  }

  function anemone(ctx, rng, r, c) {
    const grad = ctx.lin([[0, css(adj(c, -6, 6, -22))], [0.35, css(adj(c, 0, 0, -4))], [1, css(adj(c, 2, -3, 5))]]);
    const o = { edge: css(adj(c, -4, 6, -30), 0.3), sw: 0.9, vein: css(adj(c, -4, 6, -18), 0.22), sideVeins: true };
    let s = ring(rng, 6, rng.range(0, 60), 6, 0.06, () => petal('round', r * 0.98, r * 0.42, grad, o));
    s += shadeDisc(ctx, c, r * 0.72, 0.22);
    s += ring(rng, 5, rng.range(0, 60), 6, 0.06, () => petal('round', r * 0.8, r * 0.38, grad, o));
    // dark eye with a halo of stamens
    const ink = [250, 30, 14];
    s += shadeDisc(ctx, ink, r * 0.36, 0.45);
    for (let i = 0; i < 30; i++) {
      const a = (i * 12 + rng.jit(0, 4)) * DEG, d = r * rng.range(0.2, 0.27);
      s += `<circle cx="${n1(Math.cos(a) * d)}" cy="${n1(Math.sin(a) * d)}" r="${n1(r * 0.022 + 0.6)}" fill="${css(adj(ink, 0, 0, rng.range(0, 12)))}"/>`;
    }
    const g = ctx.rad([[0, css(adj(ink, 0, 0, 14))], [1, css(ink)]]);
    s += `<circle r="${n1(r * 0.17)}" fill="url(#${g})"/>`;
    return s;
  }

  function poppy(ctx, rng, r, c) {
    const grad = ctx.lin([[0, css([260, 30, 12])], [0.16, css(adj(c, -8, 6, -24))], [0.5, css(c)], [1, css(adj(c, 4, -2, 6))]]);
    const o = { edge: css(adj(c, -6, 6, -28), 0.3), sw: 0.9, vein: css(adj(c, -6, 6, -16), 0.25), sideVeins: true };
    let s = ring(rng, 2, rng.range(0, 180), 8, 0.05, () => petal('heart', r, r * 0.62, grad, o));
    s += shadeDisc(ctx, c, r * 0.8, 0.2);
    s += ring(rng, 2, 90 + rng.range(0, 30), 8, 0.05, () => petal('heart', r * 0.92, r * 0.6, grad, o));
    const pod = [86, 40, 46];
    for (let i = 0; i < 26; i++) {
      const a = rng.range(0, 360) * DEG, d = r * rng.range(0.13, 0.25);
      s += `<circle cx="${n1(Math.cos(a) * d)}" cy="${n1(Math.sin(a) * d)}" r="${n1(r * 0.02 + 0.6)}" fill="${css([46, 80, rng.range(55, 72)])}"/>`;
    }
    s += `<circle r="${n1(r * 0.12)}" fill="${css(pod)}" stroke="${css(adj(pod, 0, 0, -18))}" stroke-width="1"/>`;
    for (let i = 0; i < 8; i++)
      s += `<path d="M0,0L0,${n1(-r * 0.11)}" transform="rotate(${i * 45})" stroke="${css(adj(pod, 0, 0, -20))}" stroke-width="1"/>`;
    return s;
  }

  function lily(ctx, rng, r, c) {
    const grad = ctx.lin([[0, css(adj(c, 30, -10, 6))], [0.3, css(adj(c, 0, 0, -4))], [1, css(adj(c, 2, -6, 8))]]);
    const o = { edge: css(adj(c, -6, 6, -28), 0.35), sw: 0.9, vein: css(adj(c, -6, 14, -18), 0.55), vw: 1.6 };
    const rot = rng.range(0, 60);
    const speck = () => {
      let d = '';
      for (let i = 0; i < 9; i++)
        d += `<circle cx="${n1(rng.jit(0, r * 0.1))}" cy="${n1(-r * rng.range(0.25, 0.6))}" r="${n1(rng.range(0.9, 1.7))}" fill="${css(adj(c, -10, 20, -34), 0.7)}"/>`;
      return d;
    };
    let s = ring(rng, 3, rot + 60, 5, 0.05, () => petal('point', r * 1.05, r * 0.27, grad, o) + speck());
    s += shadeDisc(ctx, c, r * 0.6, 0.2);
    s += ring(rng, 3, rot, 5, 0.05, () => petal('point', r * 1.1, r * 0.3, grad, o) + speck());
    s += `<circle r="${n1(r * 0.09)}" fill="${css([84, 50, 52])}"/>`;
    for (let i = 0; i < 6; i++) {
      const a = rot + 30 + i * 60 + rng.jit(0, 10), len = r * rng.range(0.4, 0.52);
      s += `<g transform="rotate(${n1(a)})"><path d="M0,0Q${n1(len * 0.15)},${n1(-len * 0.5)} 0,${n1(-len)}" fill="none" stroke="${css([80, 40, 70])}" stroke-width="1.6"/><ellipse cx="0" cy="${n1(-len)}" rx="${n1(r * 0.075)}" ry="${n1(r * 0.03)}" fill="${css([20, 70, 34])}"/></g>`;
    }
    return s;
  }

  // ---------- side-view blooms (stem enters at the bottom, pointing up) ----------

  function tulip(ctx, rng, r, c) {
    const h = r * 1.75, w = r * 0.95;
    const back = ctx.lin([[0, css(adj(c, -8, 6, -24))], [1, css(adj(c, 0, 0, -8))]]);
    const front = ctx.lin([[0, css(adj(c, -10, 8, -18))], [0.4, css(c)], [1, css(adj(c, 4, -4, 9))]]);
    const edge = css(adj(c, -6, 6, -30), 0.4);
    const lean = rng.jit(0, 0.08);
    const L = `M0,0C${n1(-w * 0.85)},${n1(-h * 0.08)} ${n1(-w * 0.85)},${n1(-h * 0.75)} ${n1(-w * (0.34 + lean))},${n1(-h)}C${n1(-w * 0.02)},${n1(-h * 0.8)} ${n1(w * 0.12)},${n1(-h * 0.4)} 0,0Z`;
    const Rr = `M0,0C${n1(w * 0.85)},${n1(-h * 0.08)} ${n1(w * 0.85)},${n1(-h * 0.75)} ${n1(w * (0.34 - lean))},${n1(-h * 0.98)}C${n1(w * 0.02)},${n1(-h * 0.8)} ${n1(-w * 0.12)},${n1(-h * 0.4)} 0,0Z`;
    const F = `M0,0C${n1(-w * 0.66)},${n1(-h * 0.14)} ${n1(-w * 0.52)},${n1(-h * 0.7)} ${n1(w * lean)},${n1(-h * 0.92)}C${n1(w * 0.52)},${n1(-h * 0.7)} ${n1(w * 0.66)},${n1(-h * 0.14)} 0,0Z`;
    let s = `<g transform="translate(0,${n1(h * 0.5)})">`;
    s += `<path d="${L}" fill="url(#${back})" stroke="${edge}" stroke-width=".9"/><path d="${Rr}" fill="url(#${back})" stroke="${edge}" stroke-width=".9"/>`;
    s += `<path d="${F}" fill="url(#${front})" stroke="${edge}" stroke-width=".9"/>`;
    s += `<path d="M0,${n1(-h * 0.1)}Q${n1(w * 0.05)},${n1(-h * 0.5)} ${n1(w * lean)},${n1(-h * 0.84)}" fill="none" stroke="${css(adj(c, -6, 6, -20), 0.3)}" stroke-width="1" stroke-linecap="round"/>`;
    return s + '</g>';
  }

  function spike(ctx, rng, r, c, o) {
    // lavender / delphinium / snapdragon-like spire, drawn upright around 0,0
    const L = r * 4.2;
    let s = `<g transform="translate(0,${n1(L * 0.5)})">`;
    const n = o.count;
    const grad = ctx.lin([[0, css(adj(c, -8, 6, -18))], [1, css(adj(c, 4, -4, 8))]]);
    const edge = css(adj(c, -6, 6, -30), 0.35);
    s += `<path d="M0,0L0,${n1(-L * 0.97)}" stroke="${css(o.stem)}" stroke-width="2.6" stroke-linecap="round"/>`;
    const items = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const size = r * o.size * (1 - 0.62 * t);
      const side = i % 2 ? 1 : -1;
      items.push({ t, size, side });
    }
    for (const it of items) {
      const y = -L * (0.16 + 0.82 * it.t);
      const x = it.side * it.size * o.spread * (1 - it.t * 0.5);
      const a = it.side * (55 - 35 * it.t) + rng.jit(0, 10);
      if (o.floret === 'bell') {
        s += `<g transform="translate(${n1(x)},${n1(y)}) rotate(${n1(a)})">` +
          petal('round', it.size * 1.2, it.size * 0.42, grad, { edge, sw: 0.7 }) + `</g>`;
        s += `<g transform="translate(${n1(x * 0.3)},${n1(y - it.size * 0.3)}) rotate(${n1(-a * 0.4)})">` +
          petal('round', it.size * 0.95, it.size * 0.36, grad, { edge, sw: 0.7 }) + `</g>`;
      } else {
        // open five-petal floret
        s += `<g transform="translate(${n1(x)},${n1(y)}) rotate(${n1(a)}) scale(1,.82)">` +
          ring(rng, 5, rng.range(0, 72), 5, 0.05, () => petal('round', it.size, it.size * 0.4, grad, { edge, sw: 0.6 })) +
          `<circle r="${n1(it.size * 0.2)}" fill="${css(o.eye)}"/></g>`;
      }
    }
    return s + '</g>';
  }

  // ---------- foliage & filler (drawn from the tie point outwards, pointing up) ----------

  function curvePts(L, bend, steps) {
    // quadratic from 0,0 to (bend*L*0.5, -L)
    const cx = -bend * L * 0.25, cy = -L * 0.55, ex = bend * L * 0.5, ey = -L;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      const x = 2 * u * t * cx + t * t * ex, y = 2 * u * t * cy + t * t * ey;
      const dx = 2 * u * cx + 2 * t * (ex - cx), dy = 2 * u * cy + 2 * t * (ey - cy);
      pts.push({ t, x, y, ang: Math.atan2(dx, -dy) / DEG });
    }
    return { pts, d: `M0,0Q${n1(cx)},${n1(cy)} ${n1(ex)},${n1(ey)}` };
  }

  function branch(ctx, rng, L, kind, greens) {
    const bend = rng.jit(0, 0.5);
    const g = rng.pick(greens);
    let s = '';
    const spec = {
      eucalyptus: { c: [158, 20, 56], steps: 13, from: 0.38, shape: 'round', len: 30, w: 0.5, ang: 62, stemC: [150, 18, 40] },
      ruscus: { c: g, steps: 12, from: 0.36, shape: 'point', len: 52, w: 0.26, ang: 46, stemC: adj(g, 0, 0, -10) },
      olive: { c: [96, 20, 48], steps: 17, from: 0.36, shape: 'point', len: 44, w: 0.13, ang: 38, stemC: [70, 16, 36] },
      fern: { c: adj(g, -6, 8, -2), steps: 26, from: 0.3, shape: 'point', len: 46, w: 0.12, ang: 68, stemC: adj(g, 0, 0, -12) },
    }[kind];
    const { pts, d } = curvePts(L, bend, spec.steps);
    s += `<path d="${d}" fill="none" stroke="${css(spec.stemC)}" stroke-width="2.6" stroke-linecap="round"/>`;
    const c = spec.c;
    const gradA = ctx.lin([[0, css(adj(c, -6, 4, -14))], [1, css(adj(c, 4, 0, 6))]]);
    const gradB = ctx.lin([[0, css(adj(c, -2, 2, -22))], [1, css(adj(c, 6, -2, -4))]]);
    const o = { edge: css(adj(c, 0, 4, -26), 0.35), sw: 0.8, vein: css(adj(c, 6, -4, 18), 0.5) };
    for (const p of pts) {
      if (p.t < spec.from) continue;
      const u = (p.t - spec.from) / (1 - spec.from);
      let size = kind === 'fern' ? Math.sin(Math.PI * (0.12 + 0.88 * u)) * 1.0 + 0.12 : 0.72 + 0.4 * Math.sin(Math.PI * u);
      if (p.t === 1 && kind !== 'fern') {
        s += `<g transform="translate(${n1(p.x)},${n1(p.y)}) rotate(${n1(p.ang)})">${petal(spec.shape, spec.len * 0.85, spec.len * 0.85 * spec.w, gradA, o)}</g>`;
        continue;
      }
      const len = spec.len * size * rng.range(0.88, 1.1);
      const sides = kind === 'fern' || kind === 'eucalyptus' || kind === 'olive' ? [-1, 1] : [Math.round(p.t * spec.steps) % 2 ? 1 : -1];
      for (const sd of sides) {
        const a = p.ang + sd * (spec.ang + rng.jit(0, 8)) * (1 - u * 0.3);
        s += `<g transform="translate(${n1(p.x)},${n1(p.y)}) rotate(${n1(a)})">${petal(spec.shape, len, len * spec.w, sd < 0 ? gradB : gradA, o)}</g>`;
      }
    }
    return s;
  }

  function bigLeaf(ctx, rng, len, c) {
    const grad = ctx.lin([[0, css(adj(c, -6, 4, -16))], [0.6, css(c)], [1, css(adj(c, 6, 0, 8))]]);
    return petal('point', len, len * 0.24, grad, {
      edge: css(adj(c, 0, 4, -26), 0.4), sw: 0.9,
      vein: css(adj(c, 8, -6, 20), 0.55), vw: 1.3, sideVeins: true, bend: rng.jit(0, 0.3),
    });
  }

  function babysBreath(ctx, rng, L) {
    let s = '', dots = '';
    const stem = css([100, 22, 50]);
    (function fork(x, y, ang, len, depth) {
      const a = ang * DEG;
      const ex = x + Math.sin(a) * len, ey = y - Math.cos(a) * len;
      s += `<path d="M${n1(x)},${n1(y)}L${n1(ex)},${n1(ey)}" stroke="${stem}" stroke-width="${depth > 1 ? 1.6 : 1}" stroke-linecap="round"/>`;
      if (depth === 0) {
        const rr = rng.range(3.4, 5.6);
        dots += `<circle cx="${n1(ex)}" cy="${n1(ey)}" r="${n1(rr)}" fill="${css([55, 40, 97])}" stroke="${css([50, 20, 70], 0.5)}" stroke-width=".7"/><circle cx="${n1(ex)}" cy="${n1(ey)}" r="${n1(rr * 0.3)}" fill="${css([60, 50, 80])}"/>`;
        return;
      }
      const k = depth > 1 ? 3 : rng.int(2, 3);
      for (let i = 0; i < k; i++)
        fork(ex, ey, ang + rng.jit(0, 16) + (i - (k - 1) / 2) * (depth > 1 ? 24 : 34), len * rng.range(0.28, 0.42) * (depth > 1 ? 0.6 : 1), depth - 1);
    })(0, 0, 0, L * 0.72, 3);
    return s + dots;
  }

  function berries(ctx, rng, L, c) {
    const bend = rng.jit(0, 0.4);
    const { pts, d } = curvePts(L, bend, 7);
    let s = `<path d="${d}" fill="none" stroke="${css([28, 30, 32])}" stroke-width="2.2" stroke-linecap="round"/>`;
    const g = ctx.rad([[0, css(adj(c, 6, 0, 16))], [0.6, css(c)], [1, css(adj(c, -8, 4, -16))]]);
    for (const p of pts) {
      if (p.t < 0.5) continue;
      const k = rng.int(2, 3);
      for (let i = 0; i < k; i++) {
        const a = (p.ang + rng.jit(0, 80)) * DEG, len = rng.range(10, 20);
        const x = p.x + Math.sin(a) * len, y = p.y - Math.cos(a) * len, rr = rng.range(6, 8.5);
        s += `<path d="M${n1(p.x)},${n1(p.y)}L${n1(x)},${n1(y)}" stroke="${css([28, 30, 32])}" stroke-width="1.2"/>`;
        s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(rr)}" fill="url(#${g})" stroke="${css(adj(c, -8, 0, -26), 0.5)}" stroke-width=".8"/><circle cx="${n1(x - rr * 0.3)}" cy="${n1(y - rr * 0.35)}" r="${n1(rr * 0.2)}" fill="rgba(255,255,255,.65)"/>`;
      }
    }
    return s;
  }

  // ---------- ribbon ----------
  function bow(ctx, rng, c) {
    const light = ctx.lin([[0, css(adj(c, -4, 4, -12))], [1, css(adj(c, 2, -2, 8))]]);
    const dark = css(adj(c, -6, 6, -24));
    const edge = css(adj(c, -6, 6, -32), 0.45);
    const tilt = rng.jit(0, 10);
    const tail = (sx, len, sway) =>
      `<path transform="scale(${sx},1)" d="M-4,4C${n1(18 + sway)},${n1(len * 0.3)} ${n1(8 + sway)},${n1(len * 0.62)} ${n1(34 + sway)},${n1(len)}L${n1(46 + sway)},${n1(len - 16)}L${n1(60 + sway)},${n1(len - 8)}C${n1(38 + sway)},${n1(len * 0.6)} ${n1(46 + sway)},${n1(len * 0.3)} 14,2Z" fill="url(#${light})" stroke="${edge}" stroke-width=".9"/>`;
    const loop = (sx) =>
      `<g transform="scale(${sx},1)"><path d="M0,0C-28,-52 -108,-50 -98,-8C-92,26 -30,18 0,2Z" fill="url(#${light})" stroke="${edge}" stroke-width=".9"/><path d="M-10,-4C-34,-34 -82,-36 -80,-10C-78,8 -36,8 -10,-4Z" fill="${dark}" opacity=".55"/><path d="M-6,-6C-30,-40 -70,-44 -86,-28" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.4" stroke-linecap="round"/></g>`;
    let s = `<g transform="rotate(${n1(tilt)})">`;
    s += `<path d="M-40,-9C-20,-14 20,-14 40,-9L40,13C20,8 -20,8 -40,13Z" fill="url(#${light})" stroke="${edge}" stroke-width=".9"/>`;
    s += tail(1, rng.range(105, 140), rng.jit(0, 10)) + tail(-1, rng.range(95, 135), rng.jit(0, 10));
    s += loop(1) + loop(-1);
    s += `<rect x="-15" y="-15" width="30" height="30" rx="9" fill="url(#${light})" stroke="${edge}" stroke-width=".9"/><path d="M-6,-10Q-2,0 -6,10M5,-11Q8,0 4,11" fill="none" stroke="${dark}" stroke-width="1" opacity=".5"/>`;
    return s + '</g>';
  }

  // ---------- palettes ----------
  const PALETTES = [
    { name: 'blush', bg: '#f7efe6', blooms: [[350, 72, 83], [14, 78, 79], [340, 58, 64], [42, 60, 91]], accent: [282, 32, 64], berry: [350, 55, 42], greens: [[128, 26, 34], [96, 28, 42]], ribbon: [28, 40, 80] },
    { name: 'sunset', bg: '#f8efe1', blooms: [[8, 82, 66], [36, 92, 60], [336, 66, 52], [48, 86, 80]], accent: [20, 85, 58], berry: [14, 75, 45], greens: [[110, 30, 32], [80, 34, 40]], ribbon: [14, 60, 62] },
    { name: 'meadow', bg: '#f0f2e9', blooms: [[266, 52, 71], [52, 44, 95], [47, 92, 66], [216, 62, 67]], accent: [262, 48, 60], berry: [226, 40, 34], greens: [[122, 30, 36], [88, 34, 44]], ribbon: [216, 40, 72] },
    { name: 'jewel', bg: '#f2ebe3', blooms: [[346, 62, 36], [302, 36, 40], [352, 48, 72], [22, 82, 58]], accent: [276, 40, 44], berry: [340, 50, 26], greens: [[140, 28, 26], [110, 24, 36]], ribbon: [346, 50, 34] },
    { name: 'citrus', bg: '#f8f3e2', blooms: [[46, 94, 62], [24, 90, 60], [52, 50, 95], [334, 74, 60]], accent: [14, 88, 60], berry: [30, 85, 50], greens: [[116, 34, 34], [84, 40, 42]], ribbon: [46, 70, 70] },
    { name: 'orchard', bg: '#f6ede4', blooms: [[18, 70, 74], [352, 50, 58], [40, 70, 86], [8, 62, 52]], accent: [330, 30, 60], berry: [8, 60, 36], greens: [[100, 22, 36], [70, 26, 44]], ribbon: [100, 18, 60] },
    { name: 'frost', bg: '#eef1f2', blooms: [[50, 40, 96], [214, 46, 78], [276, 36, 78], [340, 40, 88]], accent: [226, 44, 62], berry: [222, 36, 36], greens: [[160, 20, 38], [140, 18, 48]], ribbon: [214, 30, 80] },
    { name: 'midnight', bg: '#1d2636', dark: true, blooms: [[48, 50, 94], [340, 60, 76], [276, 46, 74], [36, 88, 66]], accent: [262, 50, 70], berry: [350, 60, 48], greens: [[140, 24, 34], [110, 22, 44]], ribbon: [42, 55, 78] },
  ];

  const HEROES = {
    rose: { fn: rose, r: [66, 82], name: 'garden roses' },
    peony: { fn: peony, r: [72, 88], name: 'peonies' },
    dahlia: { fn: dahlia, r: [68, 84], name: 'dahlias' },
    sunflower: { fn: sunflower, r: [74, 88], name: 'sunflowers', fixed: true },
    lily: { fn: lily, r: [70, 84], name: 'lilies' },
  };
  const SECOND = {
    ranunculus: { fn: ranunculus, r: [42, 54], name: 'ranunculus' },
    anemone: { fn: anemone, r: [46, 58], name: 'anemones' },
    poppy: { fn: poppy, r: [48, 60], name: 'poppies' },
    daisy: { fn: daisy, r: [38, 50], name: 'daisies' },
    cosmos: { fn: cosmos, r: [42, 54], name: 'cosmos' },
    tulip: { fn: tulip, r: [34, 42], name: 'tulips', side: true },
    rose: { fn: rose, r: [40, 50], name: 'spray roses' },
  };

  // ---------- rendered (Blender) heads ----------
  // Renders from blender/flowers.py (see assets/manifest.json). Each has a
  // petal layer, given its colour here (see tintFilter), and/or a "keep" layer
  // (-k) of parts with their own colour: centres, stamens, stems.
  //   v: variants   w, h: image size in units of the head's radius
  //   t: variants of the three-quarter views (<key>-t<d>-<n>), tipped over to
  //      face direction LEAN_DIRS[d] (degrees clockwise from straight up)
  const RENDERED = {
    rose: { v: 6, w: 2.2, tint: 1, t: 2 },
    peony: { v: 6, w: 2.2, tint: 1, t: 2 },
    dahlia: { v: 6, w: 2.2, tint: 1, t: 2 },
    sunflower: { v: 6, w: 2.2, keep: 1, t: 2 },
    lily: { v: 6, w: 2.3, tint: 1, keep: 1, t: 2 },
    ranunculus: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    anemone: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    poppy: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    daisy: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    cosmos: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    tulip: { v: 4, w: 1.82, tint: 1, side: 1 }, // side view, like the SVG tulip (1.75r tall)
    lavender: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 }, // spikes: 4.2r tall
    delphinium: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
    stock: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
    hydrangea: { v: 6, w: 2.2, tint: 1, keep: 1, t: 2 },
    protea: { v: 6, w: 2.3, tint: 1, keep: 1, t: 2 },
    chrysanthemum: { v: 6, w: 2.2, tint: 1, t: 2 },
    gerbera: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    carnation: { v: 4, w: 2.2, tint: 1, t: 2 },
    lisianthus: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    alstroemeria: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    zinnia: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    scabiosa: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    orchid: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    calla: { v: 4, w: 1.82, tint: 1, keep: 1, side: 1 },
    snapdragon: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
    gladiolus: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
    hibiscus: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    lotus: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    iris: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    daffodil: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    forgetmenot: { v: 4, w: 2.2, tint: 1, keep: 1, t: 2 },
    marigold: { v: 4, w: 2.2, tint: 1, t: 2 },
    hyacinth: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
    cherry: { v: 4, w: 1.75, h: 4.37, tint: 1, keep: 1, side: 1 },
  };
  const LEAN_DIRS = [-72, -36, 0, 36, 72], LEAN_FROM = 0.58;
  const hslRgb = (c) => {
    const h = c[0] / 360, s = c[1] / 100, l = c[2] / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => {
      t = (t + 1) % 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
  };
  // The renders hold each flower at three strengths of pigment, one per colour
  // channel (PIGMENTS in blender/flowers.py: how much light each reflects).
  // A colour reflects some amount of red, of green and of blue; for each, the
  // picture is found between the three by a quadratic through them, so shade,
  // glow and bounce light are those of a flower really of that colour. The
  // first step undoes the curves the files are packed with (PACK), the last
  // is a print curve like develop()'s, lifted further: petals are lighter than
  // the centres and stems that develop() grades.
  const PIGMENTS = [0.92, 0.4, 0.04], PACK = [1, 1.5, 2.5];
  const LIGHT = [1.3, 1.2, 1.08]; // exposure, a little warm: afternoon window light (as in develop())
  const VIVID = 1.22; // petals glow: how far to push each colour from its grey
  const linear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const encoded = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
  const PRINT = (boost) => Array.from({ length: 17 }, (_, i) =>
    Math.round(1000 * (1 - Math.pow(1 - encoded(linear(i / 16) / boost), 1.85))) / 1000).join(' ');
  function tintFilter(id, c) {
    const [p, q, r] = PIGMENTS;
    // the print curve turns strong yellows towards lemon: start them warmer
    if (c[1] > 70 && c[0] > 40 && c[0] < 65) c = [c[0] - 6, c[1], c[2]];
    const rgb = hslRgb(c).map((v) => Math.min(0.95, linear(v)));
    // browsers round to 8 bits between the steps, which leaves blotches in very
    // dark colours (navy or black paper): carry those brighter, and let PRINT undo it
    const most = Math.max(...rgb), boost = most < 0.12 ? Math.min(6, 0.4 / most) : 1, lift = boost > 1 ? 5 : 1;
    const rows = rgb.map((a, ch) => {
      return [((a - q) * (a - r)) / ((p - q) * (p - r)), ((a - p) * (a - r)) / ((q - p) * (q - r)), ((a - p) * (a - q)) / ((r - p) * (r - q))]
        .map((w) => w * LIGHT[ch]);
    });
    const grey = [0, 1, 2].map((i) => 0.2126 * rows[0][i] + 0.7152 * rows[1][i] + 0.0722 * rows[2][i]);
    const matrix = rows.map((row) => row.map((w, i) => ((grey[i] + VIVID * (w - grey[i])) * boost / (i === 2 ? lift : 1)).toFixed(4)).join(' ') + ' 0 0').join('  ');
    const fn = (tag, attrs) => `<feFunc${tag} ${attrs}/>`;
    return `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="linearRGB">` +
      `<feComponentTransfer>${fn('G', `type="gamma" exponent="${PACK[1]}"`)}${fn('B', `type="gamma" exponent="${PACK[2]}" amplitude="${lift}"`)}</feComponentTransfer>` +
      `<feColorMatrix values="${matrix}  0 0 0 1 0"/>` +
      `<feComponentTransfer color-interpolation-filters="sRGB">${['R', 'G', 'B'].map((t) => fn(t, `type="table" tableValues="${PRINT(boost)}"`)).join('')}</feComponentTransfer>` +
      `</filter>`;
  }


  // ---------- version 2: more flowers, natural colours, chosen by the words ----------
  // Codes of 15 characters are version 2: three characters chosen from the words
  // (theme, featured flower, colour wish), then the 12-character fingerprint.
  // Anything else is a version 1 link and keeps its original bouquet exactly.
  const SHADES = {
    white: [48, 40, 95], cream: [44, 60, 89], blush: [350, 70, 86], pink: [345, 65, 74], hotpink: [332, 72, 58],
    red: [352, 74, 46], burgundy: [345, 60, 32], coral: [10, 80, 66], peach: [22, 85, 76], orange: [26, 90, 58],
    yellow: [48, 92, 62], butter: [50, 80, 80], lilac: [275, 40, 78], lavender: [262, 45, 66], purple: [280, 45, 46],
    blue: [218, 62, 64], sky: [205, 60, 76], green: [80, 40, 68], magenta: [318, 60, 50],
  };
  const K = (tier, r, name, meaning, cols, fn, extra) => Object.assign({ tier, r, name, meaning, cols: cols.split(' '), fn }, extra);
  const KINDS = {
    rose: K('hero', [66, 82], 'garden roses', 'love', 'red blush pink white peach coral burgundy yellow lilac cream', rose),
    peony: K('hero', [72, 88], 'peonies', 'romance', 'blush pink hotpink white coral burgundy cream', peony),
    dahlia: K('hero', [68, 84], 'dahlias', 'lasting grace', 'coral peach burgundy hotpink orange yellow white blush purple', dahlia),
    sunflower: K('hero', [74, 88], 'sunflowers', 'adoration', 'yellow', sunflower, { fixed: true }),
    lily: K('hero', [70, 84], 'lilies', 'devotion', 'white cream blush pink orange yellow hotpink', lily),
    hydrangea: K('hero', [76, 92], 'hydrangeas', 'heartfelt thanks', 'blue sky lilac pink blush white green purple', peony),
    protea: K('hero', [72, 86], 'king proteas', 'courage', 'pink blush cream coral', dahlia),
    chrysanthemum: K('hero', [66, 82], 'chrysanthemums', 'joy', 'yellow butter white orange burgundy pink lilac green', dahlia),
    ranunculus: K('second', [42, 54], 'ranunculus', 'radiant charm', 'coral peach blush white yellow orange hotpink burgundy butter', ranunculus),
    anemone: K('second', [46, 58], 'anemones', 'anticipation', 'white blush red blue purple hotpink', anemone),
    poppy: K('second', [48, 60], 'poppies', 'remembrance', 'red orange coral white blush yellow', poppy),
    daisy: K('second', [38, 50], 'daisies', 'innocence', 'white cream butter', daisy),
    cosmos: K('second', [42, 54], 'cosmos', 'harmony', 'hotpink pink white blush magenta burgundy', cosmos),
    tulip: K('second', [34, 42], 'tulips', 'perfect love', 'red pink yellow white purple orange coral blush', tulip, { side: true }),
    sprayrose: K('second', [40, 50], 'spray roses', 'gratitude', 'blush pink white peach red coral lilac', rose, { asset: 'rose' }),
    gerbera: K('second', [44, 56], 'gerberas', 'cheerfulness', 'orange yellow hotpink red coral white pink', daisy),
    carnation: K('second', [40, 52], 'carnations', 'admiration', 'pink red white blush coral hotpink purple', peony),
    lisianthus: K('second', [40, 52], 'lisianthus', 'appreciation', 'lilac purple white blush green cream', anemone),
    alstroemeria: K('second', [40, 52], 'alstroemeria', 'friendship', 'orange pink yellow coral lilac white red', lily),
    zinnia: K('second', [40, 52], 'zinnias', 'thoughts of absent friends', 'hotpink orange red yellow coral magenta white', dahlia),
    scabiosa: K('second', [38, 48], 'scabiosa', 'a gentle heart', 'lavender lilac white burgundy blush', anemone),
    orchid: K('second', [44, 56], 'orchids', 'rare beauty', 'white magenta hotpink lilac purple blush', cosmos),
    calla: K('second', [36, 44], 'calla lilies', 'magnificent beauty', 'white cream yellow burgundy purple orange blush', tulip, { side: true }),
    lavender: K('spike', [26, 32], 'lavender', 'devotion', 'lavender purple lilac', null),
    delphinium: K('spike', [26, 32], 'delphinium', 'an open heart', 'blue sky purple white blush', null),
    stock: K('spike', [26, 32], 'stock', 'lasting beauty', 'white blush pink lilac purple cream', null),
    snapdragon: K('spike', [26, 32], 'snapdragons', 'grace under pressure', 'pink yellow white coral orange burgundy hotpink', null),
    gladiolus: K('spike', [26, 32], 'gladioli', 'strength of character', 'red coral pink white yellow orange purple', null),
    hibiscus: K('hero', [68, 84], 'hibiscus', 'delicate beauty', 'red hotpink coral pink yellow orange white', cosmos),
    lotus: K('hero', [70, 86], 'lotus', 'serenity', 'pink blush white hotpink', dahlia),
    iris: K('second', [46, 58], 'irises', 'hope', 'purple blue lilac lavender yellow white', lily),
    daffodil: K('second', [44, 56], 'daffodils', 'new beginnings', 'yellow white cream butter', lily),
    forgetmenot: K('second', [38, 48], 'forget-me-nots', 'true love', 'blue sky pink white', daisy),
    marigold: K('second', [40, 52], 'marigolds', 'warmth', 'orange yellow butter', dahlia),
    hyacinth: K('spike', [26, 32], 'hyacinths', 'constancy', 'blue purple lilac pink white blush', null),
    cherry: K('spike', [28, 34], 'cherry blossom', 'the beauty of a moment', 'blush pink white', null),
  };
  const FILLER_MEANING = { "baby's breath": 'everlasting love', eucalyptus: 'protection', olive: 'peace', fern: 'sincerity', ruscus: 'welcome' };

  // words -> theme: the theme with the most matches wins; on a tie, the earlier one
  // (love comes late because "love you" is so often just a sign-off).
  // The order is part of the link format: only ever append new themes.
  const THEMES = [
    { key: 'any' },
    { key: 'sympathy', re: /\b(condolences?|sympathy|passed away|loss|grief|grieving|rest in peace|rip|in memory|memory of|heaven|funeral)\b|🕊/gi,
      palettes: ['frost', 'midnight'], kinds: 'lily chrysanthemum calla orchid lisianthus delphinium rose stock', wish: 'white' },
    { key: 'celebrate', re: /\b(birthday|bday|congrat\w*|celebrat\w*|party|cheers|hooray|yay|woo+|promotion|graduat\w*|you did it|proud)\b|🎉|🎂|🥳|🎈/gi,
      palettes: ['citrus', 'sunset', 'meadow'], kinds: 'gerbera sunflower zinnia dahlia protea cosmos snapdragon ranunculus alstroemeria' },
    { key: 'getwell', re: /\b(get well|feel better|recover\w*|hospital|surgery|heal\w*|rest up)\b/gi,
      palettes: ['citrus', 'meadow'], kinds: 'sunflower gerbera daisy tulip alstroemeria chrysanthemum' },
    { key: 'sorry', re: /\b(sorry|apologi[sz]e|apology|forgive|forgiven|my bad|regret)\b/gi,
      palettes: ['frost', 'meadow'], kinds: 'tulip lisianthus hydrangea anemone delphinium scabiosa sprayrose' },
    { key: 'thanks', re: /\b(thank|thanks|thankyou|thx|grateful|gratitude|appreciate[ds]?)\b|🙏/gi,
      palettes: ['blush', 'orchard', 'meadow'], kinds: 'hydrangea sprayrose lisianthus alstroemeria carnation dahlia ranunculus stock' },
    { key: 'baby', re: /\b(new baby|baby (girl|boy)|newborn|born|welcome to the world|little one|baby shower)\b|👶|🍼/gi,
      palettes: ['frost', 'blush', 'meadow'], kinds: 'daisy scabiosa hydrangea carnation sprayrose stock lisianthus' },
    { key: 'mother', re: /\b(mum|mom|mother|mama|mummy|mommy|mothers'? day|mother's day)\b/gi,
      palettes: ['blush', 'orchard'], kinds: 'carnation peony ranunculus hydrangea sprayrose lily stock' },
    { key: 'missyou', re: /\b(miss you|missing you|miss u|far away|apart|distance|until we meet|see you soon|come home|thinking of you)\b/gi,
      palettes: ['meadow', 'frost', 'midnight'], kinds: 'zinnia anemone delphinium scabiosa lavender lisianthus cosmos' },
    { key: 'friends', re: /\b(friends?|friendship|bestie|bff|buddy|pal|mate)\b/gi,
      palettes: ['citrus', 'meadow', 'sunset'], kinds: 'alstroemeria sunflower zinnia gerbera chrysanthemum daisy sprayrose' },
    { key: 'love', re: /\b(love|loved|lover|adore|darling|sweetheart|valentines?|kiss(es)?|xo+x*|forever|anniversary|marry|my heart|beautiful|gorgeous|babe)\b|❤|💕|💖|😍|😘|🥰|💘|💗/gi,
      palettes: ['blush', 'jewel', 'sunset'], kinds: 'rose peony tulip ranunculus sprayrose orchid calla carnation' },
    { key: 'night', re: /\b(night|moon|stars?|dream\w*|midnight|sleep)\b|🌙|✨/gi, palettes: ['midnight'] },
  ];
  // naming a flower (or its emoji) puts it in the bouquet (append-only: part of the link format)
  const FEATURES = [
    ['rose', /\broses?\b|🌹/i], ['sunflower', /\bsunflowers?\b|🌻/i], ['tulip', /\btulips?\b|🌷/i],
    ['daisy', /\bdais(y|ies)\b|🌼/i], ['lily', /\blil(y|ies)\b/i], ['peony', /\bpeon(y|ies)\b/i],
    ['hydrangea', /\bhydrangeas?\b/i], ['orchid', /\borchids?\b|🌺/i], ['lavender', /\blavender\b/i],
    ['poppy', /\bpopp(y|ies)\b/i], ['carnation', /\bcarnations?\b/i], ['gerbera', /\bgerberas?\b/i],
    ['dahlia', /\bdahlias?\b/i], ['chrysanthemum', /\b(chrysanthemums?|mums)\b/i], ['protea', /\bproteas?\b/i],
    ['ranunculus', /\branunculus\b/i], ['anemone', /\banemones?\b/i], ['cosmos', /\bcosmos\b|🌸/i],
    ['zinnia', /\bzinnias?\b/i], ['calla', /\bcallas?\b/i], ['snapdragon', /\bsnapdragons?\b/i],
    ['gladiolus', /\bgladio(lus|li)\b/i], ['lisianthus', /\blisianthus\b/i], ['alstroemeria', /\balstroemerias?\b/i],
    ['scabiosa', /\bscabiosa\b/i], ['delphinium', /\bdelphiniums?\b/i], ['breath', /\bbaby'?s[ -]breath\b|\bgypsophila\b/i],
  ];
  const WISHES = [
    ['red', /\b(red|crimson|scarlet|ruby)\b/i], ['pink', /\b(pink|rosy)\b/i], ['orange', /\b(orange|coral|peach|apricot)\b/i],
    ['yellow', /\b(yellow|gold|golden|sunshine|sunny)\b/i], ['white', /\b(white|ivory|snow)\b/i],
    ['purple', /\b(purple|violet|lilac|plum)\b/i], ['blue', /\b(blue|navy|sky|ocean)\b/i], ['green', /\b(green|sage)\b/i],
  ];
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  // the three characters the words choose (prepended to the fingerprint)
  function prefix(text) {
    let theme = 0, best = 0;
    THEMES.forEach((t, i) => {
      const n = t.re ? (text.match(t.re) || []).length : 0;
      if (n > best) (best = n), (theme = i);
    });
    let feature = 0, at = Infinity;
    FEATURES.forEach(([, re], i) => {
      const m = text.match(re);
      if (m && m.index < at) (at = m.index), (feature = i + 1);
    });
    let wish = 0;
    at = Infinity;
    WISHES.forEach(([, re], i) => {
      const m = text.match(re);
      if (m && m.index < at) (at = m.index), (wish = i + 1);
    });
    return ALPHA[theme] + ALPHA[feature] + ALPHA[wish];
  }

  // nearest natural colour of a kind to a palette colour
  const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) / 180;
  function snap(c, names) {
    let best = null, bd = Infinity;
    for (const nm of names) {
      const s = SHADES[nm];
      const d = hueGap(c[0], s[0]) * Math.min(c[1], s[1]) / 60 + Math.abs(c[2] - s[2]) / 70 + Math.abs(c[1] - s[1]) / 250;
      if (d < bd) (bd = d), (best = s);
    }
    return best;
  }

  // florist's paper for each palette: pairs of [outer sheet, inner tissue]
  const WRAPS = {
    blush: [[[36, 30, 90], [350, 55, 88]], [[30, 36, 66], [350, 45, 90]]],
    sunset: [[[30, 38, 66], [18, 70, 86]], [[40, 30, 92], [12, 60, 82]]],
    meadow: [[[90, 12, 92], [216, 35, 88]], [[30, 34, 68], [266, 30, 88]]],
    jewel: [[[340, 12, 18], [346, 35, 72]], [[30, 30, 62], [340, 25, 86]]],
    citrus: [[[32, 40, 66], [50, 80, 88]], [[45, 30, 94], [30, 80, 84]]],
    orchard: [[[28, 35, 64], [100, 20, 86]], [[36, 30, 92], [18, 50, 86]]],
    frost: [[[210, 15, 96], [214, 35, 88]], [[200, 10, 70], [276, 25, 90]]],
    midnight: [[[222, 30, 22], [42, 45, 86]], [[240, 10, 12], [340, 35, 84]]],
  };
  // papers the sender can choose instead of the palette's: [outer sheet, inner tissue]
  // (append only: the index travels in links)
  const PAPERS = [
    { name: 'Matched to the flowers', colors: null },
    { name: 'Kraft', colors: [[30, 38, 62], [40, 45, 90]] },
    { name: 'Cream', colors: [[40, 34, 92], [350, 50, 88]] },
    { name: 'Blush', colors: [[350, 48, 84], [40, 30, 95]] },
    { name: 'Sage', colors: [[100, 18, 68], [45, 40, 92]] },
    { name: 'Black', colors: [[30, 8, 15], [40, 30, 88]] },
  ];
  const SPRIG = { w: 3 / 5, h: 5.4 / 5, top: 5.3 / 5, variants: 3 }; // see blender/wrap.py

  // ---------- composition ----------
  const W = 800, H = 1000, TX = 400, TY = 775;

  function render(code, opts) {
    opts = opts || {};
    // the image(s) for a rendered head, centred on 0,0
    const tints = {};
    const tintId = (c) => {
      const ck = c.map(Math.round).join(',');
      if (!tints[ck]) {
        tints[ck] = uid + 't' + Object.keys(tints).length;
        ctx.defs.push(tintFilter(tints[ck], c));
      }
      return tints[ck];
    };
    const img = (name, at, c) => `<image href="${Bouquet.assetBase}${name}.webp" ${at}${c ? ` filter="url(#${tintId(c)})"` : ''}/>`;
    // a greenery sprig grows from 0,0 straight up, length L
    const sprig = (kind, L, salt, c) => {
      const v = xmur3(code + salt)() % SPRIG.variants;
      const at = `x="${n1((-L * SPRIG.w) / 2)}" y="${n1(-L * SPRIG.top)}" width="${n1(L * SPRIG.w)}" height="${n1(L * SPRIG.h)}"`;
      // greenery sits behind the blooms: a little darker and out of focus
      if (kind === "breath") return img(`sprig-${kind}-${v}-k`, at);
      return `<g filter="url(#${uid}far)">${(c ? img(`sprig-${kind}-${v}`, at, c) : '') + img(`sprig-${kind}-${v}-k`, at)}</g>`;
    };
    // lean: how far out from the heart of the bouquet the head sits (k, 0..1)
    // and which way it faces (a, degrees clockwise from straight up)
    const renderedHead = (key, r, c, salt, lean) => {
      const R = opts.rendered && RENDERED[key];
      if (!R) return null;
      const g = R.side ? 1 : 1.12; // a real bunch is packed: the heads touch
      const w = r * R.w * g, h = r * (R.h || R.w) * g, v = xmur3(code + salt)() % R.v;
      const at = `x="${n1(-w / 2)}" y="${n1(-h / 2)}" width="${n1(w)}" height="${n1(h)}"`;
      // heads around the edge turn outward, as they do in a real bunch: a
      // three-quarter view facing the nearest rendered direction, turned the
      // rest of the way. (Chosen from the position and the code alone, so the
      // layout's random sequence is untouched.)
      let name = `${key}-${v}`, turn = null;
      if (R.t && lean && lean.k > LEAN_FROM) {
        const d = clamp(Math.round(lean.a / 36) + 2, 0, 4);
        name = `${key}-t${d}-${xmur3(code + salt + 't')() % R.t}`;
        turn = clamp(lean.a - LEAN_DIRS[d], -24, 24);
      }
      let s = '';
      if (R.tint) s += img(name, at, c);
      if (R.keep) s += img(`${name}-k`, at);
      return { svg: s, side: !!R.side, turn };
    };
    const rng = makeRng('bouquet:' + code), rngMain = rng;
    const uid = 'b' + xmur3(code)().toString(36);
    const ctx = makeCtx(uid + 'g');
    const v2 = code.length === 15;
    let pal, colors, heroKeys, secondKeys, spikeKind, foliageKinds, filler, theme = THEMES[0];
    if (!v2) {
      pal = rng.pick(PALETTES);
      colors = rng.shuffle(pal.blooms).map((c) => adj(c, rng.jit(0, 5), rng.jit(0, 4), rng.jit(0, 3)));
      heroKeys = rng.shuffle(Object.keys(HEROES)).slice(0, rng.chance(0.55) ? 1 : 2);
      secondKeys = rng.shuffle(Object.keys(SECOND).filter((k) => !heroKeys.includes(k))).slice(0, rng.int(2, 3));
      spikeKind = rng.chance(0.7) ? rng.pick(['lavender', 'delphinium', 'stock']) : null;
      foliageKinds = rng.shuffle(['eucalyptus', 'ruscus', 'olive', 'fern']).slice(0, 2);
      filler = rng.pick(['breath', 'berries', 'both', 'breath', 'none']);
    } else {
      theme = THEMES[ALPHA.indexOf(code[0])] || THEMES[0];
      const feature = (FEATURES[ALPHA.indexOf(code[1]) - 1] || [])[0];
      const wishName = (WISHES[ALPHA.indexOf(code[2]) - 1] || [])[0] || theme.wish;
      const wish = wishName && SHADES[wishName];
      // palette: the theme's, leaning toward the colour wish
      let pals = theme.palettes ? PALETTES.filter((p) => theme.palettes.includes(p.name)) : PALETTES;
      if (wish) {
        const score = (p) => Math.min(...p.blooms.map((b) => hueGap(b[0], wish[0]) + Math.abs(b[2] - wish[2]) / 120));
        pals = pals.slice().sort((a, b) => score(a) - score(b)).slice(0, 2);
      }
      pal = rng.pick(pals);
      colors = rng.shuffle(pal.blooms).map((c) => adj(c, rng.jit(0, 5), rng.jit(0, 4), rng.jit(0, 3)));
      if (wish) colors[0] = wish;
      // kinds: the theme's favourites are four times as likely
      const liked = (theme.kinds || '').split(' ');
      const draw = (tier, n, taken) => {
        const out = [];
        for (let i = 0; i < n; i++) {
          const pool = Object.keys(KINDS).filter((k) => KINDS[k].tier === tier && !taken.includes(k) && !out.includes(k));
          const weights = pool.map((k) => (liked.includes(k) ? 4 : 1));
          let x = rng.f() * weights.reduce((a, b) => a + b, 0);
          out.push(pool.find((k, j) => (x -= weights[j]) < 0) || pool[0]);
        }
        return out;
      };
      const ft = feature && KINDS[feature] && KINDS[feature].tier;
      heroKeys = (ft === 'hero' ? [feature] : []).concat(draw('hero', ft === 'hero' ? (rng.chance(0.5) ? 0 : 1) : rng.chance(0.5) ? 1 : 2, [feature]));
      secondKeys = (ft === 'second' ? [feature] : []).concat(draw('second', rng.int(3, 4) - (ft === 'second' ? 1 : 0), [feature]));
      spikeKind = ft === 'spike' ? feature : rng.chance(0.75) ? draw('spike', 1, [])[0] : null;
      foliageKinds = rng.shuffle(['eucalyptus', 'ruscus', 'olive', 'fern']).slice(0, 2);
      filler = feature === 'breath' ? rng.pick(['breath', 'both']) : rng.pick(['breath', 'breath', 'both', 'both', 'berries', 'none']);
    }

    const heads = [];
    const place = (r, thMax, lMin, lMaxFn, rng = rngMain) => {
      let best = null;
      for (let tries = 0; tries < 60; tries++) {
        const th = rng.range(-thMax, thMax);
        const l = rng.range(lMin, lMaxFn(th));
        const x = TX + Math.sin(th * DEG) * l, y = TY - Math.cos(th * DEG) * l;
        let gap = Infinity;
        for (const h of heads) gap = Math.min(gap, Math.hypot(h.x - x, h.y - y) / (h.r + r));
        if (gap > 0.86) return { x, y, th, l };
        if (!best || gap > best.gap) best = { x, y, th, l, gap };
      }
      return best.gap > 0.6 ? best : null;
    };
    const dome = (th) => 470 - 130 * Math.pow(th / 52, 2);

    let colorIx = 0;
    const typeColor = {};
    const colorFor = (key, t) => (typeColor[key] = typeColor[key] ||
      (v2 && !t.fixed ? adj(snap(colors[colorIx++ % colors.length], t.cols), rng.jit(0, 4), rng.jit(0, 4), rng.jit(0, 3)) : colors[colorIx++ % colors.length]));

    // heroes near the heart of the bouquet
    const heroCount = v2 ? rng.int(3, 5) : rng.int(3, 4);
    for (let i = 0; i < heroCount; i++) {
      const key = heroKeys[i % heroKeys.length], t = (v2 ? KINDS : HEROES)[key];
      const r = rng.range(t.r[0], t.r[1]);
      const p = place(r, 30, 250, (th) => 400 - 40 * Math.abs(th / 30));
      if (p) heads.push({ ...p, r, key, t, c: colorFor('h' + key, t) });
    }
    // supporting blooms fill the dome
    const secCount = v2 ? rng.int(11, 15) : rng.int(8, 11);
    for (let i = 0; i < secCount; i++) {
      const key = secondKeys[i % secondKeys.length], t = (v2 ? KINDS : SECOND)[key];
      const r = rng.range(t.r[0], t.r[1]);
      const p = place(r, 52, 215, dome);
      if (p) heads.push({ ...p, r, key, t, c: colorFor('s' + key, t) });
    }
    // How many flowers, as the sender chose: opts.size 'few' or 'many' (absent:
    // as always). Its choices come from a generator of their own, so the rest
    // of the bouquet keeps its random sequence. 'few' hides some supporting
    // blooms (they are still laid out and drawn, unseen, for the same reason);
    // 'many' tucks extra ones in around the edge of the dome.
    const ex = makeRng('size:' + code);
    if (opts.size === 'many') {
      for (let i = 0, n = ex.int(6, 8); i < n; i++) {
        const key = ex.pick(secondKeys), t = (v2 ? KINDS : SECOND)[key];
        const r = ex.range(t.r[0], t.r[1]) * 0.95;
        const p = place(r, 60, 200, (th) => dome(th) + 25, ex);
        if (p) heads.push({ ...p, r, key, t, c: typeColor['s' + key] || colors[0], extra: true });
      }
    } else if (opts.size === 'few') {
      // keep the heroes and the supporting blooms nearest the heart
      const sec = heads.filter((h) => (v2 ? h.t.tier !== 'hero' : !HEROES[h.key] || h.r < 60));
      sec.sort((a, b) => Math.hypot(b.x - TX, b.y - (TY - 330)) - Math.hypot(a.x - TX, a.y - (TY - 330)) + ex.jit(0, 30));
      sec.slice(0, Math.round(sec.length * 0.5)).forEach((h) => (h.hidden = true));
    }
    // spires reach past the outline
    const spikes = [];
    if (spikeKind) {
      const n = rng.int(3, 5);
      const sc = v2 ? snap(rng.pick([pal.accent, ...colors]), KINDS[spikeKind].cols)
        : spikeKind === 'lavender' ? [264, 46, 62] : spikeKind === 'delphinium' ? [226, 58, 62] : adj(pal.accent, 0, 0, 6);
      for (let i = 0; i < n; i++) {
        const th = rng.range(-50, 50);
        spikes.push({ th, l: dome(th) + rng.range(-10, 60), r: rng.range(26, 32), c: adj(sc, rng.jit(0, 6), 0, rng.jit(0, 4)) });
      }
    }

    const stemGreen = pal.greens[0];
    const stemPath = (h, rng = rngMain) => {
      const off = (h.th / 52) * 20;
      const tx = TX + off, cx = tx + (h.x - tx) * 0.1, cy = TY - h.l * 0.5;
      const ex = TX - Math.sin(h.th * DEG) * 80 + rng.jit(0, 5), ey = TY + rng.range(165, 195);
      h.ang = Math.atan2(h.x - cx, -(h.y - cy)) / DEG;
      return `M${n1(h.x)},${n1(h.y)}Q${n1(cx)},${n1(cy)} ${n1(tx)},${n1(TY)}T${n1(ex)},${n1(ey)}`;
    };

    let back = '', stems = '', mid = '', front = '', shadows = '';
    // the same arrangement as plain data, for the real-time (three.js) view in 3d.html
    const layout = { heads: [], spikes: [], sprays: [], greens: pal.greens };

    // foliage sprays behind everything
    const sprayCount = rng.int(7, 9);
    for (let i = 0; i < sprayCount; i++) {
      const th = -66 + (132 * (i + rng.range(0.2, 0.8))) / sprayCount;
      const L = Math.min(dome(th * 0.75) + rng.range(-20, 70), 350 / Math.max(0.2, Math.abs(Math.sin(th * DEG))));
      const kind = foliageKinds[i % foliageKinds.length];
      const drawn = branch(ctx, rng, L, kind, pal.greens); // always drawn: keeps the random sequence stable
      back += `<g class="sway"><g transform="translate(${TX},${TY}) rotate(${n1(th)})">${opts.rendered ? sprig(kind, L, 'f' + i) : drawn}</g></g>`;
      layout.sprays.push({ kind, th, L });
    }
    // filler
    if (filler === 'breath' || filler === 'both')
      for (let i = 0, n = rng.int(4, 6); i < n; i++) {
        const th = rng.range(-56, 56);
        const L = dome(th * 0.8) + rng.range(0, 60), drawn = babysBreath(ctx, rng, L);
        back += `<g class="sway"><g transform="translate(${TX},${TY}) rotate(${n1(th)})">${opts.rendered ? sprig('breath', L * 1.05, 'b' + i) : drawn}</g></g>`;
        layout.sprays.push({ kind: 'breath', th, L: L * 1.05 });
      }
    if (filler === 'berries' || filler === 'both')
      for (let i = 0, n = rng.int(3, 5); i < n; i++) {
        const th = rng.range(-54, 54);
        const L = dome(th * 0.8) + rng.range(-30, 40), drawn = berries(ctx, rng, L, pal.berry);
        back += `<g class="sway"><g transform="translate(${TX},${TY}) rotate(${n1(th)})">${opts.rendered ? sprig('berries', L, 'y' + i, pal.berry) : drawn}</g></g>`;
        layout.sprays.push({ kind: 'berries', th, L, c: pal.berry });
      }

    // stems
    const stemSvg = (d, w, c) =>
      `<path d="${d}" fill="none" stroke="${css(adj(c, 0, 0, -10))}" stroke-width="${w}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${css(adj(c, 6, 0, 8))}" stroke-width="${n1(w * 0.35)}" stroke-linecap="round" transform="translate(-1,0)"/>`;
    for (const s of spikes) {
      s.x = TX + Math.sin(s.th * DEG) * s.l;
      s.y = TY - Math.cos(s.th * DEG) * s.l;
      const d = stemPath(s);
      stems += opts.rendered ? stemSvg(d.replace(/T.*$/, ''), 3.2, adj(stemGreen, 0, 0, -6)) : stemSvg(d, 5, stemGreen);
    }
    for (const h of heads) {
      const g = h.extra ? ex : rng;
      const d = stemPath(h, g);
      const sc = adj(stemGreen, g.jit(0, 10), 0, g.jit(0, 4));
      if (!h.hidden) stems += opts.rendered ? stemSvg(d.replace(/T.*$/, ''), h.r > 60 ? 5 : 4, adj(sc, 0, 0, -6)) : stemSvg(d, h.r > 60 ? 8.5 : 6.5, sc);
    }

    // a florist packs greenery between the stems: short sprigs in front of
    // them, so no bare stalks show below the blooms (its own randomness)
    if (opts.rendered) {
      const fg = makeRng('fill:' + code);
      for (let i = 0; i < 7; i++) {
        const th = -39 + 13 * i + fg.jit(0, 4), L = (330 - 1.6 * Math.abs(th)) * fg.range(0.9, 1.1);
        stems += `<g class="sway"><g transform="translate(${TX},${TY}) rotate(${n1(th)})">${sprig(foliageKinds[i % 2] === 'eucalyptus' ? 'ruscus' : foliageKinds[i % 2], L, 'g' + i)}</g></g>`;
      }
    }

    // spires
    for (const s of spikes) {
      const o = {
        lavender: { count: 16, size: 0.42, spread: 0.7, floret: 'bell', stem: adj(stemGreen, 0, 0, 6) },
        delphinium: { count: 13, size: 0.62, spread: 0.8, floret: 'open', eye: [50, 40, 94], stem: adj(stemGreen, 0, 0, 6) },
        stock: { count: 12, size: 0.66, spread: 0.75, floret: 'open', eye: [48, 80, 70], stem: adj(stemGreen, 0, 0, 6) },
        snapdragon: { count: 14, size: 0.6, spread: 0.7, floret: 'bell', stem: adj(stemGreen, 0, 0, 6) },
        gladiolus: { count: 9, size: 0.8, spread: 0.8, floret: 'open', eye: [50, 40, 94], stem: adj(stemGreen, 0, 0, 6) },
        hyacinth: { count: 18, size: 0.6, spread: 0.85, floret: 'bell', stem: adj(stemGreen, 0, 0, 6) },
        cherry: { count: 10, size: 0.62, spread: 0.85, floret: 'open', eye: [44, 80, 62], stem: [14, 26, 28] },
      }[spikeKind];
      const drawn = spike(ctx, rng, s.r, s.c, o); // always drawn: keeps the random sequence stable
      const img = renderedHead(spikeKind, s.r, s.c, 's' + s.x + s.y);
      layout.spikes.push({ key: spikeKind, x: s.x, y: s.y, r: s.r, c: s.c, ang: s.ang });
      mid += `<g class="bloom" data-x="${n1(s.x)}" data-y="${n1(s.y)}" data-r="${n1(s.r * 1.6)}">` +
        `<g transform="translate(${n1(s.x)},${n1(s.y)}) rotate(${n1(s.ang)})">${img ? img.svg : drawn}</g></g>`;
    }

    // collar of leaves hugging the base of the dome
    const collar = rng.int(6, 8);
    for (let i = 0; i < collar; i++) {
      const th = -72 + (144 * (i + rng.range(0.25, 0.75))) / collar;
      const len = rng.range(210, 270) * (1 - 0.15 * Math.abs(th) / 72);
      const leaf = bigLeaf(ctx, rng, len, adj(rng.pick(pal.greens), rng.jit(0, 8), 0, rng.jit(0, 4)));
      // with the paper wrap rendered, the flat leaf collar isn't needed
      if (!opts.rendered) mid += `<g class="sway"><g transform="translate(${TX},${n1(TY - 10)}) rotate(${n1(th)})">${leaf}</g></g>`;
    }

    // blooms: farther (higher) first, heroes drawn over their neighbours
    heads.sort((a, b) => (a.y + (a.r > 60 ? 40 : 0)) - (b.y + (b.r > 60 ? 40 : 0)));
    const sh = pal.dark ? 'rgba(4,8,18,.5)' : 'rgba(54,38,30,.3)';
    let hi = 0;
    for (const h of heads) {
      // depth: blooms drawn first are further back, so they sit in more shade
      const depth = Math.min(3, Math.floor((1 - hi++ / Math.max(1, heads.length - 1)) ** 1.5 * 4));
      const g = h.extra ? ex : rng, mark = front.length;
      const c = h.t.fixed ? h.c : adj(h.c, g.jit(0, 5), g.jit(0, 4), g.jit(0, 4));
      const tilt = clamp(Math.hypot(h.x - TX, h.y - (TY - 330)) / 330, 0, 1);
      const squash = h.t.side ? 1 : 1 - tilt * 0.2;
      front += `<g class="bloom" data-x="${n1(h.x)}" data-y="${n1(h.y)}" data-r="${n1(h.r)}">`;
      if (!opts.rendered) front += `<ellipse cx="${n1(h.x + 5)}" cy="${n1(h.y + 12)}" rx="${n1(h.r * 0.96)}" ry="${n1(h.r * 0.92)}" fill="${sh}" filter="url(#${uid}soft)"/>`;
      const spin = h.t.side ? 0 : g.range(0, 360);
      // always draw the SVG head: it keeps the random sequence (and so the
      // rest of the bouquet) identical whether or not renders are used
      const drawn = h.t.fn(ctx, g, h.r, c);
      if (!h.hidden) layout.heads.push({ key: h.t.asset || h.key, x: h.x, y: h.y, r: h.r, c, ang: h.ang, side: !!h.t.side });
      // A head faces the way its stem points: up and out from the tie, never
      // down toward the wrap. How far it turns depends on how far out it sits
      // (for heads low in the bunch, only on how far to the side).
      const img = renderedHead(h.t.asset || h.key, h.r, c, 'h' + h.x + h.y,
        { k: clamp(Math.hypot(h.x - TX, Math.min(0, h.y - (TY - 330))) / 330, 0, 1), a: clamp(h.ang * 1.4, -72, 72) });
      if (img && img.turn !== null) {
        // a three-quarter view: the foreshortening is in the render
        front += `<g transform="translate(${n1(h.x)},${n1(h.y)}) rotate(${n1(img.turn)})" filter="url(#${uid}d${depth})">${img.svg}</g>`;
      } else if (img) {
        // lighting is baked into the render, so top views stay nearly upright
        front += `<g transform="translate(${n1(h.x)},${n1(h.y)}) rotate(${n1(img.side ? h.ang : h.ang * 0.4)}) scale(1,${n1(squash)})" filter="url(#${uid}d${depth})">${img.svg}</g>`;
      } else {
        front += `<g transform="translate(${n1(h.x)},${n1(h.y)}) rotate(${n1(h.ang)}) scale(1,${n1(squash)})">` +
          (h.t.side ? drawn : `<g transform="rotate(${n1(spin)})">${drawn}</g>`) + `</g>`;
      }
      front += '</g>';
      if (h.hidden) front = front.slice(0, mark);
    }

    const ribbonColor = adj(pal.ribbon, rng.jit(0, 8), 0, 0);
    const bowSvg = bow(ctx, rng, ribbonColor);
    let ribbon = `<g class="ribbon" transform="translate(${TX},${TY})">${bowSvg}</g>`;
    // the florist's wrap (blender/wrap.py): full-canvas layers around the flowers
    let wrapBack = '', wrapFront = '';
    if (opts.rendered) {
      const wr = makeRng('wrap:' + code); // its own randomness: the layout stays the same
      const [outer0, inner0] = wr.pick(WRAPS[pal.name] || WRAPS.blush);
      const v = wr.int(0, 2);
      // the sender may choose the paper (opts.paper, an index into PAPERS); 0: the palette's own
      const [outer, inner] = (opts.paper && PAPERS[opts.paper]) ? PAPERS[opts.paper].colors : [outer0, inner0];
      layout.wrap = { outer, inner, v, ribbon: ribbonColor };
      const full = `x="0" y="0" width="${W}" height="${H}"`;
      wrapBack = `<g class="wrap">${img(`wrap-back-${v}`, full, outer)}${img(`wrap-inner-${v}`, full, inner)}</g>`;
      wrapFront = `<g class="wrap">${img(`wrap-stems-${v}`, full)}${img(`wrap-front-${v}`, full, outer)}</g>`;
      // the bow's box is kept so the note can unfold from it
      ribbon = `<g class="ribbon">${img(`wrap-ribbon-${v}`, full, adj(ribbonColor, 0, 8, -32))}<rect class="bowbox" x="290" y="718" width="220" height="95" fill="none"/></g>`;
    }

    const names = v2 ? heroKeys.concat(secondKeys).map((k) => KINDS[k].name)
      : heroKeys.map((k) => HEROES[k].name).concat(secondKeys.map((k) => SECOND[k].name));
    if (spikeKind) names.push(v2 ? KINDS[spikeKind].name : spikeKind);
    names.push(foliageKinds[0]);
    if (filler === 'breath' || filler === 'both') names.push("baby's breath");
    // what each flower says, in the old language of flowers
    const meanings = (v2 ? heroKeys.concat(secondKeys, spikeKind ? [spikeKind] : []) : [])
      .map((k) => [KINDS[k].name, KINDS[k].meaning])
      .concat(names.filter((n) => FILLER_MEANING[n] && v2).map((n) => [n, FILLER_MEANING[n]]));

    const seed = rng.int(1, 999);
    const glow = pal.dark ? 'rgba(120,150,210,.16)' : 'rgba(255,255,255,.7)';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="A bouquet of ${names.join(', ')}">` +
      `<defs>${ctx.defs.join('')}` +
      `<filter id="${uid}soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>` +
      (opts.rendered ? [1, 0.97, 0.93, 0.87].map((k, i) => `<filter id="${uid}d${i}" x="-35%" y="-35%" width="170%" height="180%" color-interpolation-filters="sRGB">` +
        // the light a head keeps from its neighbours: a broad soft shade, its
        // shadow, and the dark crease where it rests on them. Shade among
        // flowers is warm, never black: light has bounced off petals and leaves.
        [[15, 3, 8, 0.4, 'o'], [6, 5, 12, 0.4, 's'], [2, 1.5, 3.5, 0.42, 'c']].map(([sd, dx, dy, a, n]) =>
          `<feGaussianBlur in="SourceAlpha" stdDeviation="${sd}"/><feOffset dx="${dx}" dy="${dy}"/><feColorMatrix result="${n}" values="0 0 0 0 .13  0 0 0 0 .06  0 0 0 0 .07  0 0 0 ${pal.dark ? n1(a * 14) / 10 : a} 0"/>`).join('') +
        `<feComponentTransfer in="SourceGraphic" result="g"><feFuncR type="linear" slope="${k}"/><feFuncG type="linear" slope="${k}"/><feFuncB type="linear" slope="${Math.min(1, k + 0.03)}"/></feComponentTransfer>` +
        (i > 1 ? `<feGaussianBlur in="g" stdDeviation="${i === 3 ? 0.9 : 0.45}" result="g"/>` : '') + // the back rows fall out of focus
        `<feMerge><feMergeNode in="o"/><feMergeNode in="s"/><feMergeNode in="c"/><feMergeNode in="g"/></feMerge></filter>`).join('') +
        `<filter id="${uid}far" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope=".8"/><feFuncG type="linear" slope=".82"/><feFuncB type="linear" slope=".86"/></feComponentTransfer><feGaussianBlur stdDeviation="1.3"/></filter>` : '') +
      `<filter id="${uid}big" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="40"/></filter>` +
      `<filter id="${uid}hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="${seed}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4.5"/></filter>` +
      `<filter id="${uid}grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${seed}"/><feColorMatrix values="0 0 0 0 .3  0 0 0 0 .25  0 0 0 0 .2  0 0 0 .5 -.14"/></filter>` +
      `<radialGradient id="${uid}glow" cx=".5" cy=".45" r=".48"><stop offset="0" stop-color="${glow}"/><stop offset="1" stop-color="${glow.replace(/[\d.]+\)$/, '0)')}"/></radialGradient>` +
      `<radialGradient id="${uid}fade" cx=".5" cy=".48" r=".5"><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="${uid}m"><rect width="${W}" height="${H}" fill="url(#${uid}fade)"/></mask>` +
      `</defs>` +
      `<rect width="${W}" height="${H}" fill="url(#${uid}glow)"/>` +
      `<ellipse cx="${TX + 14}" cy="${TY - 300}" rx="270" ry="250" fill="${pal.dark ? 'rgba(0,0,0,.4)' : 'rgba(90,60,40,.16)'}" filter="url(#${uid}big)"/>` +
      // hand-drawn wobble only for the SVG flowers; renders stay crisp
      `<g${opts.rendered ? '' : ` filter="url(#${uid}hand)"`}>${wrapBack}${back}${stems}${mid}${wrapFront}${front}${ribbon}</g>` +
      `<rect width="${W}" height="${H}" filter="url(#${uid}grain)" opacity="${pal.dark ? 0.35 : 0.5}" style="mix-blend-mode:${pal.dark ? 'overlay' : 'multiply'}" pointer-events="none" mask="url(#${uid}m)"/>` +
      `</svg>`;

    return { svg, bg: pal.bg, dark: !!pal.dark, names, meanings, theme: theme.key, palette: pal.name, uid, layout };
  }

  // what each flower stands for, by name (translations.js reads this)
  const meanings = { ...Object.fromEntries(Object.values(KINDS).map((k) => [k.name, k.meaning])), ...FILLER_MEANING };

  const Bouquet = { render, prefix, papers: PAPERS, meanings, assetBase: '/assets/' };
  global.Bouquet = Bouquet;
})(typeof window !== 'undefined' ? window : globalThis);
