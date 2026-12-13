# Flowershop

Write a message, get a link. The link opens a bouquet drawn from a fingerprint of the words, and the recipient taps it to unfold the note.

- `index.html`, `app.js`: the compose page and the bouquet page (`/<code>`)
- `flowers.js`: the bouquet engine. `Bouquet.render(code)` returns an SVG.
- `alive.js`: the living bouquet. Flowers lean away from the pointer, and a click ruffles them.
- `blender/flowers.py`: builds every flower procedurally in Blender and renders it to `assets/`
- `vercel.json`: sends every path to `index.html`

It is a static site with no build step. Any host works as long as unknown paths fall back to `index.html`.

## Links

`/<code>#<words>`

- **code:** `AAA`, then a 12-character SHA-256 fingerprint of the words. The whole bouquet (palette, flowers, arrangement) is drawn from a random sequence seeded by the code, so the choice is the same in every language. Two older kinds of link still open their original bouquets: 12-character codes (before more flowers were added), and 15-character codes whose first 3 characters were chosen from English keywords in the message (a theme, a named flower, a colour wish). `flowers.js` still reads those characters.
- **words:** the message, base64url-encoded, after the `#`. Browsers never send the `#` part to a server. The page only shows the words if they match the code. The sender can leave them out and send only the flowers.

## Flowers

There are 27 kinds: roses, peonies, dahlias, sunflowers, lilies, hydrangeas, king proteas, chrysanthemums, ranunculus, anemones, poppies, daisies, cosmos, tulips, spray roses, gerberas, carnations, lisianthus, alstroemeria, zinnias, scabiosa, orchids, calla lilies, lavender, delphinium, stock, snapdragons and gladioli. Each has its natural colour range and its meaning in the language of flowers. The meanings are shown on the note.

Every flower is generated from code in Blender (no hand modelling). Petals render in neutral grey (`<flower>-<n>.webp`) and are recoloured to the bouquet's palette with an SVG gradient-map filter. Parts with their own colour, such as centres, stamens and stems, go in a separate layer (`<flower>-<n>-k.webp`). Add `?flat` to the URL for the original hand-drawn SVG flowers.

Flowers seen from above also have three-quarter views (`<flower>-t<d>-<n>.webp`): the same flower tipped over to face one of five directions, under the same light. `flowers.js` gives these to the heads around the edge of the bouquet, so they turn outward as they do in a real bunch. Which view a head gets depends only on where it sits, so links keep their bouquets.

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

Other settings (`SIZE`, `SAMPLES`, `VIEWS`, `OUT_DIR`, `GPU_TYPE`) are described at the top of each script.

## Real-time prototype

`/3d.html?c=<code>` draws the same arrangement live with three.js (vendored in `vendor/three/`, no build step): one light, so the heads shade each other, and an inked look (flat bands of colour, lines where surfaces meet, paper grain). Move the pointer to turn the bouquet. The models in `models/` come from the same builders as the renders:

```
blender -b --python blender/export.py -- [rose wrap fern ...]
```

It is a prototype: no note, no fallback for devices without WebGL, and only one variant of each flower and of the wrap.

## Checks

The hand-drawn style (`?flat`) must never change, and neither may the layout of any existing link. Before committing a change to `flowers.js`, compare it with the previous version over a few hundred codes:

```
git show HEAD:flowers.js > /tmp/old.js && node test/regress.js /tmp/old.js flowers.js 400
```
