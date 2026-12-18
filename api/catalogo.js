// =========================================================
// Catálogo de productos para Google (Merchant Center) y Meta (Facebook / Instagram)
//   /catalogo-google.tsv  → formato de Google
//   /catalogo-meta.csv    → formato de Meta
// Se arma en el momento con los productos de la base (solo los que tienen precio y foto).
// Vercel la ejecuta como función (carpeta /api). No necesita claves secretas.
// =========================================================

// Los mismos datos públicos que js/config.js (la clave "publishable" es pública).
const SUPABASE_URL = process.env.SUPABASE_URL || "https://javsusjbyfqyckhpukyg.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_11xd398Sou9Fj9mcEDOThA_zuyLxFto";

const COLS = "id,section,name,description,brand,category,price,promo,promo_price,image_url,available,stock,barcode";

async function fetchProducts() {
  const all = [];
  for (let from = 0; from < 20000; from += 1000) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/products?select=${COLS}&order=created_at.asc&order=id.asc`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, Range: `${from}-${from + 999}` },
    });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
    const page = await r.json();
    all.push(...page);
    if (page.length < 1000) break;
  }
  return all;
}

const has = (v) => v !== null && v !== undefined && v !== "";
const money = (v) => `${Number(v).toFixed(2)} ARS`;
const clean = (t, max) => String(t || "").replace(/[\t\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
const validGtin = (c) => /^\d{8}$|^\d{12,14}$/.test(String(c || "")) && (() => {
  const d = String(c).split("").map(Number), check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
})();

function rows(products, site) {
  return products
    .filter((p) => p.image_url && has(p.price) && Number(p.price) > 0)
    .map((p) => {
      const inStock = p.available !== false && (!has(p.stock) || Number(p.stock) > 0);
      const sale = p.promo && has(p.promo_price) && Number(p.promo_price) < Number(p.price);
      const section = p.section === "regaleria" ? "Regalería" : "Librería";
      return {
        id: p.id,
        title: clean(p.name, 150),
        description: clean(p.description || `${p.name}${p.brand ? ` · ${p.brand}` : ""} · ${section} El Fortín`, 5000),
        link: `${site}/?p=${encodeURIComponent(p.id)}`,
        image_link: p.image_url,
        availability: inStock ? "in stock" : "out of stock",
        price: money(p.price),
        sale_price: sale ? money(p.promo_price) : "",
        brand: clean(p.brand || "El Fortín", 70),
        condition: "new",
        product_type: clean([section, p.category].filter(Boolean).join(" > "), 750),
        gtin: validGtin(p.barcode) ? p.barcode : "",
      };
    });
}

function toTSV(list) {
  const head = ["id", "title", "description", "link", "image_link", "availability", "price", "sale_price", "brand", "condition", "product_type", "gtin", "identifier_exists"];
  const lines = list.map((r) => head.map((h) => (h === "identifier_exists" ? (r.gtin ? "yes" : "no") : r[h] || "")).join("\t"));
  return [head.join("\t"), ...lines].join("\n");
}
function toCSV(list) {
  const head = ["id", "title", "description", "availability", "condition", "price", "sale_price", "link", "image_link", "brand", "product_type", "gtin"];
  const q = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
  return [head.join(","), ...list.map((r) => head.map((h) => q(r[h])).join(","))].join("\n");
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const format = url.searchParams.get("formato") === "meta" ? "meta" : "google";
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
    const site = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
    const list = rows(await fetchProducts(), site);
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
    if (format === "meta") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.end(toCSV(list));
    } else {
      res.setHeader("Content-Type", "text/tab-separated-values; charset=utf-8");
      res.end(toTSV(list));
    }
  } catch (e) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("No se pudo armar el catálogo: " + e.message);
  }
};
module.exports.rows = rows;
module.exports.validGtin = validGtin;
