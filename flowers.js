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
  // Neutral renders from blender/rose.py, recoloured here with a gradient map:
  // the render's brightness picks a colour from deep shadow to pale highlight.
  const RENDERED = { rose: { variants: 6, size: 2.25 } };
  const hslRgb = (c) => {
    const h = c[0] / 360, s = c[1] / 100, l = c[2] / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = (t) => {
      t = (t + 1) % 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
  };
  function tintFilter(id, c) {
    const light = c[2] > 70;
    const stops = [
      adj(c, -10, 14, light ? -48 : -38),
      adj(c, -6, 10, light ? -30 : -24),
      adj(c, -2, 6, light ? -14 : -10),
      adj(c, 0, 0, 0),
      adj(c, 4, -10, light ? 6 : 14),
    ].map(hslRgb);
    const tv = (k) => stops.map((rgb) => n1(rgb[k] * 100) / 100).join(' ');
    return `<filter id="${id}" color-interpolation-filters="sRGB">` +
      `<feColorMatrix values=".3 .59 .11 0 0  .3 .59 .11 0 0  .3 .59 .11 0 0  0 0 0 1 0"/>` +
      `<feComponentTransfer><feFuncR type="table" tableValues="${tv(0)}"/><feFuncG type="table" tableValues="${tv(1)}"/><feFuncB type="table" tableValues="${tv(2)}"/></feComponentTransfer>` +
      `</filter>`;
  }

  // ---------- composition ----------
  const W = 800, H = 1000, TX = 400, TY = 775;

  function render(code, opts) {
    opts = opts || {};
    const rng = makeRng('bouquet:' + code);
    const uid = 'b' + xmur3(code)().toString(36);
    const ctx = makeCtx(uid + 'g');
    const pal = rng.pick(PALETTES);
    const colors = rng.shuffle(pal.blooms).map((c) => adj(c, rng.jit(0, 5), rng.jit(0, 4), rng.jit(0, 3)));

    const heroKeys = rng.shuffle(Object.keys(HEROES)).slice(0, rng.chance(0.55) ? 1 : 2);
    const secondKeys = rng.shuffle(Object.keys(SECOND).filter((k) => !heroKeys.includes(k))).slice(0, rng.int(2, 3));
    const spikeKind = rng.chance(0.7) ? rng.pick(['lavender', 'delphinium', 'stock']) : null;
    const foliageKinds = rng.shuffle(['eucalyptus', 'ruscus', 'olive', 'fern']).slice(0, 2);
    const filler = rng.pick(['breath', 'berries', 'both', 'breath', 'none']);

    const heads = [];
    const place = (r, thMax, lMin, lMaxFn) => {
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
    const colorFor = (key) => (typeColor[key] = typeColor[key] || colors[colorIx++ % colors.length]);

    // heroes near the heart of the bouquet
    const heroCount = rng.int(3, 4);
    for (let i = 0; i < heroCount; i++) {
      const key = heroKeys[i % heroKeys.length], t = HEROES[key];
      const r = rng.range(t.r[0], t.r[1]);
      const p = place(r, 30, 250, (th) => 400 - 40 * Math.abs(th / 30));
      if (p) heads.push({ ...p, r, key, t, c: colorFor('h' + key) });
    }
    // supporting blooms fill the dome
    const secCount = rng.int(8, 11);
    for (let i = 0; i < secCount; i++) {
      const key = secondKeys[i % secondKeys.length], t = SECOND[key];
      const r = rng.range(t.r[0], t.r[1]);
      const p = place(r, 52, 215, dome);
      if (p) heads.push({ ...p, r, key, t, c: colorFor('s' + key) });
    }
    // spires reach past the outline
    const spikes = [];
    if (spikeKind) {
      const n = rng.int(3, 5);
      const sc = spikeKind === 'lavender' ? [264, 46, 62] : spikeKind === 'delphinium' ? [226, 58, 62] : adj(pal.accent, 0, 0, 6);
      for (let i = 0; i < n; i++) {
        const th = rng.range(-50, 50);
        spikes.push({ th, l: dome(th) + rng.range(-10, 60), r: rng.range(26, 32), c: adj(sc, rng.jit(0, 6), 0, rng.jit(0, 4)) });
      }
    }

    const stemGreen = pal.greens[0];
    const stemPath = (h) => {
      const off = (h.th / 52) * 20;
      const tx = TX + off, cx = tx + (h.x - tx) * 0.1, cy = TY - h.l * 0.5;
      const ex = TX - Math.sin(h.th * DEG) * 80 + rng.jit(0, 5), ey = TY + rng.range(165, 195);
      h.ang = Math.atan2(h.x - cx, -(h.y - cy)) / DEG;
      return `M${n1(h.x)},${n1(h.y)}Q${n1(cx)},${n1(cy)} ${n1(tx)},${n1(TY)}T${n1(ex)},${n1(ey)}`;
    };

    let back = '', stems = '', mid = '', front = '', shadows = '';
    const tints = {};

    // foliage sprays behind everything
    const sprayCount = rng.int(7, 9);
    for (let i = 0; i < sprayCount; i++) {
      const th = -66 + (132 * (i + rng.range(0.2, 0.8))) / sprayCount;
      const L = Math.min(dome(th * 0.75) + rng.range(-20, 70), 350 / Math.max(0.2, Math.abs(Math.sin(th * DEG))));
      back += `<g transform="translate(${TX},${TY}) rotate(${n1(th)})">${branch(ctx, rng, L, foliageKinds[i % foliageKinds.length], pal.greens)}</g>`;
    }
    // filler
    if (filler === 'breath' || filler === 'both')
      for (let i = 0, n = rng.int(4, 6); i < n; i++) {
        const th = rng.range(-56, 56);
        back += `<g transform="translate(${TX},${TY}) rotate(${n1(th)})">${babysBreath(ctx, rng, dome(th * 0.8) + rng.range(0, 60))}</g>`;
      }
    if (filler === 'berries' || filler === 'both')
      for (let i = 0, n = rng.int(3, 5); i < n; i++) {
        const th = rng.range(-54, 54);
        back += `<g transform="translate(${TX},${TY}) rotate(${n1(th)})">${berries(ctx, rng, dome(th * 0.8) + rng.range(-30, 40), pal.berry)}</g>`;
      }

    // stems
    const stemSvg = (d, w, c) =>
      `<path d="${d}" fill="none" stroke="${css(adj(c, 0, 0, -10))}" stroke-width="${w}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${css(adj(c, 6, 0, 8))}" stroke-width="${n1(w * 0.35)}" stroke-linecap="round" transform="translate(-1,0)"/>`;
    for (const s of spikes) {
      s.x = TX + Math.sin(s.th * DEG) * s.l;
      s.y = TY - Math.cos(s.th * DEG) * s.l;
      stems += stemSvg(stemPath(s), 5, stemGreen);
    }
    for (const h of heads) stems += stemSvg(stemPath(h), h.r > 60 ? 8.5 : 6.5, adj(stemGreen, rng.jit(0, 10), 0, rng.jit(0, 4)));

    // spires
    for (const s of spikes) {
      const o = {
        lavender: { count: 16, size: 0.42, spread: 0.7, floret: 'bell', stem: adj(stemGreen, 0, 0, 6) },
        delphinium: { count: 13, size: 0.62, spread: 0.8, floret: 'open', eye: [50, 40, 94], stem: adj(stemGreen, 0, 0, 6) },
        stock: { count: 12, size: 0.66, spread: 0.75, floret: 'open', eye: [48, 80, 70], stem: adj(stemGreen, 0, 0, 6) },
      }[spikeKind];
      mid += `<g transform="translate(${n1(s.x)},${n1(s.y)}) rotate(${n1(s.ang)})">${spike(ctx, rng, s.r, s.c, o)}</g>`;
    }

    // collar of leaves hugging the base of the dome
    const collar = rng.int(6, 8);
    for (let i = 0; i < collar; i++) {
      const th = -72 + (144 * (i + rng.range(0.25, 0.75))) / collar;
      const len = rng.range(210, 270) * (1 - 0.15 * Math.abs(th) / 72);
      mid += `<g transform="translate(${TX},${n1(TY - 10)}) rotate(${n1(th)})">${bigLeaf(ctx, rng, len, adj(rng.pick(pal.greens), rng.jit(0, 8), 0, rng.jit(0, 4)))}</g>`;
    }

    // blooms: farther (higher) first, heroes drawn over their neighbours
    heads.sort((a, b) => (a.y + (a.r > 60 ? 40 : 0)) - (b.y + (b.r > 60 ? 40 : 0)));
    const sh = pal.dark ? 'rgba(4,8,18,.5)' : 'rgba(54,38,30,.3)';
    for (const h of heads) {
      const c = h.t.fixed ? h.c : adj(h.c, rng.jit(0, 5), rng.jit(0, 4), rng.jit(0, 4));
      const tilt = clamp(Math.hypot(h.x - TX, h.y - (TY - 330)) / 330, 0, 1);
      const squash = h.t.side ? 1 : 1 - tilt * 0.2;
      front += `<ellipse cx="${n1(h.x + 5)}" cy="${n1(h.y + 12)}" rx="${n1(h.r * 0.96)}" ry="${n1(h.r * 0.92)}" fill="${sh}" filter="url(#${uid}soft)"/>`;
      const spin = h.t.side ? 0 : rng.range(0, 360);
      // always draw the SVG head: it keeps the random sequence (and so the
      // rest of the bouquet) identical whether or not renders are used
      const drawn = h.t.fn(ctx, rng, h.r, c);
      const R = opts.rendered && RENDERED[h.key];
      if (R) {
        const key = c.map(Math.round).join(',');
        if (!tints[key]) {
          tints[key] = uid + 't' + Object.keys(tints).length;
          ctx.defs.push(tintFilter(tints[key], c));
        }
        const sz = h.r * R.size, v = xmur3(code + h.x + h.y)() % R.variants;
        // lighting is baked into the render, so keep it nearly upright
        front += `<g transform="translate(${n1(h.x)},${n1(h.y)}) rotate(${n1(h.ang * 0.4)}) scale(1,${n1(squash)})">` +
          `<image href="${Bouquet.assetBase}${h.key}-${v}.webp" x="${n1(-sz / 2)}" y="${n1(-sz / 2)}" width="${n1(sz)}" height="${n1(sz)}" filter="url(#${tints[key]})"/></g>`;
      } else {
        front += `<g transform="translate(${n1(h.x)},${n1(h.y)}) rotate(${n1(h.ang)}) scale(1,${n1(squash)})">` +
          (h.t.side ? drawn : `<g transform="rotate(${n1(spin)})">${drawn}</g>`) + `</g>`;
      }
    }

    const ribbon = `<g transform="translate(${TX},${TY})">${bow(ctx, rng, adj(pal.ribbon, rng.jit(0, 8), 0, 0))}</g>`;

    const names = heroKeys.map((k) => HEROES[k].name).concat(secondKeys.map((k) => SECOND[k].name));
    if (spikeKind) names.push(spikeKind);
    names.push(foliageKinds[0]);
    if (filler === 'breath' || filler === 'both') names.push("baby's breath");

    const seed = rng.int(1, 999);
    const glow = pal.dark ? 'rgba(120,150,210,.16)' : 'rgba(255,255,255,.7)';
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="A bouquet of ${names.join(', ')}">` +
      `<defs>${ctx.defs.join('')}` +
      `<filter id="${uid}soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9"/></filter>` +
      `<filter id="${uid}big" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="40"/></filter>` +
      `<filter id="${uid}hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="${seed}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4.5"/></filter>` +
      `<filter id="${uid}grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${seed}"/><feColorMatrix values="0 0 0 0 .3  0 0 0 0 .25  0 0 0 0 .2  0 0 0 .5 -.14"/></filter>` +
      `<radialGradient id="${uid}glow" cx=".5" cy=".45" r=".48"><stop offset="0" stop-color="${glow}"/><stop offset="1" stop-color="${glow.replace(/[\d.]+\)$/, '0)')}"/></radialGradient>` +
      `<radialGradient id="${uid}fade" cx=".5" cy=".48" r=".5"><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient><mask id="${uid}m"><rect width="${W}" height="${H}" fill="url(#${uid}fade)"/></mask>` +
      `</defs>` +
      `<rect width="${W}" height="${H}" fill="url(#${uid}glow)"/>` +
      `<ellipse cx="${TX + 14}" cy="${TY - 300}" rx="270" ry="250" fill="${pal.dark ? 'rgba(0,0,0,.4)' : 'rgba(90,60,40,.16)'}" filter="url(#${uid}big)"/>` +
      `<g filter="url(#${uid}hand)">${back}${stems}${mid}${front}${ribbon}</g>` +
      `<rect width="${W}" height="${H}" filter="url(#${uid}grain)" opacity="${pal.dark ? 0.35 : 0.5}" style="mix-blend-mode:${pal.dark ? 'overlay' : 'multiply'}" pointer-events="none" mask="url(#${uid}m)"/>` +
      `</svg>`;

    return { svg, bg: pal.bg, dark: !!pal.dark, names, palette: pal.name };
  }

  const Bouquet = { render, assetBase: '/assets/' };
  global.Bouquet = Bouquet;
})(typeof window !== 'undefined' ? window : globalThis);
