-- IBEX CRM — Produtos, serviços, categorias e estoque por movimentações.
-- Artefato local: não executar automaticamente. Depende de 001, 005 e 022.
-- Preserva products/proposal_items existentes; o saldo é sempre derivado do livro-razão.

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '',
  color text not null default '#6366f1' check (char_length(color) between 4 and 32),
  position integer not null default 0 check (position >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, name)
);

alter table public.products
  add column if not exists kind text not null default 'product',
  add column if not exists category_id uuid references public.product_categories(id) on delete set null,
  add column if not exists barcode text,
  add column if not exists image_path text,
  add column if not exists unit_of_measure text not null default 'UN',
  add column if not exists brand text,
  add column if not exists cost_price numeric(14,2) not null default 0,
  add column if not exists promotional_price numeric(14,2),
  add column if not exists tracks_inventory boolean not null default false,
  add column if not exists allow_negative_stock boolean not null default false,
  add column if not exists stock_minimum numeric(14,3) not null default 0,
  add column if not exists stock_maximum numeric(14,3),
  add column if not exists storage_location text,
  add column if not exists estimated_duration_minutes integer,
  add column if not exists service_executor_id uuid references public.profiles(id) on delete set null;

alter table public.products drop constraint if exists products_kind_check;
alter table public.products add constraint products_kind_check check (kind in ('product', 'service'));
alter table public.products drop constraint if exists products_cost_price_check;
alter table public.products add constraint products_cost_price_check check (cost_price >= 0);
alter table public.products drop constraint if exists products_promotional_price_check;
alter table public.products add constraint products_promotional_price_check check (promotional_price is null or promotional_price >= 0);
alter table public.products drop constraint if exists products_stock_minimum_check;
alter table public.products add constraint products_stock_minimum_check check (stock_minimum >= 0);
alter table public.products drop constraint if exists products_stock_maximum_check;
alter table public.products add constraint products_stock_maximum_check check (stock_maximum is null or stock_maximum >= stock_minimum);
alter table public.products drop constraint if exists products_duration_check;
alter table public.products add constraint products_duration_check check (estimated_duration_minutes is null or estimated_duration_minutes > 0);
alter table public.products drop constraint if exists products_stock_product_only_check;
alter table public.products add constraint products_stock_product_only_check check (kind = 'product' or (tracks_inventory = false and allow_negative_stock = false));

create index if not exists product_categories_team_position_idx on public.product_categories(team_id, position, name);
create index if not exists products_team_kind_active_name_idx on public.products(team_id, kind, is_active, name);
create index if not exists products_team_category_idx on public.products(team_id, category_id) where category_id is not null;
create index if not exists products_team_barcode_idx on public.products(team_id, barcode) where barcode is not null and barcode <> '';

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  movement_type text not null check (movement_type in (
    'purchase', 'receipt', 'customer_return', 'positive_adjustment', 'other_in',
    'sale', 'internal_use', 'loss', 'supplier_return', 'negative_adjustment', 'other_out', 'reversal'
  )),
  quantity numeric(14,3) not null check (quantity > 0),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),
  total_cost numeric(14,2) generated always as (round(quantity * coalesce(unit_cost, 0), 2)) stored,
  balance_after numeric(14,3) not null,
  reason text not null default '',
  reference_type text,
  reference_id uuid,
  reversal_of_id uuid references public.inventory_movements(id) on delete restrict,
  idempotency_key uuid not null default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create unique index if not exists inventory_movements_team_idempotency_unique on public.inventory_movements(team_id, idempotency_key);
create unique index if not exists inventory_movements_reversal_once on public.inventory_movements(reversal_of_id) where reversal_of_id is not null;
create index if not exists inventory_movements_team_product_date_idx on public.inventory_movements(team_id, product_id, occurred_at desc, created_at desc);
create index if not exists inventory_movements_team_type_date_idx on public.inventory_movements(team_id, movement_type, occurred_at desc);

create or replace function public.validate_product_inventory_references()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.product_categories where id = new.category_id and team_id = new.team_id
  ) then
    raise exception using errcode = '23514', message = 'product category must belong to the same team';
  end if;
  if new.service_executor_id is not null and not exists (
    select 1 from public.team_members where team_id = new.team_id and user_id = new.service_executor_id and status = 'active'
  ) then
    raise exception using errcode = '23514', message = 'service executor must be an active member of the same team';
  end if;
  return new;
end;
$$;

create or replace function public.prevent_inventory_movement_mutation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  raise exception using errcode = '55000', message = 'inventory movements are immutable; create a reversal or adjustment instead';
end;
$$;

