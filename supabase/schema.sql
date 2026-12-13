-- =========================================================
-- EL FORTÍN · Base de datos (Supabase)
-- Pegá TODO este archivo en Supabase → SQL Editor → Run.
-- Se puede volver a ejecutar sin perder datos.
-- =========================================================

create extension if not exists pg_trgm  with schema extensions;
create extension if not exists unaccent with schema extensions;
grant usage on schema extensions to anon, authenticated;

-- Texto normalizado para buscar sin importar mayúsculas ni tildes ("lapiz" encuentra "Lápiz")
create or replace function public.f_norm(t text)
returns text language sql immutable parallel safe set search_path = public, extensions as $$
  select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

-- 1) Productos
create table if not exists public.products (
  id          uuid primary key default gen_random_uuid(),
  section     text not null default 'libreria' check (section in ('libreria', 'regaleria')),
  name        text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 2000),
  brand       text check (char_length(brand) <= 60),
  category    text check (char_length(category) <= 60),
  price       numeric(12,2) check (price is null or price >= 0),
  promo       boolean not null default false,
  promo_price numeric(12,2) check (promo_price is null or promo_price >= 0),
  image_url   text,
  featured    boolean not null default false,
  available   boolean not null default true,
  created_at  timestamptz not null default now()
);
-- (por si la tabla ya existía de una versión anterior)
alter table public.products add column if not exists section text not null default 'libreria' check (section in ('libreria', 'regaleria'));
alter table public.products add column if not exists brand text check (char_length(brand) <= 60);
alter table public.products add column if not exists promo boolean not null default false;
alter table public.products add column if not exists promo_price numeric(12,2) check (promo_price is null or promo_price >= 0);
alter table public.products add column if not exists stock integer check (stock is null or stock >= 0);
alter table public.products add column if not exists barcode text check (char_length(barcode) <= 64);
alter table public.products add column if not exists search text
  generated always as (public.f_norm(name || ' ' || coalesce(brand, '') || ' ' || coalesce(category, ''))) stored;

create index if not exists products_section_cat_brand_idx on public.products (section, lower(category), lower(brand));
create index if not exists products_brand_idx   on public.products (lower(brand));
create index if not exists products_created_idx on public.products (created_at desc);
create index if not exists products_promo_idx   on public.products (created_at desc) where promo;
create unique index if not exists products_barcode_idx on public.products (barcode) where coalesce(barcode, '') <> '';
create index if not exists products_search_idx  on public.products using gin (search extensions.gin_trgm_ops);

-- 2) Seguridad: cualquiera puede VER, solo usuarios logueados pueden MODIFICAR
alter table public.products enable row level security;

drop policy if exists "Lectura pública" on public.products;
create policy "Lectura pública" on public.products for select using (true);
drop policy if exists "Admin inserta" on public.products;
create policy "Admin inserta" on public.products for insert to authenticated with check (true);
drop policy if exists "Admin edita" on public.products;
create policy "Admin edita" on public.products for update to authenticated using (true) with check (true);
drop policy if exists "Admin borra" on public.products;
create policy "Admin borra" on public.products for delete to authenticated using (true);

-- 3) Carpeta pública para las fotos de los productos
insert into storage.buckets (id, name, public)
values ('productos', 'productos', true)
on conflict (id) do update set public = true;

drop policy if exists "Fotos: lectura pública" on storage.objects;
create policy "Fotos: lectura pública" on storage.objects for select using (bucket_id = 'productos');
drop policy if exists "Fotos: admin sube" on storage.objects;
create policy "Fotos: admin sube" on storage.objects for insert to authenticated with check (bucket_id = 'productos');
drop policy if exists "Fotos: admin edita" on storage.objects;
create policy "Fotos: admin edita" on storage.objects for update to authenticated using (bucket_id = 'productos');
drop policy if exists "Fotos: admin borra" on storage.objects;
create policy "Fotos: admin borra" on storage.objects for delete to authenticated using (bucket_id = 'productos');

