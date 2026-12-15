-- IBEX CRM — hardening de exclusões e limpeza administrativa
-- Execute após 015_settings_persistence.sql.

-- Separa escrita cotidiana de exclusão e limpeza em massa.
alter table public.team_role_permissions
  drop constraint if exists team_role_permissions_permission_check;
alter table public.team_role_permissions
  add constraint team_role_permissions_permission_check check (permission in (
    '*', 'crm.read', 'crm.write', 'crm.delete', 'crm.bulk_delete',
    'team.members.read', 'team.members.invite', 'team.members.manage',
    'team.settings.write', 'audit.read'
  ));

insert into public.role_permissions(role, permission)
values ('manager', 'crm.delete') on conflict do nothing;

insert into public.team_role_permissions(team_id, role, permission)
select id, 'manager'::public.team_role, 'crm.delete' from public.teams
on conflict do nothing;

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
    'crm.read', 'crm.write', 'crm.delete', 'crm.bulk_delete',
    'team.members.read', 'team.members.invite', 'team.members.manage',
    'team.settings.write', 'audit.read'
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

drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete
  using (public.has_team_permission(team_id, 'crm.delete'));
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete
  using (public.has_team_permission(team_id, 'crm.delete'));
drop policy if exists automations_delete on public.automations;
create policy automations_delete on public.automations for delete
  using (public.has_team_permission(team_id, 'crm.delete'));

create or replace function public.purge_team_crm_data(
  p_team_id uuid,
  p_scope text default 'sales'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_leads integer := 0;
  v_tasks integer := 0;
  v_automations integer := 0;
  v_inbox integer := 0;
begin
  if not public.has_team_permission(p_team_id, 'crm.bulk_delete') then
    raise exception 'bulk deletion requires administrator permission' using errcode = '42501';
  end if;
  if p_scope not in ('sales', 'all') then
    raise exception 'invalid purge scope' using errcode = '22023';
  end if;

  select count(*) into v_leads from public.leads where team_id = p_team_id;
  select count(*) into v_tasks from public.tasks where team_id = p_team_id;

  delete from public.tasks where team_id = p_team_id;
  delete from public.leads where team_id = p_team_id;

  if p_scope = 'all' then
    select count(*) into v_automations from public.automations where team_id = p_team_id;
    select count(*) into v_inbox from public.inbox_threads where team_id = p_team_id;
    delete from public.email_delivery_logs where team_id = p_team_id;
    delete from public.inbox_threads where team_id = p_team_id;
    delete from public.inbox_addresses where team_id = p_team_id;
    delete from public.chat_messages where team_id = p_team_id;
    delete from public.notifications where team_id = p_team_id;
    delete from public.automations where team_id = p_team_id;
    delete from public.team_settings where team_id = p_team_id;
  end if;

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'crm.data.purged', 'team', p_team_id::text,
          jsonb_build_object('scope', p_scope, 'leads', v_leads, 'tasks', v_tasks,
                            'automations', v_automations, 'inbox_threads', v_inbox));

  return jsonb_build_object('scope', p_scope, 'leads', v_leads, 'tasks', v_tasks,
                            'automations', v_automations, 'inbox_threads', v_inbox);
end;
$$;

revoke all on function public.purge_team_crm_data(uuid,text) from public, anon;
grant execute on function public.purge_team_crm_data(uuid,text) to authenticated;
