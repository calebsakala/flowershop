// Counts visits with Vercel Web Analytics, without ever telling it what a bouquet says.
// Its script reports the whole address of the page, and here the words and the
// sender's name are in that address, after the '#'. So every address is swapped for one of two
// plain ones before anything is sent, and the script is only loaded once that is in place.
// Don't replace this with Vercel's own snippet: that would send people's messages.
(() => {
  if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  const opened = location.pathname.replace(/^\/(index\.html)?/, '') || location.hash.slice(1);
  const url = location.origin + (opened ? '/bouquet' : '/');
  window.vaq = [['beforeSend', (event) => ({ type: event.type, url })]];
  window.va = (...args) => window.vaq.push(args);
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.async = true;
  document.head.append(script);
})();