-- Marcas cargadas desde el panel ("+ Agregar marca"), por sección y categoría
create table if not exists public.brands (
  id         uuid primary key default gen_random_uuid(),
  section    text not null check (section in ('libreria', 'regaleria')),
  category   text not null check (char_length(category) between 1 and 60),
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create unique index if not exists brands_unique_idx on public.brands (section, lower(category), lower(name));
alter table public.brands enable row level security;
drop policy if exists "Admin marcas" on public.brands;
create policy "Admin marcas" on public.brands for all to authenticated using (true) with check (true);

-- =========================================================
-- 4) Catálogo: búsqueda paginada (pensado para 10.000+ productos)
-- =========================================================
create or replace function public.search_products(
  p_section  text    default null,
  p_category text    default null,
  p_brand    text    default null,
  p_q        text    default null,
  p_promo    boolean default null,
  p_featured boolean default null,
  p_sort     text    default 'relevance',
  p_limit    integer default 24,
  p_offset   integer default 0
) returns json language sql stable security invoker set search_path = public, extensions as $$
  with f as (
    select p.*, coalesce(case when p.promo then p.promo_price end, p.price) as eff
    from products p
    where (p_section  is null or p.section = p_section)
      and (p_category is null or lower(p.category) = lower(p_category))
      and (p_brand    is null or lower(p.brand) = lower(p_brand))
      and (p_promo    is null or p.promo = p_promo)
      and (p_featured is null or p.featured = p_featured)
      and (coalesce(trim(p_q), '') = '' or p.barcode = trim(p_q) or p.search like
           '%' || replace(replace(replace(f_norm(trim(p_q)), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ), page as (
    select f.*,
      case when p_sort = 'price_asc'  then eff end         as ka,
      case when p_sort = 'price_desc' then eff end         as kd,
      case when p_sort = 'name'       then lower(name) end as kn,
      case when p_sort = 'relevance'  then featured end    as kf
    from f
    order by ka asc nulls last, kd desc nulls last, kn asc, kf desc nulls last, created_at desc, id
    limit least(greatest(coalesce(p_limit, 24), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0)
  )
  select json_build_object(
    'total', (select count(*) from f),
    'items', coalesce((select json_agg(json_build_object(
        'id', id, 'section', section, 'name', name, 'description', description, 'brand', brand,
        'category', category, 'price', price, 'promo', promo, 'promo_price', promo_price,
        'image_url', image_url, 'featured', featured, 'available', available, 'created_at', created_at,
        'stock', stock, 'barcode', barcode)
      order by ka asc nulls last, kd desc nulls last, kn asc, kf desc nulls last, created_at desc, id)
      from page), '[]'::json)
  );
$$;

-- Categorías de una sección, cada una con sus marcas (para los filtros)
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
  ) order by c.name), '[]'::json)
  from c;
$$;

-- Contadores para el panel
create or replace function public.admin_stats()
returns json language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'total',     count(*),
    'libreria',  count(*) filter (where section = 'libreria'),
    'regaleria', count(*) filter (where section = 'regaleria'),
    'promo',     count(*) filter (where promo),
    'out',       count(*) filter (where not available)
  ) from products;
$$;

-- =========================================================
-- 5) Actualización masiva de precios (ej: "+5% a la marca BIC")
-- =========================================================
create table if not exists public.price_batches (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  description text not null,
  percent     numeric(8,3) not null,
  affected    integer not null default 0,
  reverted_at timestamptz
);
create table if not exists public.price_history (
  batch_id        bigint not null references public.price_batches(id) on delete cascade,
  product_id      uuid   not null references public.products(id) on delete cascade,
  old_price       numeric(12,2),
  old_promo_price numeric(12,2),
  primary key (batch_id, product_id)
);
alter table public.price_history add column if not exists old_promo_price numeric(12,2);
alter table public.price_batches enable row level security;
alter table public.price_history enable row level security;
drop policy if exists "Admin historial lotes" on public.price_batches;
create policy "Admin historial lotes" on public.price_batches for all to authenticated using (true) with check (true);
drop policy if exists "Admin historial precios" on public.price_history;
create policy "Admin historial precios" on public.price_history for all to authenticated using (true) with check (true);

-- Versiones anteriores de estas funciones (sin sección)
drop function if exists public.preview_price_update(text, text);
drop function if exists public.apply_price_update(text, text, numeric, integer);

