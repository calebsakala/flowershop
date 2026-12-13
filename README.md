# Flowershop

Write a message, get a link. The link opens a bouquet that is drawn from a fingerprint (SHA-256) of the words, so every message has its own flowers and the words themselves never leave the sender's browser.

- `index.html`, `app.js` — the compose page and the bouquet page (`/<code>`)
- `flowers.js` — the bouquet engine: `Bouquet.render(code)` returns an SVG
- `vercel.json` — sends every path to `index.html`

It is a static site with no build step. Any host works as long as unknown paths fall back to `index.html`.

## Rendered flowers (experiment)

`blender/rose.py` builds a garden rose procedurally in Blender and renders neutral, grey variants to `assets/rose-*.webp`. With `?3d` in the URL, the engine uses those renders instead of the SVG rose and recolours them to the palette with an SVG gradient-map filter. The rest of the bouquet stays the same.

```
pip install bpy pillow   # Blender as a Python module (needs Python 3.13 for bpy 5.x)
python blender/rose.py   # ~40 s per variant on 4 CPU cores
```
