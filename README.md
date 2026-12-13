# Flowershop

Write a message, get a link. The link opens a bouquet that is drawn from a fingerprint (SHA-256) of the words, so every message has its own flowers and the words themselves never leave the sender's browser.

- `index.html`, `app.js` — the compose page and the bouquet page (`/<code>`)
- `flowers.js` — the bouquet engine: `Bouquet.render(code)` returns an SVG
- `vercel.json` — sends every path to `index.html`

It is a static site with no build step. Any host works as long as unknown paths fall back to `index.html`.
