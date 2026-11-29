(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  function initGallery(root) {
    const tabs = $$('[role="tab"]', root);
    const select = (tab, focus) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', on);
        t.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(t.getAttribute('aria-controls'));
        if (!panel) return;
        panel.hidden = !on;
        if (on) {
          const alc = $('.alc', panel);
          if (alc) { alc.classList.remove('fade'); void alc.offsetWidth; alc.classList.add('fade'); }
        }
      });
      if (focus) tab.focus();
    };
    tabs.forEach((t, i) => {
      t.tabIndex = t.getAttribute('aria-selected') === 'true' ? 0 : -1;
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length], true); }
        if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true); }
        if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
      });
    });
  }

  function initTriptych(tri) {
    const line = () => {
      const w = $('.lg .win', tri);
      if (w) tri.style.setProperty('--line', w.offsetHeight / 2 + 'px');
    };
    line();
    addEventListener('resize', line);
    $$('img', tri).forEach((img) => img.complete || img.addEventListener('load', line));
  }

  function initProductForm(form) {
    const btn = $('button[name="add"]', form);
    form.addEventListener('change', (e) => {
      if (e.target.name !== 'id' || !btn) return;
      btn.disabled = e.target.disabled;
    });
  }

  function initDrawer() {
    const btn = $('.menu-btn');
    const drawer = $('#drawer');
    if (!btn || !drawer) return;
    const toggle = (open) => { drawer.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); };
    btn.addEventListener('click', () => toggle(true));
    $('.close', drawer).addEventListener('click', () => toggle(false));
    drawer.addEventListener('click', (e) => { if (e.target.tagName === 'A') toggle(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggle(false); });
  }

  const start = () => {
    $$('[data-lamp-gallery]').forEach(initGallery);
    $$('[data-tri]').forEach(initTriptych);
    $$('[data-product-form]').forEach(initProductForm);
    initDrawer();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  document.addEventListener('shopify:section:load', (e) => {
    $$('[data-lamp-gallery]', e.target).forEach(initGallery);
    $$('[data-tri]', e.target).forEach(initTriptych);
    $$('[data-product-form]', e.target).forEach(initProductForm);
  });
  document.addEventListener('shopify:block:select', (e) => {
    if (e.target.matches('[role="tab"]')) e.target.click();
  });
})();
