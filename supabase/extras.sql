-- =========================================================
-- EL FORTÍN · Extras de la tienda
--   1) Categorías: orden y renombrar (se cambia en todos los productos y marcas)
--   2) "Avisame cuando vuelva" para productos sin stock
--   3) Opiniones de clientes (solo con pedido entregado; el dueño las aprueba)
-- Requiere schema.sql y mejoras-base.sql (y avisos-email.sql para los emails automáticos).
-- Pegá TODO en SQL Editor → Run. Se puede volver a ejecutar.
-- =========================================================

-- ---------- 1) Categorías ----------
create table if not exists public.category_order (
  section    text not null check (section in ('libreria', 'regaleria')),
  name_key   text not null,               -- nombre en minúsculas
  sort_order integer not null default 999,
  primary key (section, name_key)
);
alter table public.category_order enable row level security;
drop policy if exists "Categorías: lectura pública" on public.category_order;
create policy "Categorías: lectura pública" on public.category_order for select using (true);
drop policy if exists "Categorías: admin" on public.category_order;
create policy "Categorías: admin" on public.category_order for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select on public.category_order to anon, authenticated;
grant insert, update, delete on public.category_order to authenticated;

-- Filtros de la tienda: ahora respetan el orden elegido
create or replace function public.catalog_facets(p_section text)
returns json language sql stable security invoker set search_path = public as $$
  with c as (
    select lower(category) as k, min(category) as name, count(*) as total
    from products
    where section = p_section and coalesce(category, '') <> ''
    group by lower(category)
  ), b as (
    select lower(category) as k, min(brand) as name, count(*) as total
    from products
    where section = p_section and coalesce(category, '') <> '' and coalesce(brand, '') <> ''
    group by lower(category), lower(brand)
  )
  select coalesce(json_agg(json_build_object(
    'name', c.name, 'total', c.total,
    'brands', coalesce((select json_agg(json_build_object('name', b.name, 'total', b.total) order by b.name)
                        from b where b.k = c.k), '[]'::json)
  ) order by coalesce(o.sort_order, 999), c.name), '[]'::json)
  from c left join category_order o on o.section = p_section and o.name_key = c.k;
$$;
grant execute on function public.catalog_facets(text) to anon, authenticated;

create or replace function public.set_category_order(p_section text, p_names text[])
returns void language plpgsql security invoker set search_path = public as $$
declare i integer;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  delete from category_order where section = p_section;
  for i in 1 .. coalesce(array_length(p_names, 1), 0) loop
    insert into category_order (section, name_key, sort_order) values (p_section, lower(trim(p_names[i])), i)
    on conflict (section, name_key) do update set sort_order = excluded.sort_order;
  end loop;
end $$;

create or replace function public.rename_category(p_section text, p_old text, p_new text)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  p_new := trim(p_new);
  if coalesce(p_new, '') = '' or char_length(p_new) > 60 then raise exception 'El nombre nuevo no es válido.'; end if;
  update products set category = p_new where section = p_section and lower(category) = lower(p_old);
  get diagnostics n = row_count;
  -- marcas: si ya existe la misma marca en la categoría nueva, se borra el duplicado
  delete from brands b where b.section = p_section and lower(b.category) = lower(p_old)
    and exists (select 1 from brands x where x.section = p_section and lower(x.category) = lower(p_new) and lower(x.name) = lower(b.name))
    and lower(p_old) <> lower(p_new);
  update brands set category = p_new where section = p_section and lower(category) = lower(p_old);
  update category_order set name_key = lower(p_new) where section = p_section and name_key = lower(p_old)
    and not exists (select 1 from category_order where section = p_section and name_key = lower(p_new));
  return n;
end $$;
revoke all on function public.set_category_order(text, text[]) from public, anon;
revoke all on function public.rename_category(text, text, text)  from public, anon;
grant execute on function public.set_category_order(text, text[]) to authenticated;
grant execute on function public.rename_category(text, text, text)  to authenticated;