-- Marcas y categorías con cantidad de productos
create or replace function public.product_facets()
returns json language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'brands', coalesce((select json_agg(x order by x.name) from (
        select min(brand) as name, count(*) as total from products
        where coalesce(brand, '') <> '' group by lower(brand)) x), '[]'::json),
    'categories', coalesce((select json_agg(x order by x.name) from (
        select min(category) as name, count(*) as total from products
        where coalesce(category, '') <> '' group by lower(category)) x), '[]'::json)
  );
$$;

-- Vista previa: cuántos productos se tocan y 3 ejemplos
create or replace function public.preview_price_update(p_brand text, p_category text, p_section text default null)
returns json language sql stable security invoker set search_path = public as $$
  with t as (
    select name, price from products
    where price is not null
      and (p_section  is null or section = p_section)
      and (p_brand    is null or lower(brand) = lower(p_brand))
      and (p_category is null or lower(category) = lower(p_category))
  )
  select json_build_object(
    'total',  (select count(*) from t),
    'sample', coalesce((select json_agg(s) from (select name, price from t order by name limit 3) s), '[]'::json)
  );
$$;

-- Aplicar el porcentaje (una sola consulta; también ajusta el precio de promo)
create or replace function public.apply_price_update(
  p_brand text, p_category text, p_percent numeric, p_round integer default 1, p_section text default null)
returns json language plpgsql security invoker set search_path = public as $$
declare
  b bigint;
  n integer;
  r integer := greatest(coalesce(p_round, 1), 1);
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  if p_percent is null or p_percent = 0 or p_percent <= -100 or p_percent > 500 then
    raise exception 'Porcentaje inválido';
  end if;

  insert into price_batches (description, percent)
  values (coalesce('Marca: ' || nullif(p_brand, ''),
                   'Categoría: ' || nullif(p_category, ''),
                   case p_section when 'libreria' then 'Toda la librería' when 'regaleria' then 'Toda la regalería' end,
                   'Todos los productos'), p_percent)
  returning id into b;

  insert into price_history (batch_id, product_id, old_price, old_promo_price)
  select b, id, price, promo_price from products
  where price is not null
    and (p_section  is null or section = p_section)
    and (p_brand    is null or lower(brand) = lower(p_brand))
    and (p_category is null or lower(category) = lower(p_category));

  update products p
     set price       = greatest(round(h.old_price * (1 + p_percent / 100) / r) * r, 0),
         promo_price = case when h.old_promo_price is null then null
                            else greatest(round(h.old_promo_price * (1 + p_percent / 100) / r) * r, 0) end
    from price_history h
   where h.batch_id = b and h.product_id = p.id;
  get diagnostics n = row_count;

  update price_batches set affected = n where id = b;
  return json_build_object('batch_id', b, 'affected', n);
end $$;

-- Deshacer (solo el último cambio que no fue deshecho)
create or replace function public.revert_price_update(p_batch bigint)
returns integer language plpgsql security invoker set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  if not exists (select 1 from price_batches where id = p_batch and reverted_at is null) then
    raise exception 'Ese cambio ya fue deshecho o no existe.';
  end if;
  if exists (select 1 from price_batches where id > p_batch and reverted_at is null) then
    raise exception 'Primero deshacé los cambios más recientes.';
  end if;
  update products p set price = h.old_price, promo_price = h.old_promo_price
    from price_history h
   where h.batch_id = p_batch and h.product_id = p.id;
  get diagnostics n = row_count;
  update price_batches set reverted_at = now() where id = p_batch;
  return n;
end $$;

-- Permisos: el catálogo lo puede leer cualquiera; el resto, solo el dueño logueado
grant execute on function public.search_products(text, text, text, text, boolean, boolean, text, integer, integer) to anon, authenticated;
grant execute on function public.catalog_facets(text) to anon, authenticated;
revoke all on function public.admin_stats()                                                   from public, anon;
revoke all on function public.product_facets()                                                from public, anon;
revoke all on function public.preview_price_update(text, text, text)                          from public, anon;
revoke all on function public.apply_price_update(text, text, numeric, integer, text)          from public, anon;
revoke all on function public.revert_price_update(bigint)                                     from public, anon;
grant execute on function public.admin_stats()                                                to authenticated;
grant execute on function public.product_facets()                                             to authenticated;
grant execute on function public.preview_price_update(text, text, text)                       to authenticated;
grant execute on function public.apply_price_update(text, text, numeric, integer, text)       to authenticated;
grant execute on function public.revert_price_update(bigint)                                  to authenticated;

