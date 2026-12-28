// The privacy page, as a sheet that slides up over the one you are on, so nothing you
// have typed goes away. The words come from privacy.html, which stays a page of its own
// at /privacy: for its address, for new tabs, and if anything here fails.
(() => {
  const link = document.querySelector('.by a[href="/privacy"]');
  if (!link || !window.HTMLDialogElement) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let text, sheet, panel, closing;

  const load = () => (text ||= fetch('/privacy.html').then((r) => {
    if (!r.ok) throw new Error(r.status);
    return r.text();
  }).then((html) => {
    const words = new DOMParser().parseFromString(html, 'text/html').querySelector('main');
    words.querySelector('.back').remove();
    return words;
  }).catch((e) => { text = null; throw e; }));

  const build = (words) => {
    sheet = document.createElement('dialog');
    sheet.className = 'sheet';
    sheet.setAttribute('aria-label', 'Privacy');
    sheet.innerHTML = '<div class="panel"><div class="grip"><i></i><button type="button" aria-label="Close"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div><div class="text" tabindex="-1"></div></div>';
    panel = sheet.firstChild;
    panel.lastChild.append(...words.childNodes);
    const say = () => { Lang.apply(panel); sheet.setAttribute('aria-label', Lang.t('privacy', 'Privacy')); sheet.querySelector('button').setAttribute('aria-label', Lang.t('close', 'Close')); };
    say();
    Lang.onChange(say);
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
  };

  const open = () => {
    clearTimeout(closing); closing = null;
    if (!sheet.open) sheet.showModal();
    panel.lastChild.focus({ preventScroll: true }); // the words, not a ring round the X
    panel.lastChild.scrollTop = 0;
    sheet.offsetHeight; // start from below, then slide
    sheet.classList.add('up');
  };
  const close = () => {
    if (!sheet?.open || closing) return;
    sheet.classList.remove('up');
    closing = setTimeout(() => { closing = null; sheet.close(); }, calm.matches ? 0 : 380);
  };

  for (const e of ['pointerenter', 'touchstart', 'focus']) link.addEventListener(e, () => load().catch(() => {}), { once: true, passive: true });
  link.addEventListener('click', async (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    try {
      const words = await load();
      if (!sheet) build(words);
      if (sheet.classList.contains('up')) return;
      history.pushState({ sheet: true }, ''); // so the back button puts it away
      open();
    } catch { location.href = link.href; }
  });
  addEventListener('popstate', (e) => { if (sheet) e.state?.sheet ? open() : close(); });
})();
