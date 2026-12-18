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
  $("#mailBtn").addEventListener("click", openMail);
  mailModal.addEventListener("click", (e) => { if (e.target.closest("[data-mailclose]")) closeMail(); });

  $("#notifBtn").addEventListener("click", async () => {
    try { await Notification.requestPermission(); } catch (e) { /* ignorar */ }
    $("#notifBtn").hidden = Notification.permission !== "default";
    if (Notification.permission === "granted") toast("Listo: vas a recibir un aviso cuando entre un pedido (con el panel abierto).");
  });

  boot();
})();
