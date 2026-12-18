(function () {
  const API = window.FortinAPI;
  const { price, esc } = window.FortinUtils;
  const $ = (s, r = document) => r.querySelector(s);

  let editing = null;      // producto en edición (null = nuevo)
  let pendingFile = null;  // archivo elegido sin subir
  let imageUrl = null;     // url de imagen actual del formulario

  // ---------- Toasts ----------
  function toast(msg, type = "ok") {
    const el = document.createElement("div");
    el.className = `toast toast--${type}`;
    el.textContent = msg;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }
  const errMsg = (e) => (e && e.message) || "Ocurrió un error inesperado.";
  const fmtN = (n) => Number(n || 0).toLocaleString("es-AR");

  // ---------- Vistas ----------
  async function boot() {
    $("#demoBanner").hidden = !API.isDemo;
    const session = await API.getSession();
    if (session) showApp(session); else showLogin();
  }
  function showLogin() {
    $("#appView").hidden = true;
    $("#loginView").hidden = false;
    if (API.isDemo) $("#loginForm [name=email]").value = "demo@elfortin.com";
  }
  async function showApp(session) {
    $("#loginView").hidden = true;
    if (!(await API.isAdmin())) {
      $("#appView").hidden = true;
      $("#deniedView").hidden = false;
      $("#deniedText").textContent = `El email ${session.user?.email || ""} no está autorizado para usar el panel. Pedile al administrador que lo agregue en Ajustes.`;
      return;
    }
    $("#deniedView").hidden = true;
    $("#appView").hidden = false;
    $("#userEmail").textContent = session.user?.email || "";
    await refresh();
    startOrderWatch();
    refreshExtraBadges();
  }

  $("#loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = e.target.querySelector("button[type=submit]");
    $("#loginError").textContent = "";
    btn.disabled = true;
    try {
      await API.signIn(f.get("email").trim(), f.get("password"));
      showApp(await API.getSession());
    } catch (err) {
      $("#loginError").textContent = errMsg(err);
    } finally {
      btn.disabled = false;
    }
  });
  // Ver / ocultar contraseña
  $("#pwToggle").addEventListener("click", () => {
    const input = $("#password");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    const btn = $("#pwToggle");
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Ocultar contraseña" : "Mostrar contraseña");
    btn.title = show ? "Ocultar contraseña" : "Mostrar contraseña";
    input.focus();
  });
  $("#logout").addEventListener("click", async () => { await API.signOut(); showLogin(); });
  $("#resetDemo").addEventListener("click", async () => {
    await API.resetDemo();
    toast("Se restauraron los productos de ejemplo.");
    if (!$("#appView").hidden) refresh();
  });

  // ---------- Listado (paginado: aguanta miles de productos) ----------
  const PAGE = 50;
  const list = { items: [], total: 0, seq: 0 };
  const known = new Map();

  async function loadStats() {
    try {
      const st = await API.adminStats();
      $("#sTotal").textContent = fmtN(st.total);
      $("#sLib").textContent = fmtN(st.libreria);
      $("#sReg").textContent = fmtN(st.regaleria);
      $("#sPromo").textContent = fmtN(st.promo);
      $("#sOut").textContent = fmtN(st.out);
    } catch (e) { /* no crítico */ }
  }

  async function refresh() {
    loadStats();
    await loadList(true);
  }

  async function loadList(reset) {
    const seq = ++list.seq;
    const offset = reset ? 0 : list.items.length;
    $("#aMore").disabled = true;
    let res;
    try {
      res = await API.searchProducts({
        section: $("#fSection").value || null,
        promo: $("#fPromo").value ? true : null,
        q: $("#q").value.trim(),
        sort: "new", limit: PAGE, offset,
      });
    } catch (e) {
      toast("No se pudieron cargar los productos: " + errMsg(e), "err");
      return;
    }
    if (seq !== list.seq) return;
    res.items.forEach((p) => known.set(String(p.id), p));
    list.items = reset ? res.items : list.items.concat(res.items);
    list.total = res.total;
    const html = res.items.map(rowHtml).join("");
    if (reset) $("#list").innerHTML = html; else $("#list").insertAdjacentHTML("beforeend", html);
    $("#aEmpty").hidden = res.total > 0;
    $("#aMoreWrap").hidden = list.items.length >= res.total;
    $("#aMore").disabled = false;
    $("#aCount").textContent = res.total ? `Mostrando ${fmtN(list.items.length)} de ${fmtN(res.total)} productos` : "";
  }

  function priceCell(p) {
    if (p.promo && p.promo_price !== null && p.promo_price !== undefined && p.promo_price !== "") {
      return `<span class="price-old">${price(p.price)}</span><span class="is-promo">${price(p.promo_price)}</span>`;
    }
    return price(p.price);
  }

  const rowHtml = (p) => `
      <div class="row" data-id="${esc(p.id)}">
        <img class="row__img" src="${esc(p.image_url || "img/logo.svg")}" alt="" loading="lazy" />
        <div>
          <p class="row__name">${esc(p.name)}</p>
          <div class="row__meta">
            <span class="pillx">${esc(API.SECTIONS[p.section] || "Librería")}</span>
            ${p.category ? `<span class="pillx">${esc(p.category)}</span>` : ""}
            ${p.brand ? `<span class="pillx pillx--dark">${esc(p.brand)}</span>` : ""}
            ${p.promo ? `<span class="pillx pillx--orange">Promo</span>` : ""}
            ${p.featured ? `<span class="pillx pillx--orange">Destacado</span>` : ""}
            ${p.available === false ? `<span class="pillx pillx--dark">Sin stock</span>`
              : p.stock !== null && p.stock !== undefined && p.stock !== "" ? `<span class="pillx ${Number(p.stock) <= 0 ? "pillx--red" : Number(p.stock) <= 3 ? "pillx--orange" : "pillx--green"}">Stock: ${fmtN(p.stock)}</span>` : ""}
          </div>
        </div>
        <span class="row__price">${priceCell(p)}</span>
        <div class="row__actions">
          <button class="icon-btn" data-act="link" title="Copiar link del producto" aria-label="Copiar link de ${esc(p.name)}">🔗</button>
          <button class="icon-btn" data-act="edit" title="Editar" aria-label="Editar ${esc(p.name)}">✏️</button>
          <button class="icon-btn icon-btn--danger" data-act="del" title="Eliminar" aria-label="Eliminar ${esc(p.name)}">🗑️</button>
        </div>
      </div>`;

  let qTimer;
  $("#q").addEventListener("input", () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadList(true), 300); });
  $("#fSection").addEventListener("change", () => loadList(true));
  $("#fPromo").addEventListener("change", () => loadList(true));
  $("#aMore").addEventListener("click", () => loadList(false));
  $("#list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const p = known.get(btn.closest(".row").dataset.id);
    if (!p) return;
    if (btn.dataset.act === "edit") openEditor(p);
    if (btn.dataset.act === "link") {
      const url = new URL(`index.html?p=${encodeURIComponent(p.id)}`, location.href).href;
      navigator.clipboard.writeText(url).then(() => toast("🔗 Link del producto copiado"), () => window.prompt("Copiá el link del producto:", url));
    }
    if (btn.dataset.act === "del") askDelete(p);
  });

  // Sugerencias de categoría y marca según la sección elegida
  // (combina las marcas cargadas con "Agregar marca" y las que ya usan los productos)
  let formFacets = [];
  let brandList = [];
  const uniq = (arr) => [...new Map(arr.filter(Boolean).map((v) => [v.toLowerCase(), v])).values()]
    .sort((a, b) => a.localeCompare(b, "es"));
  async function loadFormFacets() {
    const section = form.section.value;
    const [fac, br] = await Promise.all([
      API.catalogFacets(section).catch(() => []),
      API.listBrands().catch(() => []),
    ]);
    formFacets = fac;
    brandList = br;
    const cats = uniq([...fac.map((c) => c.name), ...br.filter((b) => b.section === section).map((b) => b.category)]);
    $("#cats").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");
    fillBrandSuggestions();
  }
  function fillBrandSuggestions() {
    const section = form.section.value;
    const cat = form.category.value.trim().toLowerCase();
    const fromProducts = formFacets.filter((c) => !cat || c.name.toLowerCase() === cat).flatMap((c) => c.brands.map((b) => b.name));
    const fromList = brandList.filter((b) => b.section === section && (!cat || b.category.toLowerCase() === cat)).map((b) => b.name);
    $("#brands").innerHTML = uniq([...fromList, ...fromProducts]).map((b) => `<option value="${esc(b)}">`).join("");
  }

  // ---------- Editor ----------
  const form = $("#pForm");
  function setPreview(src) {
    $("#preview").hidden = !src;
    if (src) $("#preview").src = src; else $("#preview").removeAttribute("src");
    $("#dropHint").hidden = !!src;
    $("#imgActions").hidden = !src;
  }

  function openEditor(p = null) {
    editing = p;
    pendingFile = null;
    imageUrl = p?.image_url || null;
    form.reset();
    form.name.classList.remove("is-invalid");
    $(".drawer__body").scrollTop = 0;
    $("#formError").textContent = "";
    $("#edTitle").textContent = p ? "Editar producto" : "Nuevo producto";
    form.name.value = p?.name || "";
    form.section.value = p?.section || $("#fSection").value || "libreria";
    form.promo.checked = !!p?.promo;
    form.promo_price.value = p?.promo_price ?? "";
    $("#promoPriceWrap").hidden = !form.promo.checked;
    form.brand.value = p?.brand || "";
    form.category.value = p?.category || "";
    form.price.value = p?.price ?? "";
    form.stock.value = p?.stock ?? "";
    form.barcode.value = p?.barcode || "";
    form.description.value = p?.description || "";
    form.featured.checked = !!p?.featured;
    form.available.checked = p ? p.available !== false : true;
    setPreview(imageUrl);
    loadFormFacets();
    $("#editor").hidden = false;
    document.body.classList.add("no-scroll");
    setTimeout(() => form.name.focus(), 50);
  }
  function closeEditor() {
    $("#editor").hidden = true;
    document.body.classList.remove("no-scroll");
  }
  $("#newBtn").addEventListener("click", () => openEditor());
  form.section.addEventListener("change", loadFormFacets);
  form.category.addEventListener("change", fillBrandSuggestions);
  form.category.addEventListener("input", fillBrandSuggestions);
  form.promo.addEventListener("change", () => {
    $("#promoPriceWrap").hidden = !form.promo.checked;
    if (form.promo.checked) form.promo_price.focus();
  });
  $("#editor").addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeEditor(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#confirm").hidden) closeConfirm();
    else if (!$("#editor").hidden) closeEditor();
    else if (!$("#bulk").hidden) closeBulk();
    else if (!$("#brandModal").hidden) closeBrands();
    else if (!$("#mailModal").hidden) closeMail();
    else if ([...document.querySelectorAll(".x-modal")].some((m) => !m.hidden)) closeX();
  });

  // Imagen
  const fileInput = $("#file");
  function pickFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast("El archivo tiene que ser una imagen.", "err"); return; }
    if (file.size > 15 * 1024 * 1024) { toast("La imagen es muy pesada (máx. 15 MB).", "err"); return; }
    pendingFile = file;
    setPreview(URL.createObjectURL(file));
  }
  $("#drop").addEventListener("click", () => fileInput.click());
  $("#drop").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
  $("#changeImg").addEventListener("click", () => fileInput.click());
  $("#removeImg").addEventListener("click", () => { pendingFile = null; imageUrl = null; setPreview(null); });
  fileInput.addEventListener("change", () => { pickFile(fileInput.files[0]); fileInput.value = ""; });
  ["dragenter", "dragover"].forEach((ev) => $("#drop").addEventListener(ev, (e) => { e.preventDefault(); $("#drop").classList.add("is-over"); }));
  ["dragleave", "drop"].forEach((ev) => $("#drop").addEventListener(ev, (e) => { e.preventDefault(); $("#drop").classList.remove("is-over"); }));
  $("#drop").addEventListener("drop", (e) => pickFile(e.dataTransfer.files[0]));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#formError").textContent = "";
    const name = form.name.value.trim();
    form.name.classList.remove("is-invalid");
    if (!name) {
      $("#formError").textContent = "Falta el nombre del producto (primer campo de arriba).";
      form.name.classList.add("is-invalid");
      form.name.scrollIntoView({ behavior: "smooth", block: "center" });
      form.name.focus({ preventScroll: true });
      return;
    }
    const priceRaw = form.price.value.trim();
    const stockRaw = form.stock.value.trim();
    if (stockRaw !== "" && !(Number.isInteger(Number(stockRaw)) && Number(stockRaw) >= 0)) {
      $("#formError").textContent = "El stock tiene que ser un número entero (0 o más), o dejalo vacío.";
      form.stock.focus(); return;
    }
    if (priceRaw !== "" && (isNaN(Number(priceRaw)) || Number(priceRaw) < 0)) {
      $("#formError").textContent = "El precio tiene que ser un número positivo."; form.price.focus(); return;
    }
    const promoRaw = form.promo_price.value.trim();
    if (form.promo.checked) {
      if (promoRaw === "" || isNaN(Number(promoRaw)) || Number(promoRaw) < 0) {
        $("#formError").textContent = "Poné el precio de promo (o desactivá \"En promo\").";
        form.promo_price.focus(); return;
      }
      if (priceRaw !== "" && Number(promoRaw) >= Number(priceRaw)) {
        $("#formError").textContent = "El precio de promo tiene que ser menor al precio normal.";
        form.promo_price.focus(); return;
      }
    }

    const btn = $("#saveBtn");
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Guardando...`;
    const oldImage = editing?.image_url || null;
    try {
      let finalUrl = imageUrl;
      if (pendingFile) finalUrl = await API.uploadImage(pendingFile);
      const data = {
        name,
        section: form.section.value,
        promo: form.promo.checked,
        promo_price: form.promo.checked ? Math.round(Number(promoRaw)) : null,
        brand: form.brand.value.trim() || null,
        category: form.category.value.trim() || null,
        price: priceRaw === "" ? null : Math.round(Number(priceRaw)),
        stock: stockRaw === "" ? null : Number(stockRaw),
        barcode: form.barcode.value.trim() || null,
        description: form.description.value.trim() || null,
        featured: form.featured.checked,
        available: form.available.checked,
        image_url: finalUrl,
      };
      if (editing) await API.updateProduct(editing.id, data);
      else await API.createProduct(data);
      if (oldImage && oldImage !== finalUrl) API.deleteImage(oldImage).catch(() => {});
      closeEditor();
      toast(editing ? "Producto actualizado ✔" : "Producto publicado ✔");
      await refresh();
    } catch (err) {
      $("#formError").textContent = /barcode/i.test(errMsg(err))
        ? "Ese código de barras ya lo tiene otro producto."
        : "No se pudo guardar: " + errMsg(err);
    } finally {
      btn.disabled = false;
      btn.textContent = "Guardar";
    }
  });

  // ---------- Confirmación genérica ----------
  let confirmFn = null;
  function askConfirm({ title, text, ok, danger = true, run }) {
    $("#cfText").textContent = title;
    $("#cfSub").textContent = text;
    $("#cfOk").textContent = ok;
    $("#cfOk").className = "btn " + (danger ? "btn--danger" : "btn--primary");
    confirmFn = run;
    $("#confirm").hidden = false;
    $("#cfOk").focus();
  }
  function closeConfirm() { $("#confirm").hidden = true; confirmFn = null; }
  $("#confirm").addEventListener("click", (e) => { if (e.target.closest("[data-cancel]")) closeConfirm(); });
  $("#cfOk").addEventListener("click", async () => {
    const run = confirmFn;
    if (!run) return;
    const label = $("#cfOk").textContent;
    $("#cfOk").disabled = true;
    $("#cfOk").innerHTML = `<span class="spinner"></span> Procesando...`;
    try {
      await run();
      closeConfirm();
    } catch (err) {
      toast(errMsg(err), "err");
    } finally {
      $("#cfOk").disabled = false;
      $("#cfOk").textContent = label;
    }
  });

  // ---------- Eliminar ----------
  function askDelete(p) {
    askConfirm({
      title: `¿Eliminar "${p.name}"?`,
      text: "Esta acción no se puede deshacer.",
      ok: "Eliminar",
      run: async () => {
        await API.deleteProduct(p.id);
        API.deleteImage(p.image_url).catch(() => {});
        toast("Producto eliminado");
        await refresh();
      },
    });
  }

  // ---------- Actualización masiva de precios ----------
  const bulk = $("#bulk"), bf = $("#bulkForm");
  let facets = { brands: [], categories: [] };
  let lastPreview = null;
  const calc = (price, pct, r) => Math.max(Math.round((Number(price) * (1 + pct / 100)) / r) * r, 0);

  async function openBulk() {
    bf.reset();
    $("#bulkError").textContent = "";
    $("#bulkPreview").innerHTML = "";
    bulk.hidden = false;
    document.body.classList.add("no-scroll");
    try { facets = await API.priceFacets(); } catch (e) { facets = { brands: [], categories: [] }; }
    fillValues();
    updatePreview();
    renderHistory();
  }
  function closeBulk() { bulk.hidden = true; document.body.classList.remove("no-scroll"); }

  function fillValues() {
    const scope = bf.scope.value;
    $("#valueWrap").hidden = !(scope === "brand" || scope === "category");
    $("#valueLabel").textContent = scope === "brand" ? "Marca" : "Categoría";
    const list = scope === "brand" ? facets.brands : facets.categories;
    bf.value.innerHTML = list.length
      ? list.map((x) => `<option value="${esc(x.name)}">${esc(x.name)} (${fmtN(x.total)})</option>`).join("")
      : `<option value="">No hay ${scope === "brand" ? "marcas" : "categorías"} cargadas</option>`;
  }
  function bulkFilters() {
    const scope = bf.scope.value, v = bf.value.value || null;
    const needsValue = scope === "brand" || scope === "category";
    return {
      brand: scope === "brand" ? v : null,
      category: scope === "category" ? v : null,
      section: scope === "libreria" || scope === "regaleria" ? scope : null,
      missing: needsValue && !v,
    };
  }
  function bulkPercent() {
    const n = Number(String(bf.percent.value).replace(",", "."));
    if (!n || n <= 0 || n > 500) return null;
    return bf.dir.value === "down" ? -n : n;
  }

  let pvTimer, pvSeq = 0;
  function updatePreview() {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(async () => {
      const seq = ++pvSeq;
      const f = bulkFilters(), pct = bulkPercent(), r = Number(bf.round.value);
      $("#bulkApply").disabled = true;
      lastPreview = null;
      if (f.missing) { $("#bulkPreview").innerHTML = "Elegí una opción para ver qué productos se actualizan."; return; }
      let pv;
      try { pv = await API.previewPriceUpdate(f); } catch (e) { $("#bulkPreview").textContent = "No se pudo calcular la vista previa."; return; }
      if (seq !== pvSeq) return;
      if (!pv.total) { $("#bulkPreview").innerHTML = "No hay productos con precio cargado para esa selección."; return; }
      const head = pct === null
        ? `Hay <b>${fmtN(pv.total)}</b> productos con precio en esta selección. Ingresá el porcentaje.`
        : `Se van a ${pct > 0 ? "aumentar" : "rebajar"} <b>${fmtN(pv.total)}</b> productos un <b>${Math.abs(pct)}%</b>. Ejemplos:`;
      const rows = pct === null ? "" : `<ul>${pv.sample.map((p) =>
        `<li><span>${esc(p.name)}</span><span><span class="old">${price(p.price)}</span><span class="new ${pct < 0 ? "is-down" : ""}">${price(calc(p.price, pct, r))}</span></span></li>`).join("")}</ul>`;
      $("#bulkPreview").innerHTML = head + rows;
      if (pct !== null) { lastPreview = { ...f, total: pv.total, percent: pct, round: r }; $("#bulkApply").disabled = false; }
    }, 250);
  }
  ["change", "input"].forEach((ev) => bf.addEventListener(ev, (e) => {
    if (e.target === bf.scope) fillValues();
    $("#bulkError").textContent = "";
    updatePreview();
  }));

  bf.addEventListener("submit", (e) => {
    e.preventDefault();
    const pv = lastPreview;
    if (!pv) { $("#bulkError").textContent = "Completá el porcentaje (entre 0,1 y 500)."; return; }
    const what = pv.brand ? `a la marca ${pv.brand}` : pv.category ? `a la categoría ${pv.category}`
      : pv.section ? `a toda la ${API.SECTIONS[pv.section].toLowerCase()}` : "a todos los productos";
    askConfirm({
      title: `¿${pv.percent > 0 ? "Aumentar" : "Rebajar"} ${Math.abs(pv.percent)}% ${what}?`,
      text: `Se van a actualizar ${fmtN(pv.total)} productos. Si te equivocás, lo podés deshacer desde "Últimos cambios de precios".`,
      ok: "Sí, actualizar precios",
      danger: false,
      run: async () => {
        const res = await API.applyPriceUpdate({ section: pv.section, brand: pv.brand, category: pv.category, percent: pv.percent, round: pv.round });
        toast(`Precios actualizados: ${fmtN(res.affected)} productos ✔`);
        bf.percent.value = "";
        await refresh();
        updatePreview();
        renderHistory();
      },
    });
  });

  async function renderHistory() {
    let list = [];
    try { list = await API.listPriceBatches(); } catch (e) { $("#bulkHist").innerHTML = `<p class="muted">No se pudo cargar el historial.</p>`; return; }
    if (!list.length) { $("#bulkHist").innerHTML = `<p class="muted">Todavía no hubo cambios masivos.</p>`; return; }
    const undoable = list.find((b) => !b.reverted_at);
    $("#bulkHist").innerHTML = list.map((b) => {
      const up = Number(b.percent) > 0;
      const d = new Date(b.created_at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      return `<div class="hist-row ${b.reverted_at ? "is-reverted" : ""}">
        <div><b>${esc(b.description)}</b> · <span class="${up ? "pct-up" : "pct-down"}">${up ? "+" : ""}${Number(b.percent)}%</span><br>
        <span class="muted">${d} · ${fmtN(b.affected)} productos${b.reverted_at ? " · deshecho" : ""}</span></div>
        ${undoable && undoable.id === b.id ? `<button type="button" class="btn btn--outline btn--sm" data-undo="${esc(b.id)}">Deshacer</button>` : ""}
      </div>`;
    }).join("");
  }
  $("#bulkHist").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-undo]");
    if (!btn) return;
    askConfirm({
      title: "¿Deshacer este cambio de precios?",
      text: "Los productos vuelven al precio que tenían antes de ese cambio.",
      ok: "Sí, deshacer",
      danger: false,
      run: async () => {
        const n = await API.revertPriceUpdate(btn.dataset.undo);
        toast(`Cambio deshecho: ${fmtN(n)} productos volvieron a su precio anterior.`);
        await refresh();
        updatePreview();
        renderHistory();
      },
    });
  });

  // ---------- Copia de seguridad en Excel ----------
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src; s.onload = res; s.onerror = () => rej(new Error("No se pudo cargar el generador de Excel. Revisá la conexión."));
      document.head.appendChild(s);
    });
  }
  $("#excelBtn").addEventListener("click", async () => {
    const btn = $("#excelBtn");
    const label = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner spinner--dark"></span> Preparando...`;
    try {
      if (!window.XLSX) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js");
      const [items, brandsAll] = await Promise.all([
        API.exportProducts((n) => { btn.innerHTML = `<span class="spinner spinner--dark"></span> ${fmtN(n)} productos...`; }),
        API.listBrands().catch(() => []),
      ]);
      const yes = (v) => (v ? "Sí" : "No");
      const num = (v) => (v === null || v === undefined || v === "" ? "" : Number(v));
      const img = (u) => (!u ? "" : u.startsWith("data:") ? "(imagen de ejemplo)" : u);
      const rows = items.map((p) => ({
        "Sección": API.SECTIONS[p.section] || p.section || "",
        "Categoría": p.category || "",
        "Marca": p.brand || "",
        "Nombre": p.name || "",
        "Precio": num(p.price),
        "En promo": yes(p.promo),
        "Precio promo": num(p.promo_price),
        "Destacado": yes(p.featured),
        "Disponible": yes(p.available !== false),
        "Stock": num(p.stock),
        "Código de barras": p.barcode || "",
        "Descripción": p.description || "",
        "Foto": img(p.image_url),
        "Creado": p.created_at ? new Date(p.created_at).toLocaleString("es-AR") : "",
        "ID": p.id,
      }));
      const brandRows = brandsAll.map((b) => ({
        "Sección": API.SECTIONS[b.section] || b.section, "Categoría": b.category, "Marca": b.name,
      }));
      const X = window.XLSX;
      const wb = X.utils.book_new();
      const ws = X.utils.json_to_sheet(rows.length ? rows : [{ "Sección": "", "Categoría": "", "Marca": "", "Nombre": "(sin productos)" }]);
      ws["!cols"] = [12, 18, 16, 40, 10, 9, 12, 10, 10, 8, 16, 50, 40, 18, 38].map((w) => ({ wch: w }));
      ws["!autofilter"] = { ref: ws["!ref"] };
      X.utils.book_append_sheet(wb, ws, "Productos");
      const wb2 = X.utils.json_to_sheet(brandRows.length ? brandRows : [{ "Sección": "", "Categoría": "", "Marca": "(sin marcas)" }]);
      wb2["!cols"] = [{ wch: 12 }, { wch: 22 }, { wch: 22 }];
      X.utils.book_append_sheet(wb, wb2, "Marcas");
      const d = new Date();
      const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      X.writeFile(wb, `elfortin-productos-${stamp}.xlsx`);
      toast(`Excel descargado: ${fmtN(items.length)} productos ✔`);
    } catch (err) {
      toast("No se pudo generar el Excel: " + errMsg(err), "err");
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });

  // ---------- Marcas ----------
  const brandModal = $("#brandModal"), mf = $("#brandForm");
  let brandFacets = { libreria: [], regaleria: [] };
  let lastAddedBrand = null;

  async function openBrands() {
    $("#brandError").textContent = "";
    mf.brand.value = "";
    if (!mf.category.value) mf.section.value = $("#fSection").value || "libreria";
    brandModal.hidden = false;
    document.body.classList.add("no-scroll");
    await renderBrands(true);
    (mf.category.value ? mf.brand : mf.category).focus();
  }
  function closeBrands() { brandModal.hidden = true; document.body.classList.remove("no-scroll"); }

  async function renderBrands(reloadFacets) {
    const section = mf.section.value;
    if (reloadFacets) {
      const [lib, reg] = await Promise.all([
        API.catalogFacets("libreria").catch(() => []),
        API.catalogFacets("regaleria").catch(() => []),
      ]);
      brandFacets = { libreria: lib, regaleria: reg };
    }
    try { brandList = await API.listBrands(); } catch (e) { brandList = []; }
    const facs = brandFacets[section] || [];
    const count = (cat, name) => {
      const c = facs.find((x) => x.name.toLowerCase() === cat.toLowerCase());
      const b = c && c.brands.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return b ? b.total : 0;
    };
    const mine = brandList.filter((b) => b.section === section);
    const cats = uniq([...mine.map((b) => b.category), ...facs.map((c) => c.name)]);
    $("#brandCats").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");
    $("#brandListTitle").textContent = `Marcas cargadas en ${API.SECTIONS[section]} (${mine.length})`;
    if (!mine.length) {
      $("#brandList").innerHTML = `<p class="muted">Todavía no hay marcas cargadas en ${API.SECTIONS[section].toLowerCase()}.</p>`;
      return;
    }
    const groups = new Map();
    mine.forEach((b) => {
      const k = b.category.toLowerCase();
      if (!groups.has(k)) groups.set(k, { name: b.category, items: [] });
      groups.get(k).items.push(b);
    });
    $("#brandList").innerHTML = [...groups.values()]
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
      .map((g) => `
        <div class="bl-group">
          <h4>${esc(g.name)} <small>· ${g.items.length} ${g.items.length === 1 ? "marca" : "marcas"}</small></h4>
          <div class="bl-chips">${g.items.sort((a, b) => a.name.localeCompare(b.name, "es")).map((b) => {
            const n = count(g.name, b.name);
            return `<span class="bl-chip ${lastAddedBrand === b.id ? "is-new" : ""}">${esc(b.name)}
              <small>${n} ${n === 1 ? "producto" : "productos"}</small>
              <button type="button" data-bdel="${esc(b.id)}" aria-label="Quitar la marca ${esc(b.name)} de ${esc(g.name)}" title="Quitar">✕</button></span>`;
          }).join("")}</div>
        </div>`).join("");
  }

  mf.section.addEventListener("change", () => { mf.category.value = ""; renderBrands(false); });
  mf.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#brandError").textContent = "";
    if (!mf.category.value.trim()) { $("#brandError").textContent = "Escribí o elegí la categoría (ej: Biromes)."; mf.category.focus(); return; }
    if (!mf.brand.value.trim()) { $("#brandError").textContent = "Escribí el nombre de la marca (ej: BIC)."; mf.brand.focus(); return; }
    const btn = $("#brandSave");
    btn.disabled = true;
    try {
      const b = await API.createBrand({ section: mf.section.value, category: mf.category.value, name: mf.brand.value });
      lastAddedBrand = b.id;
      toast(`Marca "${b.name}" agregada a ${b.category} ✔`);
      mf.brand.value = "";
      await renderBrands(false);
      mf.brand.focus();
    } catch (err) {
      $("#brandError").textContent = errMsg(err);
    } finally {
      btn.disabled = false;
    }
  });
  $("#brandList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-bdel]");
    if (!btn) return;
    const b = brandList.find((x) => String(x.id) === btn.dataset.bdel);
    if (!b) return;
    askConfirm({
      title: `¿Quitar la marca "${b.name}" de ${b.category}?`,
      text: "Deja de aparecer como sugerencia. Los productos que ya tienen esta marca no se modifican.",
      ok: "Quitar marca",
      run: async () => {
        await API.deleteBrand(b.id);
        toast(`Marca "${b.name}" quitada`);
        await renderBrands(false);
      },
    });
  });
  $("#brandBtn").addEventListener("click", openBrands);
  brandModal.addEventListener("click", (e) => { if (e.target.closest("[data-mclose]")) closeBrands(); });

  $("#bulkBtn").addEventListener("click", openBulk);
  bulk.addEventListener("click", (e) => { if (e.target.closest("[data-bclose]")) closeBulk(); });


  // ---------- Código de barras: el lector "escribe" el código y aprieta Enter ----------
  form.barcode.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); form.description.focus(); }
  });

  // ---------- Pestañas ----------
  function showTab(tab) {
    document.querySelectorAll(".a-tab").forEach((t) => {
      const on = t.dataset.tab === tab;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-selected", String(on));
    });
    $("#tabProducts").hidden = tab !== "products";
    $("#tabOrders").hidden = tab !== "orders";
    $("#tabSettings").hidden = tab !== "settings";
    $("#tabCash").hidden = tab !== "cash";
    if (tab === "cash") showCash(cashSub);
    if (tab === "orders") loadOrders(true);
    if (tab === "settings") loadSettingsTab();
  }
  document.querySelectorAll(".a-tab").forEach((t) => t.addEventListener("click", () => showTab(t.dataset.tab)));

  // ---------- Pedidos ----------
  const O_PAGE = 30;
  const ostate = { items: [], total: 0, seq: 0 };
  const STATUS_LABEL = { new: "Nuevo", confirmed: "Confirmado", ready: "Listo", delivered: "Entregado", cancelled: "Cancelado" };
  const ago = (iso) => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return "recién";
    if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `hace ${h} h`;
    return new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  };
  // Teléfono argentino → número de WhatsApp (ej: "011 15 5555-1234" → 5491155551234)
  const waNumber = (phone) => {
    let d = String(phone || "").replace(/\D/g, "");
    if (d.startsWith("549") && d.length === 13) return d;
    if (d.startsWith("54") && (d.length === 12 || d.length === 14)) d = d.slice(2);
    if (d.startsWith("9") && d.length === 11) d = d.slice(1);
    if (d.startsWith("0")) d = d.slice(1);
    if (d.length === 12) {
      for (const n of [2, 3, 4]) if (d.slice(n, n + 2) === "15") { d = d.slice(0, n) + d.slice(n + 2); break; }
    }
    return d.length === 10 ? "549" + d : d;
  };
  const waBuyer = (o) => {
    const d = waNumber(o.customer_phone);
    return `https://wa.me/${d}?text=${encodeURIComponent(`Hola ${o.customer_name.split(" ")[0]}! Te escribo de El Fortín por tu pedido #${o.number}.`)}`;
  };

  function orderHtml(o) {
    const items = o.order_items || o.items || [];
    const pickup = o.delivery_method === "pickup";
    const ageH = (Date.now() - new Date(o.created_at)) / 3600e3;
    const late = o.status === "new" ? (ageH >= 24 ? "is-late2" : ageH >= 2 ? "is-late1" : "") : "";
    const pay = o.payment_method === "transfer" ? "🏦 Transferencia" : pickup ? "💵💳 Efectivo o tarjeta al retirar" : "💵💳 Efectivo o tarjeta al recibir";
    const btn = (action, label, cls = "btn--outline") => `<button class="btn btn--sm ${cls}" data-oact="${action}">${label}</button>`;
    let actions = "";
    if (o.status === "new") actions = btn("confirm", "✔ Confirmar venta", "btn--primary") + btn("cancel", "Cancelar");
    else if (o.status === "confirmed") actions = btn(o.paid ? "unpaid" : "paid", o.paid ? "Marcar no pagado" : "💰 Marcar pagado")
      + btn("ready", pickup ? "📦 Listo para retirar" : "📦 Listo para enviar", "btn--primary") + btn("delivered", "Entregado") + btn("cancel", "Cancelar");
    else if (o.status === "ready") actions = btn(o.paid ? "unpaid" : "paid", o.paid ? "Marcar no pagado" : "💰 Marcar pagado")
      + btn("delivered", "✔ Entregado", "btn--primary") + btn("cancel", "Cancelar");
    else if (o.status === "delivered" && !o.paid) actions = btn("paid", "💰 Marcar pagado");
    return `
      <article class="o-card ${late} is-${o.status}" data-oid="${esc(o.id)}">
        <header class="o-card__head">
          <div><b class="o-num">#${o.number}</b> <span class="muted">${ago(o.created_at)}</span>
            ${late ? `<span class="pillx pillx--red">${late === "is-late2" ? "Más de 24 h sin confirmar" : "Más de 2 h sin confirmar"}</span>` : ""}</div>
          <div class="o-chips">
            <span class="o-status o-status--${o.status}">${STATUS_LABEL[o.status] || o.status}</span>
            <span class="pillx ${o.paid ? "pillx--green" : "pillx--dark"}">${o.paid ? "Pagado" : "Sin pagar"}</span>
          </div>
        </header>
        <div class="o-card__body">
          <div class="o-buyer">
            <b>${esc(o.customer_name)}</b>
            <a href="${esc(waBuyer(o))}" target="_blank" rel="noopener" class="o-wa">💬 ${esc(o.customer_phone)}</a>
            ${o.customer_email ? `<a href="mailto:${esc(o.customer_email)}" class="muted">${esc(o.customer_email)}</a>` : ""}
            <span>${pickup ? "🏪 Retira en el local" : `🛵 Envío a coordinar: <b>${esc(o.address || "")}</b>`}</span>
            <span>${pay}</span>
            ${o.notes ? `<span class="o-notes">📝 ${esc(o.notes)}</span>` : ""}
          </div>
          <ul class="o-items">
            ${items.map((i) => `<li><span>${i.quantity} × ${esc(i.name)}</span><b>${i.subtotal === null || i.subtotal === undefined ? "A consultar" : price(i.subtotal)}</b></li>`).join("")}
            <li class="o-total"><span>Total</span><b>${price(o.total)}${o.has_unpriced ? " + a consultar" : ""}</b></li>
          </ul>
        </div>
        <footer class="o-card__actions">${actions}<button class="btn btn--sm btn--ghost-dark" data-ohist>🕘 Historial</button></footer>
        <div class="o-hist" hidden></div>
      </article>`;
  }

  async function loadOrders(reset) {
    const seq = ++ostate.seq;
    const offset = reset ? 0 : ostate.items.length;
    let res;
    try {
      res = await API.listOrders({ filter: $("#oFilter").value, q: $("#oq").value, limit: O_PAGE, offset });
    } catch (e) {
      toast("No se pudieron cargar los pedidos: " + errMsg(e), "err");
      return;
    }
    if (seq !== ostate.seq) return;
    ostate.items = reset ? res.items : ostate.items.concat(res.items);
    ostate.total = res.total;
    const html = res.items.map(orderHtml).join("");
    if (reset) $("#oList").innerHTML = html; else $("#oList").insertAdjacentHTML("beforeend", html);
    $("#oEmpty").hidden = res.total > 0;
    $("#oMoreWrap").hidden = ostate.items.length >= res.total;
    $("#oCount").textContent = res.total ? `Mostrando ${fmtN(ostate.items.length)} de ${fmtN(res.total)} pedidos` : "";
  }

  let oqTimer;
  $("#oq").addEventListener("input", () => { clearTimeout(oqTimer); oqTimer = setTimeout(() => loadOrders(true), 300); });
  $("#oFilter").addEventListener("change", () => loadOrders(true));
  $("#oMore").addEventListener("click", () => loadOrders(false));
  document.querySelectorAll("[data-ofilter]").forEach((b) => b.addEventListener("click", () => {
    $("#oFilter").value = b.dataset.ofilter; loadOrders(true);
  }));

  const EVENT_LABEL = { new: "Pedido recibido", confirmed: "Venta confirmada (stock descontado)", ready: "Listo para retirar / enviar",
    delivered: "Entregado", cancelled: "Cancelado", paid: "Marcado como pagado", unpaid: "Marcado como no pagado" };
  $("#oList").addEventListener("click", async (e) => {
    const hb = e.target.closest("[data-ohist]");
    if (hb) {
      const cardEl = hb.closest(".o-card"), box = $(".o-hist", cardEl);
      if (!box.hidden) { box.hidden = true; return; }
      const o = ostate.items.find((x) => String(x.id) === cardEl.dataset.oid);
      box.hidden = false;
      box.innerHTML = `<span class="muted">Cargando...</span>`;
      const ev = o ? await API.orderEvents(o) : [];
      box.innerHTML = ev.length ? `<ol>${ev.map((x) => `<li><b>${esc(EVENT_LABEL[x.event] || x.event)}</b> · ${new Date(x.at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${x.actor ? ` <span class="muted">por ${esc(x.actor)}</span>` : ""}</li>`).join("")}</ol>`
        : `<span class="muted">Sin historial todavía.</span>`;
      return;
    }
    const b = e.target.closest("[data-oact]");
    if (!b) return;
    const o = ostate.items.find((x) => String(x.id) === b.closest(".o-card").dataset.oid);
    if (!o) return;
    const action = b.dataset.oact;
    const after = async (msg) => { toast(msg); await Promise.all([loadOrders(true), refreshCounts(), loadStats()]); };
    if (action === "confirm") {
      const n = (o.order_items || []).reduce((a, i) => a + i.quantity, 0);
      askConfirm({
        title: `¿Confirmar la venta del pedido #${o.number}?`,
        text: `Se descuenta del stock lo que pidió ${o.customer_name} (${n} ${n === 1 ? "unidad" : "unidades"}). Los productos sin stock cargado no se tocan.`,
        ok: "Sí, confirmar venta", danger: false,
        run: async () => { await API.confirmOrder(o.id); await after(`Pedido #${o.number} confirmado: stock actualizado ✔`); },
      });
    } else if (action === "cancel") {
      askConfirm({
        title: `¿Cancelar el pedido #${o.number}?`,
        text: o.stock_applied ? "La venta ya estaba confirmada: el stock vuelve a sumarse." : "No se toca el stock porque la venta no estaba confirmada.",
        ok: "Cancelar pedido",
        run: async () => { await API.updateOrder(o.id, "cancel"); await after(`Pedido #${o.number} cancelado`); },
      });
    } else {
      const msgs = { paid: "marcado como pagado", unpaid: "marcado como no pagado", ready: "listo", delivered: "entregado" };
      b.disabled = true;
      API.updateOrder(o.id, action)
        .then(() => after(`Pedido #${o.number} ${msgs[action]} ✔`))
        .catch((err) => { toast(errMsg(err), "err"); b.disabled = false; });
    }
  });

  // ---------- Avisos: contador, sonido y notificación cuando entra un pedido ----------
  let lastLatest = null, watchTimer = null;
  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.18].forEach((t, k) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = k ? 1046 : 784; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.25);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
      });
    } catch (e) { /* sin sonido */ }
  }
  async function refreshCounts() {
    let c;
    try { c = await API.orderCounts(); } catch (e) { return; }
    $("#oNew").textContent = fmtN(c.new);
    $("#oActive").textContent = fmtN(c.to_deliver);
    $("#oUnpaid").textContent = fmtN(c.unpaid_transfer);
    $("#ordersBadge").textContent = c.new > 99 ? "99+" : c.new;
    $("#ordersBadge").hidden = !c.new;
    $("#ordersBadge").classList.toggle("is-late", c.overdue > 0);
    document.title = c.new ? `(${c.new}) Panel · El Fortín` : "Panel · El Fortín";
    if (lastLatest && c.latest && c.latest > lastLatest) {
      beep();
      toast("🛒 ¡Entró un pedido nuevo!");
      if ("Notification" in window && Notification.permission === "granted") {
        try { new Notification("El Fortín: nuevo pedido", { body: "Entró un pedido en la tienda. Abrí el panel para confirmarlo.", icon: "img/icon-192.png" }); } catch (e) { /* ignorar */ }
      }
      if (!$("#tabOrders").hidden) loadOrders(true);
    }
    if (c.latest) lastLatest = c.latest;
  }
  function startOrderWatch() {
    if ("Notification" in window && Notification.permission === "default") $("#notifBtn").hidden = false;
    refreshCounts();
    clearInterval(watchTimer);
    watchTimer = setInterval(refreshCounts, 45000);
  }
  // =========================================================
  // Caja: vender en el mostrador, resumen, ventas, por cobrar, compras, costos
  // =========================================================
  const U = window.FortinUtils;
  const METHOD = { cash: "Efectivo", transfer: "Transferencia", card: "Tarjeta", other: "Otro" };
  const money = (v) => price(Math.round(Number(v) || 0));
  const dmy = (d) => (d ? d.split("-").reverse().join("/") : "");
  let cashSub = "pos";
  function showCash(sub) {
    cashSub = sub;
    document.querySelectorAll(".c-subtab").forEach((b) => b.classList.toggle("is-active", b.dataset.csub === sub));
    document.querySelectorAll(".c-pane").forEach((p) => { p.hidden = p.dataset.cpane !== sub; });
    $("#cashWarn").hidden = true;
    if (sub === "pos") { renderPos(); setTimeout(() => $("#posScan").focus(), 50); }
    if (sub === "summary") loadSummary();
    if (sub === "sales") loadSales(true);
    if (sub === "debts") loadDebts();
    if (sub === "purchases") { if (!$("#purForm").date.value) $("#purForm").date.value = API.todayAR(); loadPurchases(); }
    if (sub === "costs") loadCosts(true);
    refreshDebtBadge();
  }
  document.querySelectorAll(".c-subtab").forEach((b) => b.addEventListener("click", () => showCash(b.dataset.csub)));
  const cashError = (e) => {
    $("#cashWarn").hidden = false;
    $("#cashWarn").innerHTML = /caja\.sql/.test(errMsg(e)) ? "⚠️ Falta instalar la Caja en Supabase: corré <b>supabase/caja.sql</b> en el SQL Editor." : esc(errMsg(e));
  };
  async function refreshDebtBadge() {
    try {
      const r = await API.listSales({ onlyDebt: true, limit: 1 });
      $("#debtBadge").textContent = r.total; $("#debtBadge").hidden = !r.total;
    } catch (e) { $("#debtBadge").hidden = true; }
  }

  // ---------- Vender ----------
  let posLines = [];
  const pf = $("#posForm");
  const posTotal = () => posLines.reduce((a, l) => a + (Number(l.unit_price) || 0) * l.quantity, 0);
  function addToPos(p) {
    const ex = posLines.find((l) => l.product_id === p.id);
    if (ex) ex.quantity = Math.min(999, ex.quantity + 1);
    else posLines.push({ product_id: p.id, name: p.name, quantity: 1, unit_price: U.effPrice(p) ?? 0, stock: p.stock ?? null, brand: p.brand });
    $("#posResults").hidden = true;
    $("#posScan").value = "";
    renderPos();
    $("#posScan").focus();
  }
  function renderPos() {
    $("#posLines").innerHTML = posLines.length ? posLines.map((l, k) => {
      const over = l.product_id && l.stock !== null && l.stock !== undefined && l.quantity > Number(l.stock);
      return `<div class="pos-line" data-k="${k}">
        <div>${l.product_id ? `<b>${esc(l.name)}</b>` : `<input class="pname" data-f="name" value="${esc(l.name)}" placeholder="¿Qué vendiste?" maxlength="120" />`}
          <span class="muted">${l.product_id ? (l.stock === null || l.stock === undefined ? "Stock sin controlar" : `Stock: ${fmtN(l.stock)}`) : "No está cargado en la tienda"}${over ? ` · <span class="warn">vendés más de lo que figura</span>` : ""}</span></div>
        <div class="qty qty--sm"><button type="button" data-q="-1" aria-label="Restar">−</button><input type="number" min="1" max="999" value="${l.quantity}" data-f="quantity" aria-label="Cantidad" /><button type="button" data-q="1" aria-label="Sumar">+</button></div>
        <div class="pp-wrap"><input class="pp" type="number" min="0" step="1" value="${l.unit_price}" data-f="unit_price" aria-label="Precio unitario" /></div>
        <span class="sub">${money(l.unit_price * l.quantity)}</span>
        <button type="button" class="ci__del" data-del aria-label="Quitar">✕</button>
      </div>`;
    }).join("") : `<div class="pos-empty">Escaneá un producto con el lector o buscalo por nombre para empezar la venta.</div>`;
    $("#posTotal").textContent = money(posTotal());
    $("#posSave").disabled = !posLines.length;
  }
  $("#posLines").addEventListener("click", (e) => {
    const row = e.target.closest(".pos-line"); if (!row) return;
    const l = posLines[Number(row.dataset.k)];
    if (e.target.closest("[data-del]")) posLines.splice(Number(row.dataset.k), 1);
    else if (e.target.closest("[data-q]")) l.quantity = Math.max(1, Math.min(999, l.quantity + Number(e.target.closest("[data-q]").dataset.q)));
    else return;
    renderPos();
  });
  $("#posLines").addEventListener("change", (e) => {
    const row = e.target.closest(".pos-line"); if (!row) return;
    const l = posLines[Number(row.dataset.k)], f = e.target.dataset.f;
    if (f === "quantity") l.quantity = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1));
    if (f === "unit_price") l.unit_price = Math.max(0, Math.round(Number(e.target.value) || 0));
    if (f === "name") l.name = e.target.value.trim();
    renderPos();
  });
  $("#posManual").addEventListener("click", () => {
    posLines.push({ product_id: null, name: "", quantity: 1, unit_price: 0 });
    renderPos();
    const inputs = document.querySelectorAll("#posLines .pname");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });
  let posTimer, posSeq = 0, posFound = [];
  async function posSearch(q) {
    const seq = ++posSeq;
    if (q.length < 2) { $("#posResults").hidden = true; return; }
    let res;
    try { res = await API.searchProducts({ q, limit: 8, sort: "name" }); } catch (e) { return; }
    if (seq !== posSeq) return;
    posFound = res.items;
    $("#posResults").hidden = false;
    $("#posResults").innerHTML = posFound.length ? posFound.map((p, k) => `<button type="button" class="pos-res" data-pk="${k}">
        <span>${esc(p.name)} <small>${esc([p.brand, p.category].filter(Boolean).join(" · "))}</small></span>
        <span>${money(U.effPrice(p))} <small>${p.stock === null || p.stock === undefined ? "" : `· stock ${fmtN(p.stock)}`}</small></span></button>`).join("")
      : `<div class="pos-res">No encontramos “${esc(q)}”. Podés agregarlo como “algo que no está cargado”.</div>`;
  }
  $("#posScan").addEventListener("input", (e) => { clearTimeout(posTimer); posTimer = setTimeout(() => posSearch(e.target.value.trim()), 250); });
  $("#posScan").addEventListener("keydown", async (e) => {
    if (e.key === "ArrowDown") { const f = document.querySelector("#posResults .pos-res[data-pk]"); if (f) { e.preventDefault(); f.focus(); } return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = e.target.value.trim();
    if (!q) return;
    clearTimeout(posTimer);
    try {
      const p = await API.findByBarcode(q);
      if (p) { addToPos(p); return; }
    } catch (err) { /* sigue con la búsqueda por nombre */ }
    await posSearch(q);
    if (posFound.length === 1) addToPos(posFound[0]);
    else if (!posFound.length) toast(`No hay ningún producto con el código o nombre “${q}”.`, "err");
  });
  $("#posResults").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pk]"); if (b) addToPos(posFound[Number(b.dataset.pk)]);
  });
  pf.addEventListener("change", (e) => {
    if (e.target.name !== "cond") return;
    const c = pf.cond.value;
    $("#posPaidWrap").hidden = c !== "partial";
    $("#posCustWrap").hidden = c === "full";
  });
  $("#posClear").addEventListener("click", () => { posLines = []; renderPos(); $("#posScan").focus(); });
  pf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#posError"); err.textContent = "";
    if (!posLines.length) return;
    if (posLines.some((l) => !l.name)) { err.textContent = "Escribí el nombre de lo que no está cargado."; return; }
    const total = posTotal(), cond = pf.cond.value;
    let paid = total;
    if (cond === "later") paid = 0;
    if (cond === "partial") {
      paid = Math.round(Number(pf.paid.value));
      if (!(paid > 0 && paid < total)) { err.textContent = `Lo cobrado tiene que ser más de $ 0 y menos que el total (${money(total)}).`; pf.paid.focus(); return; }
    }
    if (cond !== "full" && !pf.customer.value.trim()) { err.textContent = "Poné el nombre del cliente para saber quién debe."; pf.customer.focus(); return; }
    const btn = $("#posSave"); btn.disabled = true;
    try {
      const r = await API.registerSale({
        items: posLines.map((l) => ({ product_id: l.product_id, name: l.name, quantity: l.quantity, unit_price: Number(l.unit_price) || 0 })),
        method: pf.method.value, paid, customer: pf.customer.value, phone: pf.phone.value, notes: pf.notes.value, discountStock: pf.discount.checked,
      });
      toast(`Venta #${r.number} registrada: ${money(r.total)}${r.balance > 0 ? ` · queda debiendo ${money(r.balance)}` : ""} ✔`);
      if (r.stock_zero && r.stock_zero.length) toast(`Quedaron sin stock: ${r.stock_zero.join(", ")}`, "err");
      posLines = []; pf.reset(); $("#posPaidWrap").hidden = true; $("#posCustWrap").hidden = true;
      renderPos(); loadStats(); refreshDebtBadge();
      $("#posScan").focus();
    } catch (e2) { err.textContent = errMsg(e2); cashError(e2); }
    finally { btn.disabled = !posLines.length; }
  });

  // ---------- Resumen ----------
  function periodRange(v) {
    const today = API.todayAR(), [y, m] = today.split("-").map(Number);
    const ymd = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    const last = (yy, mm) => new Date(yy, mm, 0).getDate();
    if (v === "this") return [ymd(y, m, 1), ymd(y, m, last(y, m))];
    if (v === "prev") { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return [ymd(py, pm, 1), ymd(py, pm, last(py, pm))]; }
    return [null, null];
  }
  const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  async function loadSummary() {
    const v = $("#sumPeriod").value, [from, to] = periodRange(v);
    let s;
    try { s = await API.cashSummary(from, to); } catch (e) { cashError(e); return; }
    const row = (label, val, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${money(val)}</td></tr>`;
    let html = row("Ingresos por ventas de la web", s.online_income)
      + row("Ingresos por ventas en el local (cobrado)", s.direct_income)
      + row("Total de ingresos", s.income, "tot")
      + row("Compras de mercadería", -s.purchases)
      + row("Flujo de caja neto", s.net, "tot " + (s.net < 0 ? "neg" : "pos"));
    if (v === "all") {
      const res = s.income + s.inventory - s.purchases;
      html += row("Inventario valorizado (stock × costo)", s.inventory, "sub")
        + `<tr class="tot ${res < 0 ? "neg" : "pos"}"><td>Resultado acumulado (${res < 0 ? "pérdida" : "ganancia"})</td><td>${money(res)}</td></tr>`;
    }
    $("#sumTable").innerHTML = html;
    const notes = [];
    if (s.missing_costs) notes.push(`Hay ${s.missing_costs} venta(s) o producto(s) vendidos sin costo cargado: el margen da más alto que el real.`);
    if (v === "all" && s.inventory_missing_costs) notes.push(`${s.inventory_missing_costs} producto(s) con stock no tienen costo: no suman al inventario.`);
    notes.push("Ventas en el local: cuenta lo cobrado. Web: pedidos marcados como pagados.");
    $("#sumNote").textContent = notes.join(" ");
    const pct = s.sales_total > 0 ? Math.round((s.gross_margin / s.sales_total) * 100) : 0;
    $("#sumKpis").innerHTML = `
      <div class="kpi"><span>Margen bruto</span><b>${money(s.gross_margin)}</b><small>${pct}% de lo vendido (${money(s.sales_total)})${s.missing_costs ? ` · <span class="neg">faltan costos: da más alto</span>` : ""}</small></div>
      <div class="kpi"><span>Cuentas por cobrar</span><b>${money(s.receivable)}</b><small>Lo que te deben hoy</small></div>
      <div class="kpi"><span>Inventario valorizado</span><b>${money(s.inventory)}</b><small>Stock actual × costo</small></div>
      <div class="kpi"><span>Compras del período</span><b>${money(s.purchases)}</b><small>Mercadería</small></div>`;
    const ms = s.months || [];
    const max = Math.max(1, ...ms.map((m) => Math.abs(m.net)));
    const lbl = (k) => { const [yy, mm] = k.split("-").map(Number); return `${MONTHS[mm - 1]} ${String(yy).slice(2)}`; };
    $("#sumChart").innerHTML = ms.map((m) => `<div class="bar ${m.net < 0 ? "neg" : ""}" title="${lbl(m.month)}: ${money(m.net)}"><em>${money(m.net)}</em><i style="height:${Math.round((Math.abs(m.net) / max) * 85)}%"></i></div>`).join("");
    $("#sumLabels").innerHTML = ms.map((m) => `<span>${lbl(m.month)}</span>`).join("");
    $("#sumMonths").innerHTML = `<tr><td><b>Mes</b></td><td><b>Ingresos</b></td><td><b>Compras</b></td><td><b>Neto</b></td></tr>`
      + ms.map((m) => `<tr><td>${lbl(m.month)}</td><td>${money(m.income)}</td><td>${money(m.purchases)}</td><td>${money(m.net)}</td></tr>`).join("");
  }
  $("#sumPeriod").addEventListener("change", loadSummary);

  // ---------- Ventas ----------
  const sstate = { items: [], total: 0 };
  const itemsText = (s) => (s.items || []).map((i) => `${i.quantity} × ${i.name}`).join(", ");
  function saleRow(s) {
    const margin = s.total - (s.cost_total || 0);
    return `<tr data-sid="${esc(s.id)}">
      <td class="muted">${dmy(s.sold_on)}<small style="display:block">#${s.number}</small></td>
      <td class="det">${esc(itemsText(s))}${s.customer ? `<small>👤 ${esc(s.customer)}</small>` : ""}${s.notes ? `<small>📝 ${esc(s.notes)}</small>` : ""}</td>
      <td class="col-pc">${METHOD[s.method] || s.method}</td>
      <td class="num">${money(s.total)}${s.balance > 0 ? `<small class="neg" style="display:block">debe ${money(s.balance)}</small>` : ""}</td>
      <td class="num col-pc">${s.cost_missing ? `<span class="neg" title="Algún producto no tiene costo cargado">falta costo</span>` : money(s.cost_total)}</td>
      <td class="num ${margin < 0 ? "neg" : "posv"}">${s.cost_missing ? "—" : money(margin)}</td>
      <td><button class="icon-btn icon-btn--danger" data-sdel title="Borrar venta" aria-label="Borrar venta #${s.number}">🗑️</button></td></tr>`;
  }
  async function loadSales(reset) {
    let r;
    try { r = await API.listSales({ limit: 30, offset: reset ? 0 : sstate.items.length }); } catch (e) { cashError(e); return; }
    sstate.items = reset ? r.items : sstate.items.concat(r.items); sstate.total = r.total;
    $("#salesTable").innerHTML = `<tr><th>Fecha</th><th>Detalle</th><th class="col-pc">Medio</th><th>Importe</th><th class="col-pc">Costo</th><th>Margen</th><th></th></tr>`
      + (sstate.items.length ? sstate.items.map(saleRow).join("") : `<tr class="empty-row"><td colspan="7">Todavía no hay ventas en el local.</td></tr>`);
    $("#salesCount").textContent = r.total ? `Mostrando ${fmtN(sstate.items.length)} de ${fmtN(r.total)} ventas del local` : "";
    $("#salesMoreWrap").hidden = sstate.items.length >= r.total;
  }
  $("#salesMore").addEventListener("click", () => loadSales(false));
  $("#salesTable").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sdel]"); if (!b) return;
    const s = sstate.items.find((x) => x.id === b.closest("tr").dataset.sid); if (!s) return;
    askConfirm({
      title: `¿Borrar la venta #${s.number}?`,
      text: s.stock_applied ? "Se borra la venta con sus cobros y el stock que se había descontado vuelve." : "Se borra la venta con sus cobros.",
      ok: "Borrar venta",
      run: async () => { await API.deleteSale(s.id); toast(`Venta #${s.number} borrada`); await loadSales(true); loadStats(); refreshDebtBadge(); },
    });
  });

  // ---------- Por cobrar ----------
  let debts = [];
  async function loadDebts() {
    let r;
    try { r = await API.listSales({ onlyDebt: true, limit: 200 }); } catch (e) { cashError(e); return; }
    debts = r.items;
    const sum = debts.reduce((a, s) => a + s.balance, 0);
    $("#debtsCount").textContent = debts.length ? `${debts.length} cliente(s) deben en total ${money(sum)}` : "";
    $("#debtsTable").innerHTML = `<tr><th>Cliente</th><th class="col-pc">Detalle</th><th>Total</th><th>Debe</th><th>Anotar cobro</th></tr>`
      + (debts.length ? debts.map((s) => `<tr data-sid="${esc(s.id)}">
        <td><b>${esc(s.customer || "Sin nombre")}</b>${s.phone ? `<small style="display:block"><a href="https://wa.me/${esc(waNumber(s.phone))}?text=${encodeURIComponent(`Hola ${(s.customer || "").split(" ")[0]}! Te escribo de El Fortín por el saldo de tu compra del ${dmy(s.sold_on)}: ${money(s.balance)}.`)}" target="_blank" rel="noopener" class="o-wa">💬 ${esc(s.phone)}</a></small>` : ""}<small class="muted" style="display:block">${dmy(s.sold_on)}</small></td>
        <td class="det col-pc">${esc(itemsText(s))}</td>
        <td class="num">${money(s.total)}</td>
        <td class="num neg">${money(s.balance)}</td>
        <td><div class="pay-inline"><input type="number" min="1" max="${s.balance}" step="1" value="${Math.round(s.balance)}" data-pamt aria-label="Monto" />
          <select data-pm aria-label="Medio">${Object.entries(METHOD).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
          <button class="btn btn--sm btn--primary" data-pay>Anotar</button></div></td></tr>`).join("")
        : `<tr class="empty-row"><td colspan="5">🎉 Nadie te debe nada.</td></tr>`);
  }
  $("#debtsTable").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pay]"); if (!b) return;
    const tr = b.closest("tr"), s = debts.find((x) => x.id === tr.dataset.sid);
    const amount = Math.round(Number(tr.querySelector("[data-pamt]").value));
    b.disabled = true;
    try {
      const r = await API.registerPayment({ saleId: s.id, amount, method: tr.querySelector("[data-pm]").value });
      toast(r.balance > 0 ? `Cobro anotado. ${s.customer} todavía debe ${money(r.balance)}.` : `¡${s.customer} terminó de pagar! ✔`);
      await loadDebts(); refreshDebtBadge();
    } catch (err) { toast(errMsg(err), "err"); b.disabled = false; }
  });

  // ---------- Compras ----------
  let purch = [];
  async function loadPurchases() {
    let r;
    try { r = await API.listPurchases({ limit: 100 }); } catch (e) { cashError(e); return; }
    purch = r.items;
    $("#purTable").innerHTML = `<tr><th>Fecha</th><th>Detalle</th><th>Total</th><th></th></tr>`
      + (purch.length ? purch.map((p) => `<tr data-pid="${esc(p.id)}"><td class="muted">${dmy(p.bought_on)}</td><td>${esc(p.detail)}</td><td class="num">${money(p.total)}</td>
        <td><button class="icon-btn icon-btn--danger" data-pdel aria-label="Borrar compra">🗑️</button></td></tr>`).join("")
        : `<tr class="empty-row"><td colspan="4">Todavía no hay compras anotadas.</td></tr>`);
  }
  $("#purForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target; $("#purError").textContent = "";
    const dup = purch.find((p) => p.bought_on === f.date.value && Number(p.total) === Number(f.total.value));
    if (dup && !confirm(`Ya hay una compra del ${dmy(dup.bought_on)} por ${money(dup.total)} (“${dup.detail}”). ¿Seguro que no la estás cargando dos veces?`)) return;
    try {
      await API.addPurchase({ date: f.date.value, detail: f.detail.value, total: f.total.value });
      toast("Compra anotada ✔"); f.detail.value = ""; f.total.value = ""; f.detail.focus();
      await loadPurchases();
    } catch (err) { $("#purError").textContent = errMsg(err); }
  });
  $("#purTable").addEventListener("click", (e) => {
    const b = e.target.closest("[data-pdel]"); if (!b) return;
    const p = purch.find((x) => x.id === b.closest("tr").dataset.pid); if (!p) return;
    askConfirm({ title: "¿Borrar esta compra?", text: `${p.detail} · ${money(p.total)}`, ok: "Borrar",
      run: async () => { await API.deletePurchase(p.id); toast("Compra borrada"); await loadPurchases(); } });
  });

  // ---------- Costos ----------
  const cstate = { items: [], costs: {}, total: 0, seq: 0 };
  function costRow(p) {
    const c = cstate.costs[p.id], pr = U.effPrice(p);
    const m = c !== undefined && pr ? Math.round(((pr - c) / pr) * 100) : null;
    return `<tr data-cid="${esc(p.id)}"><td><b>${esc(p.name)}</b><small class="muted" style="display:block">${esc([API.SECTIONS[p.section], p.category, p.brand].filter(Boolean).join(" · "))}</small></td>
      <td class="num">${money(pr)}</td>
      <td><input class="cost" type="number" min="0" step="1" inputmode="numeric" value="${c ?? ""}" placeholder="—" aria-label="Costo de ${esc(p.name)}" /></td>
      <td class="num ${m === null ? "" : m < 0 ? "neg" : "posv"}">${m === null ? "—" : m + "%"}</td></tr>`;
  }
  async function loadCosts(reset) {
    const seq = ++cstate.seq;
    let r, costs;
    try {
      r = await API.searchProducts({ q: $("#costQ").value.trim(), section: $("#costSection").value || null, sort: "name", limit: 50, offset: reset ? 0 : cstate.items.length });
      costs = await API.getCosts(r.items.map((p) => p.id));
    } catch (e) { cashError(e); return; }
    if (seq !== cstate.seq) return;
    cstate.items = reset ? r.items : cstate.items.concat(r.items); cstate.total = r.total;
    Object.assign(cstate.costs, costs);
    $("#costTable").innerHTML = `<tr><th>Producto</th><th>Precio</th><th>Costo</th><th>Margen</th></tr>`
      + (cstate.items.length ? cstate.items.map(costRow).join("") : `<tr class="empty-row"><td colspan="4">No hay productos.</td></tr>`);
    $("#costMoreWrap").hidden = cstate.items.length >= r.total;
  }
  let costTimer;
  $("#costQ").addEventListener("input", () => { clearTimeout(costTimer); costTimer = setTimeout(() => loadCosts(true), 300); });
  $("#costSection").addEventListener("change", () => loadCosts(true));
  $("#costMore").addEventListener("click", () => loadCosts(false));
  $("#costTable").addEventListener("change", async (e) => {
    if (!e.target.matches("input.cost")) return;
    const tr = e.target.closest("tr"), id = tr.dataset.cid, raw = e.target.value.trim();
    const v = raw === "" ? null : Math.round(Number(raw));
    if (v !== null && !(v >= 0)) { toast("El costo tiene que ser un número.", "err"); return; }
    try {
      await API.setCost(id, v);
      if (v === null) delete cstate.costs[id]; else cstate.costs[id] = v;
      const p = cstate.items.find((x) => x.id === id);
      tr.outerHTML = costRow(p);
      const inp = document.querySelector(`#costTable tr[data-cid="${CSS.escape(id)}"] input.cost`);
      if (inp) { inp.classList.add("saved"); setTimeout(() => inp.classList.remove("saved"), 1200); }
    } catch (err) { toast(errMsg(err), "err"); }
  });

  // =========================================================
  // Extras: categorías, esperando stock, opiniones
  // =========================================================
  function openX(id) { $("#" + id).hidden = false; document.body.classList.add("no-scroll"); }
  function closeX() { document.querySelectorAll(".x-modal").forEach((m) => { m.hidden = true; }); document.body.classList.remove("no-scroll"); }
  document.querySelectorAll(".x-modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target.closest("[data-xclose]")) closeX(); }));

  // ---------- Categorías ----------
  let cats = [];
  async function loadCats() {
    $("#catError").textContent = "";
    try { cats = (await API.catalogFacets($("#catSection").value)).map((c) => ({ name: c.name, total: c.total, newName: c.name })); }
    catch (e) { cats = []; $("#catError").textContent = errMsg(e); }
    renderCats();
  }
  function renderCats() {
    $("#catList").innerHTML = cats.length ? cats.map((c, k) => `<div class="cat-row" data-k="${k}">
      <div class="ord"><button type="button" data-mv="-1" ${k === 0 ? "disabled" : ""} aria-label="Subir ${esc(c.name)}">▲</button><button type="button" data-mv="1" ${k === cats.length - 1 ? "disabled" : ""} aria-label="Bajar ${esc(c.name)}">▼</button></div>
      <input value="${esc(c.newName)}" maxlength="60" aria-label="Nombre de la categoría ${esc(c.name)}" />
      <small>${fmtN(c.total)} prod.</small>
      <button type="button" class="btn btn--sm btn--outline" data-ren ${c.newName === c.name ? "hidden" : ""}>Renombrar</button></div>`).join("")
      : `<p class="muted">No hay categorías en esta sección todavía.</p>`;
  }
  $("#catList").addEventListener("click", async (e) => {
    const row = e.target.closest(".cat-row"); if (!row) return;
    const k = Number(row.dataset.k);
    const mv = e.target.closest("[data-mv]");
    if (mv) { const j = k + Number(mv.dataset.mv); [cats[k], cats[j]] = [cats[j], cats[k]]; renderCats(); return; }
    if (e.target.closest("[data-ren]")) {
      const c = cats[k];
      try {
        const n = await API.renameCategory($("#catSection").value, c.name, c.newName);
        toast(`Categoría renombrada a “${c.newName}” en ${fmtN(n)} productos ✔`);
        c.name = c.newName; renderCats();
      } catch (err) { $("#catError").textContent = errMsg(err); }
    }
  });
  $("#catList").addEventListener("input", (e) => {
    const row = e.target.closest(".cat-row"); if (!row || e.target.tagName !== "INPUT") return;
    const c = cats[Number(row.dataset.k)]; c.newName = e.target.value.trim();
    row.querySelector("[data-ren]").hidden = !c.newName || c.newName === c.name;
  });
  $("#catSection").addEventListener("change", loadCats);
  $("#catSave").addEventListener("click", async () => {
    try { await API.setCategoryOrder($("#catSection").value, cats.map((c) => c.name)); toast("Orden de categorías guardado ✔ Ya se ve así en la tienda."); }
    catch (err) { $("#catError").textContent = errMsg(err); }
  });
  $("#catBtn").addEventListener("click", () => { openX("catModal"); loadCats(); });

  // ---------- Esperando stock ----------
  let waits = [];
  async function loadWaits() {
    try { waits = await API.adminStockAlerts(); } catch (e) { $("#waitList").innerHTML = `<p class="form-error">${esc(errMsg(e))}</p>`; return; }
    const n = waits.reduce((a, w) => a + w.waiting, 0);
    $("#waitBadge").textContent = n; $("#waitBadge").hidden = !n;
    $("#waitList").innerHTML = waits.length ? waits.map((w) => {
      const inStock = w.available && (w.stock === null || w.stock === undefined || w.stock > 0);
      return `<div class="w-item" data-pid="${esc(w.id)}"><header><b>${esc(w.name)}</b>
        <span class="pillx ${inStock ? "pillx--green" : "pillx--red"}">${inStock ? `Hay stock${w.stock !== null && w.stock !== undefined ? ` (${fmtN(w.stock)})` : ""}` : "Sin stock"}</span>
        <span class="muted">${w.waiting} ${w.waiting === 1 ? "persona espera" : "personas esperan"}</span></header>
        <ul>${w.people.map((p) => `<li><span>${esc(p.name)} · ${p.is_email ? esc(p.contact) : `<a class="o-wa" target="_blank" rel="noopener" href="https://wa.me/${esc(waNumber(p.contact))}?text=${encodeURIComponent(`Hola ${p.name.split(" ")[0]}! Te escribo de El Fortín: ya volvió "${w.name}" 🙌`)}">💬 ${esc(p.contact)}</a>`}</span>
          <button type="button" class="btn btn--sm btn--outline" data-wdone="${esc(p.id)}">✔ Avisado</button></li>`).join("")}</ul></div>`;
    }).join("") : `<p class="muted">Nadie está esperando productos por ahora.</p>`;
  }
  $("#waitList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-wdone]"); if (!b) return;
    b.disabled = true;
    try { await API.markAlertsNotified([Number(b.dataset.wdone)]); await loadWaits(); } catch (err) { toast(errMsg(err), "err"); b.disabled = false; }
  });
  $("#waitBtn").addEventListener("click", () => { openX("waitModal"); loadWaits(); });

  // ---------- Opiniones ----------
  let revs = [];
  const starsTxt = (n) => "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
  async function loadRevs() {
    try { revs = await API.listReviews(); } catch (e) { $("#revList").innerHTML = `<p class="form-error">${esc(errMsg(e))}</p>`; return; }
    const pend = revs.filter((r) => r.status === "pending").length;
    $("#revBadge").textContent = pend; $("#revBadge").hidden = !pend;
    const ST = { pending: "Pendiente", approved: "Publicada", rejected: "Rechazada" };
    $("#revList").innerHTML = revs.length ? revs.map((r) => `<div class="r-item ${r.status === "pending" ? "is-pending" : ""}" data-rid="${esc(r.id)}">
      <div><span class="stars">${starsTxt(r.rating)}</span> <b>${esc(r.name)}</b> <span class="muted">· ${new Date(r.created_at).toLocaleDateString("es-AR")} · ${ST[r.status]}</span></div>
      ${r.comment ? `<div>“${esc(r.comment)}”</div>` : `<div class="muted">(sin comentario: suma al promedio pero no se muestra)</div>`}
      <div class="r-actions">${r.status !== "approved" ? `<button class="btn btn--sm btn--primary" data-rst="approved">✔ Publicar</button>` : ""}
        ${r.status !== "rejected" ? `<button class="btn btn--sm btn--outline" data-rst="rejected">Ocultar</button>` : ""}
        <button class="btn btn--sm btn--outline" data-rdel>🗑️ Borrar</button></div></div>`).join("")
      : `<p class="muted">Todavía no hay opiniones. Les aparece el formulario a los compradores cuando su pedido figura como entregado.</p>`;
  }
  $("#revList").addEventListener("click", async (e) => {
    const item = e.target.closest(".r-item"); if (!item) return;
    const id = Number(item.dataset.rid) || item.dataset.rid;
    try {
      const st = e.target.closest("[data-rst]");
      if (st) { await API.setReviewStatus(id, st.dataset.rst); toast(st.dataset.rst === "approved" ? "Opinión publicada en la tienda ✔" : "Opinión oculta"); }
      else if (e.target.closest("[data-rdel]")) { await API.deleteReview(id); toast("Opinión borrada"); }
      else return;
      await loadRevs();
    } catch (err) { toast(errMsg(err), "err"); }
  });
  $("#revBtn").addEventListener("click", () => { openX("revModal"); loadRevs(); });
  // contadores al entrar
  function refreshExtraBadges() {
    API.adminStockAlerts().then((w) => { const n = w.reduce((a, x) => a + x.waiting, 0); $("#waitBadge").textContent = n; $("#waitBadge").hidden = !n; }).catch(() => {});
    API.listReviews().then((r) => { const n = r.filter((x) => x.status === "pending").length; $("#revBadge").textContent = n; $("#revBadge").hidden = !n; }).catch(() => {});
  }

  // ---------- Ajustes de la tienda ----------
  const sf = $("#setForm");
  const fmtPhone = (n) => {
    const d = String(n || "").replace(/^549/, "");
    return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}` : d;
  };
  async function loadSettingsTab() {
    $("#setError").textContent = "";
    let s = null;
    try { s = await API.getStoreSettings(); } catch (e) { s = null; }
    $("#setWarn").hidden = !!(s || API.isDemo);
    $("#setWarn").innerHTML = "⚠️ Falta instalar las mejoras en Supabase: corré <b>supabase/mejoras-base.sql</b> en el SQL Editor. Mientras tanto se usan los datos de <code>js/config.js</code>.";
    const cfg = window.FORTIN_CONFIG, b = cfg.business, t = cfg.transfer || {};
    s = s || {};
    const prints = Array.isArray(s.print_whatsapps) && s.print_whatsapps.length ? s.print_whatsapps : (b.printWhatsapps || []);
    sf.whatsapp.value = fmtPhone(s.whatsapp || (b.whatsapp !== "5491100000000" ? b.whatsapp : ""));
    sf.print1.value = prints[0] ? prints[0].label : "";
    sf.print2.value = prints[1] ? prints[1].label : "";
    sf.transfer_alias.value = s.transfer_alias ?? t.alias ?? "";
    sf.transfer_cbu.value = s.transfer_cbu ?? t.cbu ?? "";
    sf.transfer_holder.value = s.transfer_holder ?? t.holder ?? "";
    sf.transfer_bank.value = s.transfer_bank ?? t.bank ?? "";
    sf.address.value = s.address ?? b.address ?? "";
    sf.hours.value = s.hours ?? b.hours ?? "";
    sf.maps_url.value = s.maps_url ?? "";
    sf.shipping_enabled.checked = s.shipping_enabled !== false;
    sf.shipping_note.value = s.shipping_note ?? "";
    sf.instagram.value = s.instagram ?? "";
    sf.facebook.value = s.facebook ?? "";
    loadAdmins();
  }
  sf.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#setError");
    err.textContent = "";
    const phone = (v) => { const n = waNumber(v); return n && n.length >= 12 ? n : null; };
    const wa = sf.whatsapp.value.trim();
    if (wa && !phone(wa)) { err.textContent = "El WhatsApp de consultas no parece válido (poné código de área)."; sf.whatsapp.focus(); return; }
    const prints = [sf.print1.value, sf.print2.value].map((v) => v.trim()).filter(Boolean);
    const badPrint = prints.find((v) => !phone(v));
    if (badPrint) { err.textContent = `El WhatsApp de impresiones "${badPrint}" no parece válido.`; return; }
    const cbu = sf.transfer_cbu.value.replace(/\s/g, "");
    if (cbu && !/^\d{22}$/.test(cbu)) { err.textContent = "El CBU / CVU tiene que tener 22 números."; sf.transfer_cbu.focus(); return; }
    const url = (el) => { const v = el.value.trim(); if (v && !/^https?:\/\//i.test(v)) throw new Error(`El link "${v}" tiene que empezar con https://`); return v || null; };
    let row;
    try {
      row = {
        whatsapp: wa ? phone(wa) : null,
        print_whatsapps: prints.map((v) => ({ label: fmtPhone(phone(v)), number: phone(v) })),
        transfer_alias: sf.transfer_alias.value.trim() || null, transfer_cbu: cbu || null,
        transfer_holder: sf.transfer_holder.value.trim() || null, transfer_bank: sf.transfer_bank.value.trim() || null,
        address: sf.address.value.trim() || null, hours: sf.hours.value.trim() || null, maps_url: url(sf.maps_url),
        shipping_enabled: sf.shipping_enabled.checked, shipping_note: sf.shipping_note.value.trim() || null,
        instagram: url(sf.instagram), facebook: url(sf.facebook),
      };
    } catch (e2) { err.textContent = e2.message; return; }
    const btn = $("#setSave");
    btn.disabled = true;
    try {
      await API.saveStoreSettings(row);
      toast("Ajustes guardados ✔ Ya se ven en la página.");
    } catch (e3) { err.textContent = errMsg(e3); }
    finally { btn.disabled = false; }
  });

  // ---------- Administradores ----------
  let admins = [];
  const myEmail = () => ($("#userEmail").textContent || "").trim().toLowerCase();
  function renderAdmins() {
    $("#admList").innerHTML = admins.length
      ? admins.map((e) => `<span class="bl-chip ${e === myEmail() ? "is-me" : ""}">${esc(e)}${e === myEmail() ? " <small>(vos)</small>" : ` <button type="button" data-adel="${esc(e)}" aria-label="Quitar ${esc(e)}">✕</button>`}</span>`).join("")
      : `<span class="muted">Todavía no hay emails en la lista: entra cualquier usuario de Supabase.</span>`;
  }
  async function loadAdmins() {
    $("#admError").textContent = "";
    try { admins = await API.listAdmins(); } catch (e) { admins = []; $("#admError").textContent = errMsg(e); }
    renderAdmins();
  }
  $("#admAdd").addEventListener("click", () => {
    const f = $("#admForm"), v = f.email.value.trim().toLowerCase();
    $("#admError").textContent = "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { $("#admError").textContent = "Escribí un email válido."; return; }
    if (!admins.includes(v)) admins.push(v);
    f.email.value = "";
    renderAdmins();
  });
  $("#admForm").email.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#admAdd").click(); } });
  $("#admList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-adel]");
    if (!b) return;
    admins = admins.filter((x) => x !== b.dataset.adel);
    renderAdmins();
  });
  $("#admForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#admSave");
    btn.disabled = true;
    try {
      admins = await API.setAdmins(admins);
      renderAdmins();
      toast("Administradores guardados ✔");
    } catch (err) { $("#admError").textContent = errMsg(err); }
    finally { btn.disabled = false; }
  });

  $("#deniedOut").addEventListener("click", async () => { await API.signOut(); $("#deniedView").hidden = true; showLogin(); });

  // ---------- Avisos por email ----------
  const mailModal = $("#mailModal"), mfm = $("#mailForm");
  const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  mfm.open_hour.innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, "0")}:00</option>`).join("");
  mfm.close_hour.innerHTML = Array.from({ length: 24 }, (_, k) => `<option value="${k + 1}">${String(k + 1).padStart(2, "0")}:00</option>`).join("");
  $("#mailDays").innerHTML = DAYS.map((d, k) => `<label class="day"><input type="checkbox" value="${k}" /><span>${d}</span></label>`).join("");
  const mailStatus = (html, cls = "") => { $("#mailStatus").className = "mail-status " + cls; $("#mailStatus").innerHTML = html; };

  async function openMail() {
    $("#mailError").textContent = "";
    mailStatus("Cargando...");
    mailModal.hidden = false;
    document.body.classList.add("no-scroll");
    let st, cfgN;
    try { [cfgN, st] = await Promise.all([API.getNotifySettings(), API.notifyStatus().catch(() => null)]); }
    catch (e) { mailStatus("No se pudo cargar la configuración: " + esc(errMsg(e)), "is-err"); return; }
    if (cfgN.notInstalled) {
      mailStatus("⚠️ Falta instalar los avisos en Supabase: corré el archivo <b>supabase/avisos-email.sql</b> en el SQL Editor.", "is-err");
      return;
    }
    mfm.owner_email.value = cfgN.owner_email || "";
    const hasExtra = API.isDemo || "buyer_emails" in cfgN;
    $("#mailExtra").hidden = !hasExtra;
    mfm.dataset.extra = hasExtra ? "1" : "";
    if (hasExtra) {
      mfm.from_email.value = cfgN.from_email || "";
      mfm.buyer_emails.checked = !!cfgN.buyer_emails;
      mfm.backup_enabled.checked = cfgN.backup_enabled !== false;
      $("#backupLast").textContent = cfgN.last_backup ? `Última copia: ${new Date(cfgN.last_backup).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Todavía no se mandó ninguna copia.";
    }
    mfm.open_hour.value = cfgN.open_hour ?? 9;
    mfm.close_hour.value = cfgN.close_hour ?? 20;
    const closed = cfgN.closed_days || [0];
    $("#mailDays").querySelectorAll("input").forEach((i) => { i.checked = closed.includes(Number(i.value)); });
    if (st && st.demo) mailStatus("Modo demo: se guarda la configuración, pero no se envían emails.", "is-warn");
    else if (st && st.has_key) mailStatus("✅ Clave de Resend cargada. Guardá el email y probá el envío.", "is-ok");
    else mailStatus("⚠️ Falta cargar la clave de Resend en Supabase (ver el README, sección “Avisos por email”).", "is-warn");
  }
  function closeMail() { mailModal.hidden = true; document.body.classList.remove("no-scroll"); }

  function mailValues() {
    const emails = mfm.owner_email.value.split(",").map((e) => e.trim()).filter(Boolean);
    const bad = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (!emails.length) throw new Error("Escribí el email que recibe los avisos.");
    if (bad) throw new Error(`"${bad}" no parece un email válido.`);
    const open = Number(mfm.open_hour.value), close = Number(mfm.close_hour.value);
    if (close <= open) throw new Error("La hora de cierre tiene que ser después de la de apertura.");
    return {
      owner_email: emails.join(", "), open_hour: open, close_hour: close,
      closed_days: [...$("#mailDays").querySelectorAll("input:checked")].map((i) => Number(i.value)),
      site_url: location.origin + location.pathname.replace(/[^/]*$/, ""),
      extra: !!mfm.dataset.extra, from_email: mfm.from_email.value.trim(),
      buyer_emails: mfm.buyer_emails.checked, backup_enabled: mfm.backup_enabled.checked,
    };
  }
  mfm.addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#mailError").textContent = "";
    try {
      await API.saveNotifySettings(mailValues());
      toast("Avisos por email guardados ✔");
    } catch (err) { $("#mailError").textContent = errMsg(err); }
  });
  $("#mailTest").addEventListener("click", async () => {
    $("#mailError").textContent = "";
    const btn = $("#mailTest");
    btn.disabled = true;
    try {
      await API.saveNotifySettings(mailValues());
      const id = await API.sendTestEmail();
      mailStatus("Enviando email de prueba...", "");
      let r = null;
      for (let k = 0; k < 8 && !(r && r.done); k++) {
        await new Promise((res) => setTimeout(res, 1500));
        r = await API.testEmailResult(id).catch(() => null);
      }
      if (r && r.done && r.status >= 200 && r.status < 300) {
        mailStatus(`✅ Resend aceptó el email. Revisá la bandeja de entrada de <b>${esc(mfm.owner_email.value)}</b> (y la carpeta de spam).`, "is-ok");
      } else if (r && r.done) {
        let msg = r.body || "";
        try { msg = JSON.parse(r.body).message || msg; } catch (e2) { /* texto plano */ }
        mailStatus(`❌ Resend no lo envió (código ${r.status}): ${esc(msg)}`, "is-err");
      } else {
        mailStatus("El email se mandó a la cola. Si en unos minutos no llega, revisá la clave de Resend.", "is-warn");
      }
    } catch (err) {
      $("#mailError").textContent = errMsg(err);
    } finally { btn.disabled = false; }
  });
  $("#backupNow").addEventListener("click", async () => {
    $("#mailError").textContent = "";
    const btn = $("#backupNow"); btn.disabled = true;
    try {
      await API.saveNotifySettings(mailValues());
      const id = await API.sendBackupNow();
      mailStatus("Enviando copia de seguridad...", "");
      let r = null;
      for (let k = 0; k < 10 && !(r && r.done); k++) { await new Promise((res) => setTimeout(res, 1500)); r = await API.testEmailResult(id).catch(() => null); }
      if (r && r.done && r.status >= 200 && r.status < 300) mailStatus(`✅ Copia enviada a <b>${esc(mfm.owner_email.value)}</b> con las planillas adjuntas.`, "is-ok");
      else if (r && r.done) { let m = r.body || ""; try { m = JSON.parse(r.body).message || m; } catch (e2) { /* texto */ } mailStatus(`❌ Resend no la envió (código ${r.status}): ${esc(m)}`, "is-err"); }
      else mailStatus("La copia quedó en la cola. Si en unos minutos no llega, revisá la clave de Resend.", "is-warn");
      $("#backupLast").textContent = `Última copia: ahora`;
    } catch (err) { $("#mailError").textContent = errMsg(err); }
    finally { btn.disabled = false; }
  });
  $("#mailBtn").addEventListener("click", openMail);
  mailModal.addEventListener("click", (e) => { if (e.target.closest("[data-mailclose]")) closeMail(); });

  $("#notifBtn").addEventListener("click", async () => {
    try { await Notification.requestPermission(); } catch (e) { /* ignorar */ }
    $("#notifBtn").hidden = Notification.permission !== "default";
    if (Notification.permission === "granted") toast("Listo: vas a recibir un aviso cuando entre un pedido (con el panel abierto).");
  });

  boot();
})();
