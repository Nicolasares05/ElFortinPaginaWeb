-- =========================================================
-- EL FORTÍN · Más emails
--   1) Emails al COMPRADOR: pedido recibido, confirmado, listo, entregado o cancelado.
--      Se activan desde el panel. Necesitan dominio propio verificado en Resend
--      (sin dominio, Resend solo deja mandar al email de la cuenta).
--   2) Copia de seguridad semanal por email al dueño (lunes 8:15, hora Argentina):
--      productos, pedidos y caja en planillas CSV que se abren con Excel.
-- Requiere schema.sql, mejoras-base.sql y avisos-email.sql. Pegá TODO en SQL Editor → Run.
-- =========================================================

alter table public.notify_settings add column if not exists buyer_emails   boolean not null default false;
alter table public.notify_settings add column if not exists backup_enabled boolean not null default true;
alter table public.notify_settings add column if not exists last_backup    timestamptz;

-- ---------- 1) Emails al comprador ----------
create or replace function public.notify_buyer(p_id uuid, p_event text)
returns void language plpgsql security definer set search_path = public as $$
declare
  o   orders;
  st  store_settings;
  ns  notify_settings;
  v_link  text;
  v_wa    text;
  v_title text;
  v_subj  text;
  v_body  text;
  v_items text;
  v_name  text;
begin
  select * into ns from notify_settings where id = 1;
  if not coalesce(ns.buyer_emails, false) then return; end if;
  select * into o from orders where id = p_id;
  if not found or o.customer_email is null or o.customer_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  select * into st from store_settings where id = 1;

  v_name := html_esc(split_part(o.customer_name, ' ', 1));
  v_link := case when coalesce(ns.site_url, '') <> '' then rtrim(ns.site_url, '/') || '/pedido.html?t=' || o.public_token end;
  v_wa := case when coalesce(st.whatsapp, '') <> '' then
    '<p style="margin:14px 0 0">¿Dudas? <a href="https://wa.me/' || st.whatsapp || '" style="color:#15803D;font-weight:bold">Escribinos por WhatsApp</a> con tu número de pedido.</p>' else '' end;
  select string_agg(format('<tr><td style="padding:5px 0;border-bottom:1px solid #EEF2FA">%s × %s</td><td align="right" style="padding:5px 0;border-bottom:1px solid #EEF2FA">%s</td></tr>',
           i.quantity, html_esc(i.name), money_ar(i.subtotal)), '' order by i.id)
    into v_items from order_items i where i.order_id = p_id;
  v_items := '<table width="100%" cellspacing="0" style="font-size:14px;margin-top:10px">' || coalesce(v_items, '')
    || format('<tr><td style="padding-top:8px"><b>Total</b></td><td align="right" style="padding-top:8px"><b>%s%s</b></td></tr></table>',
              money_ar(o.total), case when o.has_unpriced then ' + a consultar' else '' end);

  if p_event = 'new' then
    v_subj := format('Recibimos tu pedido #%s · El Fortín', o.number);
    v_title := format('¡Gracias, %s! Recibimos tu pedido #%s', v_name, o.number);
    v_body := '<p style="margin:0 0 8px">Lo estamos revisando y te avisamos cuando lo confirmemos.</p>' || v_items
      || case when o.payment_method = 'transfer' and coalesce(st.transfer_alias, st.transfer_cbu, '') <> '' then
           '<div style="margin-top:14px;background:#FFF7F0;border-radius:12px;padding:12px 14px"><b>Datos para transferir</b><br>'
           || case when st.transfer_alias is not null then 'Alias: <b>' || html_esc(st.transfer_alias) || '</b><br>' else '' end
           || case when st.transfer_cbu is not null then 'CBU/CVU: <b>' || html_esc(st.transfer_cbu) || '</b><br>' else '' end
           || case when st.transfer_holder is not null then 'Titular: ' || html_esc(st.transfer_holder) || '<br>' else '' end
           || format('Poné <b>#%s</b> en el concepto.</div>', o.number)
         else '' end;
  elsif p_event = 'confirmed' then
    v_subj := format('Confirmamos tu pedido #%s · El Fortín', o.number);
    v_title := format('✅ Tu pedido #%s está confirmado', o.number);
    v_body := '<p style="margin:0">Ya estamos preparando tus productos. Te avisamos cuando esté listo.</p>' || v_items;
  elsif p_event = 'ready' then
    v_subj := format('Tu pedido #%s está listo · El Fortín', o.number);
    v_title := case when o.delivery_method = 'pickup' then format('📦 ¡Tu pedido #%s está listo para retirar!', o.number)
                    else format('📦 Tu pedido #%s está listo', o.number) end;
    v_body := case when o.delivery_method = 'pickup' then
        '<p style="margin:0">Podés pasar a buscarlo' || case when coalesce(st.address, '') <> '' then ' por <b>' || html_esc(st.address) || '</b>' else '' end || '.</p>'
        || case when coalesce(st.hours, '') <> '' then '<p style="margin:6px 0 0;color:#6B7A99">' || html_esc(st.hours) || '</p>' else '' end
      else '<p style="margin:0">Te vamos a contactar para coordinar el envío.</p>' end;
  elsif p_event = 'delivered' then
    v_subj := format('¡Gracias por tu compra! Pedido #%s · El Fortín', o.number);
    v_title := format('🙌 ¡Gracias por tu compra, %s!', v_name);
    v_body := '<p style="margin:0">Tu pedido #' || o.number || ' fue entregado. ¡Te esperamos pronto!</p>';
  elsif p_event = 'cancelled' then
    v_subj := format('Tu pedido #%s fue cancelado · El Fortín', o.number);
    v_title := format('Tu pedido #%s fue cancelado', o.number);
    v_body := '<p style="margin:0">Si no lo pediste vos o tenés dudas, escribinos.</p>';
  else
    return;
  end if;

  perform send_email(array[o.customer_email], v_subj,
    email_layout(v_title, v_body || v_wa, v_link, 'Ver mi pedido'));
