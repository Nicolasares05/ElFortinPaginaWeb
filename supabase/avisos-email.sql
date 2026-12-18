-- =========================================================
-- EL FORTÍN · Avisos y recordatorios de pedidos por EMAIL
-- Requiere haber corrido antes supabase/schema.sql.
-- Pegá TODO este archivo en Supabase → SQL Editor → Run.
-- Se puede volver a ejecutar sin perder datos.
--
-- Después (una sola vez), guardá la clave de Resend en la bóveda de Supabase:
--   select vault.create_secret('re_TU_CLAVE', 'resend_api_key', 'Clave de Resend para avisos de pedidos');
-- Para cambiarla más adelante:
--   select vault.update_secret((select id from vault.secrets where name = 'resend_api_key'), 're_CLAVE_NUEVA');
-- =========================================================

create extension if not exists pg_net with schema extensions;   -- enviar pedidos HTTP (a Resend)
create extension if not exists pg_cron with schema pg_catalog;  -- tareas programadas (recordatorios)

-- ---------- 1) Administradores ----------
create table if not exists public.admin_users (
  email      text primary key check (email = lower(email) and email like '%@%'),
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

-- ¿El usuario logueado es administrador?
-- Mientras la lista esté vacía, cualquier usuario logueado lo es (así no te quedás afuera
-- al instalar esto). Apenas cargues el primer email en Ajustes, solo entran los de la lista.
create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    not exists (select 1 from admin_users)
    or exists (select 1 from admin_users where email = lower(coalesce(auth.jwt() ->> 'email', '')))
  )
$$;
revoke all on function public.es_admin() from public;
grant execute on function public.es_admin() to anon, authenticated;


-- Configuración de los avisos (una sola fila). Se edita desde el panel → Pedidos → Avisos por email.
create table if not exists public.notify_settings (
  id           integer primary key default 1 check (id = 1),
  owner_email  text,                 -- a quién le llegan los avisos (uno o varios separados por coma)
  from_email   text not null default 'El Fortín <onboarding@resend.dev>',
  open_hour    integer not null default 9  check (open_hour between 0 and 23),
  close_hour   integer not null default 20 check (close_hour between 1 and 24),
  closed_days  integer[] not null default '{0}',  -- días sin recordatorios (0 = domingo … 6 = sábado)
  site_url     text,                 -- dirección de la página, para el botón "Abrir el panel"
  last_summary date
);
insert into public.notify_settings (id) values (1) on conflict (id) do nothing;
alter table public.notify_settings enable row level security;
drop policy if exists "Admin avisos" on public.notify_settings;
create policy "Admin avisos" on public.notify_settings for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, update on public.notify_settings to authenticated;
revoke all on public.notify_settings from anon;

-- ---------- Ayudas para armar los emails ----------
create or replace function public.html_esc(t text)
returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&#39;')
$$;

create or replace function public.money_ar(v numeric)
returns text language sql immutable as $$
  select case when v is null then 'A consultar' else '$ ' || replace(to_char(round(v), 'FM999,999,999,990'), ',', '.') end
$$;

create or replace function public.email_layout(p_title text, p_body text, p_cta_url text, p_cta text default 'Abrir el panel')
returns text language sql immutable as $$
  select '<div style="background:#F3F7FF;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#33415C">'
    || '<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E3E9F5">'
    || '<div style="background:#1F3C8F;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">El Fortín · Pedidos de la web</div>'
    || '<div style="padding:22px">'
    || '<h1 style="font-size:20px;margin:0 0 14px;color:#0B1730">' || p_title || '</h1>'
    || p_body
    || case when coalesce(p_cta_url, '') <> '' then
         '<p style="margin:22px 0 0"><a href="' || public.html_esc(p_cta_url) || '" style="background:#F26A21;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold;display:inline-block">' || public.html_esc(p_cta) || '</a></p>'
       else '' end
    || '</div></div>'
    || '<p style="text-align:center;font-size:12px;color:#6B7A99;margin:14px 0 0">Aviso automático de la tienda web de El Fortín.</p></div>'
