// =========================================================
// Preparación para publicar (la corre Vercel en cada publicación).
// - Copia la página a "dist/".
// - Pone el dominio real en los links para Google y WhatsApp
//   (cambia solo cuando se conecta un dominio nuevo).
// - Arma los datos del negocio para Google a partir de js/config.js.
// No hace falta instalar nada: usa solo Node.
// =========================================================
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "dist");
const COPY = ["index.html", "admin.html", "pedido.html", "robots.txt", "sitemap.xml", "site.webmanifest", "css", "js", "img"];
const TEXT = /\.(html|txt|xml|webmanifest)$/;

// Dominio: el de producción que informa Vercel (el propio, si está conectado)
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || process.env.SITE_HOST || "localhost:8000";
const SITE = (host.startsWith("http") ? host : (host.startsWith("localhost") ? "http://" : "https://") + host).replace(/\/+$/, "");

// Configuración del negocio
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const cfg = sandbox.window.FORTIN_CONFIG;
const b = cfg.business || {};
const seo = cfg.seo || {};

// Datos estructurados (schema.org) para Google
const isReal = (u) => typeof u === "string" && /^https?:\/\/[^/]+\/.+/.test(u); // descarta "https://instagram.com/" vacío
const PLACEHOLDER_WA = "5491100000000";
const ld = {
  "@context": "https://schema.org",
  "@type": "Store",
  name: b.name || "El Fortín",
  description: `Centro de copiado, librería y regalería con más de ${b.years || 20} años de experiencia. Comprá librería y regalería online y retirá en el local o coordiná el envío.`,
  url: SITE + "/",
  logo: SITE + "/img/icon-512.png",
  image: SITE + "/img/og-image.jpg",
  currenciesAccepted: (cfg.currency && cfg.currency.code) || "ARS",
  paymentAccepted: (cfg.payments || ["Transferencia", "Efectivo"]).join(", "),
};
if (seo.street) {
  ld.address = {
    "@type": "PostalAddress",
    streetAddress: seo.street,
    ...(seo.city && { addressLocality: seo.city }),
    ...(seo.region && { addressRegion: seo.region }),
    ...(seo.postalCode && { postalCode: seo.postalCode }),
    addressCountry: "AR",
  };
}
if (Array.isArray(seo.openingHours) && seo.openingHours.length) ld.openingHours = seo.openingHours;
if (seo.mapsUrl) ld.hasMap = seo.mapsUrl;
if (b.whatsapp && b.whatsapp !== PLACEHOLDER_WA) ld.telephone = "+" + String(b.whatsapp).replace(/\D/g, "");
const sameAs = [b.instagram, b.facebook].filter(isReal);
if (sameAs.length) ld.sameAs = sameAs;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const verification = seo.googleVerification
  ? `<meta name="google-site-verification" content="${esc(seo.googleVerification)}" />`
  : "";
const jsonLd = `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`;

// Copiar y reemplazar
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const item of COPY) fs.cpSync(path.join(ROOT, item), path.join(OUT, item), { recursive: true });

const today = new Date().toISOString().slice(0, 10);
function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (TEXT.test(f.name)) {
      const src = fs.readFileSync(p, "utf8");
      const out = src
        .replaceAll("__SITE_URL__", SITE)
        .replaceAll("__BUILD_DATE__", today)
        .replace("<!--SEO_JSONLD-->", jsonLd)
        .replace("<!--SEO_VERIFICATION-->", verification);
      if (out !== src) fs.writeFileSync(p, out);
    }
  }
}
walk(OUT);

// Versión de cada CSS/JS en los HTML (ej: css/styles.css?v=3f9a1c2b), así nunca se ve una versión vieja en caché
const hashOf = (f) => crypto.createHash("sha1").update(fs.readFileSync(path.join(OUT, f))).digest("hex").slice(0, 10);
let versioned = 0;
for (const html of fs.readdirSync(OUT).filter((f) => f.endsWith(".html"))) {
  const p = path.join(OUT, html);
  const src = fs.readFileSync(p, "utf8");
  const out = src.replace(/(href|src)="((?:css|js)\/[\w.-]+\.(?:css|js))"/g, (m, attr, file) => {
    if (!fs.existsSync(path.join(OUT, file))) return m;
    versioned++;
    return `${attr}="${file}?v=${hashOf(file)}"`;
  });
  if (out !== src) fs.writeFileSync(p, out);
}

