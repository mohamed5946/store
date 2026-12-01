/* Souqna storefront adapter — thin binding layer between the Souqna
 * shell (storefront/index.html) and the backend in storefront/app.js.
 * It owns NO backend logic: catalog reads, pricing, draft sync and
 * the order transaction all live in app.js and are reached through
 * the window.SouqnaApp bridge. This file only renders the shell's
 * elements from that bridge (categories, grids, product page, cart,
 * checkout form, success screen) and wires the shell's buttons.
 * No demo data, no base64, no prices computed here — every money
 * figure on screen comes from bridge.getPricing() (app.js
 * computePricing / currentPricing). */
(function () {
  'use strict';

  var VIEWS = ['home', 'product', 'cart', 'checkout', 'success'];
  /* Sort labels come from the live store copy (read at call time):
   * the dropdown is rebuilt from these on every buildSortDropdown. */
  function sortOptions() {
    return [
      { id: 'featured', name: ct('sortFeatured') || 'الأكثر شعبية' },
      { id: 'price-asc', name: ct('sortPriceAsc') || 'السعر: من الأقل للأعلى' },
      { id: 'price-desc', name: ct('sortPriceDesc') || 'السعر: من الأعلى للأقل' },
      { id: 'discount', name: ct('sortDiscount') || 'أكبر خصم' },
    ];
  }
  var DELIVERY_GOV_KEY = 'sp-delivery-gov';

  var bridge = null;
  var currentView = 'home';
  var currentProductId = null;
  var currentCategory = 'all';
  var sortMode = 'featured';
  var dealsOnly = false;
  var detailQty = 1;
  var detailAvailability = null;
  var ordering = false;
  var lastCardRect = null;
  var lastCardEl = null;
  var zooming = false;
  var lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  var scrollingUp = false;
  var staggerObserver = null;
  var govEntries = null;
  var readyLogged = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    if (bridge && bridge.esc) return bridge.esc(s);
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (bridge && bridge.money) return bridge.money(n);
    return Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
  }
  function diag(level, event, details) {
    try {
      if (window.SouqnaDiagnostics) window.SouqnaDiagnostics.log(level, event, details);
    } catch (_) {}
  }
  function toast(msg) {
    if (bridge && bridge.toast) { bridge.toast(msg); return; }
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(function () { el.classList.remove('show'); }, 2200);
  }
  /* Store text at call time: the live copy (storeSettings/copy) when
   * loaded, the fixed default otherwise. Never cached at boot. */
  function ct(field, vars) {
    try {
      if (bridge && bridge.copyText) return bridge.copyText(field, vars);
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.__storeCopyText) {
        return window.__storeCopyText(field, vars);
      }
    } catch (_) {}
    return '';
  }
  function toMillis(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') { try { return v.toMillis(); } catch (_) { return 0; } }
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    var t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  function productById(id) {
    if (!bridge) return null;
    return bridge.getProduct(id) || null;
  }
  function categoryName(id) {
    if (id === 'all') return 'كل المنتجات';
    var cats = bridge ? bridge.getCategories() : [];
    var c = cats.find(function (x) { return x.id === id; });
    return c ? c.name : 'كل المنتجات';
  }
  function initialOf(name) {
    return (name || '?').trim().charAt(0);
  }

  /* ---------- views ---------- */
  function showView(name) {
    if (VIEWS.indexOf(name) === -1) return;
    VIEWS.forEach(function (v) {
      var el = $('view-' + v);
      if (el) el.classList.toggle('hidden', v !== name);
    });
    currentView = name;
    try { window.scrollTo(0, 0); } catch (_) {}
  }

  /* ---------- stagger (both directions, replays on re-entry) ---------- */
  /* STAGGER-BEGIN — extracted by test/storefront_souqna_shell_test.js
   * (vm sandbox, DOM stubs); keep this block dependency-free apart
   * from window/document and keep the markers intact. */
  function trackScrollDir() {
    var y = window.scrollY || 0;
    scrollingUp = y < lastScrollY;
    lastScrollY = y;
  }
  function ensureStaggerObserver() {
    if (staggerObserver) return staggerObserver;
    if (!('IntersectionObserver' in window)) return null;
    staggerObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var el = en.target;
        if (en.isIntersecting) {
          el.classList.remove(scrollingUp ? 'from-below' : 'from-above');
          el.classList.add(scrollingUp ? 'from-above' : 'from-below');
          el.classList.add('in');
        } else {
          el.classList.remove('in', 'from-below', 'from-above');
        }
      });
    }, { threshold: 0.12 });
    return staggerObserver;
  }
  function observeStagger(container) {
    if (!container) return;
    var obs = ensureStaggerObserver();
    var items = container.querySelectorAll('.stagger-item');
    items.forEach(function (el, i) {
      el.style.setProperty('--i', String(i));
      if (obs) obs.observe(el);
      else el.classList.add('in');
    });
  }
  /* STAGGER-END */

  /* Discount ratio of one product (0 when not on sale). Shared by
   * the «أكبر خصم» sort and the deals view: biggest discount first. */
  function discountRatio(p) {
    if (p.basePrice == null || Number(p.basePrice) <= Number(p.price)) return 0;
    return (Number(p.basePrice) - Number(p.price)) / Number(p.basePrice);
  }

  /* ---------- catalog ordering: featured first, then newest ---------- */
  function sortForDisplay(list) {
    var out = list.slice();
    if (sortMode === 'price-asc' || sortMode === 'price-desc') return out; // app.js visibleProducts already sorted
    if (sortMode === 'discount') {
      // Biggest discount first (design-file sort option; app.js
      // setSortMode maps it to 'none', so the adapter sorts locally).
      out.sort(function (a, b) { return discountRatio(b) - discountRatio(a); });
      return out;
    }
    if (dealsOnly) {
      // Deals view: biggest discount first (no rating sort exists).
      out.sort(function (a, b) { return discountRatio(b) - discountRatio(a); });
      return out;
    }
    out.sort(function (a, b) {
      var fa = a.featured === true ? 0 : 1;
      var fb = b.featured === true ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return toMillis(b.createdAt) - toMillis(a.createdAt);
    });
    return out;
  }

  /* ---------- product card (design-file markup: article.card) ---------- */
  /* CARD-RENDER-BEGIN — extracted by test/store-copy-1.1.11.test.js
   * (vm sandbox); keep this block self-contained apart from bridge /
   * esc / money / ct / categoryName / initialOf and the markers. */
  function cardHtml(p) {
    var cover = bridge ? bridge.coverUrl(p) : '';
    var pct = bridge ? bridge.salePercent(p) : null;
    var saving = (p.basePrice != null && Number(p.basePrice) > Number(p.price))
      ? (Number(p.basePrice) - Number(p.price)) : 0;
    var out = p.inStock === false;
    var img = cover
      ? '<img src="' + esc(cover) + '" alt="' + esc(p.name) + '" loading="lazy" />'
      : '<span class="no-img-initial" aria-hidden="true">' + esc(initialOf(p.name)) + '</span>';
    /* One unit source: money() already appends it, so no second
     * «جنيه» here (card or detail) and no extra suffix on the old
     * price. Do not touch .card-in / .imgbox overflow for this. */
    var priceRow = '<div class="price-row"><span class="price">' + money(p.price) + '</span>'
      + (p.basePrice != null && Number(p.basePrice) > Number(p.price)
        ? '<span class="old-price">' + money(p.basePrice) + '</span>' : '')
      + '</div>';
    return '<article class="card stagger-item" data-open="' + esc(p.id) + '">'
      + '<div class="card-in">'
      + '<div class="imgbox" data-open="' + esc(p.id) + '">'
      + (pct !== null ? '<span class="discount-badge">' + esc(ct('discountBadge', { pct: pct.toLocaleString('ar-EG') })) + '</span>' : '')
      + (p.featured === true ? '<span class="best-badge">' + esc(ct('featuredBadge')) + '</span>' : '')
      + (out ? '<span class="badge-oos">' + esc(ct('outOfStockBadge')) + '</span>' : '')
      + img
      + '</div>'
      + '<div class="body">'
      + '<span class="cat">' + esc(categoryName(p.categoryId)) + '</span>'
      + '<h3 data-open="' + esc(p.id) + '">' + esc(p.name) + '</h3>'
      + priceRow
      + (saving > 0 ? '<span class="save-line">' + esc(ct('saveLabel', { amount: money(saving) })) + '</span>' : '')
      + (out
        ? '<button class="btn btn-primary btn-block" type="button" disabled>' + esc(ct('outOfStockBadge')) + '</button>'
        : '<button class="btn btn-primary btn-block" type="button" data-add="' + esc(p.id) + '">' + esc(ct('addToCart')) + '</button>')
      + '</div></div></article>';
  }
  /* CARD-RENDER-END */

  /* CATEGORIES-RENDER-BEGIN — extracted by
   * test/store-copy-1.1.11.test.js (vm sandbox); keep this block
   * self-contained apart from $ / bridge / ct / currentCategory and
   * the markers. */
  function renderCategories() {
    var nav = $('catNav');
    if (!nav || !bridge) return;
    /* Only categories with at least one visible product count, from
     * the FULL catalog — never the filtered view (renderHome runs on
     * every category click, so a filtered count would hide every
     * category but the selected one). «الكل» always shows. */
    var all = bridge.getProducts();
    var cats = bridge.getCategories().filter(function (c) {
      return all.some(function (p) { return p.categoryId === c.id && p.inStock !== false; });
    });
    var items = [{ id: 'all', name: ct('allCategories') || 'الكل' }].concat(cats);
    nav.innerHTML = items.map(function (c) {
      return '<button type="button" class="cat-btn' + (currentCategory === c.id ? ' active' : '')
        + '" data-cat="' + esc(c.id) + '">' + esc(c.name) + '</button>';
    }).join('');
  }
  /* CATEGORIES-RENDER-END */

  function renderHome() {
    if (!bridge) return;
    var visible = bridge.getVisibleProducts();
    var list = sortForDisplay(visible);
    var deals = sortForDisplay(visible.filter(function (p) { return bridge.isOnSale(p); }));

    var dealsSection = $('dealsSection');
    var dealsGrid = $('dealsGrid');
    if (dealsGrid) {
      dealsGrid.innerHTML = deals.slice(0, 8).map(cardHtml).join('');
      observeStagger(dealsGrid);
    }
    if (dealsSection) dealsSection.style.display = (dealsOnly || deals.length === 0) ? 'none' : '';

    var shown = dealsOnly
      ? list.filter(function (p) { return bridge.isOnSale(p); })
      : list;
    var grid = $('productGrid');
    if (grid) {
      grid.innerHTML = shown.map(cardHtml).join('');
      observeStagger(grid);
    }
    var noResults = $('noResults');
    if (noResults) noResults.classList.toggle('hidden', shown.length > 0);
    var title = $('gridTitle');
    if (title) {
      var state = bridge.getState();
      var label = dealsOnly ? 'كل العروض'
        : state.searchQuery ? 'نتائج البحث عن «' + state.searchQuery + '»'
        : currentCategory !== 'all' ? categoryName(currentCategory)
        : ct('gridTitleAll') || 'كل المنتجات';
      title.textContent = label + ' (' + shown.length + ')';
    }
    renderCategories();
  }

  function renderCatalog() {
    renderHome();
    if (currentView === 'product' && currentProductId) renderRelated(currentProductId);
    if (currentView === 'cart') renderCartView();
    if (currentView === 'checkout') renderCheckoutSummary();
    applyBrandAndFooter();
    if (!readyLogged) {
      readyLogged = true;
      var st = bridge.getState();
      diag('info', 'catalog_rendered', { products: bridge.getProducts().length, categories: bridge.getCategories().length, preview: st.isPreviewMode });
    }
  }

  /* RELATED-RENDER-BEGIN — extracted by test/store-copy-1.1.11.test.js
   * (vm sandbox); keep this block self-contained apart from $ /
   * bridge / productById / sortForDisplay / cardHtml /
   * observeStagger and the markers. */
  function renderRelated(productId) {
    var grid = $('relatedGrid');
    if (!grid || !bridge) return;
    var section = (typeof grid.closest === 'function') ? grid.closest('section') : null;
    var p = productById(productId);
    if (!p) {
      grid.innerHTML = '';
      if (section) section.classList.add('hidden');
      return;
    }
    var same = bridge.getProducts().filter(function (x) { return x.categoryId === p.categoryId && x.id !== p.id; });
    var others = bridge.getProducts().filter(function (x) { return x.categoryId !== p.categoryId && x.id !== p.id; });
    var rel = sortForDisplay(same.concat(others)).slice(0, 4);
    grid.innerHTML = rel.map(cardHtml).join('');
    observeStagger(grid);
    /* No related products: hide the whole section instead of showing
     * an empty «منتجات قد تعجبك» heading. */
    if (section) section.classList.toggle('hidden', rel.length === 0);
  }
  /* RELATED-RENDER-END */

  /* ---------- product detail + FLIP zoom ---------- */
  /* DETAIL-RENDER-BEGIN — extracted by test/store-copy-1.1.11.test.js
   * (vm sandbox); keep this block self-contained apart from bridge /
   * esc / money / ct / detailAvailability and the markers. */
  function specsHtml(p) {
    var specs = Array.isArray(p.specs) ? p.specs : [];
    var rows = specs.filter(function (s) {
      return s && typeof s === 'object' && (s.label != null || s.value != null);
    }).map(function (s) {
      return '<li><b>' + esc(s.label == null ? '' : s.label) + '</b><span>' + esc(s.value == null ? '' : s.value) + '</span></li>';
    }).join('');
    if (!rows) return '';
    return '<h3 style="margin-top:18px">' + esc(ct('specsTitle')) + '</h3><ul class="specs">' + rows + '</ul>';
  }

  function detailHtml(p) {
    var imgs = bridge ? bridge.productImages(p) : [];
    var main = imgs[0] || '';
    var pct = bridge ? bridge.salePercent(p) : null;
    var saving = (p.basePrice != null && Number(p.basePrice) > Number(p.price))
      ? (Number(p.basePrice) - Number(p.price)) : 0;
    var out = detailAvailability ? detailAvailability.state === 'out'
      : p.inStock === false;
    var availLabel = out ? ct('outOfStockDetail')
      : detailAvailability && detailAvailability.state === 'short'
        ? ct('availableQtyLabel', { qty: detailAvailability.availableQty })
        : ct('inStockLabel');
    var bigImg = main
      ? '<img src="' + esc(main) + '" alt="' + esc(p.name) + '" />'
      : '<span class="no-img-initial" aria-hidden="true">' + esc(initialOf(p.name)) + '</span>';
    return '<div class="detail-grid">'
      + '<div class="bigimg">' + bigImg + '</div>'
      + '<div>'
      + '<h1 style="margin:0 0 8px">' + esc(p.name) + '</h1>'
      + '<div class="rowline"><span class="avail-badge ' + (out ? 'out' : 'in') + '">' + esc(availLabel) + '</span></div>'
      + '<div class="price-row" style="margin:10px 0"><span class="price" style="font-size:1.4rem">' + money(p.price) + '</span>'
      + (p.basePrice != null && Number(p.basePrice) > Number(p.price)
        ? '<span class="old-price">' + money(p.basePrice) + '</span>' : '')
      + (pct !== null ? '<span class="pct-badge">' + pct.toLocaleString('ar-EG') + '٪</span>' : '')
      + '</div>'
      + (saving > 0 ? '<div class="save-line">' + esc(ct('saveLabel', { amount: money(saving) })) + '</div>' : '')
      + (p.description ? '<p style="color:var(--ink2)">' + esc(p.description) + '</p>' : '')
      + specsHtml(p)
      + '</div>'
      + '<aside>'
      + '<div class="rowline">' + esc(ct('codTitle')) + '</div>'
      + '<div class="rowline" style="display:flex; align-items:center; gap:10px">' + esc(ct('qtyLabel')) + ' <span class="qty-ctrl"><button type="button" id="dMinus"' + (out ? ' disabled' : '') + '>−</button><span id="dQty">1</span><button type="button" id="dPlus"' + (out ? ' disabled' : '') + '>+</button></span></div>'
      + '<button class="btn btn-primary btn-block" type="button" id="dAdd" style="margin-top:10px"' + (out ? ' disabled' : '') + '>' + esc(ct('addToCart')) + '</button>'
      + '<button class="btn btn-orange btn-block" type="button" id="dBuy" style="margin-top:8px"' + (out ? ' disabled' : '') + '>' + esc(ct('buyNow')) + '</button>'
      + '<div class="rowline" style="margin-top:10px">' + esc(ct('returnNote')) + '</div>'
      + '</aside>'
      + '</div>';
  }
  /* DETAIL-RENDER-END */

  function renderProductDetail(id) {
    var p = productById(id);
    var host = $('productDetail');
    if (!p || !host) return false;
    detailQty = 1;
    detailAvailability = null;
    host.innerHTML = detailHtml(p);
    renderRelated(id);
    if (bridge && bridge.getAvailability) {
      bridge.getAvailability(id, 1).then(function (av) {
        if (currentProductId !== id) return;
        detailAvailability = av;
        var host2 = $('productDetail');
        if (host2) host2.innerHTML = detailHtml(productById(id));
      }).catch(function () {});
    }
    return true;
  }

  /* ZOOM-FLIP-BEGIN — extracted by test/storefront_souqna_shell_test.js
   * (vm sandbox, DOM stubs); keep this block dependency-free apart
   * from document/matchMedia/requestAnimationFrame/setTimeout and
   * keep the markers intact. `keep` (5th arg, default false) leaves
   * the clone in place when done fires — the zoom-open flow owns
   * the clone's fade + removal itself. */
  function animateClone(fromRect, toRect, cloneNode, done, keep) {
    if (!fromRect || !toRect || !cloneNode) { if (done) done(); return; }
    var reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    cloneNode.classList.add('zoom-clone');
    cloneNode.style.position = 'fixed';
    cloneNode.style.margin = '0';
    cloneNode.style.left = fromRect.left + 'px';
    cloneNode.style.top = fromRect.top + 'px';
    cloneNode.style.width = fromRect.width + 'px';
    cloneNode.style.height = fromRect.height + 'px';
    cloneNode.style.zIndex = '300';
    cloneNode.style.pointerEvents = 'none';
    document.body.appendChild(cloneNode);
    if (reduced) { if (!keep) cloneNode.remove(); if (done) done(); return; }
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        cloneNode.style.left = toRect.left + 'px';
        cloneNode.style.top = toRect.top + 'px';
        cloneNode.style.width = toRect.width + 'px';
        cloneNode.style.height = toRect.height + 'px';
      });
    });
    var finished = false;
    var finish = function () {
      if (finished) return;
      finished = true;
      if (!keep) cloneNode.remove();
      if (done) done();
    };
    cloneNode.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 700);
  }
  /* ZOOM-FLIP-END */

  /* ZOOM-OPEN-BEGIN — extracted by test/storefront_souqna_shell_test.js
   * together with ZOOM-FLIP (the real animateClone); the harness
   * stubs productById / renderProductDetail / showView / bridge /
   * document / window. Keep the markers intact.
   * Choreography is the design file's zoomOpen, verbatim: the CARD
   * (not the image) is cloned, a dark backdrop fades in, the clone
   * grows to a big centred rect (94% wide, 86% tall, capped at
   * 720x640), then the product page opens and the clone fades out.
   * Reduced motion, a missing card, or a zoom already in flight
   * open the product plainly, with no clone. */
  function openProduct(id, cardEl) {
    var p = productById(id);
    if (!p) return;
    currentProductId = id;
    if (bridge && bridge.recordView) bridge.recordView(id);
    var reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!cardEl || zooming || reduce) {
      if (!renderProductDetail(id)) return;
      showView('product');
      return;
    }
    zooming = true;
    var rect = cardEl.getBoundingClientRect();
    var backdrop = document.createElement('div');
    backdrop.className = 'zoom-backdrop';
    document.body.appendChild(backdrop);
    var clone = cardEl.cloneNode(true);
    clone.classList.remove('in', 'from-below', 'from-above');
    var tw = Math.min(window.innerWidth * 0.94, 720);
    var th = Math.min(window.innerHeight * 0.86, 640);
    var toRect = {
      left: (window.innerWidth - tw) / 2,
      top: (window.innerHeight - th) / 2,
      width: tw,
      height: th,
    };
    var cleaned = false;
    var cleanup = function () {
      if (cleaned) return;
      cleaned = true;
      if (clone.remove) clone.remove();
      if (backdrop.remove) backdrop.remove();
      zooming = false;
    };
    requestAnimationFrame(function () { backdrop.classList.add('on'); });
    animateClone(rect, toRect, clone, null, true);
    setTimeout(function () {
      if (!renderProductDetail(id)) { cleanup(); return; }
      showView('product');
      clone.style.opacity = '0';
      backdrop.classList.remove('on');
      setTimeout(cleanup, 260);
    }, 520);
  }
  /* ZOOM-OPEN-END */

  function closeProductToHome() {
    if (!currentProductId || currentView !== 'product') { showView('home'); return; }
    var cardEl = document.querySelector('.card[data-open="' + currentProductId + '"]');
    var detailImg = document.querySelector('#productDetail .bigimg img');
    var fromRect = detailImg ? detailImg.getBoundingClientRect() : null;
    showView('home');
    if (!cardEl || !fromRect) return;
    try { cardEl.scrollIntoView({ block: 'nearest' }); } catch (_) {}
    var toRect = cardEl.getBoundingClientRect();
    var clone = cardEl.cloneNode(true);
    animateClone(fromRect, toRect, clone, null);
    currentProductId = null;
  }

  /* ---------- cart ---------- */
  /* CART-RENDER-BEGIN — extracted by test/store-copy-1.1.11.test.js
   * (vm sandbox); keep this block self-contained apart from $ /
   * bridge / esc / money / ct / initialOf / goToCheckout and the
   * markers. */
  function renderCartView() {
    var panel = $('cartPanel');
    var summary = $('cartSummary');
    if (!bridge) return;
    var lines = bridge.getCartLines();
    var pr = bridge.getPricing();
    if (panel) {
      if (lines.length === 0) {
        panel.innerHTML = '<div class="empty-state"><h3>' + esc(ct('cartEmptyTitle')) + '</h3><p>' + esc(ct('cartEmptyText')) + '</p>'
          + '<button class="btn btn-primary" type="button" data-go="home">' + esc(ct('continueShopping')) + '</button></div>';
      } else {
        panel.innerHTML = lines.map(function (l) {
          var p = l.p;
          var cover = bridge.coverUrl(p);
          var thumb = cover
            ? '<img src="' + esc(cover) + '" alt="" loading="lazy" />'
            : esc(initialOf(p.name));
          var av = bridge.getCartAvailabilitySync ? bridge.getCartAvailabilitySync(p.id) : null;
          var oosLine = !av || av.state === 'ok' ? ''
            : av.state === 'out' ? '<div class="oos-line">' + esc(ct('stockOutLine')) + '</div>'
            : '<div class="oos-line">' + esc(ct('stockOutAvailable', { qty: av.availableQty })) + '</div>';
          /* Quantity buttons lock with the product: no stock means
           * no quantity change, same as the disabled add button. */
          var qtyLocked = p.inStock === false || (av && av.state === 'out');
          return '<div class="cart-line' + (oosLine ? ' oos' : '') + '">'
            + '<div class="cart-thumb">' + thumb + '</div>'
            + '<div><h4>' + esc(p.name) + '</h4>' + oosLine
            + '<div class="qty-actions"><span class="qty-ctrl"><button type="button" data-dec="' + esc(p.id) + '"' + (qtyLocked ? ' disabled' : '') + '>−</button><span>' + l.qty + '</span><button type="button" data-inc="' + esc(p.id) + '"' + (qtyLocked ? ' disabled' : '') + '>+</button></span>'
            + ' <button class="link-btn" type="button" data-remove="' + esc(p.id) + '">' + esc(ct('stockOutRemove')) + '</button></div></div>'
            + '<div class="line-total">' + money(p.price * l.qty) + '</div></div>';
        }).join('');
      }
    }
    if (summary) {
      summary.innerHTML = summaryHtml(pr, true);
      var go = $('goCheckout');
      if (go) {
        /* An empty cart never looks check-out-able: the button stays
         * disabled until the first product lands in the cart. */
        go.disabled = lines.length === 0;
        go.addEventListener('click', goToCheckout);
      }
    }
  }

  function summaryHtml(pr, withCheckoutBtn) {
    var html = '<h3 style="margin-bottom:8px">' + esc(ct('summaryTitle')) + '</h3>';
    if (pr.feeWaived) {
      html += '<div class="ship-progress" style="color:var(--green); font-weight:700">' + esc(ct('freeShipYes')) + '</div>';
    } else if (pr.freeDeliveryThreshold != null && pr.subtotal > 0 && pr.subtotal < pr.freeDeliveryThreshold) {
      var remain = pr.freeDeliveryThreshold - pr.subtotal;
      var pct = Math.round((pr.subtotal / pr.freeDeliveryThreshold) * 100);
      /* The amount and «شحن مجاني» keep the bold emphasis they had
       * in the fixed line; any other stored wording stays plain. */
      var freeShipText = esc(ct('freeShipAdd', { amount: money(remain) }));
      freeShipText = freeShipText.split(esc(money(remain))).join('<b>' + esc(money(remain)) + '</b>');
      freeShipText = freeShipText.split('شحن مجاني').join('<b>شحن مجاني</b>');
      html += '<div class="ship-progress">' + freeShipText + '<div class="bar"><i style="width:' + pct + '%"></i></div></div>';
    }
    html += '<div class="summary-row"><span>' + esc(ct('summarySubtotal')) + '</span><span>' + money(pr.subtotal) + '</span></div>';
    if (pr.saleSavings > 0) html += '<div class="summary-row"><span>' + esc(ct('summarySaved')) + '</span><span>' + money(pr.saleSavings) + '</span></div>';
    html += '<div class="summary-row"><span>' + esc(ct('summaryShipping')) + '</span><span>' + (pr.deliveryFee === 0 ? '<span class="free">' + esc(ct('summaryFree')) + '</span>' : money(pr.deliveryFee)) + '</span></div>';
    html += '<div class="summary-row total"><span>' + esc(ct('summaryTotal')) + '</span><span>' + money(pr.amountDue) + '</span></div>';
    if (withCheckoutBtn) html += '<button class="btn btn-orange btn-block" type="button" id="goCheckout" style="margin-top:14px">' + esc(ct('checkoutBtn')) + '</button>';
    return html;
  }
  /* CART-RENDER-END */

  function goToCheckout() {
    if (!bridge) return;
    var lines = bridge.getCartLines();
    if (lines.length === 0) { toast(ct('msgCartEmpty')); return; }
    bridge.getCartAvailability().then(function (map) {
      var blocked = lines.some(function (l) {
        var av = map[l.p.id];
        return av && av.state !== 'ok';
      });
      if (blocked) {
        toast(ct('msgStockOutCart'));
        renderCartView();
        return;
      }
      if (bridge.beginCheckout) bridge.beginCheckout();
      renderCheckoutSummary();
      showView('checkout');
      diag('info', 'checkout_start', { lines: lines.length });
    }).catch(function () {
      if (bridge.beginCheckout) bridge.beginCheckout();
      renderCheckoutSummary();
      showView('checkout');
    });
  }

  /* ---------- checkout ---------- */
  /* NOTE: #fPhone2 is static in the shell (index.html) — no
   * injected phone2 field. #fGov is the themed dropdown's hidden
   * input, never a native <select>, so there is no native-select
   * filler either; both defensive helpers were deleted in the
   * round-2 fix (they never ran against this shell). */
  function ensureGovValueTarget() {
    if ($('fGov')) return;
    var form = $('checkoutForm');
    if (!form) return;
    var hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.id = 'fGov';
    form.appendChild(hidden);
  }

  function prefillCheckout() {
    if (!bridge) return;
    var draft = bridge.getLocalDraft() || {};
    var saved = bridge.getSavedCustomer() || {};
    var pick = function (key) {
      var v = draft[key];
      if (v != null && String(v).trim() !== '') return String(v);
      v = saved[key];
      return v != null ? String(v) : '';
    };
    var setVal = function (id, v) { var el = $(id); if (el && v) el.value = v; };
    setVal('fName', pick('name'));
    setVal('fPhone', pick('phone'));
    setVal('fPhone2', pick('phone2'));
    setVal('fCity', pick('city'));
    setVal('fAddress', pick('detailedAddress') || pick('address'));
    var gov = pick('governorate');
    if (gov) setGovValue(gov);
    var notes = draft.notes;
    if (notes) setVal('fNotes', String(notes));
  }

  function setGovValue(id) {
    var sel = $('fGov');
    if (sel) sel.value = id;
    document.querySelectorAll('[data-dropdown="gov"] [data-gov-option]').forEach(function (opt) {
      opt.classList.toggle('selected', opt.getAttribute('data-gov-option') === id);
      opt.setAttribute('aria-selected', opt.getAttribute('data-gov-option') === id ? 'true' : 'false');
    });
    var btn = document.querySelector('[data-dropdown="gov"] .themed-select-btn');
    if (btn) btn.textContent = bridge ? (bridge.governorateName(id) || ct('hintGovernorate')) : ct('hintGovernorate');
  }

  function renderCheckoutSummary(notice) {
    var host = $('checkoutSummary');
    if (!host || !bridge) return;
    var pr = bridge.getPricing();
    var lines = bridge.getCartLines();
    var rows = lines.map(function (l) {
      return '<div class="summary-row"><span>' + esc(l.p.name) + ' × ' + l.qty + '</span><span>' + money(l.p.price * l.qty) + '</span></div>';
    }).join('');
    host.innerHTML = '<h3 style="margin-bottom:10px">' + esc(ct('checkoutSummaryTitle')) + '</h3>'
      + (notice ? '<p class="form-err">' + esc(notice) + '</p>' : '')
      + rows
      + summaryHtml(pr, false)
      + '<button class="btn btn-orange btn-block" type="button" id="placeOrder" style="margin-top:14px"' + (ordering ? ' disabled' : '') + '>' + esc(ct('confirmOrder')) + '</button>'
      + '<button class="btn btn-ghost btn-block" type="button" data-go="cart" style="margin-top:8px">' + esc(ct('backToCart')) + '</button>';
    var place = $('placeOrder');
    if (place) place.addEventListener('click', function () {
      var form = $('checkoutForm');
      if (form && form.requestSubmit) form.requestSubmit();
      else submitCheckout();
    });
  }

  function markFieldInvalid(input, bad) {
    var field = input ? input.closest('.field') : null;
    if (field) field.classList.toggle('invalid', !!bad);
  }

  function validateCheckout() {
    var name = ($('fName') || {}).value || '';
    var phone = ($('fPhone') || {}).value || '';
    var phone2 = ($('fPhone2') || {}).value || '';
    var gov = ($('fGov') || {}).value || '';
    var city = ($('fCity') || {}).value || '';
    var address = ($('fAddress') || {}).value || '';
    var notes = ($('fNotes') || {}).value || '';
    var firstBad = null;
    var check = function (input, bad, msg) {
      markFieldInvalid(input, bad);
      if (bad && !firstBad) firstBad = msg;
      return !bad;
    };
    var ok = true;
    ok = check($('fName'), !name.trim(), ct('msgNameRequired')) && ok;
    ok = check($('fPhone'), !bridge.isValidEgyptianMobile(phone), ct('msgPhoneInvalid')) && ok;
    ok = check($('fPhone2'), !!(phone2.trim() && !bridge.isValidEgyptianMobile(phone2)), ct('msgPhone2Invalid')) && ok;
    ok = check($('fGov'), !gov, ct('msgGovRequired')) && ok;
    ok = check($('fCity'), !city.trim(), ct('msgCityRequired')) && ok;
    ok = check($('fAddress'), !address.trim(), ct('msgAddressRequired')) && ok;
    if (!ok) { toast(firstBad || ct('msgCheckData')); return null; }
    var govName = bridge.governorateName(gov);
    var addr = govName + ' — ' + city.trim() + ' — ' + address.trim();
    return {
      name: name.trim(),
      phone: bridge.normalizeEgyptianMobile(phone),
      phone2: phone2.trim() ? bridge.normalizeEgyptianMobile(phone2) : null,
      governorate: gov,
      detailedAddress: address.trim(),
      city: city.trim(),
      addr: addr,
      notes: notes.trim() || null,
    };
  }

  function submitCheckout() {
    if (!bridge || ordering) return;
    if (bridge.isPreviewMode && bridge.isPreviewMode()) {
      toast('وضع المعاينة — مفيش طلبات حقيقية بتتنشاء هنا');
      return;
    }
    var customer = validateCheckout();
    if (!customer) return;
    ordering = true;
    var place = $('placeOrder');
    if (place) place.disabled = true;
    bridge.submitOrder(customer).then(function () {
      ordering = false;
    }).catch(function () {
      ordering = false;
      var p2 = $('placeOrder');
      if (p2) p2.disabled = false;
    });
  }

  function bindCheckoutForm() {
    var form = $('checkoutForm');
    if (!form) return;
    ensureGovValueTarget();
    prefillCheckout();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      submitCheckout();
    });
    ['fName', 'fPhone', 'fPhone2', 'fGov', 'fCity', 'fAddress', 'fNotes'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        markFieldInvalid(el, false);
        if (bridge.onDraftFieldInput) bridge.onDraftFieldInput();
      });
      el.addEventListener('focusout', function () {
        if (bridge.saveDraftLocal) bridge.saveDraftLocal();
        if (bridge.syncDraftToServer) bridge.syncDraftToServer().catch(function () {});
      });
    });
    var govHost = document.querySelector('[data-dropdown="gov"]');
    if (govHost) buildGovDropdown(govHost);
  }

  /* ---------- themed dropdowns (never a native <select> in the UI) ---------- */
  function buildThemedDropdown(host, options, currentId, onPick, placeholder) {
    host.innerHTML = '';
    host.classList.add('themed-select');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'themed-select-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    var current = options.find(function (o) { return o.id === currentId; });
    btn.textContent = current ? current.name : placeholder;
    var list = document.createElement('ul');
    list.className = 'themed-select-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    options.forEach(function (o) {
      var li = document.createElement('li');
      li.setAttribute('role', 'option');
      li.setAttribute('data-option', o.id);
      li.textContent = o.name;
      if (o.id === currentId) { li.classList.add('selected'); li.setAttribute('aria-selected', 'true'); }
      li.addEventListener('click', function () {
        btn.textContent = o.name;
        list.querySelectorAll('[data-option]').forEach(function (x) {
          x.classList.toggle('selected', x === li);
          x.setAttribute('aria-selected', x === li ? 'true' : 'false');
        });
        closeList();
        onPick(o.id);
      });
      list.appendChild(li);
    });
    var closeList = function () { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = list.hidden;
      document.querySelectorAll('.themed-select-list').forEach(function (l) { l.hidden = true; });
      list.hidden = !willOpen;
      btn.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', function (e) {
      if (!host.contains(e.target)) closeList();
    });
    host.appendChild(btn);
    host.appendChild(list);
  }

  function loadGovernoratesIntoDropdowns() {
    if (!bridge) return;
    bridge.getGovernorates().then(function (gov) {
      govEntries = gov.entries || [];
      var govHost = document.querySelector('[data-dropdown="gov"]');
      if (govHost) buildGovDropdown(govHost);
      if (gov.notSetUp) {
        var form = $('checkoutForm');
        if (form) {
          var note = form.querySelector('[data-gov-not-setup]');
          if (!note) {
            note = document.createElement('p');
            note.className = 'form-err';
            note.setAttribute('data-gov-not-setup', '');
            note.textContent = ct('noDeliverySetup');
            form.appendChild(note);
          }
        }
        var place = $('placeOrder');
        if (place) place.disabled = true;
      }
    }).catch(function () {});
  }

  function buildGovDropdown(host) {
    var entries = govEntries || [];
    var current = ($('fGov') || {}).value || '';
    buildThemedDropdown(host, entries.map(function (g) { return { id: g.id, name: g.name }; }), current, function (id) {
      setGovValue(id);
      var fGov = $('fGov');
      if (fGov) { fGov.value = id; }
      markFieldInvalid($('fGov'), false);
      if (bridge.onDraftFieldInput) bridge.onDraftFieldInput();
    }, ct('hintGovernorate') || '— اختر المحافظة —');
  }

  function buildSortDropdown() {
    // The sort host is always the themed dropdown in this shell
    // (#sortSelect is its hidden input, never a <select>): no
    // native-select fallback exists, or could ever run.
    var host = document.querySelector('[data-dropdown="sort"]');
    if (!host) return;
    buildThemedDropdown(host, sortOptions(), sortMode, function (id) { applySort(id); }, ct('sortFeatured') || 'الأكثر شعبية');
  }

  function applySort(id) {
    sortMode = sortOptions().some(function (o) { return o.id === id; }) ? id : 'featured';
    if (bridge) bridge.setSortMode(sortMode);
    dealsOnly = false;
    renderHome();
  }

  /* ---------- deliver-to button: pick a governorate ---------- */
  function bindDeliverBtn() {
    var btn = $('deliverBtn');
    if (!btn) return;
    var stored = null;
    try { stored = localStorage.getItem(DELIVERY_GOV_KEY); } catch (_) {}
    if (stored && bridge) {
      var strong = btn.querySelector('strong');
      if (strong) strong.textContent = bridge.governorateName(stored) || 'مصر';
      setGovValue(stored);
    }
    /* Escape closes the open governorate list and returns focus to
     * the button (same close-on-Esc pattern as the modals). */
    document.addEventListener('keydown', function (e) {
      if (!e || e.key !== 'Escape') return;
      var pop = document.querySelector('[data-deliver-popover]');
      if (!pop) return;
      pop.remove();
      if (typeof btn.focus === 'function') btn.focus();
    });
    btn.addEventListener('click', function () {
      var existing = document.querySelector('[data-deliver-popover]');
      if (existing) { existing.remove(); return; }
      var entries = govEntries || [];
      if (entries.length === 0) { toast(ct('msgNoDeliveryAreas')); return; }
      var pop = document.createElement('div');
      pop.className = 'themed-select-list deliver-popover';
      pop.setAttribute('data-deliver-popover', '');
      entries.forEach(function (g) {
        var li = document.createElement('li');
        li.textContent = g.name;
        li.addEventListener('click', function () {
          try { localStorage.setItem(DELIVERY_GOV_KEY, g.id); } catch (_) {}
          var strong = btn.querySelector('strong');
          if (strong) strong.textContent = g.name;
          setGovValue(g.id);
          var fGov = $('fGov');
          if (fGov) fGov.value = g.id;
          if (bridge.onDraftFieldInput) bridge.onDraftFieldInput();
          pop.remove();
          toast(ct('msgDeliverTo', { gov: g.name }));
        });
        pop.appendChild(li);
      });
      document.body.appendChild(pop);
      var r = btn.getBoundingClientRect();
      pop.style.position = 'fixed';
      pop.style.top = (r.bottom + 6) + 'px';
      pop.style.insetInlineStart = Math.max(8, r.left) + 'px';
      pop.style.zIndex = '400';
      setTimeout(function () {
        document.addEventListener('click', function handler(e) {
          if (!pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
            pop.remove();
            document.removeEventListener('click', handler);
          }
        });
      }, 0);
    });
  }

  /* ---------- brand + footer from settings ---------- */
  function applyBrandAndFooter() {
    if (!bridge) return;
    var st = bridge.getState();
    var name = st.brandName || 'سوقنا';
    [['brandName', name], ['footerBrand', name]].forEach(function (pair) {
      var el = $(pair[0]);
      if (el) el.textContent = pair[1];
    });
    /* Tagline: the .logo-tag span under the logo is its natural slot
     * — settings.tagline replaces the static line when set. Logo
     * image: settings.logoImageUrl has NO natural slot in this shell
     * — the logo is styled text («سوقنا» with an accent «نا»), and
     * swapping in an <img> would change the approved look, so it
     * stays unused here (the bridge still exposes it, and
     * applyLogoMark in app.js no-ops: there is no #brandMark). */
    var tagEl = document.querySelector('.logo-tag');
    if (tagEl && st.tagline) tagEl.textContent = st.tagline;
    var pr = null;
    try { pr = bridge.getPricing(); } catch (_) {}
    var fee = pr ? pr.deliveryFee : null;
    var feeUnset = pr ? pr.feeUnset : true;
    var threshold = pr ? pr.freeDeliveryThreshold : null;
    var setFooterLine = function (key, text, show) {
      var lines = document.querySelectorAll('[data-footer-line="' + key + '"]');
      if (lines.length === 0) return false;
      lines.forEach(function (el) {
        el.hidden = !show;
        el.style.display = show ? '' : 'none';
        if (show && text != null) el.textContent = text;
      });
      return true;
    };
    /* The footer lines are empty + hidden in the static shell and
     * are filled here only — there is no text-matching fallback for
     * a shell without [data-footer-line] hooks (deleted in the
     * round-2 fix: the hooks exist, and the fallback could hide a
     * real line by matching its text). */
    setFooterLine('free-shipping',
      threshold != null ? 'شحن مجاني للطلبات فوق ' + money(threshold) : null,
      threshold != null);
    // «الأقل من ذلك» only makes sense with a threshold to refer
    // to: without one the line is just the fee.
    setFooterLine('shipping-fee',
      !feeUnset && fee != null
        ? 'رسوم شحن ' + money(fee) + (threshold != null ? ' للطلبات الأقل من ' + money(threshold) : '')
        : null,
      !feeUnset && fee != null);
  }

  /* ---------- zero dead buttons ---------- */
  /* NOTE: Q2 «طلباتي» and the admin view are deleted from the shell
   * itself (index.html has no view-orders / view-admin / ordersBtn /
   * adminBtn), so there is nothing to hide — the hideRemovedFeatures
   * guard was deleted in the round-2 fix. The [data-go] router below
   * still ignores 'orders'/'admin' destinations defensively. */

  function bindGlobalClicks() {
    document.addEventListener('click', function (e) {
      // Template mode owns the visible store: the adapter's clicks
      // must not fire under a template (its views are hidden and
      // its openProduct would render into them).
      if (bridge && bridge.isTemplateMode && bridge.isTemplateMode()) return;
      var go = e.target.closest('[data-go]');
      if (go) {
        var dest = go.getAttribute('data-go');
        if (dest === 'home') { closeProductToHome(); renderHome(); return; }
        if (dest === 'cart') { renderCartView(); showView('cart'); return; }
        if (dest === 'checkout') { goToCheckout(); return; }
        if (dest === 'orders' || dest === 'admin') return; // removed in v1; hidden by hideRemovedFeatures
        return;
      }
      var cat = e.target.closest('[data-cat]');
      if (cat && $('catNav') && $('catNav').contains(cat)) {
        currentCategory = cat.getAttribute('data-cat');
        dealsOnly = false;
        if (bridge) bridge.setFilter(currentCategory);
        renderHome();
        return;
      }
      var add = e.target.closest('[data-add]');
      if (add) {
        var id = add.getAttribute('data-add');
        var p = productById(id);
        if (p && p.inStock === false) { toast(ct('msgStockOut')); return; }
        if (bridge) {
          bridge.addToCart(id, 1);
          if (bridge.recordAdd) bridge.recordAdd(id);
          toast(ct('msgAddedNamed', { name: p ? p.name : 'المنتج' }));
        }
        return;
      }
      var open = e.target.closest('[data-open]');
      if (open) {
        var card = open.closest('.card') || open;
        openProduct(open.getAttribute('data-open'), card);
        return;
      }
      var inc = e.target.closest('[data-inc]');
      if (inc && bridge) { bridge.changeQty(inc.getAttribute('data-inc'), 1); renderCartView(); return; }
      var dec = e.target.closest('[data-dec]');
      if (dec && bridge) { bridge.changeQty(dec.getAttribute('data-dec'), -1); renderCartView(); return; }
      var rm = e.target.closest('[data-remove]');
      if (rm && bridge) {
        bridge.removeFromCart(rm.getAttribute('data-remove'));
        toast(ct('msgRemoved'));
        renderCartView();
        return;
      }
      if (e.target.closest('#dMinus')) {
        detailQty = Math.max(1, detailQty - 1);
        var q = $('dQty');
        if (q) q.textContent = String(detailQty);
        return;
      }
      if (e.target.closest('#dPlus')) {
        var max = detailAvailability && detailAvailability.state === 'short'
          ? detailAvailability.availableQty : 10;
        detailQty = Math.min(max, detailQty + 1);
        var q2 = $('dQty');
        if (q2) q2.textContent = String(detailQty);
        return;
      }
      if (e.target.closest('#dAdd')) {
        if (!currentProductId || !bridge) return;
        if (detailAvailability && detailAvailability.state === 'out') { toast(ct('msgStockOut')); return; }
        bridge.addToCart(currentProductId, detailQty);
        if (bridge.recordAdd) bridge.recordAdd(currentProductId);
        var p2 = productById(currentProductId);
        toast(ct('msgAddedNamed', { name: p2 ? p2.name : 'المنتج' }));
        return;
      }
      if (e.target.closest('#dBuy')) {
        if (!currentProductId || !bridge) return;
        if (detailAvailability && detailAvailability.state === 'out') { toast(ct('msgStockOut')); return; }
        bridge.addToCart(currentProductId, detailQty);
        if (bridge.recordAdd) bridge.recordAdd(currentProductId);
        renderCartView();
        showView('cart');
        return;
      }
    });

    var logo = $('logoHome');
    if (logo) logo.addEventListener('click', function (e) {
      e.preventDefault();
      dealsOnly = false;
      currentCategory = 'all';
      if (bridge) bridge.setFilter('all');
      renderHome();
      showView('home');
    });
    var cartBtn = $('cartBtn');
    if (cartBtn) cartBtn.addEventListener('click', function () {
      renderCartView();
      showView('cart');
    });
    var searchForm = $('searchForm');
    if (searchForm) searchForm.addEventListener('submit', function (e) {
      e.preventDefault();
      applySearch();
    });
    var searchInput = $('searchInput');
    if (searchInput) {
      var timer = null;
      searchInput.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(applySearch, 250);
      });
    }
    var allDeals = $('allDealsBtn');
    if (allDeals) allDeals.addEventListener('click', function () {
      dealsOnly = true;
      currentCategory = 'all';
      sortMode = 'featured';
      if (bridge) {
        bridge.setFilter('all');
        bridge.setSortMode('featured');
      }
      renderHome();
      var grid = $('productGrid');
      if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    var reset = $('resetFiltersBtn');
    if (reset) reset.addEventListener('click', function () {
      dealsOnly = false;
      currentCategory = 'all';
      sortMode = 'featured';
      var si = $('searchInput');
      if (si) si.value = '';
      if (bridge) {
        bridge.setSearch('');
        bridge.setFilter('all');
        bridge.setSortMode('featured');
      }
      renderHome();
      showView('home');
    });
  }

  function applySearch() {
    var si = $('searchInput');
    if (!bridge || !si) return;
    /* Search covers every category: a category filter never narrows a search. */
    if (si.value.trim() !== '') {
      currentCategory = 'all';
      dealsOnly = false;
      bridge.setFilter('all');
    }
    bridge.setSearch(si.value.trim().toLowerCase());
    renderHome();
    if (currentView !== 'home') showView('home');
  }

  /* ---------- order result hooks ---------- */
  function onOrderSuccess(order) {
    ordering = false;
    var no = $('successOrderNo');
    if (no) no.textContent = ct('orderSuccessNo', { id: order.id });
    var txt = $('successText');
    if (txt) txt.textContent = ct('orderSuccessTotal', { amount: money(order.amountDue) });
    renderCartView();
    showView('success');
    diag('info', 'order_success', { orderId: order.id, amountDue: order.amountDue });
  }

  function onOrderError(err) {
    ordering = false;
    var place = $('placeOrder');
    if (place) place.disabled = false;
    var code = (err && err.code) || 'UNKNOWN';
    if (code === 'PRICE_CHANGED' || code === 'TOTAL_CHANGED' || code === 'FEE_CHANGED') {
      renderCheckoutSummary(ct('msgChangedNotice'));
      toast(ct('msgChangedToast'));
    } else if (code === 'INSUFFICIENT_STOCK') {
      toast(ct('msgStockOut'));
      renderCartView();
      showView('cart');
    } else {
      toast(ct('msgGenericError'));
    }
    diag('error', 'order_failed', { code: code });
  }

  /* ---------- init ---------- */
  function init() {
    if (!bridge) return;
    /* The store copy can arrive after this init (boot reads it in
     * parallel with the catalog): app.js calls this right after
     * applyCopy so the dropdowns and the current view rebuild from
     * the live texts instead of the fixed defaults. */
    bridge.refreshCopyTexts = function () {
      buildSortDropdown();
      renderCatalog();
    };
    bridge.onCatalog(renderCatalog);
    bridge.onCartChange(function () {
      if (currentView === 'cart') renderCartView();
      else if (currentView === 'checkout') renderCheckoutSummary();
    });
    bridge.onOrderSuccess(onOrderSuccess);
    bridge.onOrderError(onOrderError);
    window.addEventListener('scroll', trackScrollDir, { passive: true });
    window.addEventListener('error', function (e) {
      diag('error', 'window_error', { message: (e && e.message) || '', file: (e && e.filename) || '' });
    });
    bindGlobalClicks();
    bindDeliverBtn();
    buildSortDropdown();
    bindCheckoutForm();
    loadGovernoratesIntoDropdowns();
    if (bridge.ready) {
      renderCatalog();
      applyBrandAndFooter();
    }
    diag('info', 'adapter_init', { ready: !!bridge.ready, preview: bridge.isPreviewMode ? bridge.isPreviewMode() : false });
  }

  function waitForBridge() {
    if (window.SouqnaApp) {
      bridge = window.SouqnaApp;
      if (bridge.ready) init();
      else {
        init();
        var onReady = function () {
          window.removeEventListener('souqna:ready', onReady);
          renderCatalog();
          applyBrandAndFooter();
          diag('info', 'adapter_ready', {});
        };
        window.addEventListener('souqna:ready', onReady);
        setTimeout(function () {
          window.removeEventListener('souqna:ready', onReady);
          if (bridge.getProducts().length === 0) {
            diag('warn', 'adapter_ready_timeout', { hint: 'bridge never fired souqna:ready; catalog may still load via refreshCatalog' });
            renderCatalog();
          }
        }, 15000);
      }
      return;
    }
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (window.SouqnaApp) {
        clearInterval(timer);
        waitForBridge();
      } else if (tries > 100) {
        clearInterval(timer);
        diag('error', 'bridge_missing', { hint: 'window.SouqnaApp never appeared — is app.js loaded before souqna-adapter.js?' });
        var title = $('gridTitle');
        if (title) title.textContent = 'تعذر تحميل المتجر';
        toast(ct('msgLoadFail'));
      }
    }, 50);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForBridge);
  } else {
    waitForBridge();
  }
})();
