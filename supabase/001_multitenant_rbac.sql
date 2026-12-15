-- IBEX CRM / Supabase: schema inicial multi-tenant, RBAC e RLS.
-- Execute no SQL Editor do Supabase como uma única migration.
-- A service_role NÃO deve ser exposta no frontend.

create extension if not exists pgcrypto;

-- PostgreSQL não aceita CREATE TYPE IF NOT EXISTS em todas as versões.
-- Os blocos tornam a migration segura se for colada novamente no SQL Editor.
do $$ begin
  create type public.team_role as enum ('admin', 'manager', 'member');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.member_status as enum ('active', 'invited', 'suspended');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.invitation_status as enum ('pending', 'accepted', 'revoked', 'expired');
exception when duplicate_object then null; end $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  avatar_url text,
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.team_role not null default 'member',
  status public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  email text not null check (email = lower(email)),
  role public.team_role not null default 'member',
  token uuid not null unique default gen_random_uuid(),
  status public.invitation_status not null default 'pending',
  invited_by uuid not null references public.profiles(id) on delete restrict,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  unique (team_id, email, status)
);

create table public.role_permissions (
  role public.team_role not null,
  permission text not null,
  primary key (role, permission)
);
insert into public.role_permissions (role, permission) values
 ('admin', '*'),
 ('manager', 'crm.read'), ('manager', 'crm.write'), ('manager', 'team.members.invite'), ('manager', 'team.members.read'), ('manager', 'audit.read'),
 ('member', 'crm.read'), ('member', 'crm.write')
on conflict do nothing;

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  first_name text, last_name text, full_name text not null default '', role text,
  email text, phone text, company text, segment text, deal_value numeric(14,2) not null default 0 check (deal_value >= 0),
  stage text not null default 'new', source text, closing_date date, notes text,
  heat_score smallint check (heat_score between 0 and 100), owner_id uuid references public.profiles(id) on delete set null,
  tags jsonb not null default '[]'::jsonb, is_archived boolean not null default false,
  is_starred boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index leads_team_stage_idx on public.leads(team_id, stage);