// ---------- Catálogo para Google y Meta (archivos estáticos con los productos del momento) ----------
const has = (v) => v !== null && v !== undefined && v !== "";
const money = (v) => `${Number(v).toFixed(2)} ARS`;
const clean = (t, max) => String(t || "").replace(/[\t\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
const validGtin = (c) => /^\d{8}$|^\d{12,14}$/.test(String(c || "")) && (() => {
  const d = String(c).split("").map(Number), check = d.pop();
  const sum = d.reverse().reduce((a, n, i) => a + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
})();
async function fetchProducts() {
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return [];
  const cols = "id,section,name,description,brand,category,price,promo,promo_price,image_url,available,stock,barcode";
  const all = [];
  for (let from = 0; from < 20000; from += 1000) {
    const r = await fetch(`${cfg.supabaseUrl}/rest/v1/products?select=${cols}&order=created_at.asc&order=id.asc`, {
      headers: { apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}`, Range: `${from}-${from + 999}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`Supabase respondió ${r.status}`);
    const page = await r.json();
    all.push(...page);
    if (page.length < 1000) break;
  }
  return all;
}
function feedRows(products) {
  return products.filter((p) => p.image_url && has(p.price) && Number(p.price) > 0).map((p) => {
    const inStock = p.available !== false && (!has(p.stock) || Number(p.stock) > 0);
    const sale = p.promo && has(p.promo_price) && Number(p.promo_price) < Number(p.price);
    const section = p.section === "regaleria" ? "Regalería" : "Librería";
    return {
      id: p.id, title: clean(p.name, 150),
      description: clean(p.description || `${p.name}${p.brand ? ` · ${p.brand}` : ""} · ${section} El Fortín`, 5000),
      link: `${SITE}/?p=${encodeURIComponent(p.id)}`, image_link: p.image_url,
      availability: inStock ? "in stock" : "out of stock", price: money(p.price), sale_price: sale ? money(p.promo_price) : "",
      brand: clean(p.brand || "El Fortín", 70), condition: "new",
      product_type: clean([section, p.category].filter(Boolean).join(" > "), 750), gtin: validGtin(p.barcode) ? p.barcode : "",
    };
  });
}
let feedCount = 0;
try {
  const list = feedRows(await fetchProducts());
  feedCount = list.length;
  const gHead = ["id", "title", "description", "link", "image_link", "availability", "price", "sale_price", "brand", "condition", "product_type", "gtin", "identifier_exists"];
  fs.writeFileSync(path.join(OUT, "catalogo-google.tsv"), [gHead.join("\t"),
    ...list.map((r) => gHead.map((h) => (h === "identifier_exists" ? (r.gtin ? "yes" : "no") : r[h] || "")).join("\t"))].join("\n"));
  const mHead = ["id", "title", "description", "availability", "condition", "price", "sale_price", "link", "image_link", "brand", "product_type", "gtin"];
  const q = (v) => `"${String(v || "").replace(/"/g, '""')}"`;
  fs.writeFileSync(path.join(OUT, "catalogo-meta.csv"), [mHead.join(","), ...list.map((r) => mHead.map((h) => q(r[h])).join(","))].join("\n"));
} catch (e) {
  console.warn(`⚠ No se pudo armar el catálogo para Google/Meta: ${e.message} (la página se publica igual)`);
}

console.log(`✔ Página lista en dist/ para ${SITE} (${versioned} archivos con versión, ${feedCount} productos en el catálogo)`);
console.log(`  Google: ${ld.address ? "con" : "sin"} dirección, ${ld.openingHours ? "con" : "sin"} horarios, ${ld.telephone ? "con" : "sin"} teléfono`);
