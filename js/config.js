/* =========================================================
   CONFIGURACIÓN DE EL FORTÍN
   Este es el único archivo que necesitás tocar para:
   - Conectar la base de datos (Supabase)
   - Cambiar los datos de contacto del negocio
   ========================================================= */
window.FORTIN_CONFIG = {
  // --- Supabase (base de datos + imágenes + login del panel) ---
  // Si dejás estos dos campos vacíos, la página funciona en "MODO DEMO":
  // los productos se guardan solo en tu navegador (ideal para mostrarle al cliente).
  supabaseUrl: "https://javsusjbyfqyckhpukyg.supabase.co",
  supabaseAnonKey: "sb_publishable_11xd398Sou9Fj9mcEDOThA_zuyLxFto", // clave pública ("publishable"): puede ir en la página
  storageBucket: "productos",

  // --- Datos del negocio ---
  business: {
    name: "El Fortín",
    years: 20,

    // WhatsApp para COMPRAS de la web (carrito y consultas de productos).
    // ⚠️ PENDIENTE: el cliente lo pasa. Formato: 549 + código de área + número, sin espacios.
    whatsapp: "5491100000000",

    // WhatsApp SOLO para impresiones, fotocopias y anillados (no se piden por la web)
    printWhatsapps: [
      { label: "11 2716-7836", number: "5491127167836" },
      { label: "11 3238-3494", number: "5491132383494" },
    ],

    // Dirección, horarios, redes, WhatsApp y datos de transferencia se cargan desde
    // el panel → Ajustes (se guardan en la base de datos). Estos son solo valores de respaldo.
    address: "",
    hours: "",
    instagram: "https://instagram.com/",           // ⚠️ PENDIENTE
    facebook: "https://facebook.com/",             // ⚠️ PENDIENTE
  },

  // --- Google ---
  // Estos datos se le pasan a Google para que muestre bien el negocio.
  // Lo que quede vacío ("") no se envía. ⚠️ PENDIENTE: completar con los datos reales.
  seo: {
    street: "",          // ej: "Av. Rivadavia 1234"
    city: "",            // ej: "Caballito"
    region: "Buenos Aires",
    postalCode: "",      // ej: "C1406"
    mapsUrl: "",         // link de Google Maps del local
    openingHours: [],    // ej: ["Mo-Fr 09:00-20:00", "Sa 09:00-13:00"]
    googleVerification: "", // código de Google Search Console (solo si se usa el método "etiqueta HTML")
  },

  // Formas de pago (se muestran en el flyer y en el carrito)
  payments: ["Transferencia", "Efectivo", "Tarjeta"],

  // Datos para pagar por transferencia (se muestran después de hacer el pedido)
  // ⚠️ PENDIENTE: completar con los datos reales del local.
  transfer: {
    alias: "",   // ej: "elfortin.libreria"
    cbu: "",     // CBU o CVU (22 números)
    holder: "",  // titular de la cuenta
    bank: "",    // banco o billetera
  },

  // --- Moneda ---
  currency: { locale: "es-AR", code: "ARS" },
};
