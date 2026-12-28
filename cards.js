// node cards.js: writes the pages that bouquet links open: bouquet.html, and cards/<code>.html
// for links made in another language. Each is index.html with another preview card, because
// chat apps read the card from the page file itself. The card speaks the sender's language;
// the page is then shown in the reader's. Every deploy runs this (see vercel.json), and
// cards/ is made there, not kept in git. Run it to see links work on your own computer.
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
const index = fs.readFileSync(at('index.html'), 'utf8');
const make = (Lang) => {
  const card = {
    'og:title': Lang.t('card', 'A bouquet for you'),
    'og:description': Lang.t('cardText', 'I wrote you something. Tap to read it.'),
  };
  let page = index;
  for (const [name, text] of Object.entries(card)) {
    const tag = new RegExp(`(<meta property="${name}" content=")[^"]*(">)`, 'g');
    if ((page.match(tag) || []).length !== 1) throw new Error(`index.html should have one ${name}`);
    page = page.replace(tag, (all, a, b) => a + text.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + b);
  }
  return page.replace('<!doctype html>\n', '<!doctype html>\n<!-- made from index.html by cards.js: change that one instead -->\n');
};
fs.writeFileSync(at('bouquet.html'), make({ t: (key, english) => english }));
fs.rmSync(at('cards'), { recursive: true, force: true });
fs.mkdirSync(at('cards'));
const codes = fs.readdirSync(at('lang')).map((f) => f.replace('.json', '')).filter((c) => c !== 'en');
for (const c of codes) {
  const words = JSON.parse(fs.readFileSync(at('lang', c + '.json'), 'utf8'));
  fs.writeFileSync(at('cards', c + '.html'), make({ t: (key) => words[key] }));
}
console.log(`bouquet.html and ${codes.length} cards`);
