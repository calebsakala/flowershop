# Flowershop

Write a message, get a link. The link opens a bouquet drawn from a fingerprint of the words, and the recipient taps it to read the note.

- `index.html`, `app.js`: the compose page and the bouquet page (`/<code>`)
- `flowers.js`: the bouquet engine. `Bouquet.render(code)` returns an SVG.
- `live/`: the realistic style, drawn live over the pictures (see below)
- `alive.js`: the living bouquet. Flowers lean away from the pointer, and a click ruffles them.
- `blender/flowers.py`: builds every flower procedurally in Blender and renders it to `assets/`
- `privacy.html`: the privacy page, at `/privacy`. From the footer it slides up as a sheet instead (`sheet.js` reads the words from this file). Keep it true when anything about messages, links or visit counts changes
- `bouquet.html`: what bouquet links open. A copy of `index.html` with its own preview card, written by `node cards.js`; run that after every change to `index.html`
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