create or replace function public.record_inventory_movement(
  p_team_id uuid,
  p_product_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost numeric default null,
  p_reason text default null,
  p_reference_type text default null,
  p_reference_id uuid default null,
  p_occurred_at timestamptz default now(),
  p_idempotency_key uuid default gen_random_uuid()
) returns public.inventory_movements
language plpgsql security definer set search_path = public as $$
declare
  v_product public.products;
  v_existing public.inventory_movements;
  v_delta numeric(14,3);
  v_balance numeric(14,3);
  v_result public.inventory_movements;
begin
  if auth.uid() is null or not public.has_team_permission(p_team_id, 'crm.write') then
    raise exception using errcode = '42501', message = 'not authorized to move inventory for this team';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception using errcode = '22023', message = 'inventory quantity must be greater than zero';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception using errcode = '22023', message = 'inventory unit cost cannot be negative';
  end if;
  if p_movement_type not in ('purchase', 'receipt', 'customer_return', 'positive_adjustment', 'other_in', 'sale', 'internal_use', 'loss', 'supplier_return', 'negative_adjustment', 'other_out') then
    raise exception using errcode = '22023', message = 'invalid inventory movement type';
  end if;
  if p_movement_type in ('positive_adjustment', 'negative_adjustment', 'other_in', 'other_out') and btrim(coalesce(p_reason, '')) = '' then
    raise exception using errcode = '22023', message = 'inventory adjustments require a reason';
  end if;

  select * into v_existing from public.inventory_movements
  where team_id = p_team_id and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;

  select * into v_product from public.products
  where id = p_product_id and team_id = p_team_id
  for update;
  if not found then
    raise exception using errcode = '23503', message = 'product must belong to the same team';
  end if;
  if v_product.kind <> 'product' or not v_product.tracks_inventory then
    raise exception using errcode = '23514', message = 'only inventory-tracked products can receive inventory movements';
  end if;

  -- A primeira consulta reduz trabalho repetido; esta segunda vem depois do
  -- bloqueio do produto e fecha a janela de corrida entre dois envios iguais.
  select * into v_existing from public.inventory_movements
  where team_id = p_team_id and idempotency_key = p_idempotency_key;
  if found then return v_existing; end if;

  v_delta := case when p_movement_type in ('purchase', 'receipt', 'customer_return', 'positive_adjustment', 'other_in') then p_quantity else -p_quantity end;
  select coalesce(sum(quantity_delta), 0) into v_balance from public.inventory_movements
  where team_id = p_team_id and product_id = p_product_id;
  if not v_product.allow_negative_stock and v_balance + v_delta < 0 then
    raise exception using errcode = '23514', message = 'inventory movement would create negative stock';
  end if;

  insert into public.inventory_movements (
    team_id, product_id, movement_type, quantity, quantity_delta, unit_cost, balance_after,
    reason, reference_type, reference_id, idempotency_key, occurred_at, created_by
  ) values (
    p_team_id, p_product_id, p_movement_type, p_quantity, v_delta, p_unit_cost, v_balance + v_delta,
    btrim(coalesce(p_reason, '')), nullif(btrim(coalesce(p_reference_type, '')), ''), p_reference_id,
    p_idempotency_key, coalesce(p_occurred_at, now()), auth.uid()
  ) returning * into v_result;

  insert into public.audit_logs (team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'inventory.moved', 'inventory_movement', v_result.id::text,
    jsonb_build_object('product_id', p_product_id, 'type', p_movement_type, 'quantity_delta', v_delta));
  return v_result;
end;
$$;

create or replace function public.reverse_inventory_movement(
  p_movement_id uuid,
  p_reason text,
  p_idempotency_key uuid default gen_random_uuid()
) returns public.inventory_movements
language plpgsql security definer set search_path = public as $$
declare
  v_original public.inventory_movements;
  v_product public.products;
  v_balance numeric(14,3);
  v_result public.inventory_movements;