-- ---------- 2) Avisame cuando vuelva ----------
create table if not exists public.stock_alerts (
  id          bigint generated always as identity primary key,
  product_id  uuid not null references public.products(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 80),
  contact     text not null check (char_length(contact) between 6 and 120),  -- email o WhatsApp
  is_email    boolean not null,
  created_at  timestamptz not null default now(),
  notified_at timestamptz
);
create unique index if not exists stock_alerts_unique_idx on public.stock_alerts (product_id, lower(contact)) where notified_at is null;
create index if not exists stock_alerts_pending_idx on public.stock_alerts (product_id) where notified_at is null;
alter table public.stock_alerts enable row level security;
drop policy if exists "Avisos stock: admin" on public.stock_alerts;
create policy "Avisos stock: admin" on public.stock_alerts for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, update, delete on public.stock_alerts to authenticated;
revoke all on public.stock_alerts from anon;

create or replace function public.request_stock_alert(p_product uuid, p_name text, p_contact text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_contact text := lower(trim(coalesce(p_contact, '')));
  v_email   boolean := v_contact ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  v_name    text := trim(coalesce(p_name, ''));
  n integer;
begin
  if char_length(v_name) < 2 then raise exception 'Escribí tu nombre.'; end if;
  if not v_email then
    v_contact := regexp_replace(v_contact, '\D', '', 'g');
    if char_length(v_contact) < 8 then raise exception 'Dejá un WhatsApp (con código de área) o un email.'; end if;
  end if;
  if not exists (select 1 from products where id = p_product) then raise exception 'El producto ya no está en la tienda.'; end if;
  select count(*) into n from stock_alerts where lower(contact) = v_contact and created_at > now() - interval '1 day';
  if n >= 10 then raise exception 'Ya pediste muchos avisos hoy. Probá mañana.'; end if;
  insert into stock_alerts (product_id, name, contact, is_email) values (p_product, left(v_name, 80), left(v_contact, 120), v_email)
  on conflict (product_id, lower(contact)) where notified_at is null do nothing;
  return json_build_object('ok', true, 'is_email', v_email);
end $$;
revoke all on function public.request_stock_alert(uuid, text, text) from public;
grant execute on function public.request_stock_alert(uuid, text, text) to anon, authenticated;

-- Cuando vuelve el stock: email automático a quienes dejaron email (si los emails al comprador están activos)
create or replace function public.trg_stock_back()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  was_out boolean := not old.available or (old.stock is not null and old.stock <= 0);
  is_in   boolean := new.available and (new.stock is null or new.stock > 0);
  r record;
  v_link text;
begin
  if not (was_out and is_in) then return null; end if;
  if to_regprocedure('public.send_email(text[],text,text)') is null then return null; end if;
  if not coalesce((select buyer_emails from notify_settings where id = 1), false) then return null; end if;
  select case when coalesce(site_url, '') <> '' then rtrim(site_url, '/') || '/?p=' || new.id end into v_link from notify_settings where id = 1;
  for r in select * from stock_alerts where product_id = new.id and notified_at is null and is_email loop
    begin
      perform send_email(array[r.contact], format('¡Volvió "%s"! · El Fortín', new.name),
        email_layout(format('¡Hola %s! Volvió lo que esperabas', html_esc(split_part(r.name, ' ', 1))),
          format('<p style="margin:0">Ya tenemos de nuevo <b>%s</b>. ¡Aprovechá antes de que se agote!</p>', html_esc(new.name)),
          v_link, 'Ver el producto'));
      update stock_alerts set notified_at = now() where id = r.id;
    exception when others then
      raise warning 'No se pudo avisar a %: %', r.contact, sqlerrm;
    end;
  end loop;
  return null;
end $$;
drop trigger if exists products_stock_back on public.products;
create trigger products_stock_back after update of stock, available on public.products
  for each row execute function public.trg_stock_back();

-- Panel: quién espera cada producto
create or replace function public.admin_stock_alerts()
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  return coalesce((
    select json_agg(x order by x.waiting desc, x.name) from (
      select p.id, p.name, p.stock, p.available, count(*) as waiting,
             json_agg(json_build_object('id', a.id, 'name', a.name, 'contact', a.contact, 'is_email', a.is_email, 'at', a.created_at) order by a.created_at) as people
      from stock_alerts a join products p on p.id = a.product_id
      where a.notified_at is null
      group by p.id
    ) x), '[]'::json);
end $$;
revoke all on function public.admin_stock_alerts() from public, anon;
grant execute on function public.admin_stock_alerts() to authenticated;

-- ---------- 3) Opiniones ----------
create table if not exists public.reviews (
  id         bigint generated always as identity primary key,
  order_id   uuid not null unique references public.orders(id) on delete cascade,
  name       text not null,
  rating     smallint not null check (rating between 1 and 5),
  comment    text check (char_length(comment) <= 500),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
alter table public.reviews enable row level security;
drop policy if exists "Opiniones: admin" on public.reviews;
create policy "Opiniones: admin" on public.reviews for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, update, delete on public.reviews to authenticated;
revoke all on public.reviews from anon;

create or replace function public.submit_review(p_token uuid, p_rating integer, p_comment text)
returns json language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where public_token = p_token;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if o.status <> 'delivered' then raise exception 'Vas a poder opinar cuando recibas tu pedido.'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Elegí de 1 a 5 estrellas.'; end if;
  if exists (select 1 from reviews where order_id = o.id) then raise exception 'Ya dejaste tu opinión para este pedido. ¡Gracias!'; end if;
  insert into reviews (order_id, name, rating, comment)
  values (o.id, split_part(o.customer_name, ' ', 1) || coalesce(' ' || left(nullif(split_part(o.customer_name, ' ', 2), ''), 1) || '.', ''),
          p_rating, nullif(left(trim(p_comment), 500), ''));
  return json_build_object('ok', true);
end $$;
revoke all on function public.submit_review(uuid, integer, text) from public;
grant execute on function public.submit_review(uuid, integer, text) to anon, authenticated;

-- Para la tienda: opiniones aprobadas + promedio
create or replace function public.public_reviews(p_limit integer default 6)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'count', (select count(*) from reviews where status = 'approved'),
    'average', (select round(avg(rating)::numeric, 1) from reviews where status = 'approved'),
    'items', coalesce((select json_agg(json_build_object('name', name, 'rating', rating, 'comment', comment, 'at', created_at) order by created_at desc)
              from (select * from reviews where status = 'approved' and comment is not null
                    order by created_at desc limit least(greatest(coalesce(p_limit, 6), 1), 24)) r), '[]'::json));
$$;
revoke all on function public.public_reviews(integer) from public;
grant execute on function public.public_reviews(integer) to anon, authenticated;

-- "Tu pedido": avisa si ya dejó opinión
create or replace function public.get_order(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'number', o.number, 'status', o.status, 'paid', o.paid, 'created_at', o.created_at,
    'confirmed_at', o.confirmed_at, 'ready_at', o.ready_at, 'delivered_at', o.delivered_at, 'cancelled_at', o.cancelled_at,
    'customer_name', o.customer_name, 'delivery_method', o.delivery_method, 'payment_method', o.payment_method,
    'total', o.total, 'has_unpriced', o.has_unpriced,
    'reviewed', exists (select 1 from reviews r where r.order_id = o.id),
    'items', coalesce((select json_agg(json_build_object('name', i.name, 'brand', i.brand, 'unit_price', i.unit_price,
                         'quantity', i.quantity, 'subtotal', i.subtotal) order by i.id)
                       from order_items i where i.order_id = o.id), '[]'::json))
  from orders o where o.public_token = p_token;
$$;
grant execute on function public.get_order(uuid) to anon, authenticated;
