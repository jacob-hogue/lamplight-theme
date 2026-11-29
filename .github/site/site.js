(() => {
  const S = window.STORE;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const money = (c) => '$' + (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const plural = (o, n, vars) => (n === 1 ? o.one : o.other).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? '');

  const KEY = 'cart';
  const load = () => {
    try { return (JSON.parse(localStorage.getItem(KEY)) || []).filter((l) => S.variants[l.id]); } catch { return []; }
  };
  const save = (lines) => { try { localStorage.setItem(KEY, JSON.stringify(lines)); } catch {} };
  const showCount = () => {
    const n = load().reduce((a, l) => a + l.q, 0);
    $$('[data-cart-count]').forEach((el) => { el.textContent = n; });
  };

  function add(id) {
    const v = S.variants[id];
    if (!v || !v.available) return;
    const lines = load();
    const line = lines.find((l) => l.id === id);
    if (line) line.q = Math.min(line.q + 1, v.max || 99);
    else lines.push({ id, q: 1 });
    save(lines);
  }

  function renderCart(root, emptyHTML) {
    const lines = load();
    if (!lines.length) { root.innerHTML = emptyHTML; return; }
    const t = S.strings.cart;
    let total = 0;
    const items = lines.map((l) => {
      const v = S.variants[l.id];
      const amount = v.price * l.q;
      total += amount;
      return `<li class="line" data-id="${l.id}">
        <span class="win thumb"><img src="${v.image}" alt="${esc(v.product)}" width="200" height="${Math.round(200 / v.ratio)}" loading="lazy"></span>
        <div class="what"><a href="${v.url}">${esc(v.product)}</a><span>${esc(v.title)}</span><a class="remove" href="#" data-remove>${t.remove}</a></div>
        <label class="qty"><span class="sr-only">${t.quantity}</span><input type="number" name="updates[]" value="${l.q}" min="0" max="${v.max || 99}"></label>
        <span class="amt">${money(amount)}</span>
      </li>`;
    }).join('');
    root.innerHTML = `<form action="${S.cartUrl}" method="post" class="cart-form">
      <ul class="lines">${items}</ul>
      <div class="total"><span>${t.subtotal}</span><b>${money(total)}</b></div>
      <p class="note">${t.taxes}</p>
      <div class="cart-actions"><button class="btn-o" type="submit" name="update">${t.update}</button><button class="btn" type="submit" name="checkout">${t.checkout}</button></div>
    </form>`;
  }

  function initCart() {
    const root = $('.template-cart .cart');
    if (!root) return;
    const emptyHTML = root.innerHTML;
    let busy = false;
    const update = () => {
      if (busy) return;
      busy = true;
      const lines = $$('.line', root).map((li) => {
        const v = S.variants[li.dataset.id];
        const q = Math.max(0, Math.min(parseInt($('input', li).value, 10) || 0, v.max || 99));
        return { id: li.dataset.id, q };
      }).filter((l) => l.q > 0);
      save(lines);
      renderCart(root, emptyHTML);
      showCount();
      busy = false;
    };
    root.addEventListener('click', (e) => {
      if (!e.target.matches('[data-remove]')) return;
      e.preventDefault();
      $('input', e.target.closest('.line')).value = 0;
      update();
    });
    root.addEventListener('change', (e) => { if (e.target.name === 'updates[]') update(); });
    root.addEventListener('submit', (e) => { e.preventDefault(); if (e.submitter?.name !== 'checkout') update(); });
    renderCart(root, emptyHTML);
  }

  function initSearch() {
    const page = $('.template-search');
    if (!page) return;
    const q = (new URLSearchParams(location.search).get('q') || '').trim();
    const input = $('#q');
    if (input) input.value = q;
    const count = $('.count', page);
    const grid = $('main .grid', page);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let n = 0;
    $$('.lamp-niche', grid).forEach((el) => {
      const p = S.products[$('a.work', el)?.getAttribute('href')];
      const hay = p ? (p.title + ' ' + p.collections.join(' ')).toLowerCase() : '';
      const hit = words.length > 0 && words.every((w) => hay.includes(w));
      el.hidden = !hit;
      if (hit) n++;
    });
    if (count) {
      count.hidden = !words.length;
      count.textContent = plural(S.strings.search, n, { count: n, terms: q });
    }
  }

  function initForms() {
    document.addEventListener('submit', (e) => {
      const f = e.target;
      if (f.matches('[data-product-form]')) {
        e.preventDefault();
        const checked = $('input[name="id"]:checked', f);
        if (checked && !checked.disabled) { add(checked.value); location.href = S.cartUrl; }
      } else if (f.id === 'newsletter-form' || f.id === 'contact-form') {
        e.preventDefault();
        if (!f.reportValidity()) return;
        const msg = f.id === 'newsletter-form' ? S.strings.newsletter : S.strings.contact;
        $$(':scope > :not(input[type="hidden"])', f).forEach((el) => el.remove());
        f.insertAdjacentHTML('beforeend', `<p class="ok" role="status">${msg}</p>`);
      }
    });
  }

  const start = () => { initForms(); initCart(); initSearch(); showCount(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  addEventListener('pageshow', showCount);
})();
