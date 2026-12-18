/* Página "Tu pedido": el comprador ve el estado de su pedido con el código secreto del link. */
(function () {
  const cfg = window.FORTIN_CONFIG;
  const API = window.FortinAPI;
  const { price, hasPrice, esc, waLink } = window.FortinUtils;
  const view = document.getElementById("orderView");
  const token = new URLSearchParams(location.search).get("t");
  const isUuid = (v) => /^[0-9a-f-]{36}$/i.test(v || "");

  const STEPS = [
    { key: "new", label: "Recibido" },
    { key: "confirmed", label: "Confirmado" },
    { key: "ready", label: "Listo" },
    { key: "delivered", label: "Entregado" },
  ];

  function headline(o) {
    const pickup = o.delivery_method === "pickup";
    switch (o.status) {
      case "new": return ["🎉 ¡Recibimos tu pedido!", "Lo estamos revisando. Te avisamos cuando lo confirmemos."];
      case "confirmed": return ["✅ Pedido confirmado", "Ya estamos preparando tus productos."];
      case "ready": return pickup
        ? ["📦 ¡Tu pedido está listo para retirar!", "Podés pasar a buscarlo por el local."]
        : ["📦 Tu pedido está listo", "Te contactamos para coordinar el envío."];
      case "delivered": return ["🙌 Pedido entregado", "¡Gracias por tu compra!"];
      case "cancelled": return ["Pedido cancelado", "Si tenés dudas, escribinos por WhatsApp."];
      default: return ["Tu pedido", ""];
    }
  }

  function copyBtn(value, label) {
    return `<button type="button" class="copy" data-copy="${esc(value)}" aria-label="Copiar ${esc(label)}">Copiar</button>`;
  }

  function transferBox(o) {
    const t = cfg.transfer || {};
    const has = t.alias || t.cbu;
    const amount = hasPrice(o.total) && Number(o.total) > 0 ? price(o.total) : null;
    if (!has) {
      return `<div class="next next--transfer"><h3>🏦 Pago por transferencia</h3>
        <p>Te pasamos los datos para transferir por WhatsApp. Tené a mano tu número de pedido <b>#${o.number}</b>.</p></div>`;
    }
    return `<div class="next next--transfer">
      <h3>🏦 Datos para transferir</h3>
      <dl class="bank">
        ${t.alias ? `<div><dt>Alias</dt><dd><b>${esc(t.alias)}</b>${copyBtn(t.alias, "alias")}</dd></div>` : ""}
        ${t.cbu ? `<div><dt>CBU / CVU</dt><dd><b>${esc(t.cbu)}</b>${copyBtn(t.cbu, "CBU")}</dd></div>` : ""}
        ${t.holder ? `<div><dt>Titular</dt><dd>${esc(t.holder)}</dd></div>` : ""}
        ${t.bank ? `<div><dt>Banco</dt><dd>${esc(t.bank)}</dd></div>` : ""}
        ${amount ? `<div><dt>Monto</dt><dd><b>${amount}</b>${o.has_unpriced ? " <small>(+ productos a consultar)</small>" : ""}</dd></div>` : ""}
      </dl>
      <p class="muted">Poné <b>#${o.number}</b> en el concepto o mandanos el comprobante por WhatsApp.</p>
    </div>`;
  }

  function render(o) {
    const [title, sub] = headline(o);
    const pickup = o.delivery_method === "pickup";
    const idx = STEPS.findIndex((s) => s.key === o.status);
    const when = { new: o.created_at, confirmed: o.confirmed_at, ready: o.ready_at, delivered: o.delivered_at };
    const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");
    const steps = o.status === "cancelled" ? "" : `<ol class="steps-bar">${STEPS.map((s, k) =>
      `<li class="${k < idx ? "done" : k === idx ? "now" : ""}"><span>${k < idx ? "✓" : k + 1}</span>${esc(s.key === "ready" && !pickup ? "Listo para enviar" : s.key === "ready" ? "Listo para retirar" : s.label)}${k <= idx && when[s.key] ? `<small>${fmtWhen(when[s.key])}</small>` : ""}</li>`).join("")}</ol>`;

    const items = (o.items || []).map((i) => `
      <li><span>${i.quantity} × ${esc(i.name)}</span><b>${hasPrice(i.subtotal) ? price(i.subtotal) : "A consultar"}</b></li>`).join("");

    const payLabel = o.payment_method === "transfer" ? "Transferencia" : pickup ? "Efectivo o tarjeta al retirar" : "Efectivo o tarjeta al recibir";
    let next = "";
    if (o.status !== "cancelled" && o.status !== "delivered") {
      if (o.payment_method === "transfer" && !o.paid) next += transferBox(o);
      if (o.paid) next += `<div class="next next--ok"><h3>💚 Pago recibido</h3><p>¡Gracias! Ya registramos tu pago.</p></div>`;
      next += pickup
        ? `<div class="next"><h3>🏪 Dónde retirar</h3><p>${cfg.business.address
            ? `<b>${esc(cfg.business.address)}</b>${cfg.business.hours ? `<br><span class="muted">${esc(cfg.business.hours)}</span>` : ""}${/^https?:\/\//.test(cfg.business.mapsUrl || "") ? `<br><a href="${esc(cfg.business.mapsUrl)}" target="_blank" rel="noopener">📍 Cómo llegar</a>` : ""}`
            : "Te pasamos la dirección y el horario por WhatsApp."}</p>
           ${o.status === "ready" ? "" : `<p class="muted">Esperá a que el pedido figure como <b>Listo para retirar</b> antes de pasar.</p>`}</div>`
        : `<div class="next"><h3>🛵 Envío</h3><p>Te vamos a contactar al WhatsApp que dejaste para coordinar el costo y el horario del envío.</p></div>`;
    }

    const wa = waLink(`Hola El Fortín! Te escribo por mi pedido #${o.number} de la web.`);
    view.innerHTML = `
      <div class="order-head ${o.status === "cancelled" ? "is-cancelled" : ""}">
        <p class="order-num">Pedido <b>#${o.number}</b></p>
        <h1>${title}</h1>
        <p class="muted">${esc(sub)}</p>
      </div>
      ${steps}
      ${next}
      ${o.status === "delivered" && o.reviewed === false ? `
      <form class="next review-form" id="reviewForm" novalidate>
        <h3>⭐ ¿Qué te pareció tu compra?</h3>
        <div class="star-pick" role="radiogroup" aria-label="Calificación">
          ${[5, 4, 3, 2, 1].map((n) => `<label><input type="radio" name="rating" value="${n}" ${n === 5 ? "checked" : ""} /><span aria-hidden="true">★</span><b class="sr">${n} estrellas</b></label>`).join("")}
        </div>
        <textarea name="comment" rows="3" maxlength="500" placeholder="Contanos tu experiencia (opcional)"></textarea>
        <button class="btn btn--primary" type="submit">Enviar opinión</button>
        <small class="form-error" id="reviewError"></small>
      </form>` : o.status === "delivered" && o.reviewed ? `<div class="next next--ok"><h3>💚 ¡Gracias por tu opinión!</h3><p>La vamos a publicar en la tienda.</p></div>` : ""}
      <div class="summary">
        <h3>Resumen</h3>
        <ul class="summary__items">${items}</ul>
        <div class="summary__total"><span>Total</span><b>${price(o.total)}${o.has_unpriced ? " + a consultar" : ""}</b></div>
        <p class="muted summary__meta">${pickup ? "Retiro en el local" : "Envío a coordinar"} · ${payLabel}${o.paid ? " · Pagado" : ""}</p>
      </div>
      <div class="order-actions">
        <a class="btn btn--wa" href="${esc(wa)}" target="_blank" rel="noopener"><svg class="ico" viewBox="0 0 24 24"><use href="#i-wa"/></svg> Consultar por mi pedido</a>
        <a class="btn btn--outline" href="index.html#tienda">Seguir comprando</a>
      </div>
      <p class="muted order-save">Guardá esta página: con este link podés ver el estado de tu pedido cuando quieras.</p>`;
  }

  function notFound() {
    view.innerHTML = `<div class="order-head"><h1>No encontramos el pedido</h1>
      <p class="muted">Revisá que el link esté completo. Si hiciste un pedido y no lo ves, escribinos por WhatsApp.</p></div>
      <div class="order-actions"><a class="btn btn--wa" href="${esc(waLink("Hola El Fortín! Hice un pedido en la web y no lo encuentro."))}" target="_blank" rel="noopener">
      <svg class="ico" viewBox="0 0 24 24"><use href="#i-wa"/></svg> Escribir por WhatsApp</a>
      <a class="btn btn--outline" href="index.html">Ir a la tienda</a></div>`;
  }

  async function load(first) {
    if (!isUuid(token)) { notFound(); return; }
    try {
      const o = await API.getOrder(token);
      if (!o) { if (first) notFound(); return; }
      render(o);
    } catch (e) {
      if (first) view.innerHTML = `<div class="order-head"><h1>No pudimos cargar el pedido</h1><p class="muted">Revisá tu conexión y recargá la página.</p></div>`;
    }
  }

  view.addEventListener("submit", async (e) => {
    if (e.target.id !== "reviewForm") return;
    e.preventDefault();
    const f = e.target, btn = f.querySelector("button");
    btn.disabled = true;
    try {
      await API.submitReview(token, Number(f.rating.value), f.comment.value);
      f.outerHTML = `<div class="next next--ok"><h3>💚 ¡Gracias por tu opinión!</h3><p>La vamos a publicar en la tienda.</p></div>`;
    } catch (err) { document.getElementById("reviewError").textContent = err.message; btn.disabled = false; }
  });
  view.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "¡Copiado!"; }
    catch (err) { b.textContent = "Seleccioná y copiá"; }
    setTimeout(() => { b.textContent = "Copiar"; }, 1800);
  });

  API.loadSettings().finally(() => load(true));
  setInterval(() => { if (!document.hidden && !document.getElementById("reviewForm")) load(false); }, 60000);
})();
