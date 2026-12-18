/* =========================================================
   Capa de datos: habla con Supabase o, si no está configurado,
   usa el "modo demo" (localStorage del navegador).
   ========================================================= */
(function () {
  const cfg = window.FORTIN_CONFIG;
  const isDemo = !(cfg.supabaseUrl && cfg.supabaseAnonKey);
  let sb = null;

  if (!isDemo) {
    if (!window.supabase) console.error("No se cargó la librería de Supabase.");
    else sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
  }

  const SECTIONS = { libreria: "Librería", regaleria: "Regalería" };

  // ---------- Utilidades ----------
  const FIELDS = ["section", "name", "description", "price", "brand", "category",
    "promo", "promo_price", "image_url", "featured", "available", "stock", "barcode"];
  const clean = (p) => {
    const o = {};
    FIELDS.forEach((k) => { if (k in p) o[k] = p[k]; });
    return o;
  };
  const uid = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const same = (a, b) => norm(a) === norm(b);
  const hasPrice = (v) => v !== null && v !== undefined && v !== "";
  const effPrice = (p) => (p.promo && hasPrice(p.promo_price) ? Number(p.promo_price) : hasPrice(p.price) ? Number(p.price) : null);

  // ---------- Imágenes de ejemplo (modo demo) ----------
  const ICONS = {
    pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>',
    marker: '<path d="m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
    glue: '<path d="M8 22h8M10 22V10h4v12M9 10h6l-1-4h-4zM12 2v4"/>',
    cup: '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2"/>',
    gift: '<path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.8 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.3.3 1.6 1.2 2.8 2.5 2.8z"/>',
    image: '<path d="M3 3h18v18H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21"/>',
    calendar: '<path d="M3 4h18v18H3zM16 2v4M8 2v4M3 10h18"/>',
  };
  function placeholder(label, icon, a, b) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="600" height="600" fill="url(#g)"/>
<circle cx="300" cy="260" r="120" fill="#fff" opacity=".12"/>
<g fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" transform="translate(204 164) scale(8)">${ICONS[icon]}</g>
<text x="300" y="480" font-family="Arial,sans-serif" font-size="36" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>
</svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  // Productos de ejemplo. Las marcas reales las define el cliente.
  const C = { blue: ["#1F3C8F", "#0A2A6B"], orange: ["#F26A21", "#C2410C"], teal: ["#0F766E", "#134E4A"],
    green: ["#166534", "#14532D"], slate: ["#475569", "#1E293B"], pink: ["#BE185D", "#831843"],
    purple: ["#6D28D9", "#4C1D95"], gold: ["#CA8A04", "#C2410C"] };
  const RAW = [
    // [sección, categoría, marca, nombre, precio, ícono, color, extras]
    ["libreria", "Biromes", "BIC", "Birome BIC Cristal azul", 500, "pen", "blue", { featured: true, stock: 40, barcode: "7790001000017" }],
    ["libreria", "Biromes", "BIC", "Birome BIC Cristal negra", 500, "pen", "slate"],
    ["libreria", "Biromes", "BIC", "Birome BIC Cristal x 4 colores", 1900, "pen", "orange", { promo: true, promo_price: 1600 }],
    ["libreria", "Biromes", "Filgo", "Birome Filgo Stick 026 azul", 350, "pen", "blue"],
    ["libreria", "Biromes", "Simball", "Birome Simball Genio azul", 420, "pen", "teal"],
    ["libreria", "Lápices", "Faber-Castell", "Lápiz negro HB", 450, "pen", "green"],
    ["libreria", "Lápices", "Faber-Castell", "Lápices de colores x 12 largos", 4800, "pen", "gold", { featured: true }],
    ["libreria", "Lápices", "Staedtler", "Lápiz Noris HB", 520, "pen", "gold"],
    ["libreria", "Lápices", "Filgo", "Lápices de colores x 24", 6900, "pen", "purple"],
    ["libreria", "Cuadernos", "Rivadavia", "Cuaderno ABC tapa dura 50 hojas", 5200, "book", "blue", { featured: true, stock: 3 }],
    ["libreria", "Cuadernos", "Rivadavia", "Cuaderno universitario rayado 80 hojas", 6400, "book", "teal"],
    ["libreria", "Cuadernos", "Gloria", "Cuaderno Gloria tapa flexible 48 hojas", 2300, "book", "orange", { promo: true, promo_price: 1900 }],
    ["libreria", "Cuadernos", "Éxito", "Cuaderno Éxito universitario E7", 5900, "book", "purple"],
    ["libreria", "Resmas", "Ledesma", "Resma A4 75 g Autor (500 hojas)", 9500, "box", "slate"],
    ["libreria", "Resmas", "Boreal", "Resma A4 75 g Boreal (500 hojas)", 8900, "box", "blue"],
    ["libreria", "Marcadores", "Sharpie", "Marcador permanente fino negro", 1500, "marker", "slate"],
    ["libreria", "Marcadores", "Filgo", "Fibras de colores x 12", 3200, "marker", "orange"],
    ["libreria", "Marcadores", "Edding", "Resaltador amarillo", 1300, "marker", "gold"],
    ["libreria", "Adhesivos", "Voligoma", "Adhesivo vinílico 30 ml", 900, "glue", "teal"],
    ["libreria", "Adhesivos", "Plasticola", "Plasticola 40 g", 1100, "glue", "blue"],
    ["libreria", "Adhesivos", "Pritt", "Adhesivo en barra 20 g", 2400, "glue", "green", { available: false }],
    ["regaleria", "Tazas", null, "Taza de cerámica con frase", 6500, "cup", "pink", { featured: true }],
    ["regaleria", "Tazas", null, "Taza mágica que cambia de color", 9800, "cup", "purple"],
    ["regaleria", "Tazas", null, "Jarro térmico 350 ml", 12500, "cup", "slate", { promo: true, promo_price: 9900 }],
    ["regaleria", "Peluches", null, "Peluche osito 25 cm", 11900, "heart", "pink"],
    ["regaleria", "Peluches", null, "Peluche unicornio 30 cm", 14500, "heart", "purple", { featured: true }],
    ["regaleria", "Velas y aromas", null, "Vela aromática en frasco", 7800, "flame", "orange"],
    ["regaleria", "Velas y aromas", null, "Difusor de ambiente con varillas", 10500, "flame", "teal", { promo: true, promo_price: 8400 }],
    ["regaleria", "Portarretratos", null, "Portarretrato 13 x 18 madera", 6900, "image", "gold"],
    ["regaleria", "Portarretratos", null, "Portarretrato múltiple x 4 fotos", 13900, "image", "blue"],
    ["regaleria", "Agendas", null, "Agenda 2027 tapa dura", 15900, "calendar", "blue", { featured: true }],
    ["regaleria", "Agendas", null, "Anotador con espiral A5", 4200, "calendar", "green"],
    ["regaleria", "Cajas de regalo", null, "Caja de regalo kraft mediana", null, "gift", "orange"],
  ];
  const now = Date.now();
  const SEED = RAW.map(([section, category, brand, name, price, icon, color, extra = {}], i) => ({
    id: "demo-" + i, section, category, brand, name, price,
    description: "Producto de ejemplo. Editalo o borralo desde el panel de administración.",
    promo: false, promo_price: null, featured: false, available: true,
    image_url: placeholder(name.split(" ").slice(0, 2).join(" "), icon, ...C[color]),
    created_at: new Date(now - i * 3600e3).toISOString(),
    ...extra,
  }));

  const DEMO_KEY = "fortin_demo_products_v5";
  const DEMO_SESSION = "fortin_demo_session";
  const DEMO_BATCHES = "fortin_demo_batches_v2";
  const DEMO_BRANDS = "fortin_demo_brands_v1";
  let settingsPromise = null;

  // ---------- Caja en modo demo ----------
  const DEMO_REVIEWS = "fortin_demo_reviews_v1", DEMO_ALERTS = "fortin_demo_alerts_v1", DEMO_CATORDER = "fortin_demo_catorder_v1";
  const DEMO_SALES = "fortin_demo_sales_v1", DEMO_PURCH = "fortin_demo_purchases_v1", DEMO_COSTS = "fortin_demo_costs_v1";
  const loadJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const saveJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { throw new Error("No se pudo guardar en modo demo."); } };
  const todayAR = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const saleView = (x) => {
    const paid = (x.payments || []).reduce((a, p) => a + p.amount, 0);
    return { ...x, paid, balance: Math.round((x.total - paid) * 100) / 100 };
  };
  function demoRegisterSale({ items, method, paid = null, customer, phone, notes, date, discountStock = true }) {
    if (!Array.isArray(items) || !items.length) throw new Error("La venta no tiene productos.");
    if (!["cash", "transfer", "card", "other"].includes(method)) throw new Error("Elegí el medio de pago.");
    const products = demoLoad(), costs = loadJSON(DEMO_COSTS, {});
    let total = 0, cost = 0, missing = false;
    const warn = [];
    const lines = items.map((i) => {
      const q = Number(i.quantity), up = Number(i.unit_price);
      if (!(q >= 1 && q <= 999)) throw new Error("Cantidad inválida.");
      if (!(up >= 0)) throw new Error("Precio inválido.");
      const p = i.product_id ? products.find((x) => x.id === i.product_id) : null;
      if (i.product_id && !p) throw new Error("Un producto de la venta ya no existe.");
      const name = String(i.name || (p && p.name) || "").trim();
      if (!name) throw new Error("Falta el nombre de un producto.");
      const uc = p && hasPrice(costs[p.id]) ? Number(costs[p.id]) : null;
      if (uc === null) missing = true;
      let taken = 0;
      if (p && discountStock && hasPrice(p.stock)) {
        taken = Math.min(Number(p.stock), q);
        p.stock = Number(p.stock) - taken;
        if (p.stock === 0) warn.push(name);
      }
      total += up * q; cost += (uc || 0) * q;
      return { product_id: p ? p.id : null, name, quantity: q, unit_price: up, unit_cost: uc, subtotal: up * q, stock_taken: taken };
    });
    const pay = paid === null || paid === undefined ? total : Number(paid);
    if (pay < 0 || pay > total) throw new Error("Lo cobrado no puede ser mayor que el total.");
    if (pay < total && !String(customer || "").trim()) throw new Error("Si queda saldo a cobrar, poné el nombre del cliente.");
    demoSave(products);
    const list = loadJSON(DEMO_SALES, []);
    const sold_on = date || todayAR();
    const sale = {
      id: uid(), number: list.reduce((m, x) => Math.max(m, x.number), 0) + 1, sold_on, method, total, cost_total: cost, cost_missing: missing,
      customer: String(customer || "").trim() || null, phone: String(phone || "").trim() || null, notes: String(notes || "").trim() || null,
      stock_applied: !!discountStock, created_at: new Date().toISOString(), items: lines,
      payments: pay > 0 ? [{ amount: pay, method, paid_on: sold_on }] : [],
    };
    list.push(sale); saveJSON(DEMO_SALES, list);
    return { id: sale.id, number: sale.number, total, paid: pay, balance: total - pay, stock_zero: warn };
  }
  function demoSummary(from, to) {
    const inR = (d) => (!from || d >= from) && (!to || d <= to);
    const dAR = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
    const costs = loadJSON(DEMO_COSTS, {}), sales = loadJSON(DEMO_SALES, []), purch = loadJSON(DEMO_PURCH, []);
    const orders = ordersLoad().filter((o) => o.paid && o.status !== "cancelled");
    const oDate = (o) => dAR(o.paid_at || o.delivered_at || o.created_at);
    let online = 0, onlineCost = 0, missing = 0;
    orders.filter((o) => inR(oDate(o))).forEach((o) => {
      online += Number(o.total);
      o.order_items.forEach((i) => { const c = costs[i.product_id]; if (hasPrice(c)) onlineCost += c * i.quantity; else missing++; });
    });
    const direct = sales.flatMap((s) => s.payments).filter((p) => inR(p.paid_on)).reduce((a, p) => a + p.amount, 0);
    const sold = sales.filter((s) => inR(s.sold_on));
    const salesTotal = sold.reduce((a, s) => a + s.total, 0), salesCost = sold.reduce((a, s) => a + s.cost_total, 0);
    missing += sold.filter((s) => s.cost_missing).length;
    const purchases = purch.filter((p) => inR(p.bought_on)).reduce((a, p) => a + p.total, 0);
    const receivable = sales.map(saleView).reduce((a, s) => a + s.balance, 0);
    let inventory = 0, invMissing = 0;
    demoLoad().forEach((p) => {
      if (!hasPrice(p.stock) || p.stock <= 0) return;
      if (hasPrice(costs[p.id])) inventory += p.stock * costs[p.id]; else invMissing++;
    });
    const months = [];
    const now = new Date();
    for (let k = 5; k >= 0; k--) {
      const m = new Date(now.getFullYear(), now.getMonth() - k, 1);
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
      const inc = orders.filter((o) => oDate(o).startsWith(key)).reduce((a, o) => a + Number(o.total), 0)
        + sales.flatMap((s) => s.payments).filter((p) => p.paid_on.startsWith(key)).reduce((a, p) => a + p.amount, 0);
      const pur = purch.filter((p) => p.bought_on.startsWith(key)).reduce((a, p) => a + p.total, 0);
      months.push({ month: key, income: inc, purchases: pur, net: inc - pur });
    }
    return {
      online_income: online, direct_income: direct, income: online + direct, purchases, net: online + direct - purchases,
      sales_total: salesTotal + online, cost_of_sales: salesCost + onlineCost, gross_margin: salesTotal + online - salesCost - onlineCost,
      missing_costs: missing, receivable, inventory, inventory_missing_costs: invMissing, months,
    };
  }
  const DEMO_ORDERS = "fortin_demo_orders_v1";
  function ordersLoad() {
    try { return JSON.parse(localStorage.getItem(DEMO_ORDERS)) || []; } catch (e) { return []; }
  }
  function ordersSave(list) {
    try { localStorage.setItem(DEMO_ORDERS, JSON.stringify(list)); }
    catch (e) { throw new Error("No se pudo guardar en modo demo."); }
  }
  function demoCreateOrder({ items, customer = {}, delivery, payment, notes }) {
    const name = String(customer.name || "").trim(), phone = String(customer.phone || "").trim();
    const email = String(customer.email || "").trim(), address = String(customer.address || "").trim();
    if (!Array.isArray(items) || !items.length) throw new Error("El carrito está vacío.");
    if (name.length < 2) throw new Error("Falta tu nombre.");
    if (phone.replace(/\D/g, "").length < 8) throw new Error("Falta un teléfono válido (con código de área).");
    if (!["pickup", "shipping"].includes(delivery)) throw new Error("Elegí cómo recibir el pedido.");
    if (!["transfer", "in_store"].includes(payment)) throw new Error("Elegí la forma de pago.");
    if (delivery === "shipping" && !address) throw new Error("Falta la dirección para el envío.");
    const products = demoLoad();
    const qty = new Map();
    items.forEach((i) => qty.set(i.product_id, (qty.get(i.product_id) || 0) + Number(i.quantity)));
    let total = 0, unpriced = false;
    const lines = [...qty.entries()].map(([pid, q]) => {
      if (!(q >= 1 && q <= 99)) throw new Error("La cantidad de cada producto tiene que ser entre 1 y 99.");
      const p = products.find((x) => x.id === pid);
      if (!p) throw new Error("Un producto del carrito ya no está en la tienda. Actualizá el carrito.");
      if (p.available === false || (hasPrice(p.stock) && Number(p.stock) < q)) {
        throw new Error(`No hay stock suficiente de "${p.name}"${p.available !== false && Number(p.stock) > 0 ? ` (quedan ${p.stock})` : ""}.`);
      }
      const unit = effPrice(p);
      if (unit === null) unpriced = true;
      total += unit === null ? 0 : unit * q;
      return { product_id: p.id, name: p.name, brand: p.brand || null, unit_price: unit, quantity: q, subtotal: unit === null ? null : unit * q };
    });
    const list = ordersLoad();
    const order = {
      id: uid(), number: 1001 + list.length, public_token: uid(), status: "new", paid: false,
      customer_name: name, customer_phone: phone, customer_email: email || null,
      delivery_method: delivery, address: delivery === "shipping" ? address : null, payment_method: payment,
      notes: String(notes || "").trim() || null, total, has_unpriced: unpriced, stock_applied: false,
      created_at: new Date().toISOString(), order_items: lines, items: lines,
    };
    list.push(order);
    ordersSave(list);
    return { number: order.number, token: order.public_token, total, has_unpriced: unpriced, payment_method: payment, delivery_method: delivery };
  }
  function demoConfirmOrder(id) {
    const list = ordersLoad(), o = list.find((x) => x.id === id);
    if (!o) throw new Error("Pedido no encontrado.");
    if (o.status !== "new") throw new Error("Este pedido ya fue confirmado o cancelado.");
    const products = demoLoad();
    const missing = o.order_items.map((i) => ({ i, p: products.find((x) => x.id === i.product_id) }))
      .filter(({ i, p }) => p && hasPrice(p.stock) && Number(p.stock) < i.quantity)
      .map(({ i, p }) => `${p.name} (pedido: ${i.quantity}, stock: ${p.stock})`);
    if (missing.length) throw new Error(`No alcanza el stock de: ${missing.join("; ")}. Corregí el stock o hablá con el comprador antes de confirmar.`);
    let n = 0;
    o.order_items.forEach((i) => {
      const p = products.find((x) => x.id === i.product_id);
      if (p && hasPrice(p.stock)) { p.stock = Number(p.stock) - i.quantity; n++; }
    });
    demoSave(products);
    Object.assign(o, { status: "confirmed", confirmed_at: new Date().toISOString(), stock_applied: true });
    ordersSave(list);
    return { number: o.number, status: "confirmed", stock_updated: n };
  }
  function demoUpdateOrder(id, action) {
    const list = ordersLoad(), o = list.find((x) => x.id === id);
    if (!o) throw new Error("Pedido no encontrado.");
    const now = new Date().toISOString();
    if (action === "paid") Object.assign(o, { paid: true, paid_at: now });
    else if (action === "unpaid") Object.assign(o, { paid: false, paid_at: null });
    else if (action === "ready") {
      if (o.status !== "confirmed") throw new Error("Primero confirmá la venta.");
      Object.assign(o, { status: "ready", ready_at: now });
    } else if (action === "delivered") {
      if (!["confirmed", "ready"].includes(o.status)) throw new Error("Primero confirmá la venta.");
      Object.assign(o, { status: "delivered", delivered_at: now });
    } else if (action === "cancel") {
      if (o.status === "cancelled") throw new Error("El pedido ya está cancelado.");
      if (o.stock_applied) {
        const products = demoLoad();
        o.order_items.forEach((i) => {
          const p = products.find((x) => x.id === i.product_id);
          if (p && hasPrice(p.stock)) p.stock = Number(p.stock) + i.quantity;
        });
        demoSave(products);
      }
      Object.assign(o, { status: "cancelled", cancelled_at: now, stock_applied: false });
    } else throw new Error("Acción inválida.");
    ordersSave(list);
    return o;
  }
  function brandsLoad() {
    try {
      const raw = localStorage.getItem(DEMO_BRANDS);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignorar */ }
    // Al principio: las marcas de los productos de ejemplo
    const m = new Map();
    SEED.filter((p) => p.brand && p.category).forEach((p) => {
      const k = [p.section, p.category.toLowerCase(), p.brand.toLowerCase()].join("|");
      if (!m.has(k)) m.set(k, { id: "brand-" + m.size, section: p.section, category: p.category, name: p.brand });
    });
    return [...m.values()];
  }
  function brandsSave(list) {
    try { localStorage.setItem(DEMO_BRANDS, JSON.stringify(list)); }
    catch (e) { throw new Error("No se pudo guardar en modo demo."); }
  }

  function demoLoad() {
    try {
      const raw = localStorage.getItem(DEMO_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* sin storage: usamos los de ejemplo */ }
    return SEED.map((x) => ({ ...x }));
  }
  function demoSave(list) {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify(list));
    } catch (e) {
      throw new Error("No se pudo guardar en modo demo (almacenamiento del navegador lleno o bloqueado).");
    }
  }
  function batchesLoad() {
    try { return JSON.parse(localStorage.getItem(DEMO_BATCHES)) || []; } catch (e) { return []; }
  }
  function batchesSave(list) {
    try { localStorage.setItem(DEMO_BATCHES, JSON.stringify(list.slice(0, 20))); } catch (e) { /* ignorar */ }
  }
  function groupCount(list, key) {
    const m = new Map();
    list.forEach((p) => {
      const v = String(p[key] || "").trim();
      if (!v) return;
      const k = v.toLowerCase();
      if (!m.has(k)) m.set(k, { name: v, total: 0 });
      m.get(k).total++;
    });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
  }
  const matchesBulk = (p, f) => hasPrice(p.price) &&
    (!f.section || p.section === f.section) &&
    (!f.brand || same(p.brand, f.brand)) && (!f.category || same(p.category, f.category));

  function translateAuth(msg) {
    if (/invalid login/i.test(msg)) return "Email o contraseña incorrectos.";
    if (/email not confirmed/i.test(msg)) return "Tenés que confirmar el email antes de ingresar.";
    return msg;
  }

  // ---------- Compresión de imágenes ----------
  function compressImage(file, maxSize, quality) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => resolve(blob || file), "image/webp", quality);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  const blobToDataURL = (blob) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });

  // ---------- API pública ----------
  const API = {
    isDemo,
    SECTIONS,

    /** Búsqueda paginada del catálogo. Devuelve { total, items }. */
    async searchProducts({ section = null, category = null, brand = null, q = "", promo = null,
      featured = null, sort = "relevance", limit = 24, offset = 0 } = {}) {
      if (isDemo) {
        const nq = norm(q);
        let list = demoLoad().filter((p) =>
          (!section || p.section === section) &&
          (!category || same(p.category, category)) &&
          (!brand || same(p.brand, brand)) &&
          (promo === null || !!p.promo === promo) &&
          (featured === null || !!p.featured === featured) &&
          (!nq || p.barcode === String(q).trim() || norm(`${p.name} ${p.brand || ""} ${p.category || ""}`).includes(nq)));
        const byNew = (a, b) => new Date(b.created_at) - new Date(a.created_at);
        const cmpNull = (x, y, dir) => (x === null && y === null ? 0 : x === null ? 1 : y === null ? -1 : dir * (x - y));
        list.sort((a, b) => {
          if (sort === "price_asc") return cmpNull(effPrice(a), effPrice(b), 1) || byNew(a, b);
          if (sort === "price_desc") return cmpNull(effPrice(a), effPrice(b), -1) || byNew(a, b);
          if (sort === "name") return a.name.localeCompare(b.name, "es") || byNew(a, b);
          if (sort === "relevance") return (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || byNew(a, b);
          return byNew(a, b);
        });
        return { total: list.length, items: list.slice(offset, offset + limit) };
      }
      const { data, error } = await sb.rpc("search_products", {
        p_section: section, p_category: category, p_brand: brand, p_q: q || null,
        p_promo: promo, p_featured: featured, p_sort: sort, p_limit: limit, p_offset: offset,
      });
      if (error) throw error;
      return data;
    },

    /** Categorías de una sección con sus marcas: [{ name, total, brands: [{ name, total }] }] */
    async catalogFacets(section) {
      if (isDemo) {
        const list = demoLoad().filter((p) => p.section === section);
        const order = (loadJSON(DEMO_CATORDER, {})[section] || []);
        const pos = (n) => { const i = order.indexOf(n.toLowerCase()); return i < 0 ? 999 : i; };
        return groupCount(list, "category").map((c) => ({
          ...c, brands: groupCount(list.filter((p) => same(p.category, c.name)), "brand"),
        })).sort((a, b) => pos(a.name) - pos(b.name) || a.name.localeCompare(b.name, "es"));
      }
      const { data, error } = await sb.rpc("catalog_facets", { p_section: section });
      if (error) throw error;
      return data;
    },

    async getProductsByIds(ids) {
      if (!ids.length) return [];
      if (isDemo) return demoLoad().filter((p) => ids.includes(p.id));
      const { data, error } = await sb.from("products")
        .select("id,section,name,description,brand,category,price,promo,promo_price,image_url,featured,available,stock,created_at").in("id", ids);
      if (error) throw error;
      return data;
    },

    async adminStats() {
      if (isDemo) {
        const l = demoLoad();
        return {
          total: l.length,
          libreria: l.filter((p) => p.section === "libreria").length,
          regaleria: l.filter((p) => p.section === "regaleria").length,
          promo: l.filter((p) => p.promo).length,
          out: l.filter((p) => p.available === false).length,
        };
      }
      const { data, error } = await sb.rpc("admin_stats");
      if (error) throw error;
      return data;
    },

    async createProduct(p) {
      if (isDemo) {
        const list = demoLoad();
        if (p.barcode && list.some((x) => x.barcode === p.barcode)) throw new Error("barcode duplicado");
        const item = { ...clean(p), id: uid(), created_at: new Date().toISOString() };
        list.push(item);
        demoSave(list);
        return item;
      }
      const { data, error } = await sb.from("products").insert(clean(p)).select().single();
      if (error) throw error;
      return data;
    },

    async updateProduct(id, p) {
      if (isDemo) {
        const list = demoLoad();
        const i = list.findIndex((x) => x.id === id);
        if (i < 0) throw new Error("Producto no encontrado");
        if (p.barcode && list.some((x) => x.id !== id && x.barcode === p.barcode)) throw new Error("barcode duplicado");
        list[i] = { ...list[i], ...clean(p) };
        demoSave(list);
        return list[i];
      }
      const { data, error } = await sb.from("products").update(clean(p)).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },

    async deleteProduct(id) {
      if (isDemo) {
        demoSave(demoLoad().filter((x) => x.id !== id));
        return;
      }
      const { error } = await sb.from("products").delete().eq("id", id);
      if (error) throw error;
    },

    async uploadImage(file) {
      if (isDemo) {
        const blob = await compressImage(file, 900, 0.8);
        return blobToDataURL(blob);
      }
      // 1000 px y calidad 0.8 → ~60-120 KB por foto (10.000 fotos ≈ 1 GB)
      const blob = await compressImage(file, 1000, 0.8);
      const ext = blob.type === "image/webp" ? "webp" : (file.name.split(".").pop() || "jpg").toLowerCase();
      const path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await sb.storage.from(cfg.storageBucket)
        .upload(path, blob, { contentType: blob.type || file.type, cacheControl: "31536000" });
      if (error) throw error;
      return sb.storage.from(cfg.storageBucket).getPublicUrl(path).data.publicUrl;
    },

    async deleteImage(url) {
      if (isDemo || !url) return;
      const marker = `/storage/v1/object/public/${cfg.storageBucket}/`;
      const i = url.indexOf(marker);
      if (i < 0) return;
      await sb.storage.from(cfg.storageBucket).remove([decodeURIComponent(url.slice(i + marker.length))]);
    },

    /** Todos los productos (para la copia en Excel). Trae de a 1000. */
    async exportProducts(onProgress) {
      if (isDemo) return demoLoad();
      const cols = "id,section,category,brand,name,description,price,promo,promo_price,featured,available,stock,barcode,image_url,created_at";
      const all = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from("products").select(cols)
          .order("created_at", { ascending: true }).order("id").range(from, from + 999);
        if (error) throw error;
        all.push(...data);
        if (onProgress) onProgress(all.length);
        if (data.length < 1000) break;
      }
      return all;
    },

    // --- Pedidos ---
    /** Crea un pedido desde el carrito. items: [{ product_id, quantity }] */
    async createOrder({ items, customer, delivery, payment, notes }) {
      if (isDemo) return demoCreateOrder({ items, customer, delivery, payment, notes });
      const { data, error } = await sb.rpc("create_order", {
        p_items: items, p_customer: customer, p_delivery: delivery, p_payment: payment, p_notes: notes || null,
      });
      if (error) throw new Error(error.message);
      return data;
    },

    /** Estado de un pedido para el comprador (solo con su código secreto). */
    async getOrder(token) {
      if (isDemo) {
        const o = ordersLoad().find((x) => x.public_token === token);
        if (!o) return null;
        const { customer_phone, customer_email, address, notes, id, public_token, stock_applied, ...pub } = o;
        return { ...pub, reviewed: loadJSON(DEMO_REVIEWS, []).some((r) => r.order_id === o.id) };
      }
      const { data, error } = await sb.rpc("get_order", { p_token: token });
      if (error) throw new Error(error.message);
      return data;
    },

    /** Panel: lista de pedidos. filter: new | active | delivered | cancelled | all */
    async listOrders({ filter = "new", q = "", limit = 30, offset = 0 } = {}) {
      const STATUS = { new: ["new"], active: ["confirmed", "ready"], delivered: ["delivered"], cancelled: ["cancelled"] };
      const query = String(q || "").trim();
      if (isDemo) {
        let list = ordersLoad().filter((o) => !STATUS[filter] || STATUS[filter].includes(o.status));
        if (query) list = list.filter((o) => (/^\d+$/.test(query) ? String(o.number) === query : norm(o.customer_name).includes(norm(query))));
        list.sort((a, b) => (filter === "new" ? new Date(a.created_at) - new Date(b.created_at) : new Date(b.created_at) - new Date(a.created_at)));
        return { total: list.length, items: list.slice(offset, offset + limit) };
      }
      let req = sb.from("orders").select("*, order_items(*)", { count: "exact" });
      if (STATUS[filter]) req = req.in("status", STATUS[filter]);
      if (query) {
        if (/^\d+$/.test(query)) req = req.eq("number", Number(query));
        else req = req.ilike("customer_name", "%" + query.replace(/[\\%_]/g, (c) => "\\" + c) + "%");
      }
      req = req.order("created_at", { ascending: filter === "new" }).range(offset, offset + limit - 1);
      const { data, error, count } = await req;
      if (error) throw error;
      return { total: count || 0, items: data };
    },

    async confirmOrder(id) {
      if (isDemo) return demoConfirmOrder(id);
      const { data, error } = await sb.rpc("admin_confirm_order", { p_id: id });
      if (error) throw new Error(error.message);
      return data;
    },

    /** action: paid | unpaid | ready | delivered | cancel */
    async updateOrder(id, action) {
      if (isDemo) return demoUpdateOrder(id, action);
      const { data, error } = await sb.rpc("admin_update_order", { p_id: id, p_action: action });
      if (error) throw new Error(error.message);
      return data;
    },

    async orderCounts() {
      if (isDemo) {
        const l = ordersLoad();
        const twoH = Date.now() - 2 * 3600e3;
        return {
          new: l.filter((o) => o.status === "new").length,
          overdue: l.filter((o) => o.status === "new" && new Date(o.created_at) < twoH).length,
          to_deliver: l.filter((o) => ["confirmed", "ready"].includes(o.status)).length,
          unpaid_transfer: l.filter((o) => ["confirmed", "ready"].includes(o.status) && o.payment_method === "transfer" && !o.paid).length,
          latest: l.reduce((m, o) => (!m || o.created_at > m ? o.created_at : m), null),
        };
      }
      const { data, error } = await sb.rpc("admin_order_counts");
      if (error) throw error;
      return data;
    },

    // --- Ajustes de la tienda (WhatsApp, dirección, transferencias...) ---
    async getStoreSettings() {
      if (isDemo) {
        try { return JSON.parse(localStorage.getItem("fortin_demo_store")) || null; } catch (e) { return null; }
      }
      const { data, error } = await sb.from("store_settings").select("*").eq("id", 1).maybeSingle();
      if (error) return null; // todavía no se instaló mejoras-base.sql
      return data;
    },
    async saveStoreSettings(row) {
      if (isDemo) {
        try { localStorage.setItem("fortin_demo_store", JSON.stringify(row)); } catch (e) { /* ignorar */ }
        settingsPromise = null;
        return row;
      }
      const { error } = await sb.from("store_settings").update({ ...row, updated_at: new Date().toISOString() }).eq("id", 1);
      if (error) {
        if (/store_settings|schema cache|does not exist/i.test(error.message)) throw new Error("Falta instalar las mejoras en Supabase: corré supabase/mejoras-base.sql.");
        throw error;
      }
      settingsPromise = null;
      return row;
    },
    /** Trae los ajustes y los aplica sobre FORTIN_CONFIG (business y transfer). */
    loadSettings() {
      if (!settingsPromise) {
        settingsPromise = API.getStoreSettings().catch(() => null).then((s) => {
          if (s) {
            const b = cfg.business, t = (cfg.transfer = cfg.transfer || {});
            const set = (obj, key, v) => { if (v !== null && v !== undefined && String(v).trim() !== "") obj[key] = String(v).trim(); };
            set(b, "whatsapp", s.whatsapp); set(b, "address", s.address); set(b, "hours", s.hours);
            set(b, "instagram", s.instagram); set(b, "facebook", s.facebook); set(b, "mapsUrl", s.maps_url);
            if (Array.isArray(s.print_whatsapps) && s.print_whatsapps.length) b.printWhatsapps = s.print_whatsapps;
            set(t, "alias", s.transfer_alias); set(t, "cbu", s.transfer_cbu); set(t, "holder", s.transfer_holder); set(t, "bank", s.transfer_bank);
            cfg.shippingEnabled = s.shipping_enabled !== false;
            if (s.shipping_note) cfg.shippingNote = s.shipping_note;
          }
          return s;
        });
      }
      return settingsPromise;
    },

    // --- Administradores del panel ---
    async isAdmin() {
      if (isDemo) return true;
      const { data, error } = await sb.rpc("es_admin");
      if (error) return true; // sin mejoras-base.sql instalado: cualquier usuario logueado
      return data === true;
    },
    async listAdmins() {
      if (isDemo) { try { return JSON.parse(localStorage.getItem("fortin_demo_admins")) || []; } catch (e) { return []; } }
      const { data, error } = await sb.rpc("admin_list_admins");
      if (error) throw new Error(/admin_list_admins|schema cache/i.test(error.message) ? "Falta instalar las mejoras en Supabase: corré supabase/mejoras-base.sql." : error.message);
      return data || [];
    },
    async setAdmins(emails) {
      if (isDemo) {
        const clean = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
        try { localStorage.setItem("fortin_demo_admins", JSON.stringify(clean)); } catch (e) { /* ignorar */ }
        return clean;
      }
      const { data, error } = await sb.rpc("admin_set_admins", { p_emails: emails });
      if (error) throw new Error(error.message);
      return data || [];
    },

    /** Historial de un pedido: [{ event, actor, at }] */
    async orderEvents(order) {
      if (isDemo) {
        const ev = [{ event: "new", actor: null, at: order.created_at }];
        if (order.confirmed_at) ev.push({ event: "confirmed", actor: "demo@elfortin.com", at: order.confirmed_at });
        if (order.paid_at) ev.push({ event: "paid", actor: "demo@elfortin.com", at: order.paid_at });
        if (order.ready_at) ev.push({ event: "ready", actor: "demo@elfortin.com", at: order.ready_at });
        if (order.delivered_at) ev.push({ event: "delivered", actor: "demo@elfortin.com", at: order.delivered_at });
        if (order.cancelled_at) ev.push({ event: "cancelled", actor: "demo@elfortin.com", at: order.cancelled_at });
        return ev.sort((a, b) => new Date(a.at) - new Date(b.at));
      }
      const { data, error } = await sb.rpc("admin_order_events", { p_id: order.id });
      if (error) return [];
      return data || [];
    },

    // --- Caja: mostrador, cobros, compras, costos y resumen ---
    async findByBarcode(code) {
      code = String(code || "").trim();
      if (!code) return null;
      if (isDemo) return demoLoad().find((p) => p.barcode === code) || null;
      const { data, error } = await sb.from("products")
        .select("id,section,name,brand,category,price,promo,promo_price,image_url,available,stock,barcode").eq("barcode", code).maybeSingle();
      if (error) throw error;
      return data;
    },
    async registerSale(sale) {
      if (isDemo) return demoRegisterSale(sale);
      const { data, error } = await sb.rpc("register_sale", {
        p_items: sale.items, p_method: sale.method, p_paid: sale.paid ?? null, p_customer: sale.customer || null,
        p_phone: sale.phone || null, p_notes: sale.notes || null, p_date: sale.date || null, p_discount_stock: sale.discountStock !== false,
      });
      if (error) throw new Error(/register_sale|schema cache/i.test(error.message) ? "Falta instalar la Caja en Supabase: corré supabase/caja.sql." : error.message);
      return data;
    },
    async listSales({ onlyDebt = false, limit = 30, offset = 0 } = {}) {
      if (isDemo) {
        let l = loadJSON(DEMO_SALES, []).map(saleView);
        if (onlyDebt) l = l.filter((x) => x.balance > 0);
        l.sort((a, b) => (b.sold_on.localeCompare(a.sold_on)) || (new Date(b.created_at) - new Date(a.created_at)));
        return { total: l.length, items: l.slice(offset, offset + limit) };
      }
      let q = sb.from("cash_sales_view").select("*", { count: "exact" });
      if (onlyDebt) q = q.gt("balance", 0);
      const { data, error, count } = await q.order("sold_on", { ascending: false }).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
      if (error) throw new Error(/cash_sales_view|schema cache/i.test(error.message) ? "Falta instalar la Caja en Supabase: corré supabase/caja.sql." : error.message);
      return { total: count || 0, items: data };
    },
    async deleteSale(id) {
      if (isDemo) {
        const l = loadJSON(DEMO_SALES, []), sale = l.find((x) => x.id === id);
        if (!sale) throw new Error("Venta no encontrada.");
        if (sale.stock_applied) {
          const products = demoLoad();
          sale.items.forEach((i) => { const p = products.find((x) => x.id === i.product_id); if (p && i.stock_taken > 0 && hasPrice(p.stock)) p.stock = Number(p.stock) + i.stock_taken; });
          demoSave(products);
        }
        saveJSON(DEMO_SALES, l.filter((x) => x.id !== id));
        return;
      }
      const { error } = await sb.rpc("delete_sale", { p_id: id });
      if (error) throw new Error(error.message);
    },
    async registerPayment({ saleId, amount, method, date }) {
      if (isDemo) {
        const l = loadJSON(DEMO_SALES, []), sale = l.find((x) => x.id === saleId);
        if (!sale) throw new Error("Venta no encontrada.");
        const bal = saleView(sale).balance;
        if (!(amount > 0)) throw new Error("El monto tiene que ser mayor a 0.");
        if (amount > bal) throw new Error(`El cobro es mayor que lo que debe (${window.FortinUtils.price(bal)}).`);
        sale.payments.push({ amount: Number(amount), method, paid_on: date || todayAR() });
        saveJSON(DEMO_SALES, l);
        return { balance: bal - amount };
      }
      const { data, error } = await sb.rpc("register_payment", { p_sale: saleId, p_amount: amount, p_method: method, p_date: date || null });
      if (error) throw new Error(error.message);
      return data;
    },
    async listPurchases({ limit = 50, offset = 0 } = {}) {
      if (isDemo) {
        const l = loadJSON(DEMO_PURCH, []).sort((a, b) => b.bought_on.localeCompare(a.bought_on));
        return { total: l.length, items: l.slice(offset, offset + limit) };
      }
      const { data, error, count } = await sb.from("purchases").select("*", { count: "exact" })
        .order("bought_on", { ascending: false }).order("created_at", { ascending: false }).range(offset, offset + limit - 1);
      if (error) throw new Error(/purchases|schema cache/i.test(error.message) ? "Falta instalar la Caja en Supabase: corré supabase/caja.sql." : error.message);
      return { total: count || 0, items: data };
    },
    async addPurchase({ date, detail, total }) {
      detail = String(detail || "").trim();
      if (!detail) throw new Error("Escribí qué compraste.");
      if (!(Number(total) > 0)) throw new Error("El total tiene que ser mayor a 0.");
      if (isDemo) {
        const l = loadJSON(DEMO_PURCH, []);
        const item = { id: uid(), bought_on: date || todayAR(), detail, total: Number(total), created_at: new Date().toISOString() };
        l.push(item); saveJSON(DEMO_PURCH, l);
        return item;
      }
      const { data, error } = await sb.from("purchases").insert({ bought_on: date || todayAR(), detail, total: Number(total) }).select().single();
      if (error) throw new Error(error.message);
      return data;
    },
    async deletePurchase(id) {
      if (isDemo) { saveJSON(DEMO_PURCH, loadJSON(DEMO_PURCH, []).filter((x) => x.id !== id)); return; }
      const { error } = await sb.from("purchases").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    async getCosts(ids) {
      if (!ids.length) return {};
      if (isDemo) { const c = loadJSON(DEMO_COSTS, {}); return Object.fromEntries(ids.filter((i) => i in c).map((i) => [i, c[i]])); }
      const { data, error } = await sb.rpc("get_costs", { p_ids: ids });
      if (error) throw new Error(/get_costs|schema cache/i.test(error.message) ? "Falta instalar la Caja en Supabase: corré supabase/caja.sql." : error.message);
      return data || {};
    },
    async setCost(productId, cost) {
      if (isDemo) {
        const c = loadJSON(DEMO_COSTS, {});
        if (cost === null) delete c[productId]; else c[productId] = Number(cost);
        saveJSON(DEMO_COSTS, c);
        return;
      }
      const { error } = cost === null
        ? await sb.from("product_costs").delete().eq("product_id", productId)
        : await sb.from("product_costs").upsert({ product_id: productId, cost: Number(cost), updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
    },
    async cashSummary(from = null, to = null) {
      if (isDemo) return demoSummary(from, to);
      const { data, error } = await sb.rpc("cash_summary", { p_from: from, p_to: to });
      if (error) throw new Error(/cash_summary|schema cache/i.test(error.message) ? "Falta instalar la Caja en Supabase: corré supabase/caja.sql." : error.message);
      return data;
    },
    todayAR,

    // --- Extras: avisame cuando vuelva, opiniones, categorías ---
    async requestStockAlert(productId, name, contact) {
      name = String(name || "").trim(); contact = String(contact || "").trim();
      const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
      if (name.length < 2) throw new Error("Escribí tu nombre.");
      if (!isEmail && contact.replace(/\D/g, "").length < 8) throw new Error("Dejá un WhatsApp (con código de área) o un email.");
      if (isDemo) {
        const l = loadJSON(DEMO_ALERTS, []);
        const c = isEmail ? contact.toLowerCase() : contact.replace(/\D/g, "");
        if (!l.some((a) => a.product_id === productId && a.contact === c && !a.notified_at)) {
          l.push({ id: Date.now(), product_id: productId, name, contact: c, is_email: isEmail, created_at: new Date().toISOString(), notified_at: null });
          saveJSON(DEMO_ALERTS, l);
        }
        return { ok: true, is_email: isEmail };
      }
      const { data, error } = await sb.rpc("request_stock_alert", { p_product: productId, p_name: name, p_contact: contact });
      if (error) throw new Error(/request_stock_alert|schema cache/i.test(error.message) ? "Esta función todavía no está disponible. Escribinos por WhatsApp." : error.message);
      return data;
    },
    async adminStockAlerts() {
      if (isDemo) {
        const products = demoLoad(), map = new Map();
        loadJSON(DEMO_ALERTS, []).filter((a) => !a.notified_at).forEach((a) => {
          const p = products.find((x) => x.id === a.product_id); if (!p) return;
          if (!map.has(p.id)) map.set(p.id, { id: p.id, name: p.name, stock: p.stock ?? null, available: p.available !== false, waiting: 0, people: [] });
          const g = map.get(p.id); g.waiting++; g.people.push({ id: a.id, name: a.name, contact: a.contact, is_email: a.is_email, at: a.created_at });
        });
        return [...map.values()].sort((a, b) => b.waiting - a.waiting);
      }
      const { data, error } = await sb.rpc("admin_stock_alerts");
      if (error) throw new Error(/admin_stock_alerts|schema cache/i.test(error.message) ? "Falta instalar supabase/extras.sql en Supabase." : error.message);
      return data || [];
    },
    async markAlertsNotified(ids) {
      if (isDemo) {
        const l = loadJSON(DEMO_ALERTS, []); l.forEach((a) => { if (ids.includes(a.id)) a.notified_at = new Date().toISOString(); });
        saveJSON(DEMO_ALERTS, l); return;
      }
      const { error } = await sb.from("stock_alerts").update({ notified_at: new Date().toISOString() }).in("id", ids);
      if (error) throw new Error(error.message);
    },
    async publicReviews(limit = 6) {
      if (isDemo) {
        const ok = loadJSON(DEMO_REVIEWS, []).filter((r) => r.status === "approved");
        const avg = ok.length ? Math.round((ok.reduce((a, r) => a + r.rating, 0) / ok.length) * 10) / 10 : null;
        return { count: ok.length, average: avg, items: ok.filter((r) => r.comment).slice(-limit).reverse().map((r) => ({ ...r, at: r.created_at })) };
      }
      const { data, error } = await sb.rpc("public_reviews", { p_limit: limit });
      if (error) return { count: 0, average: null, items: [] };
      return data;
    },
    async submitReview(token, rating, comment) {
      if (isDemo) {
        const o = ordersLoad().find((x) => x.public_token === token);
        if (!o) throw new Error("Pedido no encontrado.");
        if (o.status !== "delivered") throw new Error("Vas a poder opinar cuando recibas tu pedido.");
        const l = loadJSON(DEMO_REVIEWS, []);
        if (l.some((r) => r.order_id === o.id)) throw new Error("Ya dejaste tu opinión para este pedido. ¡Gracias!");
        const [first, second] = o.customer_name.split(" ");
        l.push({ id: Date.now(), order_id: o.id, name: first + (second ? ` ${second[0]}.` : ""), rating, comment: String(comment || "").trim() || null, status: "pending", created_at: new Date().toISOString() });
        saveJSON(DEMO_REVIEWS, l); return { ok: true };
      }
      const { data, error } = await sb.rpc("submit_review", { p_token: token, p_rating: rating, p_comment: comment || null });
      if (error) throw new Error(error.message);
      return data;
    },
    async listReviews() {
      if (isDemo) return loadJSON(DEMO_REVIEWS, []).slice().reverse();
      const { data, error } = await sb.from("reviews").select("id,name,rating,comment,status,created_at").order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(/reviews|schema cache/i.test(error.message) ? "Falta instalar supabase/extras.sql en Supabase." : error.message);
      return data;
    },
    async setReviewStatus(id, status) {
      if (isDemo) { const l = loadJSON(DEMO_REVIEWS, []); const r = l.find((x) => x.id === id); if (r) r.status = status; saveJSON(DEMO_REVIEWS, l); return; }
      const { error } = await sb.from("reviews").update({ status }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    async deleteReview(id) {
      if (isDemo) { saveJSON(DEMO_REVIEWS, loadJSON(DEMO_REVIEWS, []).filter((x) => x.id !== id)); return; }
      const { error } = await sb.from("reviews").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    async setCategoryOrder(section, names) {
      if (isDemo) { const o = loadJSON(DEMO_CATORDER, {}); o[section] = names.map((n) => n.toLowerCase()); saveJSON(DEMO_CATORDER, o); return; }
      const { error } = await sb.rpc("set_category_order", { p_section: section, p_names: names });
      if (error) throw new Error(/set_category_order|schema cache/i.test(error.message) ? "Falta instalar supabase/extras.sql en Supabase." : error.message);
    },
    async renameCategory(section, oldName, newName) {
      newName = String(newName || "").trim();
      if (!newName) throw new Error("Escribí el nombre nuevo.");
      if (isDemo) {
        const products = demoLoad(); let n = 0;
        products.forEach((p) => { if (p.section === section && same(p.category, oldName)) { p.category = newName; n++; } });
        demoSave(products);
        const br = brandsLoad(); br.forEach((b) => { if (b.section === section && same(b.category, oldName)) b.category = newName; }); brandsSave(br);
        const o = loadJSON(DEMO_CATORDER, {}); if (o[section]) { o[section] = o[section].map((k) => (k === oldName.toLowerCase() ? newName.toLowerCase() : k)); saveJSON(DEMO_CATORDER, o); }
        return n;
      }
      const { data, error } = await sb.rpc("rename_category", { p_section: section, p_old: oldName, p_new: newName });
      if (error) throw new Error(/rename_category|schema cache/i.test(error.message) ? "Falta instalar supabase/extras.sql en Supabase." : error.message);
      return data;
    },

    // --- Avisos por email ---
    async getNotifySettings() {
      if (isDemo) {
        try { return JSON.parse(localStorage.getItem("fortin_demo_notify")) || { open_hour: 9, close_hour: 20, closed_days: [0] }; }
        catch (e) { return { open_hour: 9, close_hour: 20, closed_days: [0] }; }
      }
      const { data, error } = await sb.from("notify_settings").select("*").eq("id", 1).maybeSingle();
      if (error) {
        if (/notify_settings|does not exist|schema cache/i.test(error.message)) return { notInstalled: true };
        throw error;
      }
      return data || { notInstalled: true };
    },
    async saveNotifySettings(v) {
      const row = { owner_email: v.owner_email, open_hour: v.open_hour, close_hour: v.close_hour, closed_days: v.closed_days, site_url: v.site_url };
      if (v.extra) Object.assign(row, { from_email: v.from_email || "El Fortín <onboarding@resend.dev>", buyer_emails: !!v.buyer_emails, backup_enabled: !!v.backup_enabled });
      if (isDemo) {
        try { localStorage.setItem("fortin_demo_notify", JSON.stringify(row)); } catch (e) { /* ignorar */ }
        return row;
      }
      const { error } = await sb.from("notify_settings").update(row).eq("id", 1);
      if (error) throw error;
      return row;
    },
    async sendBackupNow() {
      if (isDemo) throw new Error("En modo demo no se envían emails.");
      const { data, error } = await sb.rpc("send_backup_now");
      if (error) throw new Error(/send_backup_now|schema cache/i.test(error.message) ? "Falta instalar supabase/emails-extra.sql en Supabase." : error.message);
      return data;
    },
    async notifyStatus() {
      if (isDemo) return { has_key: false, demo: true };
      const { data, error } = await sb.rpc("notify_status");
      if (error) throw error;
      return data;
    },
    async sendTestEmail() {
      if (isDemo) throw new Error("En modo demo no se envían emails.");
      const { data, error } = await sb.rpc("send_test_email");
      if (error) throw new Error(error.message);
      return data;
    },
    async testEmailResult(id) {
      const { data, error } = await sb.rpc("test_email_result", { p_id: id });
      if (error) throw error;
      return data;
    },

    // --- Marcas (lista de marcas por sección y categoría) ---
    async listBrands() {
      if (isDemo) {
        return brandsLoad().sort((a, b) =>
          a.category.localeCompare(b.category, "es") || a.name.localeCompare(b.name, "es"));
      }
      const { data, error } = await sb.from("brands").select("id,section,category,name")
        .order("category").order("name");
      if (error) throw error;
      return data;
    },

    async createBrand({ section, category, name }) {
      section = SECTIONS[section] ? section : "libreria";
      category = String(category || "").trim();
      name = String(name || "").trim();
      if (!category) throw new Error("Falta la categoría.");
      if (!name) throw new Error("Falta el nombre de la marca.");
      const dup = "Esa marca ya está cargada en esa categoría.";
      if (isDemo) {
        const list = brandsLoad();
        if (list.some((b) => b.section === section && same(b.category, category) && same(b.name, name))) throw new Error(dup);
        const item = { id: uid(), section, category, name };
        list.push(item);
        brandsSave(list);
        return item;
      }
      const { data, error } = await sb.from("brands").insert({ section, category, name }).select().single();
      if (error) throw (error.code === "23505" ? new Error(dup) : error);
      return data;
    },

    async deleteBrand(id) {
      if (isDemo) {
        brandsSave(brandsLoad().filter((b) => b.id !== id));
        return;
      }
      const { error } = await sb.from("brands").delete().eq("id", id);
      if (error) throw error;
    },

    // --- Actualización masiva de precios ---
    async priceFacets() {
      if (isDemo) {
        const list = demoLoad();
        return { brands: groupCount(list, "brand"), categories: groupCount(list, "category") };
      }
      const { data, error } = await sb.rpc("product_facets");
      if (error) throw error;
      return data;
    },

    async previewPriceUpdate({ section = null, brand = null, category = null }) {
      if (isDemo) {
        const list = demoLoad().filter((p) => matchesBulk(p, { section, brand, category }));
        const sample = [...list].sort((a, b) => a.name.localeCompare(b.name, "es")).slice(0, 3)
          .map((p) => ({ name: p.name, price: p.price }));
        return { total: list.length, sample };
      }
      const { data, error } = await sb.rpc("preview_price_update",
        { p_brand: brand, p_category: category, p_section: section });
      if (error) throw error;
      return data;
    },

    async applyPriceUpdate({ section = null, brand = null, category = null, percent, round = 1 }) {
      if (isDemo) {
        const list = demoLoad();
        const r = Math.max(Number(round) || 1, 1);
        const calc = (v) => Math.max(Math.round((Number(v) * (1 + percent / 100)) / r) * r, 0);
        const old = {};
        list.forEach((p) => {
          if (!matchesBulk(p, { section, brand, category })) return;
          old[p.id] = [p.price, p.promo_price ?? null];
          p.price = calc(p.price);
          if (hasPrice(p.promo_price)) p.promo_price = calc(p.promo_price);
        });
        demoSave(list);
        const batch = {
          id: Date.now(), created_at: new Date().toISOString(), percent, reverted_at: null,
          description: brand ? `Marca: ${brand}` : category ? `Categoría: ${category}`
            : section ? `Toda la ${SECTIONS[section].toLowerCase()}` : "Todos los productos",
          affected: Object.keys(old).length, old,
        };
        batchesSave([batch, ...batchesLoad()]);
        return { batch_id: batch.id, affected: batch.affected };
      }
      const { data, error } = await sb.rpc("apply_price_update", {
        p_brand: brand, p_category: category, p_percent: percent, p_round: round, p_section: section,
      });
      if (error) throw error;
      return data;
    },

    async listPriceBatches() {
      if (isDemo) return batchesLoad().slice(0, 10).map(({ old, ...b }) => b);
      const { data, error } = await sb.from("price_batches").select("*").order("id", { ascending: false }).limit(10);
      if (error) throw error;
      return data;
    },

    async revertPriceUpdate(batchId) {
      if (isDemo) {
        const batches = batchesLoad();
        const b = batches.find((x) => String(x.id) === String(batchId));
        if (!b || b.reverted_at) throw new Error("Ese cambio ya fue deshecho o no existe.");
        if (batches.some((x) => x.id > b.id && !x.reverted_at)) throw new Error("Primero deshacé los cambios más recientes.");
        const list = demoLoad();
        let n = 0;
        list.forEach((p) => {
          if (!(p.id in b.old)) return;
          [p.price, p.promo_price] = b.old[p.id];
          n++;
        });
        demoSave(list);
        b.reverted_at = new Date().toISOString();
        batchesSave(batches);
        return n;
      }
      const { data, error } = await sb.rpc("revert_price_update", { p_batch: Number(batchId) });
      if (error) throw error;
      return data;
    },

    // --- Autenticación ---
    async getSession() {
      if (isDemo) {
        try { return sessionStorage.getItem(DEMO_SESSION) ? { user: { email: "demo@elfortin.com" } } : null; }
        catch (e) { return null; }
      }
      const { data } = await sb.auth.getSession();
      return data.session;
    },

    async signIn(email, password) {
      if (isDemo) {
        if (password !== "demo") throw new Error('Modo demo: la contraseña es "demo".');
        try { sessionStorage.setItem(DEMO_SESSION, "1"); } catch (e) { /* ignorar */ }
        return;
      }
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(translateAuth(error.message));
    },

    async signOut() {
      if (isDemo) {
        try { sessionStorage.removeItem(DEMO_SESSION); } catch (e) { /* ignorar */ }
        return;
      }
      await sb.auth.signOut();
    },

    async resetDemo() {
      try { [DEMO_KEY, DEMO_BATCHES, DEMO_BRANDS, DEMO_ORDERS, DEMO_SALES, DEMO_PURCH, DEMO_COSTS, DEMO_REVIEWS, DEMO_ALERTS, DEMO_CATORDER].forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignorar */ }
    },
  };

  // ---------- Helpers compartidos ----------
  const fmt = new Intl.NumberFormat(cfg.currency.locale, {
    style: "currency", currency: cfg.currency.code, maximumFractionDigits: 0,
  });
  window.FortinUtils = {
    price: (v) => (hasPrice(v) ? fmt.format(Number(v)) : "Consultar"),
    effPrice,
    hasPrice,
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
    waLink: (text, number = cfg.business.whatsapp) =>
      `https://wa.me/${number}?text=${encodeURIComponent(text)}`,
  };

  window.FortinAPI = API;
})();
