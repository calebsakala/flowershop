// The site's languages. The page is written in English; the others are in lang/<code>.json,
// fetched only when needed. The browser's language is used unless another is picked at
// the top of the page, and that choice is kept in this browser only.
//   data-t="key"           an element's words
//   data-attr="name:key"   an attribute's words
//   Lang.t('key', 'English {n}', { n: name })   words set by scripts
// Whenever any English changes, so must the 30 others: see translations.js, which checks.
window.Lang = (() => {
  const NAMES = { en: 'English', ar: 'العربية', bn: 'বাংলা', zh: '中文', cs: 'Čeština', da: 'Dansk', nl: 'Nederlands', fi: 'Suomi', fr: 'Français', de: 'Deutsch', el: 'Ελληνικά', hi: 'हिन्दी', hu: 'Magyar', id: 'Indonesia', it: 'Italiano', ja: '日本語', ko: '한국어', ms: 'Melayu', no: 'Norsk', fa: 'فارسی', pl: 'Polski', pt: 'Português', ro: 'Română', ru: 'Русский', es: 'Español', sv: 'Svenska', th: 'ไทย', tr: 'Türkçe', uk: 'Українська', ur: 'اردو', vi: 'Tiếng Việt' };
  const RTL = ['ar', 'fa', 'ur'];
  const UPRIGHT = ['ar', 'fa', 'ur', 'hi', 'bn', 'th', 'zh', 'ja', 'ko']; // scripts without italics or spaced capitals
  const SAME = { nb: 'no', nn: 'no', in: 'id' };
  const root = document.documentElement, known = {}, english = new WeakMap(), listeners = [];
  const base = (tag) => { const c = String(tag).toLowerCase().split('-')[0]; return SAME[c] || c; };
  const saved = () => { try { return localStorage.getItem('language'); } catch (e) { return null; } };
  let code = [saved(), ...(navigator.languages || [navigator.language])].filter(Boolean).map(base).find((c) => NAMES[c]) || 'en';
  let words = null;

  const load = (c) => known[c] || (known[c] = c === 'en' ? Promise.resolve(null) : fetch(`/lang/${c}.json?v=1`).then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).catch((e) => { delete known[c]; throw e; }));

  const find = (key) => (words ? words[key] : undefined);
  const t = (key, english, fill) => (find(key) || english).replace(/\{(\w+)\}/g, (all, k) => (fill && k in fill ? fill[k] : all));
  const keep = (el, name, now) => { // the English an element came with
    const had = english.get(el) || {};
    if (!(name in had)) { had[name] = now; english.set(el, had); }
    return had[name];
  };
  const LINK = '<a href="https://www.linkedin.com/in/calebsakala" target="_blank" rel="noopener">';
  const apply = (within = document) => {
    for (const el of within.querySelectorAll('[data-t]')) {
      const eng = keep(el, '', el.innerHTML), own = find(el.dataset.t);
      el.innerHTML = own === undefined ? eng : own.replace('<a>', LINK).replace('{d}', () => new Date(el.dataset.date + 'T12:00').toLocaleDateString(code, { day: 'numeric', month: 'long', year: 'numeric' }));
    }
    for (const el of within.querySelectorAll('[data-attr]')) {
      const [name, key] = el.dataset.attr.split(':');
      el.setAttribute(name, find(key) || keep(el, name, el.getAttribute(name)));
    }
  };
  const show = () => {
    root.lang = code;
    root.dir = RTL.includes(code) ? 'rtl' : 'ltr';
    root.classList.toggle('upright', UPRIGHT.includes(code));
    apply();
    listeners.forEach((f) => f());
    root.classList.remove('translating');
  };
  const pick = async (c) => {
    try { words = await load(c); code = c; } catch (e) { root.classList.remove('translating'); return; } // stay as we are
    show();
  };

  if (code !== 'en') { // don't flash English first, but don't wait for ever either
    root.classList.add('translating');
    setTimeout(() => root.classList.remove('translating'), 2500);
    const first = code;
    code = 'en';
    load(first).catch(() => {});
    addEventListener('DOMContentLoaded', () => pick(first));
  }

  const capital = (s) => s.charAt(0).toLocaleUpperCase(code) + s.slice(1);
  return {
    t, apply, names: NAMES,
    get code() { return code; },
    get translated() { return !!words; },
    paper: (name) => find('paper:' + name) || name,
    arrow: () => (root.dir === 'rtl' ? '←' : '→'),
    // called whenever the language changes; scripts say their own words again
    onChange(f) { listeners.push(f); },
    choose(c) { try { localStorage.setItem('language', c); } catch (e) { /* just for now, then */ } return pick(c); },
    // "Tulips: perfect love · …" (English has its own sentences, in app.js)
    flowers: (names) => names.map((n) => { const f = (find('flower:' + n) || n).split(' = '); return capital(f[0]) + (f[1] ? ': ' + f[1] : ''); }).join(' · '),
    prefix: new RegExp('^(' + Object.keys(NAMES).filter((c) => c !== 'en').join('|') + ')/'),
  };
})();
