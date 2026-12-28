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
  let at = page;
  window.vaq = [['beforeSend', (event) => ({ type: event.type, url: location.origin + at })]];
  window.va = (...args) => window.vaq.push(args);
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.async = true;
  let ready = false;
  script.addEventListener('load', () => { ready = true; });
  document.head.append(script);
  // app.js calls this when a bouquet has been made: '/made' or '/reply/made'
  window.counted = (what) => {
    if (!ready) { script.addEventListener('load', () => counted(what), { once: true }); return; }
    at = what;
    window.va('pageview', {}); // reads the address straight away
    at = page;
  };
})();
