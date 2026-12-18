# El Fortín · Librería y Regalería

Tienda web de El Fortín (centro de copiado, librería y regalería, +20 años). Los clientes arman un **carrito**, completan sus datos y **confirman el pedido online**: retiro en el local o envío a coordinar, pago por **transferencia** o **efectivo / tarjeta** al retirar o recibir. WhatsApp queda para consultas. El dueño gestiona productos, stock y pedidos desde `/admin.html`.

> **Por la web se venden solo productos de librería y regalería.** Impresiones, fotocopias y anillados se consultan por WhatsApp a los números de `printWhatsapps` en `js/config.js`.

- **Página pública** (`index.html`):
  - 3 flyers que pasan solos: *El Fortín +20 años*, *Métodos de pago* (transferencia y efectivo) y *Promos*.
  - Aviso fijo de que por la web no se piden impresiones, con los 2 WhatsApp de impresiones.
  - Sección **Promos** con precio tachado y % de descuento.
  - **Tienda** separada en **Librería** y **Regalería** → categorías → marcas, con buscador (sin importar tildes) y orden por precio. Carga de a 24 productos con "Ver más": pensada para ~10.000 productos.
  - **Carrito** que se guarda en el navegador; elegís forma de pago y se envía el pedido armado por WhatsApp.
- **Panel** (`admin.html`): login, alta/edición/borrado de productos con foto, sección, categoría, marca, precio, promo (con precio especial), destacado y stock. La lista carga de a 50 con buscador y filtros.
- **Caja** (pestaña del panel, todo privado):
  - **Vender**: venta en el mostrador escaneando con el lector de códigos (o buscando por nombre). Suma productos, permite cambiar cantidad y precio, y agregar cosas que no están cargadas (ej: fotocopias). Medio de pago y cobro de contado, parcial o “a cobrar”. Descuenta el stock (nunca queda negativo: si no alcanzaba, queda en 0 y avisa).
  - **Resumen**: este mes, mes anterior o histórico. Ingresos de la web (pedidos pagados) y del local (lo cobrado), compras, flujo de caja neto, margen bruto, cuentas por cobrar, inventario valorizado y gráfico de los últimos 6 meses.
  - **Ventas** (con costo y margen; borrar una venta devuelve el stock exacto), **Por cobrar** (quién debe, link a su WhatsApp y anotar cobros), **Compras** de mercadería y **Costos** de cada producto (no se ven en la tienda).
  - Tip: cargar los costos de todos los productos y la mercadería que ya había como compra “Inventario inicial”, si no el resultado da mejor de lo real.
- **Extras**:
  - **📂 Categorías** (Productos): ordenar cómo aparecen en la tienda y renombrarlas (se cambia en todos los productos y marcas).
  - **🔔 Avisame cuando vuelva**: en un producto sin stock el cliente deja su nombre y WhatsApp o email. En el panel (**Esperando stock**) se ve quién espera qué, con link a su WhatsApp. Si dejó email y los emails al comprador están activos, se le avisa solo al reponer el stock.
  - **⭐ Opiniones** (Pedidos): el comprador puede opinar desde “Tu pedido” cuando figura como entregado. Se publican en la tienda recién cuando el dueño las aprueba, con el promedio de estrellas.
  - **Catálogo para Google y Meta**: `/catalogo-google.tsv` y `/catalogo-meta.csv` se arman solos con los productos que tienen precio y foto, cada vez que se publica la página (`scripts/build.mjs`). Ver “Catálogo para Google Shopping, Facebook e Instagram”.
