// The writing page on a wide screen: a letter standing in a garden. A small ink flower grows
// for every word, one after another in its own time, and the paper grows with the
// message. The flowers are only company while you write: they say nothing about the bouquet,
// and nothing typed leaves this page. Phones (780px and under) have the letter without the garden.
window.Garden = () => {
  const $ = (id) => document.getElementById(id);
  const back = $('gardenback'), front = $('gardenfront'), msg = $('msg'), paper = msg.closest('.letter'), button = $('make'), page = $('compose');
  const wide = matchMedia('(min-width: 781px)');
  const MOST = 60; // flowers
  const PACE = 6500; // one grows at a time: its stem, its outline, its colour; only then the next. However fast
                     // the typing, nothing hurries, so there is always something to watch and never much
  const words = window.Intl && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null; // Chinese, Japanese and Thai have no spaces to go by
  const list = () => (words ? [...words.segment(msg.value)].filter((w) => w.isWordLike).map((w) => w.segment) : msg.value.split(/\s+/).filter(Boolean)).slice(0, MOST);
  const COLOURS = ['#ec6489', '#f5bd5d', '#a584d3', '#ea8a72', '#e2a5c1', '#769ccf'];
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 15; return h >>> 0; };
  const part = (h, k) => ((h >>> k) & 255) / 255;
  const spots = Array.from({ length: MOST }, (_, i) => (i * 0.61803399 + 0.5) % 1); // spread out, whatever their number
  let bed = [], next = 0;

  // where flower i stands: tall ones beside and behind the paper, short ones in front of its
  // lower edge, clear of the button; after the first twenty all go to the sides
  const place = (i) => {
    const o = back.getBoundingClientRect(), l = paper.getBoundingClientRect(), b = button.getBoundingClientRect();
    const W = o.width, H = o.height, L = l.left - o.left, R = l.right - o.left, low = l.bottom - o.top, u = spots[i];
    const x = i > 20 && L > 90 ? (u < 0.5 ? u * 2 * (L + 10) : R - 10 + (u - 0.5) * 2 * (W - R - 10)) : (0.03 + 0.94 * u) * W;
    const before = x > L - 14 && x < R + 14, under = x > b.left - o.left - 52 && x < b.right - o.left + 52;
    const from = under ? b.bottom - o.top + 46 : low + 20;
    return { x, H, before, top: (r) => (before ? Math.min(H - (under ? 14 : 26), from + r * Math.max(0, H - 60 - from)) : H * (0.3 + 0.42 * r) + (i > 24 ? 0.12 * H : 0)) };
  };
  const drawing = (key, p) => {
    const h = hash(key), top = p.top(part(h, 3)), s = (0.75 + 0.5 * part(h, 9)) * (p.before ? 0.8 : 1), lean = (part(h, 14) - 0.5) * 46;
    const { x, H } = p, tx = x + lean, mid = (top + H) / 2, n = [5, 6, 8, 7][h % 4], fill = COLOURS[(h >>> 8) % 6];
    const petal = (h >>> 5) & 1 ? 'M0-5C-10-16-8-32 0-40 8-32 10-16 0-5Z' : 'M0-5C-15-14-14-34-4-36L0-31 4-36C14-34 15-14 0-5Z';
    const turn = (k) => `transform="translate(${tx} ${top}) scale(${s}) rotate(${(k * 360) / n})"`;
    const leaf = (y, d) => `M${x + lean * (1 - (y - top) / (H - top)) * 0.7} ${y}c${d * 16}-2 ${d * 30}-14 ${d * 32}-28 ${d * -18} 2 ${d * -31} 13 ${d * -32} 28`;
    const line = (d, delay, more = '') => `<path class="line" pathLength="1" style="--d:${delay}s" d="${d}" ${more}/>`;
    const each = (f) => Array.from({ length: n }, (_, k) => f(k)).join('');
    return line(`M${x} ${H}C${x} ${mid + 40} ${tx} ${mid - 30} ${tx} ${top + 6}`, 0, 'data-stem') + line(leaf(mid + 66, -1), 1.8) + line(leaf(mid + 30, 1), 2.3) +
      each((k) => `<path class="fill" style="--d:4.4s;fill:${fill}" ${turn(k)} d="${petal}"/>`) + each((k) => line(petal, 3.4 + k * 0.18, turn(k))) +
      `<circle class="line" pathLength="1" style="--d:4.6s" cx="${tx}" cy="${top}" r="${5 * s}"/>` +
      (p.before ? `<path d="M${x} ${H}v900"/>` : ''); // more stem, underground, for when the paper gets shorter again
  };

  const plant = (still = 0) => { // still: this many are put back at once, already grown
    if (!wide.matches || page.hidden) return;
    const now = list();
    page.classList.toggle('writing', now.length > 0);
    while (bed.length > now.length) { const o = bed.pop().el; o.classList.add('gone'); setTimeout(() => o.remove(), 950); }
    const one = (grown) => {
      const i = bed.length, p = place(i), key = [...now[i]][0] + i, el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      el.innerHTML = drawing(key, p);
      if (grown) el.classList.add('still');
      (p.before ? front : back).append(el);
      bed.push({ el, r: part(hash(key), 3), was: p.before ? p.top(part(hash(key), 3)) : null });
    };
    if (still) { clearTimeout(next); next = 0; while (bed.length < Math.min(still, now.length)) one(true); }
    if (!next && bed.length < now.length) {
      one();
      next = setTimeout(() => { next = 0; plant(); }, PACE);
    }
  };

  // The paper is as tall as the message. A long one is set smaller, and past what leaves the
  // button and a strip of garden in view, the words scroll and fade at the edges.
  const edges = () => {
    msg.style.setProperty('--above', msg.scrollTop > 2 ? '26px' : '0px');
    msg.style.setProperty('--below', msg.scrollTop + msg.clientHeight < msg.scrollHeight - 2 ? '26px' : '0px');
  };
  // On a phone the paper simply grows and the page scrolls, never the box inside it: the phone
  // then keeps the line being written above its keyboard by itself. Its height is only touched
  // when it has to be, and the page stays where it was, so nothing jumps while typing.
  let before = 0, across = 0;
  const grow = () => {
    msg.style.fontSize = '';
    msg.classList.remove('full');
    if (page.hidden) return;
    const y = scrollY;
    if (msg.value.length < before || innerWidth !== across) msg.style.height = '';
    before = msg.value.length;
    across = innerWidth;
    if (msg.scrollHeight > msg.clientHeight + 1) msg.style.height = msg.scrollHeight + 'px';
    if (scrollY !== y) scrollTo(0, y);
  };
  const fit = () => {
    if (!wide.matches) { grow(); return; }
    if (page.hidden) return;
    const at = msg.scrollTop, end = msg.selectionEnd === msg.value.length, o = back.getBoundingClientRect(), l = paper.getBoundingClientRect();
    const most = Math.max(110, o.bottom - l.top - (l.height - msg.offsetHeight) - (innerHeight < 690 ? 88 : 112));
    const big = Math.max(20.8, Math.min(27, innerWidth * 0.021));
    let h = 0;
    msg.classList.remove('full');
    for (const size of [big, big * 0.84, big * 0.7]) {
      msg.style.fontSize = Math.max(18, size) + 'px';
      msg.style.height = '0px';
      h = msg.scrollHeight;
      if (h <= most) break;
    }
    msg.style.height = Math.max(Math.min(most, Math.max(110, innerHeight * 0.17)), Math.min(h, most)) + 'px';
    if (h > most) { msg.classList.add('full'); msg.scrollTop = end ? msg.scrollHeight : at; edges(); }
    bed.forEach((f, i) => { if (f.was !== null) f.el.style.transform = `translateY(${place(i).top(f.r) - f.was}px)`; });
  };
  const again = () => { const had = bed.length; bed.forEach((f) => f.el.remove()); bed = []; fit(); plant(had); };

  msg.addEventListener('scroll', edges);
  msg.addEventListener('input', () => { fit(); plant(); });
  let soon;
  new ResizeObserver(() => { clearTimeout(soon); soon = setTimeout(again, 150); }).observe(back);
  wide.addEventListener('change', again);
  Lang.onChange(() => { clearTimeout(soon); soon = setTimeout(again, 0); });
  again();
};