begin
  select * into v_original from public.inventory_movements where id = p_movement_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'inventory movement not found'; end if;
  if auth.uid() is null or not public.has_team_permission(v_original.team_id, 'crm.write') then
    raise exception using errcode = '42501', message = 'not authorized to reverse this inventory movement';
  end if;
  if btrim(coalesce(p_reason, '')) = '' then
    raise exception using errcode = '22023', message = 'inventory reversal requires a reason';
  end if;
  select * into v_result from public.inventory_movements where team_id = v_original.team_id and idempotency_key = p_idempotency_key;
  if found then return v_result; end if;
  if exists (select 1 from public.inventory_movements where reversal_of_id = v_original.id) then
    raise exception using errcode = '23505', message = 'inventory movement has already been reversed';
  end if;
  select * into v_product from public.products where id = v_original.product_id and team_id = v_original.team_id for update;
  if not found then raise exception using errcode = '23503', message = 'product must belong to the same team'; end if;
  select coalesce(sum(quantity_delta), 0) into v_balance from public.inventory_movements where team_id = v_original.team_id and product_id = v_original.product_id;
  if not v_product.allow_negative_stock and v_balance - v_original.quantity_delta < 0 then
    raise exception using errcode = '23514', message = 'inventory reversal would create negative stock';
  end if;

  insert into public.inventory_movements (
    team_id, product_id, movement_type, quantity, quantity_delta, unit_cost, balance_after,
    reason, reference_type, reference_id, reversal_of_id, idempotency_key, occurred_at, created_by
  ) values (
    v_original.team_id, v_original.product_id, 'reversal', v_original.quantity, -v_original.quantity_delta, v_original.unit_cost, v_balance - v_original.quantity_delta,
    btrim(p_reason), v_original.reference_type, v_original.reference_id, v_original.id, p_idempotency_key, now(), auth.uid()
  ) returning * into v_result;

  insert into public.audit_logs (team_id, actor_id, action, entity_type, entity_id, metadata)
  values (v_original.team_id, auth.uid(), 'inventory.reversed', 'inventory_movement', v_result.id::text,
    jsonb_build_object('reversal_of_id', v_original.id, 'product_id', v_original.product_id));
  return v_result;
end;
$$;

create or replace view public.product_stock_status
with (security_invoker = true) as
select
  p.id as product_id, p.team_id, p.name, p.sku, p.kind, p.category_id, p.is_active, p.tracks_inventory,
  p.stock_minimum, p.stock_maximum, p.unit_price, p.cost_price,
  coalesce(sum(m.quantity_delta), 0)::numeric(14,3) as stock_quantity,
  case
    when not p.is_active then 'inactive'
    when p.kind <> 'product' or not p.tracks_inventory then 'not_tracked'
    when coalesce(sum(m.quantity_delta), 0) <= 0 then 'out_of_stock'
    when coalesce(sum(m.quantity_delta), 0) <= p.stock_minimum then 'low_stock'
    else 'available'
  end as stock_status
from public.products p
left join public.inventory_movements m on m.product_id = p.id and m.team_id = p.team_id
group by p.id;

alter table public.product_categories enable row level security;
alter table public.inventory_movements enable row level security;

drop policy if exists product_categories_read on public.product_categories;
drop policy if exists product_categories_write on public.product_categories;
drop policy if exists inventory_movements_read on public.inventory_movements;
create policy product_categories_read on public.product_categories for select using (public.has_team_permission(team_id, 'crm.read'));
create policy product_categories_write on public.product_categories for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy inventory_movements_read on public.inventory_movements for select using (public.has_team_permission(team_id, 'crm.read'));

grant select, insert, update, delete on public.product_categories to authenticated;
grant select on public.inventory_movements, public.product_stock_status to authenticated;
revoke insert, update, delete on public.inventory_movements from authenticated;
revoke all on function public.validate_product_inventory_references() from public, anon, authenticated;
revoke all on function public.prevent_inventory_movement_mutation() from public, anon, authenticated;
revoke all on function public.record_inventory_movement(uuid, uuid, text, numeric, numeric, text, text, uuid, timestamptz, uuid) from public, anon;
revoke all on function public.reverse_inventory_movement(uuid, text, uuid) from public, anon;
grant execute on function public.record_inventory_movement(uuid, uuid, text, numeric, numeric, text, text, uuid, timestamptz, uuid) to authenticated;
grant execute on function public.reverse_inventory_movement(uuid, text, uuid) to authenticated;

drop trigger if exists product_categories_updated on public.product_categories;
create trigger product_categories_updated before update on public.product_categories for each row execute procedure public.set_updated_at();
drop trigger if exists products_validate_inventory_references on public.products;
create trigger products_validate_inventory_references before insert or update of team_id, category_id, service_executor_id on public.products for each row execute procedure public.validate_product_inventory_references();
drop trigger if exists inventory_movements_immutable on public.inventory_movements;
create trigger inventory_movements_immutable before update or delete on public.inventory_movements for each row execute procedure public.prevent_inventory_movement_mutation();
