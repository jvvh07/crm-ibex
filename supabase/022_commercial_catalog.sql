-- IBEX CRM — catálogo comercial, itens de negociação e propostas versionadas.
-- Execute depois de 021_crm_core.sql. Não remove propostas existentes.

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 180),
  sku text,
  description text not null default '',
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists products_team_sku_unique on public.products(team_id, sku) where sku is not null and sku <> '';
create index if not exists products_team_active_name_idx on public.products(team_id, is_active, name);

alter table public.proposals add column if not exists deal_id uuid references public.deals(id) on delete set null;
alter table public.proposals add column if not exists version integer not null default 1 check (version > 0);
create index if not exists proposals_team_deal_updated_idx on public.proposals(team_id, deal_id, updated_at desc);

create table if not exists public.deal_items (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  deal_id uuid not null references public.deals(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  description text not null check (char_length(btrim(description)) between 1 and 500),
  quantity numeric(12,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  line_total numeric(14,2) not null default 0 check (line_total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deal_items_team_deal_idx on public.deal_items(team_id, deal_id);

create table if not exists public.proposal_items (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  description text not null check (char_length(btrim(description)) between 1 and 500),
  quantity numeric(12,3) not null default 1 check (quantity > 0),
  unit_price numeric(14,2) not null default 0 check (unit_price >= 0),
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  line_total numeric(14,2) not null default 0 check (line_total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists proposal_items_team_proposal_idx on public.proposal_items(team_id, proposal_id);

create or replace function public.validate_commercial_team_references()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'products' then return new; end if;
  if tg_table_name = 'deal_items' then
    if not exists (select 1 from public.deals where id = new.deal_id and team_id = new.team_id) then
      raise exception using errcode = '23514', message = 'deal item must belong to the same team as its deal';
    end if;
  elsif tg_table_name = 'proposal_items' then
    if not exists (select 1 from public.proposals where id = new.proposal_id and team_id = new.team_id) then
      raise exception using errcode = '23514', message = 'proposal item must belong to the same team as its proposal';
    end if;
  elsif tg_table_name = 'proposals' and new.deal_id is not null then
    if not exists (select 1 from public.deals where id = new.deal_id and team_id = new.team_id) then
      raise exception using errcode = '23514', message = 'proposal deal must belong to the same team';
    end if;
  end if;
  if tg_table_name in ('deal_items', 'proposal_items') and new.product_id is not null and not exists (
    select 1 from public.products where id = new.product_id and team_id = new.team_id
  ) then
    raise exception using errcode = '23514', message = 'commercial item product must belong to the same team';
  end if;
  return new;
end;
$$;

create or replace function public.set_commercial_line_total()
returns trigger language plpgsql as $$
begin
  new.line_total := round(new.quantity * new.unit_price * (1 - new.discount_percent / 100), 2);
  return new;
end;
$$;

create or replace function public.recalculate_commercial_parent_total()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_parent uuid; v_total numeric(14,2);
begin
  if tg_table_name = 'deal_items' then
    if tg_op = 'DELETE' then v_parent := old.deal_id; else v_parent := new.deal_id; end if;
    select coalesce(sum(line_total), 0) into v_total from public.deal_items where deal_id = v_parent;
    update public.deals set amount = v_total, updated_at = now() where id = v_parent;
  else
    if tg_op = 'DELETE' then v_parent := old.proposal_id; else v_parent := new.proposal_id; end if;
    select coalesce(sum(line_total), 0) into v_total from public.proposal_items where proposal_id = v_parent;
    update public.proposals set value = v_total, version = case when tg_op = 'UPDATE' then version + 1 else version end, updated_at = now() where id = v_parent;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$ begin
  alter table public.products enable row level security;
  alter table public.deal_items enable row level security;
  alter table public.proposal_items enable row level security;
end $$;
drop policy if exists products_read on public.products; drop policy if exists products_write on public.products;
drop policy if exists deal_items_read on public.deal_items; drop policy if exists deal_items_write on public.deal_items;
drop policy if exists proposal_items_read on public.proposal_items; drop policy if exists proposal_items_write on public.proposal_items;
create policy products_read on public.products for select using (public.has_team_permission(team_id, 'crm.read'));
create policy products_write on public.products for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy deal_items_read on public.deal_items for select using (public.has_team_permission(team_id, 'crm.read'));
create policy deal_items_write on public.deal_items for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy proposal_items_read on public.proposal_items for select using (public.has_team_permission(team_id, 'crm.read'));
create policy proposal_items_write on public.proposal_items for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));

grant select, insert, update, delete on public.products, public.deal_items, public.proposal_items to authenticated;
revoke all on function public.validate_commercial_team_references() from public, anon, authenticated;
revoke all on function public.set_commercial_line_total() from public, anon, authenticated;
revoke all on function public.recalculate_commercial_parent_total() from public, anon, authenticated;

drop trigger if exists products_updated on public.products;
create trigger products_updated before update on public.products for each row execute procedure public.set_updated_at();
drop trigger if exists deal_items_updated on public.deal_items;
create trigger deal_items_updated before update on public.deal_items for each row execute procedure public.set_updated_at();
drop trigger if exists proposal_items_updated on public.proposal_items;
create trigger proposal_items_updated before update on public.proposal_items for each row execute procedure public.set_updated_at();
drop trigger if exists proposals_validate_commercial_team on public.proposals;
create trigger proposals_validate_commercial_team before insert or update of team_id, deal_id on public.proposals for each row execute procedure public.validate_commercial_team_references();
drop trigger if exists deal_items_validate_team on public.deal_items;
create trigger deal_items_validate_team before insert or update on public.deal_items for each row execute procedure public.validate_commercial_team_references();
drop trigger if exists proposal_items_validate_team on public.proposal_items;
create trigger proposal_items_validate_team before insert or update on public.proposal_items for each row execute procedure public.validate_commercial_team_references();
drop trigger if exists deal_items_total on public.deal_items;
create trigger deal_items_total before insert or update of quantity, unit_price, discount_percent on public.deal_items for each row execute procedure public.set_commercial_line_total();
drop trigger if exists proposal_items_total on public.proposal_items;
create trigger proposal_items_total before insert or update of quantity, unit_price, discount_percent on public.proposal_items for each row execute procedure public.set_commercial_line_total();
drop trigger if exists deal_items_recalculate_parent on public.deal_items;
create trigger deal_items_recalculate_parent after insert or update or delete on public.deal_items for each row execute procedure public.recalculate_commercial_parent_total();
drop trigger if exists proposal_items_recalculate_parent on public.proposal_items;
create trigger proposal_items_recalculate_parent after insert or update or delete on public.proposal_items for each row execute procedure public.recalculate_commercial_parent_total();
