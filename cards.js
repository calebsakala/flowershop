// node cards.js: writes bouquet.html, the page a bouquet link opens. It is index.html with
// another preview card, because chat apps read the card from the page file itself.
// Run it after every change to index.html ("node cards.js check" only says if it is due).
const fs = require('fs');
const file = (name) => require('path').join(__dirname, name);
const card = {
  'og:title': 'A bouquet for you',
  'og:description': 'Someone sent you flowers with a note inside. Tap to open it.',
};
let page = fs.readFileSync(file('index.html'), 'utf8');
for (const [name, text] of Object.entries(card)) {
  const tag = new RegExp(`(<meta property="${name}" content=")[^"]*(">)`, 'g');
  if ((page.match(tag) || []).length !== 1) throw new Error(`index.html should have one ${name}`);
  page = page.replace(tag, `$1${text}$2`);
}
page = page.replace('<!doctype html>\n', '<!doctype html>\n<!-- made from index.html by cards.js: change that one instead -->\n');
if (process.argv[2] === 'check') {
  const same = fs.existsSync(file('bouquet.html')) && fs.readFileSync(file('bouquet.html'), 'utf8') === page;
  console.log(same ? 'bouquet.html is up to date' : 'bouquet.html is out of date: run node cards.js');
  process.exitCode = same ? 0 : 1;
} else fs.writeFileSync(file('bouquet.html'), page);