create index leads_team_updated_idx on public.leads(team_id, updated_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  title text not null, company text, type text not null default 'follow_up', status text not null default 'pending',
  priority text not null default 'medium', due_at timestamptz, owner_id uuid references public.profiles(id) on delete set null,
  notes text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index tasks_team_due_idx on public.tasks(team_id, due_at);

create table public.automations (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id) on delete cascade,
  title text not null, active boolean not null default false, steps jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.team_settings (
  team_id uuid not null references public.teams(id) on delete cascade,
  key text not null, value jsonb not null, updated_at timestamptz not null default now(), primary key(team_id, key)
);
create table public.audit_logs (
  id bigint generated always as identity primary key, team_id uuid references public.teams(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null, action text not null, entity_type text not null,
  entity_id text, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index audit_logs_team_created_idx on public.audit_logs(team_id, created_at desc);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', '')) on conflict (id) do nothing; return new; end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
-- Usuários criados antes desta migration não disparam o trigger retroativamente.
insert into public.profiles (id, full_name)
select id, coalesce(raw_user_meta_data->>'full_name', '') from auth.users
on conflict (id) do nothing;

create or replace function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;
create trigger profiles_updated before update on public.profiles for each row execute procedure public.set_updated_at();
create trigger teams_updated before update on public.teams for each row execute procedure public.set_updated_at();
create trigger leads_updated before update on public.leads for each row execute procedure public.set_updated_at();
create trigger tasks_updated before update on public.tasks for each row execute procedure public.set_updated_at();
create trigger automations_updated before update on public.automations for each row execute procedure public.set_updated_at();

create or replace function public.is_team_member(p_team_id uuid) returns boolean language sql stable security definer set search_path = public as $$
 select exists (select 1 from public.team_members where team_id = p_team_id and user_id = auth.uid() and status = 'active'); $$;
create or replace function public.shares_active_team(p_user_id uuid) returns boolean language sql stable security definer set search_path = public as $$
 select exists (select 1 from public.team_members mine join public.team_members theirs on theirs.team_id = mine.team_id
   where mine.user_id = auth.uid() and mine.status = 'active' and theirs.user_id = p_user_id and theirs.status = 'active'); $$;
create or replace function public.is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
 select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false); $$;
create or replace function public.has_team_permission(p_team_id uuid, p_permission text) returns boolean language sql stable security definer set search_path = public as $$
 select coalesce((select p.is_platform_admin from public.profiles p where p.id = auth.uid()), false) or exists (
   select 1 from public.team_members m join public.role_permissions rp on rp.role = m.role
   where m.team_id = p_team_id and m.user_id = auth.uid() and m.status = 'active' and (rp.permission = '*' or rp.permission = p_permission)); $$;

create or replace function public.create_team_invitation(p_team_id uuid, p_email text, p_role public.team_role default 'member') returns public.team_invitations
language plpgsql security definer set search_path = public as $$ declare invitation public.team_invitations; begin
 if not public.has_team_permission(p_team_id, 'team.members.invite') then raise exception 'not authorized'; end if;
 insert into public.team_invitations(team_id,email,role,invited_by) values(p_team_id,lower(trim(p_email)),p_role,auth.uid())
 on conflict (team_id,email,status) do update set role=excluded.role, invited_by=excluded.invited_by, expires_at=now()+interval '7 days'
 returning * into invitation; return invitation; end; $$;

-- O primeiro administrador é criado de forma atômica; não permita que o
-- navegador insira uma associação inicial sem essa função.
create or replace function public.create_team(p_name text, p_slug text) returns public.teams
language plpgsql security definer set search_path = public as $$ declare new_team public.teams; begin
 insert into public.teams(name, slug, created_by) values (trim(p_name), lower(trim(p_slug)), auth.uid()) returning * into new_team;
 insert into public.team_members(team_id, user_id, role, status) values (new_team.id, auth.uid(), 'admin', 'active');
 return new_team; end; $$;

create or replace function public.accept_team_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$ declare invitation public.team_invitations; begin
 select * into invitation from public.team_invitations where token=p_token and status='pending' and expires_at > now() and lower(email)=lower(coalesce(auth.jwt()->>'email','')) for update;
 if not found then raise exception 'invitation invalid or expired'; end if;
 insert into public.team_members(team_id,user_id,role,status) values(invitation.team_id,auth.uid(),invitation.role,'active') on conflict(team_id,user_id) do update set role=excluded.role,status='active';
 update public.team_invitations set status='accepted' where id=invitation.id; return invitation.team_id; end; $$;

alter table public.profiles enable row level security; alter table public.teams enable row level security; alter table public.team_members enable row level security;
alter table public.team_invitations enable row level security; alter table public.leads enable row level security; alter table public.tasks enable row level security;
alter table public.automations enable row level security; alter table public.team_settings enable row level security; alter table public.audit_logs enable row level security;
create policy profiles_self_read on public.profiles for select using (id = auth.uid() or public.is_platform_admin());
create policy profiles_team_member_read on public.profiles for select using (public.shares_active_team(id));
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid() and is_platform_admin = (select me.is_platform_admin from public.profiles me where me.id = auth.uid()));
create policy teams_read on public.teams for select using (public.is_team_member(id));
create policy teams_create on public.teams for insert with check (created_by = auth.uid());
create policy teams_update on public.teams for update using (public.has_team_permission(id, 'team.settings.write'));
create policy members_read on public.team_members for select using (public.has_team_permission(team_id, 'team.members.read'));
create policy members_manage on public.team_members for all using (public.has_team_permission(team_id, 'team.members.manage')) with check (public.has_team_permission(team_id, 'team.members.manage'));
create policy invitations_read on public.team_invitations for select using (public.has_team_permission(team_id, 'team.members.read') or lower(email) = lower(coalesce(auth.jwt()->>'email','')));
create policy leads_read on public.leads for select using (public.has_team_permission(team_id, 'crm.read'));
create policy leads_create on public.leads for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy leads_update on public.leads for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy leads_delete on public.leads for delete using (public.has_team_permission(team_id, 'crm.write'));
create policy tasks_read on public.tasks for select using (public.has_team_permission(team_id, 'crm.read'));
create policy tasks_create on public.tasks for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy tasks_update on public.tasks for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy tasks_delete on public.tasks for delete using (public.has_team_permission(team_id, 'crm.write'));
create policy automations_read on public.automations for select using (public.has_team_permission(team_id, 'crm.read'));
create policy automations_create on public.automations for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_update on public.automations for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_delete on public.automations for delete using (public.has_team_permission(team_id, 'crm.write'));
create policy settings_read on public.team_settings for select using (public.has_team_permission(team_id, 'crm.read'));
create policy settings_write on public.team_settings for all using (public.has_team_permission(team_id, 'team.settings.write')) with check (public.has_team_permission(team_id, 'team.settings.write'));
create policy audit_admin_read on public.audit_logs for select using (public.has_team_permission(team_id, 'audit.read'));
