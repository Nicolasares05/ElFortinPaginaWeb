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
alter table public.products add column if not exists search text
  generated always as (public.f_norm(name || ' ' || coalesce(brand, '') || ' ' || coalesce(category, ''))) stored;

create index if not exists products_section_cat_brand_idx on public.products (section, lower(category), lower(brand));
create index if not exists products_brand_idx   on public.products (lower(brand));
create index if not exists products_created_idx on public.products (created_at desc);
create index if not exists products_promo_idx   on public.products (created_at desc) where promo;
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
      and (coalesce(trim(p_q), '') = '' or p.search like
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
        'image_url', image_url, 'featured', featured, 'available', available, 'created_at', created_at)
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
