(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  // message -> short code: first 9 bytes of SHA-256, as 12 url-safe characters
  async function codeFor(message) {
    const data = new TextEncoder().encode(message.trim().replace(/\s+/g, ' '));
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    let out = '';
    for (let i = 0; i < 9; i += 3) {
      const n = (hash[i] << 16) | (hash[i + 1] << 8) | hash[i + 2];
      out += ALPHABET[n >> 18] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[n & 63];
    }
    return out;
  }

  // ?3d swaps in the Blender-rendered flower heads (assets/, see blender/)
  const rendered = new URLSearchParams(location.search).has('3d');

  function show(target, code) {
    const b = Bouquet.render(code, { rendered });
    target.innerHTML = b.svg;
    // restart the entrance animation
    target.style.animation = 'none';
    void target.offsetWidth;
    target.style.animation = '';
    document.body.style.setProperty('--bg', b.bg);
    document.body.classList.toggle('dark', b.dark);
    return b;
  }

  function sentence(names) {
    const s = names.length > 1 ? names.slice(0, -1).join(', ') + ' & ' + names[names.length - 1] : names[0];
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  const code = decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, '')) || location.hash.slice(1);

  if (code && code !== 'index.html') {
    // someone opened a bouquet link
    $('view').hidden = false;
    const b = show($('stage'), code);
    $('names').textContent = sentence(b.names);
    document.title = 'A bouquet for you';
  } else {
    $('compose').hidden = false;
    const msg = $('msg');
    let timer, latest = 0;
    const update = async () => {
      const text = msg.value.trim();
      const mine = ++latest;
      if (!text) {
        $('linkrow').hidden = true;
        return;
      }
      const c = await codeFor(text);
      if (mine !== latest) return;
      show($('preview'), c);
      $('link').textContent = location.origin + '/' + c;
      $('linkrow').hidden = false;
      $('copy').textContent = 'Copy link';
    };
    msg.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(update, 350);
    });
    $('copy').addEventListener('click', async () => {
      const url = $('link').textContent;
      try {
        await navigator.clipboard.writeText(url);
        $('copy').textContent = 'Copied';
      } catch (e) {
        prompt('Copy this link', url);
      }
    });
  }
})();
