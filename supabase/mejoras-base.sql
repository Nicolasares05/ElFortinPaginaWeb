-- =========================================================
-- EL FORTÍN · Mejoras base
--   1) Ajustes de la tienda (WhatsApp, dirección, horarios, transferencias)
--      editables desde el panel, sin tocar código.
--   2) Lista de administradores: solo esos emails pueden usar el panel.
--   3) Historial de cada pedido (quién cambió qué y cuándo).
-- Requiere haber corrido antes supabase/schema.sql.
-- Pegá TODO este archivo en Supabase → SQL Editor → Run. Se puede volver a ejecutar.
-- =========================================================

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

create or replace function public.admin_list_admins()
returns text[] language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  return coalesce((select array_agg(email order by created_at) from admin_users), '{}');
end $$;

-- Reemplaza la lista completa. Siempre incluye a quien la guarda, para no quedarse afuera.
create or replace function public.admin_set_admins(p_emails text[])
returns text[] language plpgsql security definer set search_path = public as $$
declare
  me  text := lower(coalesce(auth.jwt() ->> 'email', ''));
  e   text;
  lst text[] := '{}';
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  foreach e in array coalesce(p_emails, '{}') loop
    e := lower(trim(e));
    if e = '' then continue; end if;
    if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception '"%" no es un email válido.', e; end if;
    if not e = any(lst) then lst := lst || e; end if;
  end loop;
  if me <> '' and not me = any(lst) then lst := me || lst; end if;
  if array_length(lst, 1) > 10 then raise exception 'Máximo 10 administradores.'; end if;
  delete from admin_users where not email = any(lst);
  insert into admin_users (email) select unnest(lst) on conflict do nothing;
  return admin_list_admins();
end $$;
revoke all on function public.admin_list_admins()        from public, anon;
revoke all on function public.admin_set_admins(text[])   from public, anon;
grant execute on function public.admin_list_admins()      to authenticated;
grant execute on function public.admin_set_admins(text[]) to authenticated;

-- ---------- Reglas de seguridad: solo administradores escriben ----------
do $$
declare r record;
begin
  -- Productos: la tienda los lee; solo admin los modifica
  drop policy if exists "Admin inserta" on public.products;
  drop policy if exists "Admin edita"   on public.products;
  drop policy if exists "Admin borra"   on public.products;
  create policy "Admin inserta" on public.products for insert to authenticated with check (public.es_admin());
  create policy "Admin edita"   on public.products for update to authenticated using (public.es_admin()) with check (public.es_admin());
  create policy "Admin borra"   on public.products for delete to authenticated using (public.es_admin());

  -- Tablas privadas del panel
  for r in select * from (values
      ('brands', 'Admin marcas'), ('price_batches', 'Admin historial lotes'), ('price_history', 'Admin historial precios'),
      ('orders', 'Admin pedidos'), ('order_items', 'Admin items de pedidos')) as t(tbl, pol)
  loop
    execute format('drop policy if exists %I on public.%I', r.pol, r.tbl);
    execute format('create policy %I on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', r.pol, r.tbl);
  end loop;
  if to_regclass('public.notify_settings') is not null then
    drop policy if exists "Admin avisos" on public.notify_settings;
    create policy "Admin avisos" on public.notify_settings for all to authenticated using (public.es_admin()) with check (public.es_admin());
  end if;

  -- Fotos
  drop policy if exists "Fotos: admin sube"  on storage.objects;
  drop policy if exists "Fotos: admin edita" on storage.objects;
  drop policy if exists "Fotos: admin borra" on storage.objects;
  create policy "Fotos: admin sube"  on storage.objects for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());
  create policy "Fotos: admin edita" on storage.objects for update to authenticated using (bucket_id = 'productos' and public.es_admin());
  create policy "Fotos: admin borra" on storage.objects for delete to authenticated using (bucket_id = 'productos' and public.es_admin());
end $$;

