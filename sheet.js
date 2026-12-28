// Sheets that slide up over the page you are on, so nothing you have typed goes away:
// the privacy page, how this works, and the list of languages. The privacy words come from privacy.html,
// which stays a page of its own at /privacy: for its address, for new tabs, and if
// anything here fails.
(() => {
  if (!window.HTMLDialogElement) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const sheets = {};

  // name: what the back button knows it by; say: puts its words in, again whenever the language changes
  const make = (name, say) => {
    const sheet = document.createElement('dialog');
    let closing;
    sheet.className = 'sheet ' + name;
    sheet.innerHTML = '<div class="panel"><div class="grip"><i></i><button type="button" aria-label="Close"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><div class="text" tabindex="-1"></div></div>';
    const panel = sheet.firstChild, text = panel.lastChild;
    const words = () => { sheet.querySelector('button').setAttribute('aria-label', Lang.t('close', 'Close')); say(sheet, text); };
    words();
    Lang.onChange(words);
    document.body.append(sheet);
    const leave = () => history.state?.sheet ? history.back() : close();
    sheet.querySelector('button').addEventListener('click', leave);
    sheet.addEventListener('click', (e) => e.target === sheet && leave());
    sheet.addEventListener('cancel', (e) => { e.preventDefault(); leave(); });
    // the page underneath stays put
    sheet.addEventListener('wheel', (e) => panel.contains(e.target) || e.preventDefault(), { passive: false });

    // pull it down by its top edge to put it away
    const grip = panel.firstChild;
    let from = null, by = 0, at = 0;
    grip.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button') || closing) return;
      from = e.clientY; by = 0; at = e.timeStamp;
      grip.setPointerCapture(e.pointerId);
      panel.style.transition = 'none';
    });
    grip.addEventListener('pointermove', (e) => {
      if (from === null) return;
      by = Math.max(0, e.clientY - from);
      panel.style.transform = `translateY(${by}px)`;
    });
    const drop = (e) => {
      if (from === null) return;
      from = null;
      panel.style.transition = panel.style.transform = '';
      if (by > 110 || (by > 30 && by / (e.timeStamp - at) > 0.5)) leave();
    };
    grip.addEventListener('pointerup', drop);
    grip.addEventListener('pointercancel', drop);

    const open = () => {
      clearTimeout(closing); closing = null;
      if (!sheet.open) sheet.showModal();
      text.focus({ preventScroll: true }); // the words, not a ring round the X
      text.scrollTop = 0;
      sheet.offsetHeight; // start from below, then slide
      sheet.classList.add('up');
    };
    const close = () => {
      if (!sheet.open || closing) return;
      sheet.classList.remove('up');
      closing = setTimeout(() => { closing = null; sheet.close(); }, calm.matches ? 0 : 380);
    };
    const show = () => {
      if (sheet.classList.contains('up')) return;
      history.pushState({ sheet: name }, ''); // so the back button puts it away
      open();
    };
    return (sheets[name] = { open, close, leave, show });
  };
  addEventListener('popstate', (e) => { for (const name in sheets) e.state?.sheet === name ? sheets[name].open() : sheets[name].close(); });

  // ---- privacy
  const link = document.querySelector('.by a[href="/privacy"]');
  let page;
  const load = () => (page ||= fetch('/privacy.html').then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.text();
  }).then((html) => {
    const words = new DOMParser().parseFromString(html, 'text/html').querySelector('main');
    words.querySelector('.back').remove();
    return words;
  }).catch((e) => { page = null; throw e; }));
  for (const e of ['pointerenter', 'touchstart', 'focus']) link.addEventListener(e, () => load().catch(() => {}), { once: true, passive: true });
  link.addEventListener('click', async (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    try {
      const words = await load();
      (sheets.privacy || make('privacy', (sheet, text) => {
        text.append(...words.childNodes);
        Lang.apply(text);
        sheet.setAttribute('aria-label', Lang.t('privacy', 'Privacy'));
      })).show();
    } catch { location.href = link.href; }
  });

  // ---- how this works, from the foot of the writing page
  document.getElementById('works').addEventListener('click', () => (sheets.works || make('works', (sheet, text) => {
    const name = Lang.t('works', 'How this works');
    text.innerHTML = `<h1>${name}</h1><ol><li>${Lang.t('works:write', '<strong>Write your message.</strong> Every word shapes the bouquet.')}</li>`
      + `<li>${Lang.t('works:send', '<strong>Send the link.</strong> Copy it, or send it on WhatsApp, Telegram or email.')}</li>`
      + `<li>${Lang.t('works:open', '<strong>They tap the flowers.</strong> Your note unfolds.')}</li></ol>`
      + `<p>${Lang.t('works:private', 'Your message is never stored. It travels inside the link.')}</p>`;
    sheet.setAttribute('aria-label', name);
  })).show());

  // ---- languages: the button at the top says the code, the sheet lists them all
  const button = document.getElementById('language');
  const code = () => { button.lastElementChild.textContent = Lang.code; };
  code();
  Lang.onChange(code);
  button.addEventListener('click', () => (sheets.languages || make('languages', (sheet, text) => {
    if (!text.firstChild) {
      text.innerHTML = '<h1></h1><div class="codes">' + Object.entries(Lang.names).sort().map(([c, n]) => `<button type="button" data-code="${c}"><b><img src="/flags/${c}.svg" alt="" width="20" height="15">${c}</b><span lang="${c}" dir="auto">${n}</span></button>`).join('') + '</div>';
      text.addEventListener('click', async (e) => {
        const to = e.target.closest('[data-code]');
        if (!to) return;
        await Lang.choose(to.dataset.code);
        sheets.languages.leave();
        if (e.detail) setTimeout(() => button.blur(), 400); // picked by hand: no focus ring left on the button
      });
    }
    text.firstChild.textContent = Lang.t('language', 'Language');
    sheet.setAttribute('aria-label', Lang.t('language', 'Language'));
    for (const b of text.querySelectorAll('[data-code]')) b.setAttribute('aria-pressed', b.dataset.code === Lang.code);
  })).show());
})();