-- Permisos sobre las tablas (los proyectos nuevos de Supabase no los dan solos).
-- Las reglas de seguridad (RLS) de arriba siguen decidiendo qué puede hacer cada uno.
grant usage on schema public to anon, authenticated;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.brands, public.price_batches, public.price_history to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Más tiempo para operaciones grandes (ej: actualizar miles de precios de una vez)
alter role authenticated set statement_timeout = '120s';

-- =========================================================
-- 6) PEDIDOS (carrito con checkout)
--    - El comprador confirma el pedido en la web (sin pagar online todavía).
--    - El dueño lo ve en el panel → "Confirmar venta" descuenta el stock.
--    - Cancelar una venta confirmada devuelve el stock.
-- =========================================================
create table if not exists public.orders (
  id              uuid primary key default gen_random_uuid(),
  number          bigint generated always as identity (start with 1001) unique,
  public_token    uuid not null default gen_random_uuid() unique,
  status          text not null default 'new' check (status in ('new', 'confirmed', 'ready', 'delivered', 'cancelled')),
  paid            boolean not null default false,
  customer_name   text not null check (char_length(customer_name) between 2 and 80),
  customer_phone  text not null check (char_length(customer_phone) between 6 and 30),
  customer_email  text check (customer_email is null or char_length(customer_email) <= 120),
  delivery_method text not null check (delivery_method in ('pickup', 'shipping')),
  address         text check (address is null or char_length(address) <= 200),
  payment_method  text not null check (payment_method in ('transfer', 'in_store')),
  notes           text check (notes is null or char_length(notes) <= 500),
  total           numeric(12,2) not null default 0,
  has_unpriced    boolean not null default false,
  stock_applied   boolean not null default false,
  created_at      timestamptz not null default now(),
  confirmed_at    timestamptz,
  paid_at         timestamptz,
  ready_at        timestamptz,
  delivered_at    timestamptz,
  cancelled_at    timestamptz,
  reminder_level  smallint not null default 0
);
create index if not exists orders_status_idx on public.orders (status, created_at desc);
create index if not exists orders_phone_idx  on public.orders (customer_phone, created_at desc);

create table if not exists public.order_items (
  id         bigint generated always as identity primary key,
  order_id   uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name       text not null,
  brand      text,
  unit_price numeric(12,2),
  quantity   integer not null check (quantity between 1 and 99),
  subtotal   numeric(12,2)
);
create index if not exists order_items_order_idx on public.order_items (order_id);

-- Solo el dueño logueado ve los pedidos. Los compradores crean y consultan
-- pedidos únicamente a través de las funciones de abajo.
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
drop policy if exists "Admin pedidos" on public.orders;
create policy "Admin pedidos" on public.orders for all to authenticated using (true) with check (true);
drop policy if exists "Admin items de pedidos" on public.order_items;
create policy "Admin items de pedidos" on public.order_items for all to authenticated using (true) with check (true);
grant select, update, delete on public.orders, public.order_items to authenticated;
revoke all on public.orders, public.order_items from anon;

