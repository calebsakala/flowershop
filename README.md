# Flowershop

Write a message, get a link. The link opens a bouquet chosen by the words, and the recipient taps it to unfold the note.

- `index.html`, `app.js`: the compose page and the bouquet page (`/<code>`)
- `flowers.js`: the bouquet engine. `Bouquet.render(code)` returns an SVG.
- `alive.js`: the living bouquet. Flowers lean away from the pointer, and a click ruffles them.
- `blender/flowers.py`: builds every flower procedurally in Blender and renders it to `assets/`
- `vercel.json`: sends every path to `index.html`

It is a static site with no build step. Any host works as long as unknown paths fall back to `index.html`.

## Links

`/<code>#<words>`

- **code:** 3 characters the words choose, then a 12-character SHA-256 fingerprint of the words. The 3 characters are a theme (love, thanks, sorry, celebrate, sympathy and so on), a featured flower (name one, or use its emoji) and a colour wish. Links made before the 3 characters were added have 12-character codes and keep their original bouquets.
- **words:** the message, base64url-encoded, after the `#`. Browsers never send the `#` part to a server. The page only shows the words if they match the code. The sender can leave them out and send only the flowers.

## Flowers

There are 27 kinds: roses, peonies, dahlias, sunflowers, lilies, hydrangeas, king proteas, chrysanthemums, ranunculus, anemones, poppies, daisies, cosmos, tulips, spray roses, gerberas, carnations, lisianthus, alstroemeria, zinnias, scabiosa, orchids, calla lilies, lavender, delphinium, stock, snapdragons and gladioli. Each has its natural colour range and its meaning in the language of flowers. The meanings are shown on the note.

Every flower is generated from code in Blender (no hand modelling). Petals render in neutral grey (`<flower>-<n>.webp`) and are recoloured to the bouquet's palette with an SVG gradient-map filter. Parts with their own colour, such as centres, stamens and stems, go in a separate layer (`<flower>-<n>-k.webp`). Add `?flat` to the URL for the original hand-drawn SVG flowers.

```
pip install bpy pillow                # Blender as a Python module (bpy 5.x needs Python 3.13)
python blender/flowers.py             # everything (~1.5 h on 4 CPU cores)
python blender/flowers.py rose daisy  # just some
PREVIEW=1 python blender/flowers.py   # quick low-res check, one variant each
```
