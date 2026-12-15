-- Correção de RLS para projetos que já executaram 001.
-- Impede DELETE por perfis com permissão apenas de leitura.

create or replace function public.is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
 select coalesce((select is_platform_admin from public.profiles where id = auth.uid()), false); $$;

drop policy if exists profiles_self_read on public.profiles;
create policy profiles_self_read on public.profiles for select using (id = auth.uid() or public.is_platform_admin());

drop policy if exists crm_leads on public.leads; drop policy if exists leads_read on public.leads; drop policy if exists leads_create on public.leads; drop policy if exists leads_update on public.leads; drop policy if exists leads_delete on public.leads;
create policy leads_read on public.leads for select using (public.has_team_permission(team_id, 'crm.read'));
create policy leads_create on public.leads for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy leads_update on public.leads for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy leads_delete on public.leads for delete using (public.has_team_permission(team_id, 'crm.write'));

drop policy if exists crm_tasks on public.tasks; drop policy if exists tasks_read on public.tasks; drop policy if exists tasks_create on public.tasks; drop policy if exists tasks_update on public.tasks; drop policy if exists tasks_delete on public.tasks;
create policy tasks_read on public.tasks for select using (public.has_team_permission(team_id, 'crm.read'));
create policy tasks_create on public.tasks for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy tasks_update on public.tasks for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy tasks_delete on public.tasks for delete using (public.has_team_permission(team_id, 'crm.write'));

drop policy if exists crm_automations on public.automations; drop policy if exists automations_read on public.automations; drop policy if exists automations_create on public.automations; drop policy if exists automations_update on public.automations; drop policy if exists automations_delete on public.automations;
create policy automations_read on public.automations for select using (public.has_team_permission(team_id, 'crm.read'));
create policy automations_create on public.automations for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_update on public.automations for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_delete on public.automations for delete using (public.has_team_permission(team_id, 'crm.write'));

drop policy if exists settings_access on public.team_settings; drop policy if exists settings_read on public.team_settings; drop policy if exists settings_write on public.team_settings;
create policy settings_read on public.team_settings for select using (public.has_team_permission(team_id, 'crm.read'));
create policy settings_write on public.team_settings for all using (public.has_team_permission(team_id, 'team.settings.write')) with check (public.has_team_permission(team_id, 'team.settings.write'));