-- ---------- 2) Ajustes de la tienda (lectura pública) ----------
create table if not exists public.store_settings (
  id              integer primary key default 1 check (id = 1),
  whatsapp        text check (char_length(whatsapp) <= 20),
  print_whatsapps jsonb not null default '[]'::jsonb,   -- [{ "label": "11 2716-7836", "number": "5491127167836" }]
  address         text check (char_length(address) <= 160),
  hours           text check (char_length(hours) <= 120),
  instagram       text check (char_length(instagram) <= 200),
  facebook        text check (char_length(facebook) <= 200),
  maps_url        text check (char_length(maps_url) <= 400),
  transfer_alias  text check (char_length(transfer_alias) <= 60),
  transfer_cbu    text check (char_length(transfer_cbu) <= 30),
  transfer_holder text check (char_length(transfer_holder) <= 80),
  transfer_bank   text check (char_length(transfer_bank) <= 60),
  shipping_enabled boolean not null default true,
  shipping_note   text check (char_length(shipping_note) <= 140),
  updated_at      timestamptz not null default now()
);
insert into public.store_settings (id) values (1) on conflict (id) do nothing;
alter table public.store_settings enable row level security;
drop policy if exists "Ajustes: lectura pública" on public.store_settings;
create policy "Ajustes: lectura pública" on public.store_settings for select using (true);
drop policy if exists "Ajustes: admin edita" on public.store_settings;
create policy "Ajustes: admin edita" on public.store_settings for update to authenticated using (public.es_admin()) with check (public.es_admin());
grant select on public.store_settings to anon, authenticated;
grant update on public.store_settings to authenticated;

-- Si el cliente desactiva los envíos, la base de datos rechaza pedidos con envío
create or replace function public.trg_orders_check_shipping()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.delivery_method = 'shipping'
     and not coalesce((select shipping_enabled from store_settings where id = 1), true) then
    raise exception 'Por ahora no hacemos envíos: elegí retiro en el local.';
  end if;
  return new;
end $$;
drop trigger if exists orders_check_shipping on public.orders;
create trigger orders_check_shipping before insert on public.orders
  for each row execute function public.trg_orders_check_shipping();

-- ---------- 3) Historial de pedidos ----------
create table if not exists public.order_events (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  event      text not null,          -- new, confirmed, ready, delivered, cancelled, paid, unpaid
  actor      text,                   -- email de quien lo hizo (vacío = el comprador o el sistema)
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, id);
alter table public.order_events enable row level security;
drop policy if exists "Admin historial pedidos" on public.order_events;
create policy "Admin historial pedidos" on public.order_events for select to authenticated using (public.es_admin());
grant select on public.order_events to authenticated;
revoke all on public.order_events from anon;

create or replace function public.trg_order_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor text := nullif(auth.jwt() ->> 'email', '');
begin
  if tg_op = 'INSERT' then
    insert into order_events (order_id, event, actor) values (new.id, 'new', null);
  else
    if new.status is distinct from old.status then
      insert into order_events (order_id, event, actor) values (new.id, new.status, v_actor);
    end if;
    if new.paid is distinct from old.paid then
      insert into order_events (order_id, event, actor) values (new.id, case when new.paid then 'paid' else 'unpaid' end, v_actor);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists orders_events on public.orders;
create trigger orders_events after insert or update of status, paid on public.orders
  for each row execute function public.trg_order_events();

-- Pedidos viejos sin historial: se les crea el evento "new"
insert into public.order_events (order_id, event, created_at)
select o.id, 'new', o.created_at from public.orders o
where not exists (select 1 from public.order_events e where e.order_id = o.id);

-- Panel: historial de un pedido
create or replace function public.admin_order_events(p_id uuid)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  return coalesce((select json_agg(json_build_object('event', event, 'actor', actor, 'at', created_at) order by id)
                   from order_events where order_id = p_id), '[]'::json);
end $$;
revoke all on function public.admin_order_events(uuid) from public, anon;
grant execute on function public.admin_order_events(uuid) to authenticated;

-- "Tu pedido" del comprador: ahora con las fechas de cada paso
create or replace function public.get_order(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'number', o.number, 'status', o.status, 'paid', o.paid, 'created_at', o.created_at,
    'confirmed_at', o.confirmed_at, 'ready_at', o.ready_at, 'delivered_at', o.delivered_at, 'cancelled_at', o.cancelled_at,
    'customer_name', o.customer_name, 'delivery_method', o.delivery_method, 'payment_method', o.payment_method,
    'total', o.total, 'has_unpriced', o.has_unpriced,
    'items', coalesce((select json_agg(json_build_object('name', i.name, 'brand', i.brand, 'unit_price', i.unit_price,
                         'quantity', i.quantity, 'subtotal', i.subtotal) order by i.id)
                       from order_items i where i.order_id = o.id), '[]'::json))
  from orders o where o.public_token = p_token;
$$;
grant execute on function public.get_order(uuid) to anon, authenticated;
