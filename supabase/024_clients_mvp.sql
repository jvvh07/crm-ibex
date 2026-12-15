-- IBEX CRM — Central de Clientes (MVP)
-- Artefato local: não executar automaticamente. Requer revisão/aplicação manual no Supabase.
-- Depende de 001_multitenant_rbac.sql, 005_production_hardening.sql e 021_crm_core.sql.

create table if not exists public.client_folders (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '',
  color text not null default '#6366f1' check (char_length(color) between 4 and 32),
  position integer not null default 0 check (position >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  source_lead_id uuid references public.leads(id) on delete set null,
  folder_id uuid references public.client_folders(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 180),
  company text not null default '',
  email text,
  phone text,
  cnpj text,
  website text,
  address text,
  notes text not null default '',
  owner_id uuid references public.profiles(id) on delete set null,
  value numeric(14,2) not null default 0 check (value >= 0),
  status text not null default 'active' check (status in ('active', 'inactive', 'onboarding')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists clients_team_source_lead_unique
  on public.clients(team_id, source_lead_id)
  where source_lead_id is not null;
create index if not exists client_folders_team_position_idx
  on public.client_folders(team_id, position, created_at);
create index if not exists clients_team_folder_updated_idx
  on public.clients(team_id, folder_id, updated_at desc);
create index if not exists clients_team_email_idx
  on public.clients(team_id, lower(email)) where email is not null and email <> '';
create index if not exists clients_team_phone_idx
  on public.clients(team_id, regexp_replace(phone, '[^0-9]', '', 'g')) where phone is not null and phone <> '';
create index if not exists clients_team_cnpj_idx
  on public.clients(team_id, regexp_replace(cnpj, '[^0-9]', '', 'g')) where cnpj is not null and cnpj <> '';

create or replace function public.validate_client_team_references()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'clients' then
    if new.source_lead_id is not null and not exists (
      select 1 from public.leads where id = new.source_lead_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'client source lead must belong to the same team';
    end if;
    if new.folder_id is not null and not exists (
      select 1 from public.client_folders where id = new.folder_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'client folder must belong to the same team';
    end if;
    if new.owner_id is not null and not exists (
      select 1 from public.team_members where team_id = new.team_id and user_id = new.owner_id and status = 'active'
    ) then
      raise exception using errcode = '23514', message = 'client owner must be an active member of the same team';
    end if;
  elsif tg_table_name = 'client_folders' and new.created_by is not null and not exists (
    select 1 from public.team_members where team_id = new.team_id and user_id = new.created_by and status = 'active'
  ) then
    raise exception using errcode = '23514', message = 'client folder author must be an active member of the same team';
  end if;
  return new;
end;
$$;

alter table public.client_folders enable row level security;
alter table public.clients enable row level security;

drop policy if exists client_folders_read on public.client_folders;
drop policy if exists client_folders_write on public.client_folders;
drop policy if exists clients_read on public.clients;
drop policy if exists clients_write on public.clients;
create policy client_folders_read on public.client_folders
  for select using (public.has_team_permission(team_id, 'crm.read'));
create policy client_folders_write on public.client_folders
  for all using (public.has_team_permission(team_id, 'crm.write'))
  with check (public.has_team_permission(team_id, 'crm.write'));
create policy clients_read on public.clients
  for select using (public.has_team_permission(team_id, 'crm.read'));
create policy clients_write on public.clients
  for all using (public.has_team_permission(team_id, 'crm.write'))
  with check (public.has_team_permission(team_id, 'crm.write'));

grant select, insert, update, delete on public.client_folders, public.clients to authenticated;
revoke all on function public.validate_client_team_references() from public, anon, authenticated;

drop trigger if exists client_folders_updated on public.client_folders;
create trigger client_folders_updated before update on public.client_folders
  for each row execute procedure public.set_updated_at();
drop trigger if exists clients_updated on public.clients;
create trigger clients_updated before update on public.clients
  for each row execute procedure public.set_updated_at();
drop trigger if exists client_folders_validate_team_references on public.client_folders;
create trigger client_folders_validate_team_references before insert or update on public.client_folders
  for each row execute procedure public.validate_client_team_references();
drop trigger if exists clients_validate_team_references on public.clients;
create trigger clients_validate_team_references before insert or update on public.clients
  for each row execute procedure public.validate_client_team_references();