-- Crear un pedido desde la web. Los precios salen de la base de datos, nunca del navegador.
create or replace function public.create_order(
  p_items jsonb, p_customer jsonb, p_delivery text, p_payment text, p_notes text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_order   orders;
  v_row     record;
  v_prod    products;
  v_unit    numeric;
  v_total   numeric := 0;
  v_unpriced boolean := false;
  v_count   integer;
  v_name    text := nullif(trim(p_customer->>'name'), '');
  v_phone   text := nullif(trim(p_customer->>'phone'), '');
  v_email   text := nullif(trim(p_customer->>'email'), '');
  v_address text := nullif(trim(p_customer->>'address'), '');
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío.';
  end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Máximo 50 productos distintos por pedido.'; end if;
  if v_name is null or char_length(v_name) < 2 then raise exception 'Falta tu nombre.'; end if;
  if v_phone is null or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 8 then
    raise exception 'Falta un teléfono válido (con código de área).';
  end if;
  if p_delivery is null or p_delivery not in ('pickup', 'shipping') then raise exception 'Elegí cómo recibir el pedido.'; end if;
  if p_payment is null or p_payment not in ('transfer', 'in_store') then raise exception 'Elegí la forma de pago.'; end if;
  if p_delivery = 'shipping' and v_address is null then raise exception 'Falta la dirección para el envío.'; end if;

  -- Antispam básico
  select count(*) into v_count from orders where customer_phone = v_phone and created_at > now() - interval '10 minutes';
  if v_count >= 3 then
    raise exception 'Ya recibimos varios pedidos tuyos hace un momento. Esperá unos minutos o escribinos por WhatsApp.';
  end if;
  select count(*) into v_count from orders where created_at > now() - interval '1 minute';
  if v_count >= 20 then raise exception 'Hay muchos pedidos en este momento. Probá de nuevo en un minuto.'; end if;

  insert into orders (customer_name, customer_phone, customer_email, delivery_method, address, payment_method, notes)
  values (left(v_name, 80), left(v_phone, 30), left(v_email, 120), p_delivery,
          case when p_delivery = 'shipping' then left(v_address, 200) end,
          p_payment, left(nullif(trim(p_notes), ''), 500))
  returning * into v_order;

  for v_row in
    select x.product_id, sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
    group by x.product_id
  loop
    if v_row.product_id is null then raise exception 'Hay un producto inválido en el carrito.'; end if;
    if v_row.quantity is null or v_row.quantity < 1 or v_row.quantity > 99 then
      raise exception 'La cantidad de cada producto tiene que ser entre 1 y 99.';
    end if;
    select * into v_prod from products where id = v_row.product_id;
    if not found then raise exception 'Un producto del carrito ya no está en la tienda. Actualizá el carrito.'; end if;
    if not v_prod.available or (v_prod.stock is not null and v_prod.stock < v_row.quantity) then
      raise exception 'No hay stock suficiente de "%"%.', v_prod.name,
        case when v_prod.available and v_prod.stock > 0 then ' (quedan ' || v_prod.stock || ')' else '' end;
    end if;
    v_unit := coalesce(case when v_prod.promo then v_prod.promo_price end, v_prod.price);
    if v_unit is null then v_unpriced := true; end if;
    insert into order_items (order_id, product_id, name, brand, unit_price, quantity, subtotal)
    values (v_order.id, v_prod.id, v_prod.name, v_prod.brand, v_unit, v_row.quantity, v_unit * v_row.quantity);
    v_total := v_total + coalesce(v_unit * v_row.quantity, 0);
  end loop;

  update orders set total = v_total, has_unpriced = v_unpriced where id = v_order.id;

  return json_build_object('number', v_order.number, 'token', v_order.public_token, 'total', v_total,
    'has_unpriced', v_unpriced, 'payment_method', p_payment, 'delivery_method', p_delivery);
end $$;

-- Ver un pedido (página "Tu pedido"): solo con el código secreto del pedido
create or replace function public.get_order(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'number', o.number, 'status', o.status, 'paid', o.paid, 'created_at', o.created_at,
    'customer_name', o.customer_name, 'delivery_method', o.delivery_method, 'payment_method', o.payment_method,
    'total', o.total, 'has_unpriced', o.has_unpriced,
    'items', coalesce((select json_agg(json_build_object('name', i.name, 'brand', i.brand, 'unit_price', i.unit_price,
                         'quantity', i.quantity, 'subtotal', i.subtotal) order by i.id)
                       from order_items i where i.order_id = o.id), '[]'::json))
  from orders o where o.public_token = p_token;
$$;

-- Panel: confirmar la venta y descontar el stock (todo o nada)
create or replace function public.admin_confirm_order(p_id uuid)
returns json language plpgsql security invoker set search_path = public as $$
declare
  v_order   orders;
  v_missing text;
  v_need    integer;
  v_done    integer;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  select * into v_order from orders where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;
  if v_order.status <> 'new' then raise exception 'Este pedido ya fue confirmado o cancelado.'; end if;

  select string_agg(format('%s (pedido: %s, stock: %s)', p.name, x.q, p.stock), '; '), count(*)
    into v_missing, v_need
  from (select product_id, sum(quantity) as q from order_items
        where order_id = p_id and product_id is not null group by product_id) x
  join products p on p.id = x.product_id
  where p.stock is not null and p.stock < x.q;
  if v_missing is not null then
    raise exception 'No alcanza el stock de: %. Corregí el stock o hablá con el comprador antes de confirmar.', v_missing;
  end if;

  select count(*) into v_need
  from (select distinct product_id from order_items where order_id = p_id and product_id is not null) x
  join products p on p.id = x.product_id where p.stock is not null;

  update products p set stock = p.stock - x.q
  from (select product_id, sum(quantity) as q from order_items
        where order_id = p_id and product_id is not null group by product_id) x
  where p.id = x.product_id and p.stock is not null and p.stock >= x.q;
  get diagnostics v_done = row_count;
  if v_done <> v_need then
    raise exception 'El stock cambió mientras confirmabas. Volvé a intentarlo.';
  end if;

  update orders set status = 'confirmed', confirmed_at = now(), stock_applied = true where id = p_id;
  return json_build_object('number', v_order.number, 'status', 'confirmed', 'stock_updated', v_done);
end $$;

-- Panel: marcar pagado, listo, entregado o cancelar (cancelar devuelve el stock si ya se había descontado)
create or replace function public.admin_update_order(p_id uuid, p_action text)
returns json language plpgsql security invoker set search_path = public as $$
declare
  v_order orders;
begin
  if auth.uid() is null then raise exception 'No autorizado'; end if;
  select * into v_order from orders where id = p_id for update;
  if not found then raise exception 'Pedido no encontrado.'; end if;

  if p_action = 'paid' then
    update orders set paid = true, paid_at = now() where id = p_id;
  elsif p_action = 'unpaid' then
    update orders set paid = false, paid_at = null where id = p_id;
  elsif p_action = 'ready' then
    if v_order.status <> 'confirmed' then raise exception 'Primero confirmá la venta.'; end if;
    update orders set status = 'ready', ready_at = now() where id = p_id;
  elsif p_action = 'delivered' then
    if v_order.status not in ('confirmed', 'ready') then raise exception 'Primero confirmá la venta.'; end if;
    update orders set status = 'delivered', delivered_at = now() where id = p_id;
  elsif p_action = 'cancel' then
    if v_order.status = 'cancelled' then raise exception 'El pedido ya está cancelado.'; end if;
    if v_order.stock_applied then
      update products p set stock = p.stock + x.q
      from (select product_id, sum(quantity) as q from order_items
            where order_id = p_id and product_id is not null group by product_id) x
      where p.id = x.product_id and p.stock is not null;
    end if;
    update orders set status = 'cancelled', cancelled_at = now(), stock_applied = false where id = p_id;
  else
    raise exception 'Acción inválida.';
  end if;
  return (select row_to_json(o) from orders o where o.id = p_id);
end $$;

-- Panel: contadores para el aviso en rojo
create or replace function public.admin_order_counts()
returns json language sql stable security invoker set search_path = public as $$
  select json_build_object(
    'new',     count(*) filter (where status = 'new'),
    'overdue', count(*) filter (where status = 'new' and created_at < now() - interval '2 hours'),
    'to_deliver', count(*) filter (where status in ('confirmed', 'ready')),
    'unpaid_transfer', count(*) filter (where status in ('confirmed', 'ready') and payment_method = 'transfer' and not paid),
    'latest',  max(created_at)
  ) from orders;
$$;

revoke all on function public.create_order(jsonb, jsonb, text, text, text)  from public;
revoke all on function public.get_order(uuid)                              from public;
revoke all on function public.admin_confirm_order(uuid)                    from public, anon;
revoke all on function public.admin_update_order(uuid, text)               from public, anon;
revoke all on function public.admin_order_counts()                         from public, anon;
grant execute on function public.create_order(jsonb, jsonb, text, text, text) to anon, authenticated;
grant execute on function public.get_order(uuid)                             to anon, authenticated;
grant execute on function public.admin_confirm_order(uuid)                   to authenticated;
grant execute on function public.admin_update_order(uuid, text)              to authenticated;
grant execute on function public.admin_order_counts()                        to authenticated;