$$;

-- ---------- Enviar un email con Resend (uso interno) ----------
create or replace function public.send_email(p_to text[], p_subject text, p_html text)
returns bigint language plpgsql security definer set search_path = public, extensions as $$
declare
  v_key  text;
  v_from text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  if v_key is null or coalesce(array_length(p_to, 1), 0) = 0 then return null; end if;
  select from_email into v_from from notify_settings where id = 1;
  return net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_key, 'Content-Type', 'application/json'),
    body    := jsonb_build_object('from', coalesce(v_from, 'El Fortín <onboarding@resend.dev>'),
                                  'to', to_jsonb(p_to), 'subject', p_subject, 'html', p_html)
  );
end $$;

create or replace function public.owner_emails()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(e) filter (where e <> ''), '{}')
  from notify_settings s, unnest(string_to_array(replace(coalesce(s.owner_email, ''), ' ', ''), ',')) as e
  where s.id = 1
$$;

create or replace function public.panel_url()
returns text language sql stable security definer set search_path = public as $$
  select case when coalesce(site_url, '') = '' then null else rtrim(site_url, '/') || '/admin.html' end
  from notify_settings where id = 1
$$;

-- Teléfono argentino → número para WhatsApp (ej: "011 15 5555-1234" → 5491155551234)
create or replace function public.wa_number(p text)
returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d like '549%' and length(d) = 13 then return d; end if;
  if d like '54%' and length(d) in (12, 14) then d := substr(d, 3); end if;
  if d like '9%' and length(d) = 11 then d := substr(d, 2); end if;
  if d like '0%' then d := substr(d, 2); end if;
  if length(d) = 12 then          -- tiene el "15": va después del código de área (2, 3 o 4 dígitos)
    if substr(d, 3, 2) = '15' then d := substr(d, 1, 2) || substr(d, 5);
    elsif substr(d, 4, 2) = '15' then d := substr(d, 1, 3) || substr(d, 6);
    elsif substr(d, 5, 2) = '15' then d := substr(d, 1, 4) || substr(d, 7);
    end if;
  end if;
  if length(d) = 10 then return '549' || d; end if;
  return d;
end $$;

