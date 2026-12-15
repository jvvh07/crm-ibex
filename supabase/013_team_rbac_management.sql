-- IBEX CRM — Matriz RBAC por equipe
-- Execute após 012_team_management.sql.

create table if not exists public.team_role_permissions (
  team_id uuid not null references public.teams(id) on delete cascade,
  role public.team_role not null,
  permission text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (team_id, role, permission),
  check (permission in (
    '*', 'crm.read', 'crm.write', 'team.members.read', 'team.members.invite',
    'team.members.manage', 'team.settings.write', 'audit.read'
  ))
);

create index if not exists team_role_permissions_lookup_idx
  on public.team_role_permissions(team_id, role, permission);

-- Inicializa todas as equipes já existentes usando os padrões seguros atuais.
insert into public.team_role_permissions(team_id, role, permission)
select t.id, rp.role, rp.permission
  from public.teams t cross join public.role_permissions rp
on conflict do nothing;

-- Administrador permanece imutável e sempre tem acesso total.
insert into public.team_role_permissions(team_id, role, permission)
select id, 'admin'::public.team_role, '*' from public.teams
on conflict do nothing;

create or replace function public.has_team_permission(p_team_id uuid, p_permission text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or exists (
    select 1
      from public.team_members m
     where m.team_id = p_team_id
       and m.user_id = auth.uid()
       and m.status = 'active'
       and (
         m.role = 'admin'
         or exists (
           select 1 from public.team_role_permissions trp
            where trp.team_id = m.team_id and trp.role = m.role
              and (trp.permission = '*' or trp.permission = p_permission)
         )
       )
  );
$$;

-- Novas equipes recebem uma cópia isolada da matriz padrão.
create or replace function public.create_team(p_name text, p_slug text) returns public.teams
language plpgsql security definer set search_path = public as $$
declare new_team public.teams;
begin
  insert into public.teams(name, slug, created_by)
  values (trim(p_name), lower(trim(p_slug)), auth.uid()) returning * into new_team;
  insert into public.team_members(team_id, user_id, role, status)
  values (new_team.id, auth.uid(), 'admin', 'active');
  insert into public.team_role_permissions(team_id, role, permission)
  select new_team.id, role, permission from public.role_permissions
  on conflict do nothing;
  insert into public.team_role_permissions(team_id, role, permission)
  values (new_team.id, 'admin', '*') on conflict do nothing;
  return new_team;
end;
$$;

alter table public.team_role_permissions enable row level security;
drop policy if exists team_role_permissions_read on public.team_role_permissions;
create policy team_role_permissions_read on public.team_role_permissions for select using (
  public.has_team_permission(team_id, 'team.members.read')
);

-- Alterações são feitas exclusivamente pelo RPC para aplicar validação e auditoria.
revoke insert, update, delete on public.team_role_permissions from anon, authenticated;
grant select on public.team_role_permissions to authenticated;

-- Associação de usuários só pode mudar pelos RPCs com checagem de hierarquia.
-- Isso impede um gerente com team.members.manage de promover a si mesmo via REST.
drop policy if exists members_manage on public.team_members;
revoke insert, update, delete on public.team_members from anon, authenticated;
grant select on public.team_members to authenticated;

create or replace function public.get_team_role_permissions(p_team_id uuid)
returns table(role public.team_role, permission text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_team_permission(p_team_id, 'team.members.read') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  select trp.role, trp.permission from public.team_role_permissions trp
   where trp.team_id = p_team_id order by trp.role, trp.permission;
end;
$$;

create or replace function public.set_team_role_permission(
  p_team_id uuid,
  p_role public.team_role,
  p_permission text,
  p_enabled boolean
) returns void
language plpgsql security definer set search_path = public as $$
declare actor_role public.team_role;
begin
  select tm.role into actor_role from public.team_members tm
   where tm.team_id = p_team_id and tm.user_id = auth.uid() and tm.status = 'active';
  if (actor_role is null or actor_role <> 'admin') and not public.is_platform_admin() then
    raise exception 'only administrators may change role permissions' using errcode = '42501';
  end if;
  if p_role = 'admin' then
    raise exception 'administrator permissions are immutable' using errcode = '42501';
  end if;
  if p_permission not in (
    'crm.read', 'crm.write', 'team.members.read', 'team.members.invite',
    'team.members.manage', 'team.settings.write', 'audit.read'
  ) then
    raise exception 'unknown permission' using errcode = '22023';
  end if;

  if p_enabled then
    insert into public.team_role_permissions(team_id, role, permission)
    values (p_team_id, p_role, p_permission) on conflict do nothing;
  else
    delete from public.team_role_permissions
     where team_id = p_team_id and role = p_role and permission = p_permission;
  end if;

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'rbac.permission.updated', 'team_role', p_role::text,
          jsonb_build_object('permission', p_permission, 'enabled', p_enabled));
end;
$$;

revoke all on function public.get_team_role_permissions(uuid) from public, anon;
revoke all on function public.set_team_role_permission(uuid,public.team_role,text,boolean) from public, anon;
grant execute on function public.get_team_role_permissions(uuid) to authenticated;
grant execute on function public.set_team_role_permission(uuid,public.team_role,text,boolean) to authenticated;
