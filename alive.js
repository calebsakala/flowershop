/* Makes a rendered bouquet feel alive: flowers lean away from the pointer,
   greenery sways, the whole bunch tilts toward the pointer, and a click or
   tap ruffles everything outward from that point.

   Alive.attach(el) after putting a Bouquet SVG in el (call again after each
   re-render). el fires a 'ruffle' event when clicked. */
(function (global) {
  'use strict';
  const reduced = global.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  const TX = 400, TY = 775; // the tie point in the bouquet's coordinates (see flowers.js)
  const MAX = 16;

  function attach(box) {
    const st = box._alive || (box._alive = setup(box));
    st.svg = box.querySelector('svg');
    st.blooms = st.svg ? [...st.svg.querySelectorAll('.bloom')].map((el) => ({
      el, x: +el.dataset.x, y: +el.dataset.y, r: +el.dataset.r,
      dx: 0, dy: 0, vx: 0, vy: 0, a: 0, va: 0,
    })) : [];
    st.sways = st.svg ? [...st.svg.querySelectorAll('.sway')].map((el) => ({
      el, a: 0, va: 0, k: 0.6 + Math.random() * 0.8,
    })) : [];
    st.tilt = 0;
    return st;
  }

  function setup(box) {
    const st = { pointer: null, pv: { x: 0, y: 0 }, tiltT: 0, tilt: 0, running: false, blooms: [], sways: [] };
    const still = () => reduced && reduced.matches;
    const toSvg = (e) => {
      const p = st.svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      return p.matrixTransform(st.svg.getScreenCTM().inverse());
    };
    box.addEventListener('pointermove', (e) => {
      if (still() || !st.svg) return;
      const p = toSvg(e);
      if (st.pointer) {
        st.pv.x = 0.6 * st.pv.x + 0.4 * (p.x - st.pointer.x);
        st.pv.y = 0.6 * st.pv.y + 0.4 * (p.y - st.pointer.y);
      }
      st.pointer = p;
      const rect = box.getBoundingClientRect();
      st.tiltT = ((e.clientX - rect.left) / rect.width - 0.5) * 2.2;
      run(st);
    });
    box.addEventListener('pointerleave', () => {
      st.pointer = null;
      st.tiltT = 0;
      run(st);
    });
    box.addEventListener('click', (e) => {
      if (!st.svg) return;
      if (!still()) {
        ruffle(st, toSvg(e));
        box.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(1.018)' }, { transform: 'scale(1)' }],
          { duration: 520, easing: 'cubic-bezier(.3,.7,.3,1)' }
        );
      }
      box.dispatchEvent(new CustomEvent('ruffle'));
    });
    return st;
  }

  function ruffle(st, p) {
    for (const b of st.blooms) {
      const ex = b.x - p.x, ey = b.y - p.y, d = Math.hypot(ex, ey) || 1;
      const f = 11 * Math.exp(-d / 280) + 2;
      b.vx += (ex / d) * f + (Math.random() - 0.5) * 3;
      b.vy += (ey / d) * f + (Math.random() - 0.5) * 3;
      b.va += (Math.random() - 0.5) * f * 1.1;
    }
    for (const s of st.sways) s.va += (Math.random() - 0.5) * 1.1 * s.k + (p.x < TX ? 0.25 : -0.25);
    run(st);
  }

  function step(st) {
    let energy = 0;
    const p = st.pointer;
    for (const b of st.blooms) {
      let fx = -0.07 * b.dx, fy = -0.07 * b.dy, ta = -0.06 * b.a;
      if (p) {
        const cx = b.x + b.dx, cy = b.y + b.dy;
        const ex = cx - p.x, ey = cy - p.y, d = Math.hypot(ex, ey) || 1, R = b.r + 60;
        if (d < R) {
          const near = 1 - d / R;
          fx += (ex / d) * near * near * 2.4 + st.pv.x * near * 0.05;
          fy += (ey / d) * near * near * 2.4 + st.pv.y * near * 0.05;
          ta += (st.pv.x * Math.sign(ey || 1) - st.pv.y * Math.sign(ex || 1)) * near * 0.03;
        }
      }
      b.vx = (b.vx + fx) * 0.86;
      b.vy = (b.vy + fy) * 0.86;
      b.va = (b.va + ta) * 0.86;
      b.dx = Math.max(-MAX, Math.min(MAX, b.dx + b.vx));
      b.dy = Math.max(-MAX, Math.min(MAX, b.dy + b.vy));
      b.a = Math.max(-12, Math.min(12, b.a + b.va));
      energy += Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.va);
      b.el.setAttribute('transform', `translate(${b.dx.toFixed(2)},${b.dy.toFixed(2)}) rotate(${b.a.toFixed(2)},${b.x},${b.y})`);
    }
    const lean = (st.tiltT - st.tilt) * 0.08;
    st.tilt += lean;
    for (const s of st.sways) {
      let ta = -0.05 * s.a + lean * 0.6 * s.k;
      if (p) ta += st.pv.x * 0.004 * s.k;
      s.va = (s.va + ta) * 0.9;
      s.a = Math.max(-5, Math.min(5, s.a + s.va));
      energy += Math.abs(s.va);
      s.el.setAttribute('transform', `rotate(${s.a.toFixed(2)},${TX},${TY})`);
    }
    st.pv.x *= 0.85;
    st.pv.y *= 0.85;
    energy += Math.abs(st.tiltT - st.tilt);
    if (st.svg) {
      st.svg.style.transformOrigin = '50% 77.5%';
      st.svg.style.transform = `rotate(${st.tilt.toFixed(2)}deg)`;
    }
    return energy;
  }

  function run(st) {
    if (st.running) return;
    st.running = true;
    let quiet = 0;
    const tick = () => {
      // keep going until everything has settled for a few frames
      quiet = step(st) < 0.02 ? quiet + 1 : 0;
      if (quiet > 10) st.running = false;
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  global.Alive = { attach };
})(typeof window !== 'undefined' ? window : globalThis);