-- Detalle de un pedido en HTML (para los emails)
create or replace function public.order_email_html(p_id uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  o orders;
  v_items text;
  v_wa text;
begin
  select * into o from orders where id = p_id;
  if not found then return ''; end if;
  select string_agg(format('<tr><td style="padding:6px 0;border-bottom:1px solid #EEF2FA">%s × %s</td><td align="right" style="padding:6px 0;border-bottom:1px solid #EEF2FA"><b>%s</b></td></tr>',
           i.quantity, html_esc(i.name), money_ar(i.subtotal)), '' order by i.id)
    into v_items from order_items i where i.order_id = p_id;
  v_wa := wa_number(o.customer_phone);
  return format(
    '<p style="margin:0 0 6px"><b style="color:#0B1730;font-size:16px">%s</b></p>'
    || '<p style="margin:0 0 6px">📱 <a href="https://wa.me/%s" style="color:#15803D;font-weight:bold">%s</a>%s</p>'
    || '<p style="margin:0 0 6px">%s</p><p style="margin:0 0 6px">%s</p>%s'
    || '<table width="100%%" cellspacing="0" style="margin-top:12px;font-size:14px">%s'
    || '<tr><td style="padding-top:10px"><b>Total</b></td><td align="right" style="padding-top:10px"><b style="font-size:17px;color:#0B1730">%s%s</b></td></tr></table>',
    html_esc(o.customer_name), v_wa, html_esc(o.customer_phone),
    case when o.customer_email is not null then ' · ' || html_esc(o.customer_email) else '' end,
    case when o.delivery_method = 'pickup' then '🏪 Retira en el local' else '🛵 Envío a coordinar: <b>' || html_esc(o.address) || '</b>' end,
    case when o.payment_method = 'transfer' then '🏦 Transferencia' else '💵💳 Efectivo o tarjeta' end,
    case when o.notes is not null then '<p style="margin:8px 0 0;background:#F3F7FF;border-radius:10px;padding:8px 10px">📝 ' || html_esc(o.notes) || '</p>' else '' end,
    coalesce(v_items, ''), money_ar(o.total), case when o.has_unpriced then ' + a consultar' else '' end);
end $$;

-- ---------- Aviso inmediato: entra un pedido ----------
create or replace function public.notify_new_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o orders;
begin
  select * into o from orders where id = p_id;
  if not found or coalesce(array_length(owner_emails(), 1), 0) = 0 then return; end if;
  perform send_email(owner_emails(),
    format('🛒 Nuevo pedido #%s · %s · %s', o.number, o.customer_name, money_ar(o.total)),
    email_layout(format('Entró el pedido #%s', o.number),
      order_email_html(p_id) || '<p style="margin:16px 0 0;color:#6B7A99">Entrá al panel → <b>Pedidos</b> y tocá <b>Confirmar venta</b> para descontar el stock.</p>',
      panel_url()));
end $$;

-- Se dispara al terminar de guardar el pedido (cuando ya tiene todos sus productos)
create or replace function public.trg_order_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform notify_new_order(new.id);
  exception when others then
    raise warning 'No se pudo enviar el aviso del pedido %: %', new.number, sqlerrm;  -- el pedido se guarda igual
  end;
  return null;
end $$;
drop trigger if exists order_created_notify on public.orders;
create constraint trigger order_created_notify
  after insert on public.orders deferrable initially deferred
  for each row execute function public.trg_order_created();

-- ---------- Recordatorios (los corre pg_cron cada 30 minutos) ----------
create or replace function public.order_reminders()
returns void language plpgsql security definer set search_path = public as $$
declare
  s        notify_settings;
  v_now    timestamp := now() at time zone 'America/Argentina/Buenos_Aires';
  v_hour   integer := extract(hour from (now() at time zone 'America/Argentina/Buenos_Aires'))::integer;
  v_to     text[] := owner_emails();
  v_list   text;
  v_ids    uuid[];
  c_new    integer; c_deliver integer; c_unpaid integer;
  v_summary boolean := false;
begin
  select * into s from notify_settings where id = 1;
  if coalesce(array_length(v_to, 1), 0) = 0 then return; end if;
  if extract(dow from v_now)::integer = any(s.closed_days) then return; end if;
  if v_hour < s.open_hour or v_hour >= s.close_hour then return; end if;

  -- Resumen diario, al abrir el local
  if v_hour = s.open_hour and (s.last_summary is null or s.last_summary < v_now::date) then
    select count(*) filter (where status = 'new'),
           count(*) filter (where status in ('confirmed', 'ready')),
           count(*) filter (where status in ('confirmed', 'ready') and payment_method = 'transfer' and not paid)
      into c_new, c_deliver, c_unpaid from orders;
    update notify_settings set last_summary = v_now::date where id = 1;
    if c_new + c_deliver + c_unpaid > 0 then
      perform send_email(v_to, format('☀️ Resumen del día: %s pedidos para confirmar, %s para entregar', c_new, c_deliver),
        email_layout('Resumen de pedidos de la web',
          format('<ul style="padding-left:18px;line-height:1.8;margin:0"><li><b>%s</b> pedidos nuevos para confirmar</li><li><b>%s</b> pedidos para preparar o entregar</li><li><b>%s</b> transferencias sin cobrar</li></ul>', c_new, c_deliver, c_unpaid),
          panel_url()));
      update orders set reminder_level = greatest(reminder_level, 1) where status = 'new';
      v_summary := true;
    end if;
  end if;

  -- Más de 24 h sin confirmar (urgente)
  select string_agg(format('<li><b>#%s</b> · %s · %s · hace %s h</li>', number, html_esc(customer_name), money_ar(total),
                    floor(extract(epoch from now() - created_at) / 3600)), '' order by created_at), array_agg(id)
    into v_list, v_ids
  from orders where status = 'new' and created_at < now() - interval '24 hours' and reminder_level < 2;
  if v_ids is not null then
    perform send_email(v_to, format('🔴 Urgente: %s pedido(s) con más de 24 h sin confirmar', array_length(v_ids, 1)),
      email_layout('Pedidos esperando hace más de 24 horas',
        '<p style="margin:0 0 10px">Estos clientes están esperando respuesta:</p><ul style="padding-left:18px;line-height:1.8;margin:0">' || v_list || '</ul>',
        panel_url()));
    update orders set reminder_level = 2 where id = any(v_ids);
  end if;

  -- Más de 2 h sin confirmar
  if not v_summary then
    select string_agg(format('<li><b>#%s</b> · %s · %s</li>', number, html_esc(customer_name), money_ar(total)), '' order by created_at), array_agg(id)
      into v_list, v_ids
    from orders where status = 'new' and created_at < now() - interval '2 hours' and reminder_level < 1;
    if v_ids is not null then
      perform send_email(v_to, format('⏰ Recordatorio: %s pedido(s) sin confirmar', array_length(v_ids, 1)),
        email_layout('Hay pedidos esperando confirmación',
          '<ul style="padding-left:18px;line-height:1.8;margin:0">' || v_list || '</ul>', panel_url()));
      update orders set reminder_level = 1 where id = any(v_ids);
    end if;
  end if;
end $$;

-- Programar los recordatorios cada 30 minutos (si ya existía, se reemplaza)
select cron.schedule('fortin-recordatorios-pedidos', '*/30 * * * *', 'select public.order_reminders()');

-- ---------- Para el panel ----------
-- Estado: ¿está cargada la clave de Resend?
create or replace function public.notify_status()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'No autorizado'; end if;
  return json_build_object('has_key', exists (select 1 from vault.decrypted_secrets where name = 'resend_api_key'));
end $$;

-- Mandar un email de prueba a los destinatarios configurados
create or replace function public.send_test_email()
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not public.es_admin() then raise exception 'No autorizado'; end if;
  if coalesce(array_length(owner_emails(), 1), 0) = 0 then raise exception 'Primero cargá el email que recibe los avisos.'; end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'resend_api_key') then
    raise exception 'Falta cargar la clave de Resend en Supabase (ver instrucciones).';
  end if;
  v_id := send_email(owner_emails(), '✅ Prueba de avisos de El Fortín',
    email_layout('¡Los avisos funcionan!', '<p style="margin:0">Si te llegó este email, vas a recibir un aviso cada vez que entre un pedido en la web, recordatorios si un pedido queda sin confirmar y un resumen al abrir el local.</p>', panel_url()));
  return v_id;
