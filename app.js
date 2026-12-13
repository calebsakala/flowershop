(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // message -> code: 'AAA' + a fingerprint of the words. The bouquet is drawn
  // from the fingerprint alone, so every language gets the same treatment.
  // (For a while the three leading characters were chosen by English keywords:
  // a theme, a named flower, a colour. Those links still open their bouquets,
  // because flowers.js still reads the characters; new links leave them at 'AAA'.)
  async function codeFor(message) {
    return 'AAA' + (await fingerprint(message));
  }

  // first 9 bytes of SHA-256, as 12 url-safe characters (the whole code of older links)
  async function fingerprint(message) {
    const data = new TextEncoder().encode(message.trim().replace(/\s+/g, ' '));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    let out = '';
    for (let i = 0; i < 9; i += 3) {
      const n = (hash[i] << 16) | (hash[i + 1] << 8) | hash[i + 2];
      out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
    }
    return out;
  }

  // the words ride in the link's #fragment, which browsers never send to a server
  const packWords = (text) => {
    let bin = '';
    for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const unpackWords = (s) => {
    try {
      const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch (e) {
      return null;
    }
  };

  // flowers are Blender renders (assets/, see blender/); ?flat draws the original SVG ones
  const rendered = !new URLSearchParams(location.search).has('flat');
  // how many flowers: 'few', 'many', or undefined for the usual number
  let size;
  // which paper: 0 for the palette's own, else an index into Bouquet.papers
  let paper = 0;

  function show(target, code) {
    const b = Bouquet.render(code, { rendered, size, paper });
    target.innerHTML = b.svg;
    // restart the entrance animation
    target.style.animation = 'none';
    void target.offsetWidth;
    target.style.animation = '';
    document.body.style.setProperty('--bg', b.bg);
    document.body.classList.toggle('dark', b.dark);
    Alive.attach(target);
    if (target._ink) target.append(target._ink.el); // the ink drawing stays on top of a fresh picture
    drawTag(target);
    return b;
  }

  // The sender's name, written on a little gift tag tied to the ribbon. It is
  // its own layer over the picture (same 800x1000 frame as flowers.js, tie
  // point 400,775), so it shows in both styles and never changes the bouquet.
  function setTag(target, name) {
    target._tag = (name || '').trim().slice(0, 24);
    drawTag(target);
  }
  function drawTag(target) {
    let el = target.querySelector(':scope > .tag');
    if (!target._tag || !target.querySelector('svg')) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.className = 'tag';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<svg viewBox="0 0 800 1000"><path class="string" d="M406 782C428 804 430 846 466 858"/>' +
        '<g transform="translate(466 858) rotate(-9)"><path class="card"/><circle cx="21" cy="0" r="5.5"/><text x="38" y="10.5"></text></g></svg>';
    }
    target.append(el); // on top of the picture and of any ink drawing
    const text = el.querySelector('text');
    text.textContent = 'from ' + target._tag;
    const w = Math.max(130, 58 + text.getComputedTextLength());
    el.querySelector('.card').setAttribute('d', `M0 0L19 -27H${w - 6}Q${w} -27 ${w} -21V21Q${w} 27 ${w - 6} 27H19Z`);
  }

  // The "Ink" style: the same bouquet drawn live in 3D (3d.js) on a canvas laid
  // over the picture. Its code and models are only fetched when it is used.
  function inkOn(target, code) {
    if (target._ink && target._ink.code === code && target._ink.size === size && target._ink.paper === paper) return;
    inkOff(target);
    const el = document.createElement('div');
    el.className = 'inkview';
    el.setAttribute('aria-hidden', 'true');
    target.append(el);
    target.classList.add('ink');
    // while the models arrive, a flower draws itself in ink: stem, leaves, petals, then a wash of colour
    const petal = 'M48 44C40 36 41 20 48 12C55 20 56 36 48 44Z';
    const turns = [0, 60, 120, 180, 240, 300];
    const leafL = 'M48 100C36 98 27 90 26 80C37 81 46 89 48 100Z', leafR = 'M48 86C58 84 66 77 67 69C58 70 50 76 48 86Z';
    const load = document.createElement('div');
    load.className = 'inkload';
    load.innerHTML = `<svg viewBox="0 0 96 128" aria-hidden="true">` +
      turns.map((a) => `<path class="wash" d="${petal}" transform="rotate(${a} 48 44)"/>`).join('') +
      `<path class="wash leaf" d="${leafL}"/><path class="wash leaf" d="${leafR}"/>` +
      `<path pathLength="1" style="--d:0s" d="M48 124C47 104 50 78 48 51"/>` +
      `<path pathLength="1" style="--d:.35s" d="${leafL}"/><path pathLength="1" style="--d:.5s" d="${leafR}"/>` +
      turns.map((a, i) => `<path pathLength="1" style="--d:${(0.7 + i * 0.13).toFixed(2)}s" d="${petal}" transform="rotate(${a} 48 44)"/>`).join('') +
      `<circle pathLength="1" style="--d:1.5s" cx="48" cy="44" r="5"/></svg>` +
      `<span>Picking your flowers</span><i><b></b></i>`;
    el.append(load);
    const st = (target._ink = { el, code, size, paper, view: null, gone: false });
    import('/3d.js').then((m) => {
      if (st.gone) return;
      st.view = m.mount(el, code, {
        size: st.size,
        paper: st.paper,
        onProgress: (n, of) => (load.querySelector('b').style.width = `${(n / of) * 100}%`),
        onReady: () => { load.classList.add('done'); setTimeout(() => load.remove(), 700); },
      });
    }).catch(() => inkOff(target)); // no WebGL, or it failed to load: the picture shows instead
  }
  function inkOff(target) {
    const st = target._ink;
    if (!st) return;
    st.gone = true;
    if (st.view) st.view.dispose();
    st.el.remove();
    target._ink = null;
    target.classList.remove('ink');
  }

  const MOODS = {
    love: 'Your words sound like love', thanks: 'Your words sound grateful', sorry: 'Your words sound sorry',
    sympathy: 'Your words are gentle', celebrate: 'Your words want to celebrate', getwell: 'Your words wish them well',
    friends: 'Your words sound like friendship', baby: 'Your words welcome someone new', missyou: 'Your words miss someone',
    mother: 'Your words are for a mother', night: 'Your words feel like night',
  };
  function chosen(b) {
    const list = b.meanings.slice(0, 3).map(([n, m]) => `${n} for ${m}`);
    const said = list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0];
    return MOODS[b.theme] ? `${MOODS[b.theme]}, so: ${said}.` : `${said.charAt(0).toUpperCase() + said.slice(1)}.`;
  }

  function sentence(names) {
    const s = names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0];
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // ---------- the reveal: flowers unravel, the wrap becomes the note ----------
  const OIL =
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="oil" x="-5%" y="-5%" width="110%" height="110%">` +
    `<feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="2" seed="7" result="t"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="t" scale="26" xChannelSelector="R" yChannelSelector="G" result="d"/>` +
    `<feMorphology operator="dilate" radius="2.2" in="d" result="m"/>` +
    `<feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="1" seed="2" result="g"/>` +
    `<feDisplacementMap in="m" in2="g" scale="5" result="b"/><feGaussianBlur in="b" stdDeviation="1.1"/>` +
    `</filter></svg>`;

  function unravel(stage, b, words) {
    const svg = stage.querySelector('svg');
    const ribbon = svg.querySelector('.ribbon');
    const from = (ribbon.querySelector('.bowbox') || ribbon).getBoundingClientRect();
    const quick = still();

    // a painted memory of these exact flowers, behind the paper
    $('painting').innerHTML = OIL + b.svg.split(b.uid).join(b.uid + 'p');
    $('painting').querySelector('svg:last-child').style.filter = 'url(#oil) saturate(.7) contrast(.92) brightness(1.06)';
    $('words').textContent = words;
    $('sign').textContent = b.meanings.length
      ? b.meanings.slice(0, 4).map(([n, m]) => `${n.charAt(0).toUpperCase() + n.slice(1)} for ${m}`).join(' · ')
      : sentence(b.names) + ', for you.';
    const reveal = $('reveal');
    reveal.hidden = false;
    reveal.classList.remove('open');
    document.body.style.overflow = 'hidden';
    document.body.classList.add('reading');

    if (!quick) {
      // blooms fly apart from the tie point, greenery falls open
      const TX = 400, TY = 775;
      svg.querySelectorAll('.bloom').forEach((el, i) => {
        const x = +el.dataset.x, y = +el.dataset.y;
        const dx = x - TX, dy = y - TY, d = Math.hypot(dx, dy) || 1;
        const dist = 260 + Math.random() * 260;
        el.style.transformBox = 'view-box';
        el.style.transformOrigin = `${x}px ${y}px`;
        el.animate(
          [
            { transform: 'translate(0,0) rotate(0deg) scale(1)', opacity: 1 },
            { transform: `translate(${(dx / d) * dist}px,${(dy / d) * dist - 120}px) rotate(${(Math.random() - 0.5) * 140}deg) scale(${0.8 + Math.random() * 0.5})`, opacity: 0 },
          ],
          { duration: 1100 + Math.random() * 500, delay: 40 + i * 22, easing: 'cubic-bezier(.45,0,.7,.4)', fill: 'forwards' }
        );
      });
      svg.querySelectorAll('.sway').forEach((el) => {
        el.style.transformBox = 'view-box';
        el.style.transformOrigin = `${TX}px ${TY}px`;
        const side = Math.random() < 0.5 ? -1 : 1;
        el.animate(
          [{ transform: 'rotate(0deg)', opacity: 1 }, { transform: `rotate(${side * (40 + Math.random() * 50)}deg)`, opacity: 0 }],
          { duration: 1200 + Math.random() * 400, delay: 150 + Math.random() * 250, easing: 'cubic-bezier(.5,0,.75,.5)', fill: 'forwards' }
        );
      });
      ribbon.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 450, fill: 'forwards' });
      // the paper wrap loosens and falls away
      svg.querySelectorAll('.wrap').forEach((el, i) => {
        el.style.transformBox = 'view-box';
        el.style.transformOrigin = '400px 775px';
        el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: `scale(${1.12 + i * 0.06}) translateY(${40 + i * 30}px)`, opacity: 0 }],
          { duration: 1000, delay: 250 + i * 120, easing: 'cubic-bezier(.4,0,.7,.5)', fill: 'forwards' });
      });
      svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, delay: 800, fill: 'forwards' });
    }

    // the painting and wash come up behind
    $('painting').animate([{ opacity: 0, transform: 'scale(1.06)' }, { opacity: 0.95, transform: 'scale(1)' }],
      { duration: quick ? 1 : 1800, delay: quick ? 0 : 700, easing: 'ease-out', fill: 'forwards' });
    $('wash').animate([{ opacity: 0 }, { opacity: 0.4 }], { duration: quick ? 1 : 1800, delay: quick ? 0 : 700, fill: 'forwards' });

    // the bow becomes the paper: it starts as the knot, unfolds to the note
    const paper = $('paper');
    const to = paper.getBoundingClientRect();
    const sx = from.width / to.width, sy = from.height / to.height;
    const tx = from.left + from.width / 2 - (to.left + to.width / 2), ty = from.top - to.top;
    // the note rests slightly askew; a long one tilts less, so its corners stay on screen
    const tilt = -Math.min(1, 300 / to.height);
    const done = paper.animate(
      quick ? [{ opacity: 0 }, { opacity: 1 }] : [
        { transform: `translate(${tx}px,${ty}px) scale(${sx},${sy}) rotate(-14deg)`, opacity: 0, offset: 0 },
        { transform: `translate(${tx}px,${ty}px) scale(${sx},${sy}) rotate(-14deg)`, opacity: 1, offset: 0.12 },
        { transform: `translate(0,${to.height * 0.25}px) scale(.62,.07) rotate(-4deg)`, opacity: 1, offset: 0.5 },
        { transform: 'translate(0,0) scale(.62,1) rotate(-2deg)', offset: 0.75 },
        { transform: `translate(0,0) scale(1,1) rotate(${tilt}deg)`, opacity: 1, offset: 1 },
      ],
      { duration: quick ? 300 : 1500, delay: quick ? 0 : 350, easing: 'cubic-bezier(.3,.6,.25,1)', fill: 'both' }
    );
    setTimeout(() => reveal.classList.add('open'), quick ? 0 : 1500); // words surface as it flattens
    done.finished.catch(() => {});
  }

  function closeReveal(stage, code) {
    $('reveal').hidden = true;
    document.body.style.overflow = '';
    document.body.classList.remove('reading');
    $('painting').getAnimations().forEach((a) => a.cancel());
    $('wash').getAnimations().forEach((a) => a.cancel());
    $('paper').getAnimations().forEach((a) => a.cancel());
    return show(stage, code);
  }

  // The sender's choices travel inside the code: style (realistic, ink), how
  // many flowers (usual, few, many) and the paper (0-5) make one number
  // k = style + 2 * size + 6 * paper.
  // k = 0, the usual realistic bouquet, adds nothing; otherwise the code gets
  // one more character, worked out from the rest and from k, so it reads like
  // part of the code. (k = 1 is the mark ink links had before sizes existed.)
  const SIZES = [undefined, 'few', 'many'];
  function optionMark(code, k) {
    if (!k) return '';
    const i = (n) => ALPHABET.indexOf(code[n]);
    return ALPHABET[(i(3) * 7 + i(9) * 11 + i(14) * 13 + 29 + (k - 1) * 11) & 63];
  }
  function readMark(full) {
    if (full.length === 16)
      for (let k = 1; k < 36; k++) if (full[15] === optionMark(full.slice(0, 15), k)) return k;
    return 0;
  }

  // ---------- pages ----------
  // (For a few minutes ink links were /ink/<code>; those still open in ink.)
  const whole = decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, ''));
  const oldInk = whole.startsWith('ink/');
  const path = oldInk ? whole.slice(4) : whole;
  const full = path && path !== 'index.html' ? path : location.hash.slice(1);
  const k = readMark(full);
  const inkStyle = oldInk || k % 2 === 1;
  const code = k ? full.slice(0, 15) : full;
  size = SIZES[(k % 6) >> 1];
  paper = Math.floor(k / 6);

  if (code && code !== 'index.html') {
    // someone opened a bouquet link
    $('view').hidden = false;
    const stage = $('stage');
    let b = show(stage, code);
    $('names').textContent = sentence(b.names);
    document.title = 'A bouquet for you';

    if (inkStyle) inkOn(stage, code);

    // the hash is the words, then optionally '.' and the sender's name (both base64url, which has no '.')
    const [wordPart, namePart] = location.hash.slice(1).split('.');
    const words = path ? unpackWords(wordPart) : null;
    const from = path && namePart ? (unpackWords(namePart) || '').trim().slice(0, 24) : '';
    if (from) {
      setTag(stage, from);
      $('hint').querySelector('span').textContent = from + ' left you a note';
    }
    // only show words that really belong to this bouquet
    // (the fingerprint is the last 12 characters of every code, old or new)
    (words ? fingerprint(words) : Promise.resolve(null)).then((c) => {
      if (c !== code.slice(-12)) return;
      $('hint').hidden = false;
      let opening = false;
      const open = () => {
        if (opening || !$('reveal').hidden) return;
        opening = true;
        setTimeout(() => {
          unravel(stage, b, words.trim());
          opening = false;
        }, still() ? 0 : 280); // let the ruffle start first
      };
      stage.addEventListener('ruffle', open);
      $('hint').addEventListener('click', open);
      $('back').addEventListener('click', () => (b = closeReveal(stage, code)));
      addEventListener('keydown', (e) => e.key === 'Escape' && !$('reveal').hidden && (b = closeReveal(stage, code)));
    });
  } else {
    $('compose').hidden = false;
    const msg = $('msg');
    let latest = 0, current = null, style = 'real';
    const setLink = () => {
      if (!current) return;
      // the style and number the sender picked are part of the code; the words always go along
      const kk = (style === 'ink' ? 1 : 0) + 2 * SIZES.indexOf(size) + 6 * paper;
      const name = $('from').value.trim().slice(0, 24);
      const url = location.origin + '/' + current.code + optionMark(current.code, kk) + '#' + packWords(current.text) + (name ? '.' + packWords(name) : '');
      $('link').textContent = url;
      $('copy').textContent = 'Copy link';
      // the send buttons open the app itself (no web page in between), with the link filled in
      const text = encodeURIComponent('A bouquet for you 💐 ' + url);
      $('s-wa').href = 'whatsapp://send?text=' + text;
      $('s-tg').href = 'tg://msg_url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent('A bouquet for you 💐');
      $('s-fb').href = 'fb-messenger://share?link=' + encodeURIComponent(url);
      $('s-sms').href = 'sms:?&body=' + text;
      $('s-mail').href = 'mailto:?subject=' + encodeURIComponent('A bouquet for you') + '&body=' + text;
    };
    const update = async () => {
      const text = msg.value.trim();
      const mine = ++latest;
      if (!text) {
        $('linkrow').hidden = true;
        $('chosen').hidden = true;
        current = null;
        inkOff($('preview'));
        return;
      }
      const c = await codeFor(text);
      if (mine !== latest) return;
      const b = show($('preview'), c);
      $('chosen').textContent = chosen(b);
      $('chosen').hidden = false;
      current = { code: c, text };
      if (style === 'ink') inkOn($('preview'), c);
      setLink();
      $('linkrow').hidden = false;
    };
    document.querySelectorAll('#style button').forEach((el) => el.addEventListener('click', () => {
      style = el.dataset.style;
      document.querySelectorAll('#style button').forEach((o) => o.setAttribute('aria-pressed', String(o === el)));
      if (style === 'ink' && current) inkOn($('preview'), current.code);
      else inkOff($('preview'));
      setLink();
    }));
    // paper swatches, coloured from the list in flowers.js
    const hsl = (c) => `hsl(${c[0]} ${c[1]}% ${c[2]}%)`;
    $('papers').innerHTML = Bouquet.papers.map((p, i) => `<button type="button" data-paper="${i}" aria-pressed="${i === 0}" aria-label="${p.name}" title="${p.name}">` +
      (p.colors ? `<span style="background:${hsl(p.colors[0])}"></span>` : '<span class="auto"></span>') + '</button>').join('');
    document.querySelectorAll('#papers button').forEach((el) => el.addEventListener('click', () => {
      paper = +el.dataset.paper;
      document.querySelectorAll('#papers button').forEach((o) => o.setAttribute('aria-pressed', String(o === el)));
      if (!current) return;
      show($('preview'), current.code);
      if (style === 'ink') inkOn($('preview'), current.code);
      setLink();
    }));
    document.querySelectorAll('#amount button').forEach((el) => el.addEventListener('click', () => {
      size = ['few', undefined, 'many'][+el.dataset.size];
      document.querySelectorAll('#amount button').forEach((o) => o.setAttribute('aria-pressed', String(o === el)));
      if (!current) return;
      show($('preview'), current.code);
      if (style === 'ink') inkOn($('preview'), current.code);
      setLink();
    }));
    // The bouquet is drawn when the sender asks for it, not on every keystroke.
    // If the words change after that, the old link no longer matches them, so
    // it is hidden until the bouquet is made again.
    const make = $('make');
    const fresh = () => {
      const text = msg.value.trim();
      make.disabled = !text;
      const stale = !!current && current.text !== text;
      $('makelabel').textContent = stale ? 'Update bouquet' : 'Create bouquet';
      if (stale) { $('linkrow').hidden = true; $('chosen').hidden = true; }
      else if (current) { $('linkrow').hidden = false; $('chosen').hidden = false; }
    };
    msg.addEventListener('input', fresh);
    // the name only goes on the tag and in the link, so it updates straight away
    $('from').addEventListener('input', () => {
      setTag($('preview'), $('from').value);
      setLink();
    });
    make.addEventListener('click', async () => {
      await update();
      fresh();
      // on a phone the bouquet sits below the words: bring it into view
      if (matchMedia('(max-width: 780px)').matches) $('preview').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    fresh();
    // the phone's own share sheet: Instagram, Signal, Snapchat and the rest
    if (navigator.share) {
      $('s-more').hidden = false;
      $('s-more').addEventListener('click', () => {
        const url = $('link').textContent;
        navigator.share({ title: 'A bouquet for you', text: 'A bouquet for you 💐', url }).catch(() => {});
      });
    }
    $('copy').addEventListener('click', async () => {
      const url = $('link').textContent;
      try {
        await navigator.clipboard.writeText(url);
        $('copy').textContent = 'Copied';
      } catch (e) {
        prompt('Copy this link', url);
      }
    });
  }
})();
