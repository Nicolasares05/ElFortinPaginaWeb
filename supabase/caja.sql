-- =========================================================
-- EL FORTÍN · Caja (todo privado: solo administradores)
--   - Ventas en el mostrador (con lector de códigos), que descuentan stock
--   - Cobros: contado, pago parcial o "a cobrar" (cuentas por cobrar)
--   - Compras de mercadería
--   - Costo unitario de cada producto (privado, no se ve en la tienda)
--   - Resumen: ingresos, compras, flujo de caja, margen e inventario
-- Requiere schema.sql y mejoras-base.sql. Pegá TODO en SQL Editor → Run. Se puede volver a ejecutar.
-- =========================================================

-- ---------- Tablas ----------
create table if not exists public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost       numeric(12,2) not null check (cost >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.cash_sales (
  id            uuid primary key default gen_random_uuid(),
  number        bigint generated always as identity (start with 1) unique,
  sold_on       date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  customer      text check (char_length(customer) <= 80),
  phone         text check (char_length(phone) <= 30),
  method        text not null check (method in ('cash', 'transfer', 'card', 'other')),
  total         numeric(12,2) not null check (total >= 0),
  cost_total    numeric(12,2),            -- suma de los costos conocidos
  cost_missing  boolean not null default false,  -- algún producto no tenía costo cargado
  notes         text check (char_length(notes) <= 300),
  stock_applied boolean not null default false,
  created_by    text,
  created_at    timestamptz not null default now()
);
alter table public.cash_sales add column if not exists cost_missing boolean not null default false;
create index if not exists cash_sales_date_idx on public.cash_sales (sold_on desc, created_at desc);

create table if not exists public.cash_sale_items (
  id         bigint generated always as identity primary key,
  sale_id    uuid not null references public.cash_sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name       text not null check (char_length(name) between 1 and 120),
  quantity   integer not null check (quantity between 1 and 999),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost  numeric(12,2),
  subtotal   numeric(12,2) not null,
  stock_taken integer not null default 0   -- cuánto stock se descontó de verdad (para devolverlo exacto)
);
alter table public.cash_sale_items add column if not exists stock_taken integer not null default 0;
create index if not exists cash_sale_items_sale_idx on public.cash_sale_items (sale_id);

create table if not exists public.sale_payments (
  id         bigint generated always as identity primary key,
  sale_id    uuid not null references public.cash_sales(id) on delete cascade,
  paid_on    date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  amount     numeric(12,2) not null check (amount > 0),
  method     text not null check (method in ('cash', 'transfer', 'card', 'other')),
  created_at timestamptz not null default now()
);
create index if not exists sale_payments_sale_idx on public.sale_payments (sale_id);
create index if not exists sale_payments_date_idx on public.sale_payments (paid_on);

create table if not exists public.purchases (
  id         uuid primary key default gen_random_uuid(),
  bought_on  date not null default ((now() at time zone 'America/Argentina/Buenos_Aires')::date),
  detail     text not null check (char_length(detail) between 1 and 160),
  total      numeric(12,2) not null check (total > 0),
  created_at timestamptz not null default now()
);
create index if not exists purchases_date_idx on public.purchases (bought_on desc);

-- ---------- Seguridad: todo solo para administradores ----------
do $$
declare t text;
begin
  foreach t in array array['product_costs', 'cash_sales', 'cash_sale_items', 'sale_payments', 'purchases'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Caja: solo admin" on public.%I', t);
    execute format('create policy "Caja: solo admin" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to authenticated;

-- ---------- Registrar una venta en el mostrador ----------
-- p_items: [{ "product_id": "...", "name": "...", "quantity": 2, "unit_price": 500 }]
--   product_id puede ser null para algo que no está cargado en la tienda.
-- p_paid: cuánto se cobró ahora (null = todo). 0 = queda "a cobrar".
-- El stock nunca queda negativo: si no alcanzaba, queda en 0 y se avisa.
create or replace function public.register_sale(
  p_items jsonb, p_method text, p_paid numeric default null, p_customer text default null,
  p_phone text default null, p_notes text default null, p_date date default null, p_discount_stock boolean default true)
returns json language plpgsql security invoker set search_path = public as $$
declare
  v_sale    cash_sales;
  v_row     record;
  v_cost    numeric;
  v_total   numeric := 0;
  v_ctotal  numeric := 0;
  v_nocost  boolean := false;
  v_paid    numeric;
  v_warn    text[] := '{}';
  v_stock   integer;
  v_name    text;
  v_taken   integer;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene productos.';
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'card', 'other') then raise exception 'Elegí el medio de pago.'; end if;

  insert into cash_sales (sold_on, customer, phone, method, total, notes, stock_applied, created_by)
  values (coalesce(p_date, (now() at time zone 'America/Argentina/Buenos_Aires')::date),
          nullif(left(trim(p_customer), 80), ''), nullif(left(trim(p_phone), 30), ''), p_method, 0,
          nullif(left(trim(p_notes), 300), ''), coalesce(p_discount_stock, true), nullif(auth.jwt() ->> 'email', ''))
  returning * into v_sale;

  for v_row in select * from jsonb_to_recordset(p_items) as x(product_id uuid, name text, quantity integer, unit_price numeric) loop
    if v_row.quantity is null or v_row.quantity < 1 or v_row.quantity > 999 then raise exception 'Cantidad inválida.'; end if;
    if v_row.unit_price is null or v_row.unit_price < 0 then raise exception 'Precio inválido.'; end if;
    v_name := nullif(trim(v_row.name), '');
    v_cost := null;
    v_taken := 0;
    if v_row.product_id is not null then
      select coalesce(v_name, p.name) into v_name from products p where p.id = v_row.product_id;
      if not found then raise exception 'Un producto de la venta ya no existe.'; end if;
      select cost into v_cost from product_costs where product_id = v_row.product_id;
      if coalesce(p_discount_stock, true) then
        select stock into v_stock from products where id = v_row.product_id for update;
        if v_stock is not null then
          v_taken := least(v_stock, v_row.quantity);
          update products set stock = stock - v_taken where id = v_row.product_id;
          if v_stock - v_taken = 0 then v_warn := v_warn || v_name; end if;
        end if;
      end if;
    end if;
    if v_name is null then raise exception 'Falta el nombre de un producto.'; end if;
    if v_cost is null then v_nocost := true; end if;
    insert into cash_sale_items (sale_id, product_id, name, quantity, unit_price, unit_cost, subtotal, stock_taken)
    values (v_sale.id, v_row.product_id, left(v_name, 120), v_row.quantity, round(v_row.unit_price, 2), v_cost,
            round(v_row.unit_price * v_row.quantity, 2), v_taken);
    v_total := v_total + round(v_row.unit_price * v_row.quantity, 2);
    v_ctotal := v_ctotal + coalesce(v_cost, 0) * v_row.quantity;
  end loop;

  v_paid := coalesce(p_paid, v_total);
  if v_paid < 0 or v_paid > v_total then raise exception 'Lo cobrado no puede ser mayor que el total.'; end if;
  if v_paid < v_total and nullif(trim(p_customer), '') is null then
    raise exception 'Si queda saldo a cobrar, poné el nombre del cliente.';
  end if;

  update cash_sales set total = v_total, cost_total = v_ctotal, cost_missing = v_nocost where id = v_sale.id;
  if v_paid > 0 then
    insert into sale_payments (sale_id, paid_on, amount, method) values (v_sale.id, v_sale.sold_on, v_paid, p_method);
  end if;

  return json_build_object('id', v_sale.id, 'number', v_sale.number, 'total', v_total, 'paid', v_paid,
                           'balance', v_total - v_paid, 'stock_zero', to_json(v_warn));
end $$;

-- Borrar una venta (devuelve el stock si se había descontado)
create or replace function public.delete_sale(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare v_sale cash_sales;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  select * into v_sale from cash_sales where id = p_id for update;
  if not found then raise exception 'Venta no encontrada.'; end if;
  if v_sale.stock_applied then
    update products p set stock = p.stock + x.q
    from (select product_id, sum(stock_taken) q from cash_sale_items
          where sale_id = p_id and product_id is not null and stock_taken > 0 group by product_id) x
    where p.id = x.product_id and p.stock is not null;
  end if;
  delete from cash_sales where id = p_id;
end $$;

-- Anotar un cobro de una venta con saldo
create or replace function public.register_payment(p_sale uuid, p_amount numeric, p_method text, p_date date default null)
returns json language plpgsql security invoker set search_path = public as $$
declare v_total numeric; v_paid numeric;
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  select total into v_total from cash_sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.'; end if;
  select coalesce(sum(amount), 0) into v_paid from sale_payments where sale_id = p_sale;
  if p_amount is null or p_amount <= 0 then raise exception 'El monto tiene que ser mayor a 0.'; end if;
  if p_amount > v_total - v_paid then
    raise exception 'El cobro ($ %) es mayor que lo que debe ($ %).', round(p_amount), round(v_total - v_paid);
  end if;
  if p_method is null or p_method not in ('cash', 'transfer', 'card', 'other') then raise exception 'Elegí el medio de pago.'; end if;
  insert into sale_payments (sale_id, paid_on, amount, method)
  values (p_sale, coalesce(p_date, (now() at time zone 'America/Argentina/Buenos_Aires')::date), p_amount, p_method);
  return json_build_object('balance', v_total - v_paid - p_amount);
end $$;

-- Ventas con su saldo (para las listas del panel)
drop view if exists public.cash_sales_view;
create view public.cash_sales_view with (security_invoker = true) as
  select s.*, coalesce(pay.paid, 0) as paid, s.total - coalesce(pay.paid, 0) as balance,
         coalesce(items.lines, '[]'::json) as items
  from cash_sales s
  left join lateral (select sum(amount) paid from sale_payments where sale_id = s.id) pay on true
  left join lateral (select json_agg(json_build_object('product_id', product_id, 'name', name, 'quantity', quantity,
                       'unit_price', unit_price, 'unit_cost', unit_cost, 'subtotal', subtotal) order by id) lines
                     from cash_sale_items where sale_id = s.id) items on true;
revoke all on public.cash_sales_view from anon;
grant select on public.cash_sales_view to authenticated;

-- ---------- Resumen (estado de resultados) ----------
-- p_from / p_to: período (inclusive). null en ambos = histórico.
create or replace function public.cash_summary(p_from date default null, p_to date default null)
returns json language plpgsql stable security invoker set search_path = public as $$
declare
  f date := coalesce(p_from, '2000-01-01');
  t date := coalesce(p_to, '2100-01-01');
  v_online numeric; v_online_cost numeric; v_online_nocost integer;
  v_direct numeric; v_purch numeric;
  v_sales_total numeric; v_sales_cost numeric; v_sales_nocost integer;
  v_receivable numeric; v_inventory numeric; v_inv_nocost integer;
  v_months json;
  tz text := 'America/Argentina/Buenos_Aires';
begin
  if not es_admin() then raise exception 'No autorizado'; end if;

  -- Web: pedidos pagados (no cancelados), por fecha de pago
  select coalesce(sum(o.total), 0) into v_online from orders o
  where o.paid and o.status <> 'cancelled'
    and (coalesce(o.paid_at, o.delivered_at, o.created_at) at time zone tz)::date between f and t;
  select coalesce(sum(i.quantity * c.cost), 0), count(*) filter (where c.cost is null)
    into v_online_cost, v_online_nocost
  from orders o join order_items i on i.order_id = o.id left join product_costs c on c.product_id = i.product_id
  where o.paid and o.status <> 'cancelled'
    and (coalesce(o.paid_at, o.delivered_at, o.created_at) at time zone tz)::date between f and t;

  -- Mostrador: lo COBRADO en el período (no lo vendido)
  select coalesce(sum(amount), 0) into v_direct from sale_payments where paid_on between f and t;
  -- Mostrador: lo VENDIDO en el período (para el margen)
  select coalesce(sum(total), 0), coalesce(sum(cost_total), 0), count(*) filter (where cost_missing)
    into v_sales_total, v_sales_cost, v_sales_nocost
  from cash_sales where sold_on between f and t;

  select coalesce(sum(total), 0) into v_purch from purchases where bought_on between f and t;

  select coalesce(sum(s.total - coalesce(p.paid, 0)), 0) into v_receivable
  from cash_sales s left join lateral (select sum(amount) paid from sale_payments where sale_id = s.id) p on true;

  select coalesce(sum(greatest(p.stock, 0) * c.cost), 0), count(*) filter (where c.cost is null and p.stock > 0)
    into v_inventory, v_inv_nocost
  from products p left join product_costs c on c.product_id = p.id where p.stock is not null;

  -- Últimos 6 meses: ingresos, compras y flujo neto
  select json_agg(json_build_object('month', to_char(m, 'YYYY-MM'), 'income', inc, 'purchases', pur, 'net', inc - pur) order by m)
    into v_months
  from (
    select m,
      (select coalesce(sum(o.total), 0) from orders o where o.paid and o.status <> 'cancelled'
         and date_trunc('month', coalesce(o.paid_at, o.delivered_at, o.created_at) at time zone tz) = m)
      + (select coalesce(sum(amount), 0) from sale_payments where date_trunc('month', paid_on) = m) as inc,
      (select coalesce(sum(total), 0) from purchases where date_trunc('month', bought_on) = m) as pur
    from generate_series(date_trunc('month', (now() at time zone tz)) - interval '5 months',
                         date_trunc('month', (now() at time zone tz)), interval '1 month') m
  ) x;

  return json_build_object(
    'online_income', v_online, 'direct_income', v_direct, 'income', v_online + v_direct,
    'purchases', v_purch, 'net', v_online + v_direct - v_purch,
    'sales_total', v_sales_total + v_online, 'cost_of_sales', v_sales_cost + v_online_cost,
    'gross_margin', v_sales_total + v_online - v_sales_cost - v_online_cost,
    'missing_costs', v_sales_nocost + v_online_nocost,
    'receivable', v_receivable, 'inventory', v_inventory, 'inventory_missing_costs', v_inv_nocost,
    'months', coalesce(v_months, '[]'::json));
end $$;

-- Costos de una lista de productos (pantalla "Costos")
create or replace function public.get_costs(p_ids uuid[])
returns json language plpgsql stable security invoker set search_path = public as $$
begin
  if not es_admin() then raise exception 'No autorizado'; end if;
  return coalesce((select json_object_agg(product_id, cost) from product_costs where product_id = any(p_ids)), '{}'::json);
end $$;

revoke all on function public.register_sale(jsonb, text, numeric, text, text, text, date, boolean) from public, anon;
revoke all on function public.delete_sale(uuid)                                                   from public, anon;
revoke all on function public.register_payment(uuid, numeric, text, date)                         from public, anon;
revoke all on function public.cash_summary(date, date)                                            from public, anon;
revoke all on function public.get_costs(uuid[])                                                   from public, anon;
grant execute on function public.register_sale(jsonb, text, numeric, text, text, text, date, boolean) to authenticated;
grant execute on function public.delete_sale(uuid)                                                   to authenticated;
grant execute on function public.register_payment(uuid, numeric, text, date)                         to authenticated;
grant execute on function public.cash_summary(date, date)                                            to authenticated;
grant execute on function public.get_costs(uuid[])                                                   to authenticated;