end $$;

-- Cambios de estado → email al comprador
create or replace function public.trg_order_buyer_email()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform notify_buyer(new.id, 'new');
    elsif new.status is distinct from old.status then
      perform notify_buyer(new.id, new.status);
    end if;
  exception when others then
    raise warning 'No se pudo enviar el email al comprador del pedido %: %', new.number, sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists order_buyer_email_new on public.orders;
create constraint trigger order_buyer_email_new
  after insert on public.orders deferrable initially deferred
  for each row execute function public.trg_order_buyer_email();
drop trigger if exists order_buyer_email_status on public.orders;
create trigger order_buyer_email_status
  after update of status on public.orders
  for each row execute function public.trg_order_buyer_email();

-- ---------- 2) Copia de seguridad semanal ----------
create or replace function public.csv_cell(v text)
returns text language sql immutable as $$
  select '"' || replace(coalesce(v, ''), '"', '""') || '"'
$$;

-- Arma el CSV (separado por ; con BOM para que Excel en español lo abra bien)
create or replace function public.backup_attachments()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_products text; v_orders text; v_sales text; v_out jsonb := '[]'::jsonb;
  bom text := chr(65279);
  enc text;
begin
  select bom || 'Sección;Categoría;Marca;Nombre;Precio;Promo;Precio promo;Stock;Código de barras;Disponible;Costo;ID' || chr(10)
    || coalesce(string_agg(concat_ws(';', csv_cell(p.section), csv_cell(p.category), csv_cell(p.brand), csv_cell(p.name),
         coalesce(p.price::text, ''), case when p.promo then 'Sí' else 'No' end, coalesce(p.promo_price::text, ''),
         coalesce(p.stock::text, ''), csv_cell(p.barcode), case when p.available then 'Sí' else 'No' end,
         coalesce(c.cost::text, ''), p.id::text), chr(10) order by p.section, p.category, p.name), '')
    into v_products
  from products p left join product_costs c on c.product_id = p.id;

  select bom || 'Pedido;Fecha;Estado;Pagado;Cliente;Teléfono;Email;Entrega;Dirección;Pago;Total;Productos' || chr(10)
    || coalesce(string_agg(concat_ws(';', o.number::text, to_char(o.created_at at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI'),
         case o.status when 'new' then 'Nuevo' when 'confirmed' then 'Confirmado' when 'ready' then 'Listo'
                       when 'delivered' then 'Entregado' when 'cancelled' then 'Cancelado' else o.status end,
         case when o.paid then 'Sí' else 'No' end, csv_cell(o.customer_name), csv_cell(o.customer_phone), csv_cell(o.customer_email),
         case when o.delivery_method = 'pickup' then 'Retiro' else 'Envío' end, csv_cell(o.address),
         case when o.payment_method = 'transfer' then 'Transferencia' else 'Efectivo/tarjeta' end, o.total::text,
         csv_cell((select string_agg(i.quantity || ' x ' || i.name, ', ' order by i.id) from order_items i where i.order_id = o.id))),
       chr(10) order by o.number), '')
    into v_orders
  from orders o;

  v_out := v_out || jsonb_build_object('filename', 'productos.csv', 'content', replace(encode(convert_to(v_products, 'UTF8'), 'base64'), chr(10), ''))
                 || jsonb_build_object('filename', 'pedidos.csv',   'content', replace(encode(convert_to(v_orders, 'UTF8'), 'base64'), chr(10), ''));

  if to_regclass('public.cash_sales') is not null then
    execute $q$
      select $1 || 'Venta;Fecha;Cliente;Teléfono;Medio;Total;Cobrado;Debe;Costo;Productos' || chr(10)
        || coalesce(string_agg(concat_ws(';', s.number::text, to_char(s.sold_on, 'DD/MM/YYYY'), csv_cell(s.customer), csv_cell(s.phone),
             case s.method when 'cash' then 'Efectivo' when 'transfer' then 'Transferencia' when 'card' then 'Tarjeta' else 'Otro' end, s.total::text, s.paid::text, s.balance::text, coalesce(s.cost_total::text, ''),
             csv_cell((select string_agg(x->>'quantity' || ' x ' || (x->>'name'), ', ') from json_array_elements(s.items) x))),
           chr(10) order by s.number), '')
      from cash_sales_view s $q$ into v_sales using bom;
    v_out := v_out || jsonb_build_object('filename', 'caja-ventas.csv', 'content', replace(encode(convert_to(v_sales, 'UTF8'), 'base64'), chr(10), ''));
  end if;
  return v_out;
end $$;

create or replace function public.send_backup(p_force boolean default false)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key text; v_from text; v_to text[]; v_id bigint; ns notify_settings;
  n_prod integer; n_ord integer;
begin
  select * into ns from notify_settings where id = 1;
  if not p_force and not coalesce(ns.backup_enabled, true) then return null; end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  v_to := owner_emails();
  if v_key is null or coalesce(array_length(v_to, 1), 0) = 0 then return null; end if;
  select count(*) into n_prod from products;
  select count(*) into n_ord from orders;
  v_id := net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body := jsonb_build_object(
      'from', coalesce(ns.from_email, 'El Fortín <onboarding@resend.dev>'),
      'to', to_jsonb(v_to),
      'subject', '💾 Copia de seguridad semanal · El Fortín · ' || to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY'),
      'html', email_layout('Copia de seguridad de la tienda',
         format('<p style="margin:0 0 8px">Adjuntamos todos los datos de la tienda en planillas que se abren con Excel o Google Sheets:</p><ul style="padding-left:18px;line-height:1.7;margin:0"><li><b>productos.csv</b>: %s productos con precio, stock, código y costo</li><li><b>pedidos.csv</b>: %s pedidos de la web</li><li><b>caja-ventas.csv</b>: ventas del local (si usás la Caja)</li></ul><p style="margin:12px 0 0;color:#6B7A99">Guardá este email: si algún día se borra algo por error, acá están los datos.</p>', n_prod, n_ord),
         panel_url()),
      'attachments', backup_attachments()),
    timeout_milliseconds := 20000);
  update notify_settings set last_backup = now() where id = 1;
  return v_id;
end $$;

-- Desde el panel: "Enviar copia ahora"
create or replace function public.send_backup_now()
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if coalesce(array_length(owner_emails(), 1), 0) = 0 then raise exception 'Primero cargá el email que recibe los avisos.'; end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'resend_api_key') then
    raise exception 'Falta cargar la clave de Resend en Supabase.';
  end if;
  v_id := send_backup(true);
  return v_id;
end $$;

-- Lunes 11:15 UTC = 8:15 en Argentina
select cron.schedule('fortin-backup-semanal', '15 11 * * 1', 'select public.send_backup(false)');

revoke all on function public.notify_buyer(uuid, text)  from public, anon, authenticated;
revoke all on function public.backup_attachments()       from public, anon, authenticated;
revoke all on function public.send_backup(boolean)       from public, anon, authenticated;
revoke all on function public.send_backup_now()          from public, anon;
grant execute on function public.send_backup_now() to authenticated;