- **Ajustes** (pestaña del panel): WhatsApp de consultas y de impresiones, datos para transferencias, dirección, horarios, Google Maps, redes, y activar o desactivar el envío. Se guardan en la base de datos y se ven en la página al instante.
- **Administradores**: en Ajustes se carga la lista de emails que pueden usar el panel. Con la lista vacía entra cualquier usuario creado en Supabase.
- **Historial de pedidos**: cada pedido guarda quién lo confirmó, marcó pagado, listo o entregado, y cuándo. El comprador ve la fecha de cada paso en “Tu pedido”.
- **Link directo a un producto**: `?p=ID`. Botón “Compartir” en la ficha del producto y “🔗” en el panel para copiarlo.
- **Caché**: al publicar, `scripts/build.mjs` le pone una versión a cada CSS/JS, así nadie ve una versión vieja.
- **Agregar marca**: botón *“+ Agregar marca”* en el panel. Se cargan las marcas por sección y categoría (ej: Librería › Biromes › BIC), se ven agrupadas con cuántos productos tiene cada una y se pueden quitar. Al crear un producto aparecen como sugerencia.
- **Descargar Excel**: botón *“⬇ Descargar Excel”* en el panel. Baja un `.xlsx` con todos los productos (hoja *Productos*) y las marcas (hoja *Marcas*). Sirve como copia de seguridad: el plan gratis de Supabase no tiene backups descargables.
- **Pedidos** (pestaña *Pedidos* del panel): cada compra entra como *Nuevo*. **Confirmar venta** descuenta el stock (todo o nada; si no alcanza, avisa qué falta). Después: *Marcar pagado*, *Listo para retirar/enviar*, *Entregado*. **Cancelar** una venta confirmada devuelve el stock. Contador en rojo, resaltado de pedidos con más de 2 h / 24 h sin confirmar, y aviso con sonido y notificación cuando entra uno (con el panel abierto).
- **Stock**: cada producto puede tener cantidad (vacío = no se controla). La tienda no deja pedir más de lo que hay y muestra “¡Últimas N!” / “Sin stock”.
- **Código de barras**: campo en cada producto (se puede escanear con un lector USB). El buscador del panel encuentra el producto por código. Preparado para, más adelante, descontar stock vendiendo en el mostrador con el lector.
- **Página “Tu pedido”** (`pedido.html`): el comprador ve el número, el estado, los datos para transferir y dónde retirar. Solo se abre con el link secreto que recibe al comprar.
- **Actualizar precios en masa**: botón *“% Actualizar precios”*: por marca, categoría, toda la librería, toda la regalería o todo. Vista previa, confirmación, historial y **Deshacer**. También ajusta el precio de promo.
- **Tecnología**: HTML, CSS y JavaScript puros, sin compilar nada. Datos, fotos y login en [Supabase](https://supabase.com) (plan gratis alcanza para ~10.000 productos; ver "Capacidad").

## Direcciones

- **Tienda:** https://elfortin-psi.vercel.app
- **Panel de administración:** https://elfortin-psi.vercel.app/admin.html

(Cuando se conecte el dominio propio, cambian a `https://DOMINIO` y `https://DOMINIO/admin.html`.)

## Pendiente del cliente

- [ ] **WhatsApp de consultas**: `business.whatsapp` en `js/config.js`.
- [ ] **Datos para transferencias** (alias, CBU, titular, banco): `transfer` en `js/config.js`.
- [ ] **Cargar el stock** de los productos desde el panel.
- [ ] **Marcas** de cada categoría de librería (se cargan desde el panel con “+ Agregar marca”).
- [ ] Dirección, horarios, Instagram y Facebook (`js/config.js`, en `business` y en `seo`).
- [ ] Link de Google Maps del local y Perfil de Empresa en Google.
- [ ] Dominio.

---

## Archivos SQL (Supabase → SQL Editor → pegar → Run)

Correrlos **en este orden**. Todos se pueden volver a correr sin perder datos.

| # | Archivo | Qué agrega |
|---|---|---|
| 1 | `supabase/schema.sql` | Productos, marcas, búsqueda, aumentos de precios, pedidos y stock |
| 2 | `supabase/mejoras-base.sql` | Ajustes de la tienda desde el panel, lista de administradores, historial de pedidos |
| 3 | `supabase/avisos-email.sql` | Avisos y recordatorios de pedidos por email (ver “Avisos por email”) |
| 4 | `supabase/caja.sql` | Caja: ventas en el mostrador, cobros, compras, costos y resumen |
| 5 | `supabase/emails-extra.sql` | Emails al comprador y copia de seguridad semanal por email |
| 6 | `supabase/extras.sql` | Orden y renombre de categorías, “Avisame cuando vuelva” y opiniones |

> Regla: primero la base de datos y después la web. Si un cambio necesita SQL nuevo, correlo antes de publicar.

## 0. Probarlo ya (modo demo)

Abrí `index.html` en el navegador. Mientras Supabase no esté configurado, la página funciona en **modo demo**:
- Muestra productos de ejemplo.
- En `admin.html` entrás con cualquier email y la contraseña **`demo`**.
- Los cambios se guardan solo en tu navegador. Sirve para mostrarle al cliente cómo funciona.

> Tip: para verla como en un servidor real, corré `python3 -m http.server 8000` en la carpeta y entrá a http://localhost:8000

## 1. Crear la base de datos (Supabase, gratis)

1. Creá una cuenta en https://supabase.com y después un **New project**. Elegí la región São Paulo, que es la más cercana a Argentina.
2. Entrá a **SQL Editor → New query**, pegá todo el contenido de `supabase/schema.sql` y apretá **Run**.
3. Entrá a **Authentication → Users → Add user → Create new user**. Poné el email y la contraseña del cliente y tildá *Auto Confirm User*. Ese será su usuario para el panel.
4. Entrá a **Authentication → Sign In / Providers** y **desactivá "Allow new users to sign up"**. Así nadie más puede crearse una cuenta.
5. Entrá a **Project Settings → API** y copiá:
   - `Project URL`
   - `anon public` key
6. Pegá esos dos valores en `js/config.js`:

```js
supabaseUrl: "https://xxxx.supabase.co",
supabaseAnonKey: "eyJhbGciOi...",
```

La *anon key* es pública: está pensada para ir en la página. La seguridad la dan las reglas del paso 2: cualquiera puede **ver** los productos, pero solo un usuario logueado puede **modificarlos**.

## 2. Datos del negocio

En `js/config.js` cambiá el WhatsApp de compras, los WhatsApp de impresiones, la dirección, los horarios, las redes y las formas de pago. Se actualizan solos en toda la página.

Los textos de la portada, "Nosotros", etc. están en `index.html`.

**Logo:** `img/logo.svg` es el logo en vector (tipografías convertidas a trazos, se ve nítido en cualquier tamaño). Los colores son azul `#2A3482` y naranja `#E8642E`.

## Avisos por email (pedidos nuevos y recordatorios)

Al dueño le llega un **email cuando entra un pedido**, un **recordatorio** si un pedido queda más de 2 h sin confirmar, otro **urgente** a las 24 h, y un **resumen diario** al abrir el local. Los recordatorios respetan el horario y los días cerrados. Se envían con [Resend](https://resend.com) (gratis hasta 3.000 por mes).

1. **Crear la cuenta de Resend** con el email donde tienen que llegar los avisos → **API Keys → Create API Key** (permiso *Sending access*) → copiar la clave (empieza con `re_`).
2. **Supabase → SQL Editor → New query**: pegar todo `supabase/avisos-email.sql` → **Run**.
3. **Guardar la clave en la bóveda de Supabase** (nueva consulta, reemplazando la clave):
   ```sql
   select vault.create_secret('re_TU_CLAVE', 'resend_api_key', 'Clave de Resend para avisos de pedidos');
   ```
   La clave queda guardada en Supabase, no en el código ni en la página. Para cambiarla después:
   ```sql
   select vault.update_secret((select id from vault.secrets where name = 'resend_api_key'), 're_CLAVE_NUEVA');
   ```
4. **Panel → Pedidos → ✉️ Avisos por email**: cargar el email, el horario del local y los días cerrados → **Guardar** → **Enviar email de prueba**.
5. (Opcional) Correr `supabase/emails-extra.sql` para sumar:
   - **Emails al comprador** cuando su pedido se recibe, confirma, está listo, se entrega o se cancela (con link a “Tu pedido” y datos de transferencia). Se activa en la misma ventana. **Requiere dominio verificado en Resend.**
   - **Copia de seguridad semanal** (lunes 8:15) con `productos.csv`, `pedidos.csv` y `caja-ventas.csv`, que se abren con Excel. Botón **“Enviar copia ahora”** para probarla.

> Mientras no haya **dominio propio verificado en Resend**, solo se puede enviar desde `onboarding@resend.dev` y **al mismo email de la cuenta de Resend**. Con el dominio verificado se puede cambiar el remitente (por ej. `pedidos@dominio.com`) y sumar más destinatarios o emails al comprador.

## Catálogo para Google Shopping, Facebook e Instagram

La tienda publica sola un catálogo con todos los productos que tienen **precio y foto**, con precio de promo, stock y link directo a cada producto:

- Google: `https://DOMINIO/catalogo-google.tsv`
- Meta (Facebook / Instagram): `https://DOMINIO/catalogo-meta.csv`

Se actualiza **cada vez que se publica la página**. Para que se actualice solo todos los días: Vercel → proyecto → **Settings → Git → Deploy Hooks** → crear uno para `main` y programar una visita diaria a ese link en [cron-job.org](https://cron-job.org) (gratis, método POST).

Para usarlo:
1. **Google Merchant Center** (merchants.google.com) → Productos → Agregar productos → **Archivo de una URL** → pegar el link de Google y elegir que lo revise todos los días.
2. **Meta Commerce Manager** (business.facebook.com/commerce) → Catálogo → Fuentes de datos → **Feed programado** → pegar el link de Meta.

> El código de barras se manda como GTIN solo si es un EAN/UPC válido. Conviene hacerlo con el dominio propio ya conectado.

## Capacidad (~10.000 productos)

- La base de datos de 10.000 productos ocupa pocos MB: entra de sobra en el plan gratis (500 MB).
- Las fotos se comprimen a ~60–120 KB. **10.000 fotos ≈ 1 GB**, que es el límite de fotos del plan gratis. Si se llega a ese número, conviene pasar al plan Pro (~USD 25/mes) o no ponerle foto a todo.
- Búsquedas y filtros se resuelven en la base de datos (probado con 10.000 productos: ~20 ms por búsqueda).

## 3. Publicar la página (gratis)

Opción recomendada: **Netlify** o **Vercel**.
1. Creá una cuenta e importá este repositorio de GitHub (*Add new site → Import from Git*).
2. No hace falta configurar nada: `vercel.json` ya le indica a Vercel que corra `scripts/build.mjs` y publique la carpeta `dist/`.
3. Cada vez que hagas cambios en GitHub, la página se actualiza sola.

Los **productos** no necesitan volver a publicarse: se cargan desde el panel y se ven al instante.

## 4. Dominio

> ⚠️ **elfortin.com ya está registrado** por otra persona desde 1997 y está renovado hasta 2027. También están ocupados elfortin.com.ar y elfortin.ar.

Opciones:
- **Opción A: un .com libre con el nombre del negocio.** Por ejemplo `elfortincopias.com`, `elfortincopiado.com` o `fortincopias.com`. Comprobá la disponibilidad en Namecheap, GoDaddy o Cloudflare antes de comprar.
- **Opción B: un .com.ar en [NIC Argentina](https://nic.ar).** Es muy barato, por ejemplo `elfortincopias.com.ar`.
- **Opción C: intentar comprar elfortin.com.** Se le puede hacer una oferta al dueño actual con el servicio de *Domain Broker* de GoDaddy. Puede ser caro y no siempre lo venden.

### Conectar el dominio en Vercel
1. Vercel → proyecto **elfortin** → **Settings → Domains** → escribir el dominio (ej. `elfortincopias.com`) → **Add**. Agregar también `www.` y dejar una de las dos como principal (Vercel ofrece redirigir la otra).
2. Vercel muestra los registros DNS que hay que cargar donde se compró el dominio (NIC Argentina, Namecheap, etc.). El certificado HTTPS es automático.
3. Cuando diga **Valid Configuration**, ir a **Deployments → ⋯ → Redeploy** (o subir cualquier cambio). Así la página toma el dominio nuevo en los links para Google y WhatsApp.

> No hay que tocar código: al publicar, `scripts/build.mjs` toma el dominio de producción que informa Vercel y lo pone en `robots.txt`, `sitemap.xml`, la dirección canónica y la vista previa al compartir.

## 5. Que aparezca en Google

Ya está hecho en la página: título y descripción, `robots.txt` (el panel no se muestra en Google), `sitemap.xml`, vista previa al compartir (`img/og-image.jpg`), íconos y la ficha del negocio para Google (schema.org `Store`), que se arma sola desde `js/config.js`.

Falta (con el dominio ya conectado):
1. **Completar `seo` en `js/config.js`**: dirección, barrio, código postal, link de Google Maps y horarios. Lo que quede vacío no se le envía a Google.
2. **Google Search Console** (gratis): https://search.google.com/search-console → **Agregar propiedad → Dominio** → escribir el dominio → copiar el registro **TXT** que da Google y cargarlo en los DNS del dominio → **Verificar**.
   - Alternativa: propiedad **Prefijo de URL** con el método **Etiqueta HTML**: copiar solo el código (`content="..."`) en `seo.googleVerification` de `js/config.js` y publicar.
3. En Search Console → **Sitemaps** → enviar `sitemap.xml`. Después, en **Inspección de URLs**, pegar la dirección de la página y tocar **Solicitar indexación**. Google tarda de unos días a un par de semanas en mostrarla.
4. **Perfil de Empresa en Google** (lo más importante para un local): https://www.google.com/business → cargar el local con dirección, horarios, fotos y **el link de la página**. Google lo verifica (llamada, video o postal). Es lo que aparece en Google Maps y al buscar “librería” en la zona.

> Google encuentra la tienda como una sola página: los productos no tienen una dirección propia cada uno, así que no aparecen sueltos en las búsquedas.

## Estructura

```
index.html          Página pública
admin.html          Panel de administración
css/styles.css      Estilos y paleta (variables al inicio del archivo)
css/admin.css       Estilos del panel
js/config.js        ← Configuración (Supabase + datos del negocio)
js/data.js          Conexión con la base de datos / modo demo
js/main.js          Lógica de la página
js/admin.js         Lógica del panel
supabase/schema.sql Script de la base de datos
scripts/build.mjs   Preparación al publicar (dominio, sitemap, datos para Google, versión de CSS/JS, catálogo Google/Meta)
vercel.json         Configuración de Vercel (usa scripts/build.mjs, publica dist/)
robots.txt          Reglas para buscadores (con el dominio que pone build.mjs)
sitemap.xml         Mapa del sitio para Google
site.webmanifest    Nombre e íconos para celulares
img/logo.svg        Logo
```
