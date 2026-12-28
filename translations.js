// Keeps the 30 translations in step with the English. Every deploy runs "node translations.js"
// first (see vercel.json) and stops if it fails, so a broken translation can't go live.
//
//   node translations.js             checks everything, and removes words nothing uses any more
//   node translations.js todo        writes todo.json: what has to be translated, for each language
//   node translations.js save        puts a filled-in todo.json into lang/, and deletes it
//
// It fails when
//   - the English has changed since a translation was made, or there is new English
//   - a language lacks a word, or has an empty one
//   - a translation lost a {name}, a <strong> or a link that the English has
//   - a page shows English that has no key at all, so that it could never be translated
//
// The English is where it is used: in the pages (data-t, data-attr), in the scripts
// (Lang.t('key', 'English')) and, for flowers and papers, in flowers.js. lang/<code>.json
// holds a language. lang/en.json is the English those translations were made from: only
// "save" writes it, as changing it by hand would hide what still has to be translated.
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
const read = (p) => fs.readFileSync(at(p), 'utf8');
const json = (p) => { try { return JSON.parse(read(p)); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${p}: ${e.message}`); } };
const write = (p, o) => fs.writeFileSync(at(p), JSON.stringify(o, null, 1) + '\n');
const PAGES = ['index.html', 'privacy.html'], SCRIPTS = ['app.js', 'sheet.js', 'cards.js'];
const FINE = new Set(['Said in Flowers', 'Caleb Sakala', 'LinkedIn', 'WhatsApp', 'Telegram', 'Messenger', 'Caleb Sakala on LinkedIn']); // the same in every language
const problems = [];

// ---- the English in use
const english = {};
const use = (key, text, where) => {
  text = text.replace(/\s+/g, ' ').trim();
  if (key in english && english[key] !== text) problems.push(`"${key}" is used for two texts: "${english[key]}" and "${text}" (${where})`);
  english[key] = text;
};
const plain = (html) => html.replace(/<a [^>]*>/g, '<a>').replace(/&amp;/g, '&');
for (const page of PAGES) {
  let html = read(page).replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|svg)\b[\s\S]*?<\/\1>/g, '');
  html = html.replace(/<(\w+)\b([^>]*?) data-t="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/g, (all, tag, a, key, b, text) => {
    use(key, /data-date=/.test(a + b) ? plain(text).replace(/\d+ [A-Z]\w+ \d{4}/, '{d}') : plain(text), page);
    return `<${tag}${a}${b}></${tag}>`;
  });
  for (const [tag] of html.matchAll(/<\w+\b[^>]*>/g)) {
    const keyed = (tag.match(/ data-attr="([^":]+):([^"]+)"/) || []).slice(1);
    for (const [, name, text] of tag.matchAll(/ (placeholder|aria-label|title|alt)="([^"]+)"/g)) {
      if (keyed[0] === name) use(keyed[1], text, page);
      else if (!FINE.has(text) && !/ data-paper=/.test(tag)) problems.push(`${page}: ${name}="${text}" has no key (add data-attr="${name}:…")`);
    }
  }
  if (/ data-t=/.test(html)) problems.push(`${page}: a data-t element couldn't be read`);
  for (const bit of html.replace(/<head>[\s\S]*<\/head>/, '').split(/<[^>]*>/)) {
    const text = bit.replace(/&\w+;/g, ' ').trim();
    if (/\p{L}/u.test(text) && !FINE.has(text)) problems.push(`${page}: "${text}" has no key (add data-t="…")`);
  }
}
for (const script of SCRIPTS) {
  const code = read(script).replace(/^\s*\/\/.*$/gm, '');
  const calls = (code.match(/\bLang\.t\(/g) || []).length;
  const good = [...code.matchAll(/\bLang\.t\('([^']+)', '((?:[^'\\]|\\.)*)'/g)];
  if (good.length !== calls) problems.push(`${script}: write Lang.t('key', 'English') with plain quoted words, so this check can read them`);
  for (const [, key, text] of good) use(key, text.replace(/\\(.)/g, '$1'), script);
}
global.window = {};
require('./flowers.js');
for (const [name, meaning] of Object.entries(window.Bouquet.meanings)) use('flower:' + name, `${name} = ${meaning}`, 'flowers.js');
for (const { name } of window.Bouquet.papers) use('paper:' + name, name, 'flowers.js');

// ---- the languages, as offered in the menu
const codes = [...read('lang.js').match(/const NAMES = \{([^}]*)\}/)[1].matchAll(/(\w+): '/g)].map((m) => m[1]).filter((c) => c !== 'en');
for (const f of fs.readdirSync(at('lang'))) if (![...codes, 'en'].includes(f.replace('.json', ''))) problems.push(`lang/${f} isn't a language in the menu (NAMES in lang.js)`);
for (const c of [...codes, 'en']) if (!fs.existsSync(at('flags', c + '.svg'))) problems.push(`flags/${c}.svg is missing`);
const langs = Object.fromEntries(codes.map((c) => [c, json(`lang/${c}.json`) || {}]));
const from = json('lang/en.json') || {};
const marks = (s) => (s.match(/\{\w+\}|<[^>]*>| = /g) || []).sort().join(' ');
const wrong = (key, text) => typeof text !== 'string' || !text.trim() ? 'is missing' : marks(text) !== marks(english[key]) ? `should have the same ${marks(english[key]) || 'plain text (no {…} or <…>)'} as the English` : null;
const save = () => {
  const tidy = (o) => Object.fromEntries(Object.keys(english).filter((k) => k in o).map((k) => [k, o[k]]));
  for (const c of codes) write(`lang/${c}.json`, tidy(langs[c]));
  write('lang/en.json', tidy(from));
};

const command = process.argv[2];
if (command === 'save') {
  const todo = json('todo.json');
  if (!todo) { console.error('There is no todo.json. "node translations.js todo" makes one.'); process.exit(1); }
  const bad = [];
  for (const [key, { english: text, ...given }] of Object.entries(todo)) {
    if (english[key] !== text) { bad.push(`"${key}" changed again since todo.json was made`); continue; }
    delete given.was;
    const stale = from[key] !== english[key]; // then every language needs new words
    for (const c of codes) {
      if (!(c in given) && !stale) continue;
      const w = wrong(key, given[c]);
      if (w) bad.push(`${c} "${key}" ${w}`); else langs[c][key] = given[c];
    }
    from[key] = english[key];
  }
  if (bad.length) { console.error('Nothing saved:\n  ' + bad.join('\n  ')); process.exit(1); }
  save();
  fs.unlinkSync(at('todo.json'));
}

// ---- compare
const todo = {};
for (const key of Object.keys(english)) {
  const stale = from[key] !== english[key];
  if (stale) problems.push(key in from ? `The English of "${key}" changed\n      from: ${from[key]}\n      to:   ${english[key]}` : `"${key}" is new and not translated: ${english[key]}`);
  for (const c of codes) {
    const w = stale ? 'stale' : wrong(key, langs[c][key]);
    if (!w) continue;
    if (!stale) problems.push(`${c} "${key}" ${w}`);
    todo[key] = todo[key] || { english: english[key], ...(stale && key in from ? { was: from[key] } : {}) };
    todo[key][c] = '';
  }
}
const unused = [...new Set([from, ...Object.values(langs)].flatMap(Object.keys))].filter((k) => !(k in english));
if (command === 'todo') {
  if (Object.keys(todo).length) { write('todo.json', todo); console.log(`todo.json: ${Object.keys(todo).length} to translate. Fill it in, then: node translations.js save`); } else console.log('Nothing to translate.');
} else if (problems.length) {
  console.error(`The translations need work:\n  - ${problems.join('\n  - ')}\n"node translations.js todo" lists what to translate.`);
  process.exitCode = 1;
} else {
  if (unused.length) { save(); console.log(`Removed ${unused.length} unused: ${unused.join(', ')}`); }
  console.log(`${Object.keys(english).length} texts, all translated into ${codes.length} languages.`);
}
