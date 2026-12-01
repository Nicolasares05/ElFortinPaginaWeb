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

    address: "Av. Siempre Viva 123, Buenos Aires", // ⚠️ PENDIENTE
    hours: "Lunes a Sábado · 9 a 20 hs",           // ⚠️ PENDIENTE
    instagram: "https://instagram.com/",           // ⚠️ PENDIENTE
    facebook: "https://facebook.com/",             // ⚠️ PENDIENTE
  },

  // Formas de pago (se muestran en el flyer y en el carrito)
  payments: ["Transferencia", "Efectivo"],

  // --- Moneda ---
  currency: { locale: "es-AR", code: "ARS" },
};
