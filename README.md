# Flowershop

Write a message, get a link. The link opens a bouquet drawn from a fingerprint of the words, and the recipient taps it to read the note.

- `index.html`, `app.js`: the compose page and the bouquet page (`/<code>`)
- `flowers.js`: the bouquet engine. `Bouquet.render(code)` returns an SVG.
- `live/`: the realistic style, drawn live over the pictures (see below)
- `garden.js`: the writing page on wide screens, a letter in a garden that grows as you write. Its flowers have nothing to do with the bouquet. The fold in the paper is the end of the message: words never cross it. Once the bouquet is made, a click on it (not a drag) shows the sender their note as the other person will see it. Phones have the letter without the garden, and it grows with the message so that only the page scrolls. Keep every field there at 16px or more, or iPhones zoom in on it
- `alive.js`: the living bouquet. Flowers lean away from the pointer, and a click ruffles them.
- `blender/flowers.py`: builds every flower procedurally in Blender and renders it to `assets/`
- `privacy.html`: the privacy page, at `/privacy`. From the footer it slides up as a sheet instead (`sheet.js` reads the words from this file). Keep it true when anything about messages, links or visit counts changes
- `bouquet.html`: what bouquet links open. A copy of `index.html` with its own preview card, written by `node cards.js`; run that after every change to `index.html`
- `lang.js`, `lang/`: the site in 31 languages. It opens in the browser's language, and the button at the top right changes it. Links made in another language start with it (`/hu/<code>`), so their preview card is in the sender's language while the page is in the reader's. `cards.js` writes those pages to `cards/` on each deploy
- `flags/`: the flags in the language list, one per language, from flag-icons (MIT, see `flags/LICENSE`). Kept here so that no other server sees who visits. Arabic has the Arab League's; Spain's is the plain one without the arms; Persian's is the lion and sun flag, drawn for this site and not from flag-icons
- `translations.js`: checks the translations, see below
- `vercel.json`: sends every path to `bouquet.html`, except `/` and `/reply` (writing one back; the name is after the `#`), which open `index.html`, and `/privacy`

It is a static site with no build step. Any host works as long as unknown paths fall back to `bouquet.html`.

## Links

`/<code>#<words>` or `/<code>#<words>.<name>`

- **code:** `AAA`, then a 12-character SHA-256 fingerprint of the words. The whole bouquet (palette, flowers, arrangement) is drawn from a random sequence seeded by the code, so the choice is the same in every language. Two older kinds of link still open their original bouquets: 12-character codes (before more flowers were added), and 15-character codes whose first 3 characters were chosen from English keywords in the message (a theme, a named flower, a colour wish). `flowers.js` still reads those characters. Adding a kind to `KINDS` changes which flowers every 15-character code draws: that happened once, on 26 December 2026, when iris, daffodil, forget-me-not, marigold, hibiscus, lotus, hyacinth and cherry blossom joined. To add more without that, leave the new kinds out of `draw()` unless the code starts with a new first character.
- **words:** the message after the `#`: compressed (deflate with a fixed list of common words in `app.js`, via the vendored fflate in `vendor/fflate/`) and marked with a leading `~`, or plain base64url when that is shorter (as it is for a word or two, and in all older links). The word list must never change, or links already sent would stop unpacking. Browsers never send the `#` part to a server. The page only shows the words if they match the code. The sender can leave them out and send only the flowers.
- **name:** optional. The sender's name, base64url-encoded, after the words and a `.` (`#<words>.<name>`; base64url has no `.`, so older links read as before). It is written on a gift tag tied to the ribbon, in a layer over the picture, and the recipient sees "<name> left you a note" instead of "Someone". It is not part of the fingerprint, so it never changes the bouquet.

## Visit counts

`visits.js` counts visits with Vercel Web Analytics. Vercel's script reports the full address, including the part after the `#`, which here holds the message. `visits.js` swaps every address for a plain one before anything is sent: `/` (writing), `/made` (a bouquet was made), `/bouquet` (opened one), `/reply` (writing one back) and `/reply/made`. In the Vercel dashboard these show up as pages. Don't replace it with Vercel's standard snippet or package without the same `beforeSend`.

## Flowers

There are 36 kinds: irises, hyacinths, forget-me-nots, daffodils, cherry blossom, marigolds, hibiscus, lotus, roses, peonies, dahlias, sunflowers, lilies, hydrangeas, king proteas, chrysanthemums, ranunculus, anemones, poppies, daisies, cosmos, tulips, spray roses, gerberas, carnations, lisianthus, alstroemeria, zinnias, scabiosa, orchids, calla lilies, lavender, delphinium, stock, snapdragons and gladioli. Each has its natural colour range and its meaning in the language of flowers. The meanings are shown on the note.

Every flower is generated from code in Blender (no hand modelling). Petals (`<flower>-<n>.webp`) render without a colour of their own: the red, green and blue channels hold the same petal in a pale, a middling and a strong pigment, light shining through and bouncing between the petals included. An SVG filter in `flowers.js` (`tintFilter`) works out from those three what the petal looks like in any colour of the palette and grades it (`LIGHT`, `VIVID`, `PRINT`), so a red rose gets the deep heart a red rose has and a cream one stays luminous. `PIGMENTS` and `PACK` must be the same in `blender/flowers.py` and `flowers.js`. Parts with their own colour, such as centres, stamens and stems, go in a separate layer (`<flower>-<n>-k.webp`). Add `?flat` to the URL for the original hand-drawn SVG flowers.

