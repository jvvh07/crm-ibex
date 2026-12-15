-- IBEX CRM — metas comerciais e visões salvas por equipe.
-- Execute depois de 022_commercial_catalog.sql.

create table if not exists public.sales_goals (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete set null,
  period_start date not null,
  period_end date not null,
  target_amount numeric(14,2) not null check (target_amount >= 0),
  label text not null default 'Meta comercial' check (char_length(btrim(label)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_goals_period_valid check (period_end >= period_start)
);
create index if not exists sales_goals_team_period_idx on public.sales_goals(team_id, period_start, period_end);

create table if not exists public.saved_crm_views (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  scope text not null check (scope in ('pipeline', 'leads', 'deals', 'analytics')),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  is_shared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists saved_crm_views_owner_scope_name_unique on public.saved_crm_views(team_id, created_by, scope, lower(name));
create index if not exists saved_crm_views_team_scope_idx on public.saved_crm_views(team_id, scope, updated_at desc);

-- A referência é opcional: tarefas existentes continuam usando somente lead_id.
alter table public.tasks add column if not exists deal_id uuid references public.deals(id) on delete set null;
create index if not exists tasks_team_deal_due_idx on public.tasks(team_id, deal_id, due_at);

create or replace function public.validate_task_deal_reference()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.deal_id is not null and not exists (
    select 1 from public.deals where id = new.deal_id and team_id = new.team_id
  ) then
    raise exception using errcode = '23514', message = 'task deal must belong to the same team';
  end if;
  return new;
end;
$$;

create or replace function public.validate_sales_management_references()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null and not exists (
    select 1 from public.team_members where team_id = new.team_id and user_id = new.owner_id and status = 'active'
  ) then
    raise exception using errcode = '23514', message = 'goal owner must be an active member of the same team';
  end if;
  return new;
end;
$$;

alter table public.sales_goals enable row level security;
alter table public.saved_crm_views enable row level security;
drop policy if exists sales_goals_read on public.sales_goals; drop policy if exists sales_goals_write on public.sales_goals;
drop policy if exists saved_crm_views_read on public.saved_crm_views; drop policy if exists saved_crm_views_write on public.saved_crm_views;
create policy sales_goals_read on public.sales_goals for select using (public.has_team_permission(team_id, 'crm.read'));
create policy sales_goals_write on public.sales_goals for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy saved_crm_views_read on public.saved_crm_views for select using (public.has_team_permission(team_id, 'crm.read') and (is_shared or created_by = auth.uid()));
create policy saved_crm_views_write on public.saved_crm_views for all using (created_by = auth.uid() and public.has_team_permission(team_id, 'crm.write')) with check (created_by = auth.uid() and public.has_team_permission(team_id, 'crm.write'));
grant select, insert, update, delete on public.sales_goals, public.saved_crm_views to authenticated;
revoke all on function public.validate_sales_management_references() from public, anon, authenticated;
revoke all on function public.validate_task_deal_reference() from public, anon, authenticated;

drop trigger if exists sales_goals_updated on public.sales_goals;
create trigger sales_goals_updated before update on public.sales_goals for each row execute procedure public.set_updated_at();
drop trigger if exists saved_crm_views_updated on public.saved_crm_views;
create trigger saved_crm_views_updated before update on public.saved_crm_views for each row execute procedure public.set_updated_at();
drop trigger if exists sales_goals_validate_team on public.sales_goals;
create trigger sales_goals_validate_team before insert or update on public.sales_goals for each row execute procedure public.validate_sales_management_references();
drop trigger if exists tasks_validate_deal_reference on public.tasks;
create trigger tasks_validate_deal_reference before insert or update of team_id, deal_id on public.tasks for each row execute procedure public.validate_task_deal_reference();
