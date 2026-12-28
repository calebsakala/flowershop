// Counts visits with Vercel Web Analytics, without ever telling it what a bouquet says.
// Its script reports the whole address of the page, and here the words and the names are
// in that address, after the '#'. So every address is swapped for one of these plain ones
// before anything is sent, and the script is only loaded once that is in place:
//   /          writing a bouquet            /made         a bouquet was made
//   /reply     writing one back             /reply/made   one was made to send back
//   /bouquet   opening one
// Don't replace this with Vercel's own snippet: that would send people's messages.
(() => {
  if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  const path = location.pathname.replace(/^\/(index\.html)?|\/$/g, '');
  const page = path === 'reply' ? '/reply' : path || location.hash.slice(1) ? '/bouquet' : '/';
  // The first visit is reported on its own; after that only what app.js asks for, since
  // moving between a bouquet and the writing page loads nothing new.
  let at = page;
  window.vaq = [['beforeSend', (event) => {
    if (!at) return null;
    const url = location.origin + at;
    at = null;
    return { type: event.type, url };
  }]];
  window.va = (...args) => window.vaq.push(args);
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.async = true;
  let ready = false;
  script.addEventListener('load', () => { ready = true; });
  document.head.append(script);
  // app.js calls this with '/made' or '/reply/made' when a bouquet has been made, and with
  // '/reply' or '/' when someone goes on from a bouquet to write one
  window.counted = (what) => {
    if (!ready) { script.addEventListener('load', () => counted(what), { once: true }); return; }
    at = what;
    window.va('pageview', {}); // reads it straight away
  };
})();
