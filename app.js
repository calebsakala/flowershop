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
  // Long messages are compressed so the link stays short: Messages, for one,
  // stops treating a long link as one link and cuts it at the #. Deflate with a
  // fixed list of common words (fflate, vendored); a compressed message starts
  // with '~', which base64url never uses. NEVER change WORDS: links already
  // sent are unpacked with it.
  const WORDS = new TextEncoder().encode("szeretlek köszönöm boldog születésnapot nagyon hiányzol te vagy gracias te quiero feliz cumpleaños te amo mucho merci je t'aime joyeux anniversaire danke ich liebe dich alles gute zum geburtstag obrigado eu te amo ti amo grazie buon compleanno congratulations on your happy anniversary merry christmas happy new year get well soon thinking of you sorry for your loss i'm so proud of youi am so proud of youi don't know what i would do without youthank you for everythingthank you for being i just wanted to say i wanted to tell you i can't wait to see youi miss you so muchyou mean the world to mei love you so muchevery single dayfor the rest of my lifeno matter whatalways and foreverwith all my heartfrom the bottom of my heartbeautiful wonderful amazing special together forever always never because really little something everything someone anyone thought thinking feeling remember birthday morning tonight tomorrow today yesterday weekend friend family mom dad baby babe darling sweetheart honey dear love, xoxo heart smile laugh happy sorry please thanks thank you proud of you miss you love you see you with you for you to you about you have been has been would be could be will be want to going to need to have to know that hope you i hope i know i think i feel i want i wish i'm i am i was i have i will i can you are you're it's that's don't can't what when where which there their they them this that with have from your just like more much very so much all the one of in the of the to the on the and the for the is the at the and i but i that i if you and you you and me and the and you for are but not all was can our out one day year time life love my me we us it is in to of a I I'm I love youLove you. I , and ! . ");
  const packMessage = (text) => {
    const plain = packWords(text);
    try {
      const z = fflate.deflateSync(new TextEncoder().encode(text), { level: 9, dictionary: WORDS });
      let bin = '';
      for (const b of z) bin += String.fromCharCode(b);
      const packed = '~' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return packed.length < plain.length ? packed : plain;
    } catch (e) {
      return plain;
    }
  };
  const unpackMessage = (s) => {
    if (!s || s[0] !== '~') return unpackWords(s);
    try {
      const bin = atob(s.slice(1).replace(/-/g, '+').replace(/_/g, '/'));
      const z = fflate.inflateSync(Uint8Array.from(bin, (c) => c.charCodeAt(0)), { dictionary: WORDS });
      return new TextDecoder('utf-8', { fatal: true }).decode(z);
    } catch (e) {
      return null;
    }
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
  const query = new URLSearchParams(location.search);
  const rendered = !query.has('flat');
  // the realistic bouquet is drawn live (live/live.js) over the pictures, which
  // stay as the stand-in wherever that fails; ?pictures keeps to the pictures
  const lively = rendered && !query.has('pictures');
  // how many flowers: 'few', 'many', or undefined for the usual number
  let size;
  // which paper: 0 for the palette's own, else an index into Bouquet.papers
  let paper = 0;

  function show(target, code) {
    const b = Bouquet.render(code, { rendered, size, paper });
    target.innerHTML = b.svg;
    if (Lang.translated) target.querySelector('svg').setAttribute('aria-label', Lang.flowers(b.names)); // for screen readers
    // restart the entrance animation
    target.style.animation = 'none';
    void target.offsetWidth;
    target.style.animation = '';
    document.body.style.setProperty('--bg', b.bg);
    document.body.classList.toggle('dark', b.dark);
    Alive.attach(target);
    if (target._ink) target.append(target._ink.el); // the ink drawing stays on top of a fresh picture
    target._bg = b.bg;
    if (target._live) target.append(target._live.el);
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
    let words = Lang.t('tag', 'from {n}', { n: target._tag });
    // in Arabic, Persian and Urdu a name in other letters goes to the left of "from"
    if (document.documentElement.dir === 'rtl' && !/^[\u0590-\u08ff]/.test(target._tag)) words = target._tag + ' ' + words.replace(target._tag, '').trim();
    text.textContent = words;
    const w = Math.max(130, 58 + text.getComputedTextLength());
    el.querySelector('.card').setAttribute('d', `M0 0L19 -27H${w - 6}Q${w} -27 ${w} -21V21Q${w} 27 ${w - 6} 27H19Z`);
  }

  function loadingFlower() {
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
      `<span>${Lang.t('picking', 'Picking your flowers')}</span><i><b></b></i>`;
    return load;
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
    const load = loadingFlower();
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

  // The realistic style: the bouquet as one softly lit scene (live/live.js), over
  // the picture. If it cannot be drawn, or takes too long to arrive, the
  // picture shows instead.
  function liveOn(target, code) {
    const was = target._live;
    if (was && was.code === code && was.size === size && was.paper === paper) return;
    liveOff(target);
    if (!lively || !window.WebGL2RenderingContext) return;
    const el = document.createElement('div');
    el.className = 'liveview';
    el.setAttribute('aria-hidden', 'true');
    const load = loadingFlower();
    target.append(el, load);
    target.classList.add('waiting');
    drawTag(target);
    const st = (target._live = { el, load, code, size, paper, view: null, gone: false });
    const patience = setTimeout(() => { target.classList.remove('waiting'); load.classList.add('done'); }, 9000);
    st.end = () => { clearTimeout(patience); load.remove(); target.classList.remove('waiting'); };
    const fail = (e) => { if (!st.gone) { console.warn('Showing the pictures instead:', e); liveOff(target); } };
    import('/live/live.js').then((m) => {
      if (st.gone) return;
      st.view = m.view(el, code, {
        hand: target, size: st.size, paper: st.paper, wall: target._bg,
        onProgress: (n, of) => (load.querySelector('b').style.width = `${(n / of) * 100}%`),
        onReady: () => { target.classList.add('live'); target.classList.remove('waiting'); clearTimeout(patience); load.classList.add('done'); setTimeout(() => load.remove(), 700); },
        onFail: fail,
      });
    }).catch(fail);
  }
  function liveOff(target) {
    const st = target._live;
    if (!st) return;
    st.gone = true;
    st.end();
    if (st.view) st.view.dispose();
    st.el.remove();
    target._live = null;
    target.classList.remove('live');
  }
  // the drawing that goes with the chosen style
  function draw(target, code, ink) {
    if (ink) { liveOff(target); inkOn(target, code); } else { inkOff(target); liveOn(target, code); }
  }

  const MOODS = {
    love: 'Your words sound like love', thanks: 'Your words sound grateful', sorry: 'Your words sound sorry',
    sympathy: 'Your words are gentle', celebrate: 'Your words want to celebrate', getwell: 'Your words wish them well',
    friends: 'Your words sound like friendship', baby: 'Your words welcome someone new', missyou: 'Your words miss someone',
    mother: 'Your words are for a mother', night: 'Your words feel like night',
  };
  function chosen(b) {
    if (Lang.translated) return Lang.flowers(b.meanings.slice(0, 3).map(([n]) => n));
    const list = b.meanings.slice(0, 3).map(([n, m]) => `${n} for ${m}`);
    const said = list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list[0];
    return MOODS[b.theme] ? `${MOODS[b.theme]}, so: ${said}.` : `${said.charAt(0).toUpperCase() + said.slice(1)}.`;
  }

  // every flower in the bouquet, with what it means
  function meaning(b) {
    if (Lang.translated) return Lang.flowers(b.meanings.length ? b.meanings.map(([n]) => n) : b.names);
    return b.meanings.length ? b.meanings.map(([n, m]) => `${n.charAt(0).toUpperCase() + n.slice(1)} for ${m}`).join(' · ') : sentence(b.names);
  }

  function sentence(names) {
    const s = names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0];
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // ---------- the reveal: flowers unravel, the wrap becomes the note ----------

  // "Read it": the note opens straight away over the bouquet, no animation to wait through
  function unravel(stage, b, words) {
    $('words').textContent = words;
    $('sign').textContent = Lang.translated ? Lang.flowers((b.meanings.length ? b.meanings.map(([n]) => n) : b.names).slice(0, 4)) : b.meanings.length
      ? b.meanings.slice(0, 4).map(([n, m]) => `${n.charAt(0).toUpperCase() + n.slice(1)} for ${m}`).join(' · ')
      : sentence(b.names) + ', for you.';
    const reveal = $('reveal');
    reveal.hidden = false;
    reveal.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('reading');
    const paper = $('paper');
    // the note rests slightly askew; a long one tilts less, so its corners stay on screen
    paper.style.transform = `rotate(${-Math.min(1, 300 / paper.getBoundingClientRect().height)}deg)`;
    reveal.classList.add('open');
  }

  function closeReveal() {
    $('reveal').hidden = true;
    $('reveal').classList.remove('open');
    document.body.style.overflow = '';
    document.body.classList.remove('reading');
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
  // (A link made in another language starts with it, as in /hu/<code>, so that its preview
  // card speaks the sender's language. The page itself is in the reader's.)
  const whole = decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, '')).replace(Lang.prefix, '');
  const oldInk = whole.startsWith('ink/');
  const path = oldInk ? whole.slice(4) : whole;
  // /reply is the writing page, for someone answering a bouquet; who they are answering
  // is after the '#', so it stays in their browser like the words do
  const replying = whole === 'reply';
  const full = replying ? '' : path && path !== 'index.html' ? path : location.hash.slice(1);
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
    // why each flower is there (the old language of flowers); older bouquets only have names
    $('names').textContent = meaning(b);
    // the band under the bouquet is as tall as its words; the bouquet takes the rest of the screen
    const foot = document.querySelector('#view footer');
    new ResizeObserver(() => $('view').style.setProperty('--foot', foot.offsetHeight + 'px')).observe(foot);
    document.title = Lang.t('card', 'A bouquet for you');
    let noted = false;

    draw(stage, code, inkStyle);

    // the hash is the words, then optionally '.' and the sender's name (both base64url, which has no '.')
    const [wordPart, namePart] = location.hash.slice(1).split('.');
    const words = path ? unpackMessage(wordPart) : null;
    const from = path && namePart ? (unpackWords(namePart) || '').trim().slice(0, 24) : '';
    if (from) {
      setTag(stage, from);
    }
    const say = () => {
      $('hint').querySelector('span').textContent = from ? Lang.t('hintFrom', '{n} left you a note', { n: from }) : Lang.t('hint', 'Someone left you a note');
      for (const a of document.querySelectorAll('.sendback')) a.textContent = (noted ? Lang.t('back', 'Send some back') : Lang.t('own', 'Send your own')) + ' ' + Lang.arrow();
    };
    say();
    Lang.onChange(() => {
      say();
      $('names').textContent = meaning(b);
      drawTag(stage);
      if (!away) document.title = Lang.t('card', 'A bouquet for you');
    });
    // only show words that really belong to this bouquet
    // (the fingerprint is the last 12 characters of every code, old or new)
    (words ? fingerprint(words) : Promise.resolve(null)).then((c) => {
      if (c !== code.slice(-12)) return;
      $('hint').hidden = false;
      // an answer starts from here, not from a blank page
      for (const a of document.querySelectorAll('.sendback')) a.href = '/reply' + (from ? '#' + packWords(from) : '');
      noted = true; // "Send some back": short enough to share a line with "See the flowers"; the name comes next
      say();
      const open = () => {
        if ($('reveal').hidden) unravel(stage, b, words.trim());
      };
      stage.addEventListener('ruffle', open);
      $('hint').addEventListener('click', open);
      $('back').addEventListener('click', closeReveal);
      addEventListener('keydown', (e) => e.key === 'Escape' && !$('reveal').hidden && closeReveal());
    });

    // Writing one back (or one of their own) happens right here: nothing is loaded, the
    // bouquet makes way for the writing page and the back button brings it back.
    const own = { size, paper };
    let writing = false, away = false;
    const swap = (toWriting, address) => {
      if (toWriting === away) return;
      const note = !$('reveal').hidden && $('paper'), box = $('msg');
      const change = () => {
        if (note) note.style.viewTransitionName = '';
        away = toWriting;
        closeReveal();
        if (address) history.pushState(null, '', address);
        $('view').hidden = toWriting;
        $('compose').hidden = !toWriting;
        for (const bar of document.querySelectorAll('.by')) bar.hidden = !toWriting;
        document.title = toWriting ? 'Said in Flowers: ' + Lang.t('tagline', 'your words, as a bouquet') : Lang.t('card', 'A bouquet for you');
        scrollTo(0, 0);
        if (toWriting) {
          inkOff(stage);
          liveOff(stage);
          if (!writing) { size = undefined; paper = 0; compose(); writing = { size, paper }; } else ({ size, paper } = writing);
          if (note) box.style.viewTransitionName = 'note';
        } else {
          writing = { size, paper };
          ({ size, paper } = own);
          b = show(stage, code);
          draw(stage, code, inkStyle);
        }
      };
      if (!document.startViewTransition || still()) { change(); return; }
      if (note) note.style.viewTransitionName = 'note';
      document.startViewTransition(change).finished.finally(() => { box.style.viewTransitionName = ''; });
    };
    document.querySelectorAll('.sendback').forEach((a) => a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const to = new URL(a.href);
      const first = !writing;
      swap(true, to.pathname + to.hash);
      if (first && window.counted) counted(to.pathname);
      if (matchMedia('(hover: hover) and (pointer: fine)').matches) $('msg').focus();
    }));
    const here = location.pathname;
    addEventListener('popstate', () => swap(location.pathname !== here));
  } else {
    $('compose').hidden = false;
    for (const bar of document.querySelectorAll('.by')) bar.hidden = false;
    compose();
  }

  // ---------- writing a bouquet ----------
  function compose() {
    const msg = $('msg');
    const replying = location.pathname.replace(/\/$/, '') === '/reply';
    const to = replying ? (unpackWords(location.hash.slice(1)) || '').trim().slice(0, 24) : '';
    const greet = () => {
      document.title = 'Said in Flowers: ' + Lang.t('tagline', 'your words, as a bouquet');
      if (!replying) return;
      $('title').textContent = to ? Lang.t('replyTo', 'Write back to {n}.', { n: to }) : Lang.t('reply', 'Send some back.');
    };
    greet();
    let latest = 0, current = null, shown = null, style = 'real';
    const setLink = () => {
      if (!current) return;
      // the style and number the sender picked are part of the code; the words always go along
      const kk = (style === 'ink' ? 1 : 0) + 2 * SIZES.indexOf(size) + 6 * paper;
      const name = $('from').value.trim().slice(0, 24);
      // bouquets made at the old address get links to the new one
      const site = location.hostname === 'saidinflowers.vercel.app' ? 'https://www.saidinflowers.com' : location.origin;
      const url = site + '/' + (Lang.code === 'en' ? '' : Lang.code + '/') + current.code + optionMark(current.code, kk) + '#' + packMessage(current.text) + (name ? '.' + packWords(name) : '');
      $('link').textContent = url;
      $('copy').textContent = $('copybig').textContent = Lang.t('copy', 'Copy link');
      const card = Lang.t('card', 'A bouquet for you');
      // the send buttons open the app itself (no web page in between), with the link filled in
      const text = encodeURIComponent(card + ' 💐 ' + url);
      $('s-wa').href = 'whatsapp://send?text=' + text;
      $('s-tg').href = 'tg://msg_url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(card + ' 💐');
      $('s-fb').href = 'fb-messenger://share?link=' + encodeURIComponent(url);
      // Messages turns a link sent on its own into a neat preview card instead of the long raw link
      $('s-sms').href = 'sms:?&body=' + encodeURIComponent(url);
      $('s-mail').href = 'mailto:?subject=' + encodeURIComponent(card) + '&body=' + text;
    };
    const update = async () => {
      const text = msg.value.trim();
      const mine = ++latest;
      if (!text) {
        $('linkrow').hidden = true;
        current = null;
        inkOff($('preview'));
        liveOff($('preview'));
        return;
      }
      const c = await codeFor(text);
      if (mine !== latest) return;
      const b = (shown = show($('preview'), c));
      $('bignames').textContent = chosen(b);
      current = { code: c, text };
      draw($('preview'), c, style === 'ink');
      setLink();
      $('linkrow').hidden = false;
    };
    document.querySelectorAll('#style button').forEach((el) => el.addEventListener('click', () => {
      style = el.dataset.style;
      document.querySelectorAll('#style button').forEach((o) => o.setAttribute('aria-pressed', String(o === el)));
      if (current) draw($('preview'), current.code, style === 'ink');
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
      draw($('preview'), current.code, style === 'ink');
      setLink();
    }));
    document.querySelectorAll('#amount button').forEach((el) => el.addEventListener('click', () => {
      size = ['few', undefined, 'many'][+el.dataset.size];
      document.querySelectorAll('#amount button').forEach((o) => o.setAttribute('aria-pressed', String(o === el)));
      if (!current) return;
      show($('preview'), current.code);
      draw($('preview'), current.code, style === 'ink');
      setLink();
    }));
    // The bouquet is drawn when the sender asks for it, not on every keystroke.
    // If the words change after that, the old link no longer matches them, so
    // it is hidden until the bouquet is made again.
    const make = $('make');
    const phone = matchMedia('(max-width: 780px)');
    const fresh = () => {
      const text = msg.value.trim();
      make.disabled = !text;
      const stale = !!current && current.text !== text;
      $('makelabel').textContent = stale ? Lang.t('update', 'Update bouquet') : current ? Lang.t('see', 'See your bouquet') : Lang.t('create', 'Create bouquet');
      if (stale) { $('linkrow').hidden = true; }
      else if (current) { $('linkrow').hidden = false; }
    };
    msg.addEventListener('input', fresh);
    // the name only goes on the tag and in the link, so it updates straight away
    $('from').addEventListener('input', () => {
      setTag($('preview'), $('from').value);
      setLink();
    });
    // "Done" on a phone's keyboard puts it away
    $('from').addEventListener('keydown', (e) => e.key === 'Enter' && !e.isComposing && phone.matches && $('from').blur());
    make.addEventListener('click', async () => {
      // the bouquet takes over the screen, so the drawing starts at that size
      msg.blur();
      $('from').blur();
      history.pushState({ big: true }, ''); // the back button returns to the words
      screen({ big: true });
      $('bigbar').focus({ preventScroll: true });
      const again = current && current.text === msg.value.trim();
      await update();
      fresh();
      if (!again && window.counted) counted(replying ? '/reply/made' : '/made'); // that one was made, nothing about it
    });
    fresh();

    phone.addEventListener('change', () => screen(current && history.state));

    // The full-screen bouquet and, on phones, the two panels that slide up over it.
    // Each is a step in the browser's history, so "back" undoes them one by one.
    const body = document.body.classList;
    function screen(at) {
      const big = !!(at && at.big), panel = big && at.panel, note = big && at.note && current;
      body.toggle('big', big);
      for (const p of ['look', 'send']) body.toggle('panel-' + p, panel === p);
      for (const id of ['preview', 'editwords', 'bigbar']) $(id).inert = !!panel && phone.matches; // a wide screen shows both at once
      if (note && $('reveal').hidden) unravel($('preview'), shown, current.text);
      if (!note && !$('reveal').hidden) closeReveal();
      if (!big) fresh();
    }
    if (history.state && history.state.big) history.replaceState(null, ''); // reloaded: start from the words
    let leaving = false, next = null; // the browser takes a moment to go back; a tap in between waits for it
    addEventListener('popstate', (e) => {
      leaving = false;
      screen(current && e.state);
      if (next) { const panel = next; next = null; if (body.contains('big')) slide(panel); }
    });
    new ResizeObserver(() => requestAnimationFrame(() => { if ($('bigbar').offsetHeight) document.body.style.setProperty('--bar', $('bigbar').offsetHeight + 'px'); })).observe($('bigbar'));
    const back = () => {
      if (leaving) return;
      leaving = true;
      screen({ big: !!(history.state?.panel || history.state?.note) }); // what is one step back, straight away
      history.back();
    };
    const slide = (panel) => {
      if (leaving) { next = panel; return; }
      history.pushState({ big: true, panel }, '');
      screen({ big: true, panel });
      $(panel + 'panel').focus({ preventScroll: true });
    };
    // Wide screens keep the look folded away. The folded card stands in the middle; unfolding it
    // only adds to its lower end, so what was just clicked stays put (unless the window is too short).
    const card = $('linkrow'), look = $('lookpanel');
    const settle = () => {
      if (phone.matches || !card.offsetHeight) { card.style.top = ''; return; }
      const folded = card.offsetHeight - $('looks').offsetHeight;
      const whole = folded + (look.classList.contains('open') ? $('looks').firstElementChild.scrollHeight : 0);
      card.style.top = Math.max(16, Math.min((innerHeight - folded) / 2, innerHeight - 16 - whole)) + 'px';
    };
    $('fold').addEventListener('click', () => {
      card.classList.add('eased');
      $('fold').setAttribute('aria-expanded', look.classList.toggle('open'));
      settle();
    });
    new ResizeObserver(settle).observe(card);
    addEventListener('resize', settle);
    // On a wide screen, a click on the flowers opens the note just as the other person will see
    // it. Only a click: turning the bouquet by dragging it, or a press beside it, doesn't.
    const read = () => {
      if (phone.matches || leaving || !current || !body.contains('big') || history.state?.note) return;
      history.pushState({ big: true, note: true }, '');
      screen({ big: true, note: true });
      $('back').focus({ preventScroll: true });
    };
    let press = null;
    $('preview').addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, far: false }; }, true);
    addEventListener('pointermove', (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.far = true; }, true);
    $('preview').addEventListener('click', (e) => {
      if (!press || press.far) return;
      const r = $('preview').getBoundingClientRect(), s = Math.min(r.width / 800, r.height / 1000); // the bouquet's own 800 x 1000 frame
      const x = (e.clientX - r.left - r.width / 2) / s, y = (e.clientY - r.top - r.height / 2) / s + 500;
      if (Math.hypot(x / 370, (y - 430) / 340) < 1 || (Math.abs(x) < 170 && y > 600 && y < 980)) read();
    });
    $('back').addEventListener('click', () => history.state?.note && back());
    $('reveal').addEventListener('click', (e) => e.target === $('reveal') && history.state?.note && back());
    $('editwords').addEventListener('click', back);
    $('opensend').addEventListener('click', () => slide('send'));
    $('openlook').addEventListener('click', () => slide('look'));
    $('dim').addEventListener('click', back);
    document.querySelectorAll('.shut').forEach((el) => el.addEventListener('click', back));
    addEventListener('keydown', (e) => e.key === 'Escape' && history.state && history.state.big && !document.querySelector('dialog[open]') && back());
    Garden(); // on wide screens the page is a letter in a garden
    // say everything again when the language changes
    const retell = () => {
      greet();
      fresh();
      Bouquet.papers.forEach((p, i) => { const el = document.querySelector(`#papers [data-paper="${i}"]`), n = Lang.paper(p.name); el.title = n; el.setAttribute('aria-label', n); });
      if (current) { $('bignames').textContent = chosen(shown); drawTag($('preview')); setLink(); }
    };
    Lang.onChange(retell);
    retell();
    // the phone's own share sheet: Instagram, Signal, Snapchat and the rest
    if (navigator.share) {
      $('s-more').hidden = false;
      $('s-more').addEventListener('click', () => {
        const url = $('link').textContent;
        navigator.share({ url }).catch(() => {}); // the link alone, so apps show it as a card
      });
    }
    for (const id of ['copy', 'copybig']) $(id).addEventListener('click', async () => {
      const url = $('link').textContent;
      try {
        await navigator.clipboard.writeText(url);
        $(id).textContent = Lang.t('copied', 'Copied');
      } catch (e) {
        prompt(Lang.t('copy', 'Copy link'), url);
      }
    });
  }
})();