Flowers seen from above also have three-quarter views (`<flower>-t<d>-<n>.webp`): the same flower tipped over to face one of five directions, under the same light. `flowers.js` gives these to the heads around the edge of the bouquet, so they turn outward as they do in a real bunch. Which view a head gets depends only on where it sits, so links keep their bouquets. A few extra sprigs of greenery fill the gaps in front of the stems; they have a random generator of their own (`fill:<code>`), for the same reason.

`blender/wrap.py` renders the rest: the creased paper wrap and tissue, the satin ribbon, the stem ends (`wrap-*-<n>.webp`, the size of the whole canvas) and the greenery (`sprig-*-<n>.webp`).

```
pip install bpy pillow                # Blender as a Python module (bpy 5.x needs Python 3.13)
python blender/flowers.py             # every flower, on the CPU (hours)
python blender/flowers.py rose daisy  # just some
PREVIEW=1 python blender/flowers.py   # quick low-res check, one variant each
python blender/wrap.py                # wrap, ribbon, stems, greenery
```

To render on a GPU, run the scripts inside a Blender binary instead (Pillow installed where Blender's Python can find it):

```
pip install --target ./pylib pillow
PYTHONPATH=./pylib DEVICE=GPU blender -b --python-use-system-env --python blender/flowers.py -- rose daisy
```

Other settings (`SIZE`, `SAMPLES`, `VIEWS`, `THREADS`, `OUT_DIR`, `RAW_DIR`, `GPU_TYPE`) are described at the top of each script.

## Two styles

The sender picks a style, how many flowers (Fewer, Usual, More) and the paper (matched to the flowers, or one of five colours in `PAPERS` in `flowers.js`) on the compose page, and all three travel inside the code: the usual Realistic bouquet has a 15-character code; any other choice adds a 16th character, worked out from the other 15 and the choices (`optionMark` in `app.js`), so it looks like part of the code. Fewer hides about half the supporting blooms; More tucks 6 to 8 extra ones around the edge. Both use a random generator of their own (`size:<code>` in `flowers.js`), so the usual bouquet for a code never changes. Links of the form `/ink/<code>`, used briefly, still open in Ink.

Ink draws the same arrangement live with three.js (`3d.js`; three.js is vendored in `vendor/three/`, so there is still no build step): one light, so the heads shade each other, and an inked look (flat bands of colour, lines where surfaces meet, paper grain). The pointer turns the bouquet. Its code and the models in `models/` are fetched only for ink links, behind a small loading flower. The models come from the same builders as the renders:

```
blender -b --python blender/export.py -- [rose wrap fern ...]
```

If WebGL is missing or the models fail to load, an Ink link shows the rendered pictures instead. `/3d.html?c=<code>` shows the ink drawing on its own.

## The realistic style, live

Realistic bouquets are drawn live as one three.js scene (`live/live.js`), so flowers shade and light each other. Heads, spikes and greenery stand exactly where `flowers.js` puts them. While the bouquet opens or is dragged, each frame is drawn from four lights with blurred shadows. At rest the page draws it again and again, every time lit from another point of the window, the sky or the sun behind, with its own shadow map, and averages the drawings: soft shadows, light through petals, smooth edges and a little depth of field. Then it stops, so a resting bouquet uses no power. It runs entirely in the browser; there is no server.

The pictures in `assets/` are still loaded underneath and show instead if WebGL 2 is missing, the drawing fails, or the models are slow to arrive. Add `?pictures` to a link to see only them. `?flat` and Ink are unchanged.

`blender/live.py` builds the models (`live/models/`, about 5 MB for all of them; a page fetches only the kinds it needs). It reuses builders from `flowers.py` and `wrap.py` and has its own for the flowers that needed more shape. The file format is described at the top. No rendering is involved:

    python blender/live.py                # everything, under a minute
    python blender/live.py rose wrap      # just these

A new kind of flower needs a line in `FLOWERS` in `blender/live.py` and, if it has more than one model, in `VARIANTS` in `live/live.js`. `/live/index.html?c=<code>&size=many&paper=1` shows one bouquet on its own.

## Checks

The hand-drawn style (`?flat`) must never change, and neither may the layout of any existing link. Before committing a change to `flowers.js`, compare it with the previous version over a few hundred codes:

```
git show HEAD:flowers.js > /tmp/old.js && node test/regress.js /tmp/old.js flowers.js 400
```

## Translations

The English lives where it is used: `data-t="key"` and `data-attr="name:key"` in the pages, `Lang.t('key', 'English')` in the scripts, and flower names and meanings in `flowers.js`. **When any English changes, or new English is added, translate it into all 30 other languages in the same change:**

1. `node translations.js todo` writes `todo.json` with everything that needs translating
2. fill in every language
3. `node translations.js save`, then `node cards.js`

Every deploy runs `node translations.js` first and fails if the English has changed since it was translated, a language lacks a text, a translation lost a `{name}` or a link, or a page shows text with no key. Texts nothing uses any more are removed by themselves. Don't edit `lang/en.json` by hand: it records which English the translations were made from. Fixing the wording of one language is a plain edit in `lang/<code>.json`.

**Flower meanings are local, not translated.** The `flower:` lines give what a flower means to people who speak that language, from their own flower language and customs, so they often differ from the English. Chrysanthemums are "joy" in English but stand on graves in Hungary, Poland, France, Italy and elsewhere, so there they are a love that doesn't fade. Every meaning should be true there and still nice to receive; if there is no local one, translate the English.