end $$;

-- Resultado del envío de prueba (lo que respondió Resend)
create or replace function public.test_email_result(p_id bigint)
returns json language plpgsql stable security definer set search_path = public, extensions as $$
declare r record;
begin
  if not public.es_admin() then raise exception 'No autorizado'; end if;
  select status_code, content, error_msg into r from net._http_response where id = p_id;
  if not found then return json_build_object('done', false); end if;
  return json_build_object('done', true, 'status', r.status_code, 'body', left(coalesce(r.content, r.error_msg, ''), 500));
end $$;

-- Permisos: solo uso interno o del dueño logueado
revoke all on function public.send_email(text[], text, text) from public, anon, authenticated;
revoke all on function public.owner_emails()                 from public, anon, authenticated;
revoke all on function public.panel_url()                    from public, anon, authenticated;
revoke all on function public.order_email_html(uuid)         from public, anon, authenticated;
revoke all on function public.notify_new_order(uuid)         from public, anon, authenticated;
revoke all on function public.order_reminders()              from public, anon, authenticated;
revoke all on function public.notify_status()                from public, anon;
revoke all on function public.send_test_email()              from public, anon;
revoke all on function public.test_email_result(bigint)      from public, anon;
grant execute on function public.notify_status()           to authenticated;
grant execute on function public.send_test_email()         to authenticated;
grant execute on function public.test_email_result(bigint) to authenticated;
