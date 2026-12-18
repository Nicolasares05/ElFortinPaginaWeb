(function () {
  const cfg = window.FORTIN_CONFIG;
  const API = window.FortinAPI;
  const { price, effPrice, hasPrice, esc, waLink } = window.FortinUtils;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const SECTIONS = API.SECTIONS;
  const PAGE = 24;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Datos del negocio en el HTML (vienen del panel → Ajustes) ----------
  const PRINT_MSG = "Hola El Fortín! Quería consultar por impresiones / fotocopias / anillados.";
  const isLink = (u) => /^https?:\/\/[^/]+\/.+/.test(u || "");
  function applyBusiness() {
    const b = cfg.business;
    $$("[data-bind]").forEach((el) => { el.textContent = b[el.dataset.bind] || ""; });
    $$("[data-bind-href]").forEach((el) => {
      const u = b[el.dataset.bindHref];
      el.hidden = !isLink(u);
      if (isLink(u)) el.href = u;
    });
    $$("[data-wa]").forEach((el) => { el.href = waLink(el.dataset.wa); });
    const prints = b.printWhatsapps || [];
    $$("[data-print-buttons]").forEach((wrap) => {
      const size = wrap.dataset.printButtons;
      wrap.innerHTML = prints.map((w) => `
        <a class="btn btn--wa ${size === "sm" ? "btn--sm" : ""} ${size === "block" ? "btn--block" : ""}"
           href="${esc(waLink(PRINT_MSG, w.number))}" target="_blank" rel="noopener">
          <svg class="ico" viewBox="0 0 24 24"><use href="#i-wa"/></svg> ${esc(w.label)}
        </a>`).join("");
    });
    $("#footerPrint").innerHTML = prints.length ? "Impresiones: " + prints
      .map((w) => `<a href="${esc(waLink(PRINT_MSG, w.number))}" target="_blank" rel="noopener">${esc(w.label)}</a>`).join(" · ") : "";
    $("#localCard").hidden = !b.address;
    $("#mapsBtn").hidden = !isLink(b.mapsUrl);
    if (isLink(b.mapsUrl)) $("#mapsBtn").href = b.mapsUrl;
    $("#shippingOpt").hidden = cfg.shippingEnabled === false;
    if (cfg.shippingNote) $("#shippingNote").textContent = cfg.shippingNote;
  }
  applyBusiness();
  API.loadSettings().then(applyBusiness);
  $("#year").textContent = new Date().getFullYear();

  // ---------- Toasts ----------
  function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  // ---------- Header / menú ----------
  const header = $("#header");
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 10);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  const burger = $("#burger"), nav = $("#nav");
  burger.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    burger.setAttribute("aria-expanded", String(open));
  });
  $$("#nav a").forEach((a) => a.addEventListener("click", () => {
    nav.classList.remove("is-open");
    burger.setAttribute("aria-expanded", "false");
  }));

  // ---------- Animaciones al hacer scroll ----------
  const io = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
      }), { threshold: 0.12 })
    : null;
  const observe = (els) => els.forEach((el) => (io ? io.observe(el) : el.classList.add("is-in")));
  observe($$(".reveal"));

  // ---------- Flyers (carrusel) ----------
  (function carousel() {
    const track = $("#slides"), slides = $$(".slide", track), dots = $("#slideDots");
    let i = 0, timer = null;
    dots.innerHTML = slides.map((_, k) =>
      `<button role="tab" aria-label="Flyer ${k + 1}" data-k="${k}"></button>`).join("");
    function go(k, user) {
      i = (k + slides.length) % slides.length;
      track.style.transform = `translateX(${-100 * i}%)`;
      slides.forEach((s, n) => { s.inert = n !== i; s.setAttribute("aria-hidden", String(n !== i)); });
      $$("button", dots).forEach((d, n) => d.setAttribute("aria-selected", String(n === i)));
      if (user) restart();
    }
    function restart() {
      clearInterval(timer);
      if (!reduceMotion) timer = setInterval(() => go(i + 1), 6500);
    }
    $("#slidePrev").addEventListener("click", () => go(i - 1, true));
    $("#slideNext").addEventListener("click", () => go(i + 1, true));
    dots.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) go(+b.dataset.k, true); });
    const hero = $("#inicio");
    hero.addEventListener("mouseenter", () => clearInterval(timer));
    hero.addEventListener("mouseleave", restart);
    hero.addEventListener("focusin", () => clearInterval(timer));
    let x0 = null;
    track.addEventListener("pointerdown", (e) => { x0 = e.clientX; });
    track.addEventListener("pointerup", (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) go(i + (dx < 0 ? 1 : -1), true);
    });
    go(0);
    restart();
  })();

  // ---------- Tarjeta de producto ----------
  const priceHtml = (p) => {
    if (p.promo && hasPrice(p.promo_price) && hasPrice(p.price) && Number(p.promo_price) < Number(p.price)) {
      return `<span class="price-old">${price(p.price)}</span><span class="product__price is-promo">${price(p.promo_price)}</span>`;
    }
    const v = effPrice(p);
    return `<span class="product__price ${v === null ? "is-ask" : ""}">${price(v)}</span>`;
  };
  const discount = (p) => (p.promo && hasPrice(p.promo_price) && hasPrice(p.price) && Number(p.price) > 0
    ? Math.round((1 - p.promo_price / p.price) * 100) : 0);

  // Stock: vacío = no se controla; 0 o menos = sin stock
  const isOut = (p) => p.available === false || (hasPrice(p.stock) && Number(p.stock) <= 0);
  const maxQty = (p) => (hasPrice(p.stock) ? Math.max(0, Math.min(99, Number(p.stock))) : 99);
  const lowStock = (p) => !isOut(p) && hasPrice(p.stock) && Number(p.stock) <= 3;

  const card = (p) => {
    const off = discount(p);
    const out = isOut(p);
    return `
    <article class="product reveal" data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="Ver ${esc(p.name)}">
      <div class="product__media">
        ${p.image_url ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" />` : `<div class="product__noimg"><img src="img/logo.svg" alt="" /></div>`}
        ${out ? `<span class="badge badge--out">Sin stock</span>` : p.promo ? `<span class="badge">${off > 0 ? `-${off}%` : "Promo"}</span>`
          : lowStock(p) ? `<span class="badge badge--low">¡Últimas ${Number(p.stock)}!</span>` : ""}
      </div>
      <div class="product__body">
        ${p.brand || p.category ? `<span class="product__cat">${esc([p.brand, p.category].filter(Boolean).join(" · "))}</span>` : ""}
        <h3>${esc(p.name)}</h3>
        <div class="product__foot">
          <div class="product__prices">${priceHtml(p)}</div>
          <button class="add-btn" data-add="${esc(p.id)}" ${out ? "disabled" : ""} aria-label="Agregar ${esc(p.name)} al carrito">
            <svg viewBox="0 0 24 24"><use href="#i-cart"/></svg><span>${out ? "Sin stock" : "Agregar"}</span>
          </button>
        </div>
      </div>
    </article>`;
  };
  const skeletons = (n) => Array.from({ length: n }, () =>
    `<div class="product product--skel"><div class="product__media"></div><div class="product__body"><i></i><i></i><i></i></div></div>`).join("");

  // Productos ya mostrados (para modal y carrito)
  const known = new Map();
  const remember = (items) => items.forEach((p) => known.set(String(p.id), p));

  // ---------- Promos ----------
  async function loadPromos() {
    $("#promoGrid").innerHTML = skeletons(4);
    try {
      const { items } = await API.searchProducts({ promo: true, sort: "relevance", limit: 12 });
      remember(items);
      $("#promoGrid").innerHTML = items.map(card).join("");
      $("#promoEmpty").hidden = items.length > 0;
      observe($$("#promoGrid .reveal"));
      const withImg = items.filter((p) => p.image_url).slice(0, 3);
      if (withImg.length) {
        $("#promoStack").innerHTML = withImg.map((p, k) => `
          <div class="promo-thumb promo-thumb--${k}">
            <img src="${esc(p.image_url)}" alt="" />
            <span>${discount(p) > 0 ? `-${discount(p)}%` : "Promo"}</span>
          </div>`).join("");
      }
    } catch (e) {
      console.error(e);
      $("#promoGrid").innerHTML = "";
      $("#promoEmpty").hidden = false;
    }
  }

  // ---------- Tienda ----------
  const state = { section: "libreria", category: null, brand: null, q: "", sort: "relevance", offset: 0, total: 0 };
  let facets = [];
  let reqSeq = 0;

  function setSection(section, scroll) {
    if (!SECTIONS[section]) return;
    const changed = state.section !== section;
    state.section = section;
    $$(".tab").forEach((t) => {
      const on = t.dataset.section === section;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
    });
    if (changed) { state.category = null; state.brand = null; }
    if (scroll) $("#tienda").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    if (changed || !facets.length) loadFacets();
    loadCatalog(true);
  }

  async function loadFacets() {
    const section = state.section;
    try { facets = await API.catalogFacets(section); } catch (e) { facets = []; }
    if (section !== state.section) return;
    renderFacets();
  }

  function renderFacets() {
    const total = facets.reduce((a, c) => a + c.total, 0);
    $("#cats").innerHTML = [
      `<button class="cat ${!state.category ? "is-active" : ""}" data-cat="">Todas <small>${total}</small></button>`,
      ...facets.map((c) => `<button class="cat ${state.category === c.name ? "is-active" : ""}" data-cat="${esc(c.name)}">${esc(c.name)} <small>${c.total}</small></button>`),
    ].join("");
    const cat = facets.find((c) => c.name === state.category);
    const brands = cat ? cat.brands : [];
    $("#brandsWrap").hidden = brands.length === 0;
    $("#brands").innerHTML = [
      `<button class="chip ${!state.brand ? "is-active" : ""}" data-brand="">Todas</button>`,
      ...brands.map((b) => `<button class="chip ${state.brand === b.name ? "is-active" : ""}" data-brand="${esc(b.name)}">${esc(b.name)} <small>${b.total}</small></button>`),
    ].join("");
  }

  async function loadCatalog(reset) {
    const seq = ++reqSeq;
    if (reset) {
      state.offset = 0;
      $("#catalog").innerHTML = skeletons(8);
      $("#moreWrap").hidden = true;
      $("#empty").hidden = true;
    }
    $("#moreBtn").disabled = true;
    let res;
    try {
      res = await API.searchProducts({
        section: state.section, category: state.category, brand: state.brand,
        q: state.q, sort: state.sort, limit: PAGE, offset: state.offset,
      });
    } catch (e) {
      console.error(e);
      if (seq === reqSeq) $("#catalog").innerHTML = `<p class="error">No pudimos cargar los productos. Probá recargar la página.</p>`;
      return;
    }
    if (seq !== reqSeq) return;
    remember(res.items);
    state.total = res.total;
    const html = res.items.map(card).join("");
    if (reset) $("#catalog").innerHTML = html;
    else $("#catalog").insertAdjacentHTML("beforeend", html);
    state.offset += res.items.length;
    observe($$("#catalog .reveal:not(.is-in)"));
    $("#empty").hidden = res.total > 0;
    $("#moreWrap").hidden = state.offset >= res.total;
    $("#moreBtn").disabled = false;
    const label = [SECTIONS[state.section], state.category, state.brand].filter(Boolean).join(" › ");
    $("#resultsInfo").innerHTML = res.total
      ? `<b>${label}</b> · Mostrando ${state.offset.toLocaleString("es-AR")} de ${res.total.toLocaleString("es-AR")} productos`
      : `<b>${label}</b>`;
  }

  $$(".tab").forEach((t) => t.addEventListener("click", () => setSection(t.dataset.section)));
  $("#cats").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    state.category = b.dataset.cat || null;
    state.brand = null;
    renderFacets();
    loadCatalog(true);
  });
  $("#brands").addEventListener("click", (e) => {
    const b = e.target.closest("[data-brand]");
    if (!b) return;
    state.brand = b.dataset.brand || null;
    renderFacets();
    loadCatalog(true);
  });
  let t;
  $("#search").addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = e.target.value.trim(); loadCatalog(true); }, 300);
  });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; loadCatalog(true); });
  $("#moreBtn").addEventListener("click", () => loadCatalog(false));
  $("#clearFilters").addEventListener("click", () => {
    state.q = ""; state.category = null; state.brand = null; $("#search").value = "";
    renderFacets(); loadCatalog(true);
  });

  // #libreria / #regaleria en la URL o en los links
  function fromHash(scroll) {
    const h = location.hash.slice(1);
    if (SECTIONS[h]) setSection(h, scroll);
  }
  window.addEventListener("hashchange", () => fromHash(true));

  // ---------- Modal de producto ----------
  const modal = $("#modal");
  let lastFocus = null, current = null;
  function openModal(p) {
    current = p;
    lastFocus = document.activeElement;
    const out = isOut(p);
    $("#mImg").src = p.image_url || "img/logo.svg";
    $("#mImg").alt = p.name;
    $("#mCat").textContent = [SECTIONS[p.section], p.brand, p.category].filter(Boolean).join(" · ");
    $("#mTitle").textContent = p.name;
    $("#mPrice").innerHTML = priceHtml(p);
    $("#mDesc").textContent = p.description || "";
    $("#mQty").value = 1;
    $("#mQty").max = maxQty(p);
    $("#mBuy").hidden = out;
    $("#mOut").hidden = !out;
    $("#alertForm").hidden = false; $("#alertOk").hidden = true; $("#alertError").textContent = "";
    $("#mWa").href = waLink(`Hola El Fortín! Quería consultar por "${p.name}"${hasPrice(effPrice(p)) ? ` (${price(effPrice(p))})` : ""}. ${productUrl(p)}`);
    try { history.replaceState(null, "", productUrl(p)); } catch (e) { /* ignorar */ }
    modal.hidden = false;
    document.body.classList.add("no-scroll");
    $(".modal__close", modal).focus();
  }
  function closeModal() {
    modal.hidden = true;
    document.body.classList.remove("no-scroll");
    if (lastFocus) lastFocus.focus();
    if (/[?&]p=/.test(location.search)) { try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* ignorar */ } }
  }
  modal.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) closeModal();
    const q = e.target.closest("[data-q]");
    if (q && current) $("#mQty").value = Math.min(maxQty(current), Math.max(1, (parseInt($("#mQty").value, 10) || 1) + Number(q.dataset.q)));
  });
  $("#mAdd").addEventListener("click", () => {
    if (!current) return;
    addToCart(current, Math.min(maxQty(current), Math.max(1, parseInt($("#mQty").value, 10) || 1)));
    closeModal();
  });

  function onGridClick(e) {
    const add = e.target.closest("[data-add]");
    if (add) {
      e.stopPropagation();
      const p = known.get(add.dataset.add);
      if (p) addToCart(p, 1);
      return;
    }
    const el = e.target.closest(".product[data-id]");
    if (!el) return;
    const p = known.get(el.dataset.id);
    if (p) openModal(p);
  }
  ["#promoGrid", "#catalog"].forEach((sel) => {
    $(sel).addEventListener("click", onGridClick);
    $(sel).addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches(".product[data-id]")) { e.preventDefault(); onGridClick(e); }
    });
  });

  // ---------- Carrito ----------
  const CART_KEY = "fortin_cart_v1";
  const BUYER_KEY = "fortin_buyer_v1";
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { cart = []; }
  const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { /* ignorar */ } };
  const snapshot = (p) => ({
    id: String(p.id), name: p.name, brand: p.brand || null, image_url: p.image_url || null,
    unit: effPrice(p), available: !isOut(p), max: maxQty(p),
  });
  const cap = (x, q) => Math.max(1, Math.min(x.max || 99, q));

  function addToCart(p, qty) {
    if (isOut(p)) return;
    const item = cart.find((x) => x.id === String(p.id));
    if (item) { Object.assign(item, snapshot(p)); item.qty = cap(item, item.qty + qty); }
    else { const x = snapshot(p); cart.push({ ...x, qty: cap(x, qty) }); }
    saveCart();
    renderCartCount(true);
    const it = cart.find((x) => x.id === String(p.id));
    toast(it && it.qty >= it.max && hasPrice(p.stock) ? `Agregado. No hay más stock de "${p.name}" (máx. ${it.max}).` : `✔ ${p.name} agregado al carrito`);
  }
  function renderCartCount(bump) {
    const n = cart.reduce((a, x) => a + x.qty, 0);
    $("#cartCount").textContent = n > 99 ? "99+" : n;
    $("#cartCount").hidden = n === 0;
    if (bump) { const b = $("#cartBtn"); b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
  }

  let step = "cart"; // cart | checkout
  function setStep(next) {
    step = next;
    const empty = !cart.length;
    $("#cartBody").hidden = step === "checkout";
    $("#checkoutForm").hidden = step !== "checkout" || empty;
    $("#cartFoot").hidden = empty;
    $("#toCheckout").hidden = step === "checkout";
    $("#placeOrder").hidden = step !== "checkout";
    $("#cartTitle").textContent = step === "checkout" ? "Finalizar compra" : "Tu carrito";
    if (step === "checkout") { $("#checkoutError").textContent = ""; fillBuyer(); $(".cart__checkout").scrollTop = 0; }
  }

  function renderCart() {
    const body = $("#cartBody");
    if (!cart.length) {
      body.innerHTML = `<div class="cart__empty"><div>🛒</div><p>Tu carrito está vacío.</p>
        <a href="#tienda" class="btn btn--primary" data-cclose>Ver productos</a></div>`;
      setStep("cart");
      return;
    }
    body.innerHTML = cart.map((x) => `
      <div class="ci ${x.available ? "" : "is-out"}" data-id="${esc(x.id)}">
        <img src="${esc(x.image_url || "img/logo.svg")}" alt="" />
        <div class="ci__info">
          <b>${esc(x.name)}</b>
          <span class="muted">${x.available ? (hasPrice(x.unit) ? `${price(x.unit)} c/u` : "Precio a consultar") : "Sin stock: quitalo para seguir"}</span>
          <div class="qty qty--sm">
            <button type="button" data-cq="-1" aria-label="Restar">−</button>
            <input type="number" min="1" max="${x.max || 99}" value="${x.qty}" data-cqi aria-label="Cantidad de ${esc(x.name)}" />
            <button type="button" data-cq="1" aria-label="Sumar" ${x.qty >= (x.max || 99) ? "disabled" : ""}>+</button>
          </div>
        </div>
        <div class="ci__right">
          <b>${hasPrice(x.unit) ? price(x.unit * x.qty) : "—"}</b>
          <button type="button" class="ci__del" data-cdel aria-label="Quitar ${esc(x.name)}"><svg viewBox="0 0 24 24"><use href="#i-trash"/></svg></button>
        </div>
      </div>`).join("");
    const total = cart.reduce((a, x) => a + (x.available && hasPrice(x.unit) ? x.unit * x.qty : 0), 0);
    const ask = cart.some((x) => x.available && !hasPrice(x.unit));
    $("#cartTotal").textContent = price(total) + (ask ? " + a consultar" : "");
    $("#cartAsk").hidden = !ask;
    $("#toCheckout").disabled = cart.some((x) => !x.available);
    setStep(step);
  }

  // Actualiza precios / stock por si cambiaron desde que se agregó
  async function refreshCart() {
    if (!cart.length) return;
    try {
      const fresh = await API.getProductsByIds(cart.map((x) => x.id));
      const byId = new Map(fresh.map((p) => [String(p.id), p]));
      const before = cart.length;
      cart = cart.filter((x) => byId.has(x.id)).map((x) => {
        const s = snapshot(byId.get(x.id));
        return { ...x, ...s, qty: s.available ? cap(s, x.qty) : x.qty };
      });
      if (cart.length < before) toast("Quitamos del carrito productos que ya no están en la tienda.");
      saveCart();
      renderCartCount();
      if (!$("#cart").hidden) renderCart();
    } catch (e) { /* si falla, usamos los datos guardados */ }
  }

  const cartModal = $("#cart");
  function openCart() {
    step = "cart";
    renderCart();
    cartModal.hidden = false;
    document.body.classList.add("no-scroll");
    $(".modal__close", cartModal).focus();
    refreshCart();
  }
  function closeCart() {
    cartModal.hidden = true;
    document.body.classList.remove("no-scroll");
  }
  $("#cartBtn").addEventListener("click", openCart);
  cartModal.addEventListener("click", (e) => {
    if (e.target.closest("[data-cclose]")) { closeCart(); return; }
    const row = e.target.closest(".ci");
    if (!row) return;
    const item = cart.find((x) => x.id === row.dataset.id);
    if (!item) return;
    if (e.target.closest("[data-cdel]")) { cart = cart.filter((x) => x !== item); }
    else if (e.target.closest("[data-cq]")) item.qty = cap(item, item.qty + Number(e.target.closest("[data-cq]").dataset.cq));
    else return;
    saveCart(); renderCartCount(); renderCart();
  });
  cartModal.addEventListener("change", (e) => {
    if (!e.target.matches("[data-cqi]")) return;
    const item = cart.find((x) => x.id === e.target.closest(".ci").dataset.id);
    if (!item) return;
    item.qty = cap(item, parseInt(e.target.value, 10) || 1);
    saveCart(); renderCartCount(); renderCart();
  });
  $("#cartClear").addEventListener("click", () => { cart = []; saveCart(); renderCartCount(); renderCart(); });
  $("#toCheckout").addEventListener("click", () => setStep("checkout"));
  $("#backToCart").addEventListener("click", () => setStep("cart"));

  // ---------- Checkout ----------
  const cf = $("#checkoutForm");
  function fillBuyer() {
    let b = {};
    try { b = JSON.parse(localStorage.getItem(BUYER_KEY)) || {}; } catch (e) { /* ignorar */ }
    ["name", "phone", "email", "address"].forEach((k) => { if (!cf[k].value && b[k]) cf[k].value = b[k]; });
    syncCheckout();
  }
  function syncCheckout() {
    const shipping = cf.querySelector("[name=delivery]:checked").value === "shipping";
    $("#addressWrap").hidden = !shipping;
    $("#inStoreHint").textContent = shipping ? "Pagás al recibir el pedido" : "Pagás al retirar en el local";
  }
  cf.addEventListener("change", (e) => { if (e.target.name === "delivery") syncCheckout(); });

  cf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#checkoutError");
    err.textContent = "";
    const f = new FormData(cf);
    const customer = {
      name: String(f.get("name") || "").trim(), phone: String(f.get("phone") || "").trim(),
      email: String(f.get("email") || "").trim(), address: String(f.get("address") || "").trim(),
    };
    const delivery = f.get("delivery"), payment = f.get("payment");
    const fail = (msg, field) => { err.textContent = msg; if (field) cf[field].focus(); };
    if (customer.name.length < 2) return fail("Escribí tu nombre y apellido.", "name");
    if (customer.phone.replace(/\D/g, "").length < 8) return fail("Escribí un WhatsApp o teléfono con código de área.", "phone");
    if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return fail("El email no parece válido.", "email");
    if (delivery === "shipping" && !customer.address) return fail("Escribí la dirección para el envío.", "address");
    if (cart.some((x) => !x.available)) { setStep("cart"); return; }

    const btn = $("#placeOrder");
    btn.disabled = true;
    btn.textContent = "Enviando pedido...";
    try {
      const res = await API.createOrder({
        items: cart.map((x) => ({ product_id: x.id, quantity: x.qty })),
        customer, delivery, payment, notes: f.get("notes"),
      });
      try {
        localStorage.setItem(BUYER_KEY, JSON.stringify(customer));
        localStorage.setItem("fortin_last_order", JSON.stringify({ token: res.token, number: res.number }));
      } catch (e2) { /* ignorar */ }
      cart = []; saveCart(); renderCartCount();
      location.href = `pedido.html?t=${encodeURIComponent(res.token)}`;
    } catch (e3) {
      fail(e3.message || "No pudimos registrar el pedido. Probá de nuevo.");
      if (/stock|ya no está/i.test(e3.message || "")) refreshCart();
      btn.disabled = false;
      btn.textContent = "Confirmar pedido";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!modal.hidden) closeModal();
    else if (!cartModal.hidden) closeCart();
  });

  // ---------- Avisame cuando vuelva ----------
  $("#alertForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!current) return;
    const f = e.target, btn = f.querySelector("button");
    $("#alertError").textContent = "";
    btn.disabled = true;
    try {
      await API.requestStockAlert(current.id, f.name.value, f.contact.value);
      f.hidden = true; $("#alertOk").hidden = false; f.reset();
    } catch (err) { $("#alertError").textContent = err.message || "No se pudo guardar. Probá de nuevo."; }
    finally { btn.disabled = false; }
  });

  // ---------- Opiniones ----------
  const stars = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  async function loadReviews() {
    let r;
    try { r = await API.publicReviews(6); } catch (e) { return; }
    if (!r || !r.count) return;
    $("#opiniones").hidden = false;
    $("#revAvg").innerHTML = `<span class="stars" aria-hidden="true">${stars(Math.round(r.average))}</span> <b>${String(r.average).replace(".", ",")}</b> de 5 · ${r.count} ${r.count === 1 ? "opinión" : "opiniones"}`;
    $("#revGrid").innerHTML = r.items.map((x) => `<figure class="rev reveal">
      <div class="stars" aria-label="${x.rating} de 5 estrellas">${stars(x.rating)}</div>
      <blockquote>“${esc(x.comment)}”</blockquote>
      <figcaption>${esc(x.name)} · ${new Date(x.at).toLocaleDateString("es-AR", { month: "long", year: "numeric" })}</figcaption></figure>`).join("");
    observe($$("#revGrid .reveal"));
  }

  // ---------- Link directo a un producto (?p=ID) y compartir ----------
  function productUrl(p) { return `${location.origin}${location.pathname}?p=${encodeURIComponent(p.id)}`; }
  $("#mShare").addEventListener("click", async () => {
    if (!current) return;
    const url = productUrl(current);
    try {
      if (navigator.share) { await navigator.share({ title: current.name, text: `${current.name} · El Fortín`, url }); return; }
      await navigator.clipboard.writeText(url);
      toast("🔗 Link copiado. Pegalo donde quieras compartirlo.");
    } catch (e) {
      if (e && e.name === "AbortError") return;
      window.prompt("Copiá el link del producto:", url);
    }
  });
  async function openFromUrl() {
    const id = new URLSearchParams(location.search).get("p");
    if (!id) return;
    try {
      const [p] = await API.getProductsByIds([id]);
      if (p) { remember([p]); openModal(p); }
      else toast("Ese producto ya no está en la tienda.");
    } catch (e) { /* ignorar */ }
  }

  // ---------- Inicio ----------
  renderCartCount();
  openFromUrl();
  loadReviews();
  loadPromos();
  const h = location.hash.slice(1);
  setSection(SECTIONS[h] ? h : "libreria", !!SECTIONS[h]);
  refreshCart();
})();
