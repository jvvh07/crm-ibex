-- IBEX CRM — visão administrativa e observabilidade do tenant
-- Execute após 013_team_rbac_management.sql.

create or replace function public.get_team_admin_overview(p_team_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_team_permission(p_team_id, 'audit.read') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'members_total', (select count(*) from public.team_members where team_id = p_team_id),
    'members_active', (select count(*) from public.team_members where team_id = p_team_id and status = 'active'),
    'invitations_pending', (select count(*) from public.team_invitations where team_id = p_team_id and status = 'pending' and expires_at > now()),
    'leads_total', (select count(*) from public.leads where team_id = p_team_id and not is_archived),
    'leads_last_30d', (select count(*) from public.leads where team_id = p_team_id and created_at >= now() - interval '30 days' and not is_archived),
    'tasks_pending', (select count(*) from public.tasks where team_id = p_team_id and status not in ('done','completed','cancelled')),
    'tasks_overdue', (select count(*) from public.tasks where team_id = p_team_id and status not in ('done','completed','cancelled') and due_at < now()),
    'automations_active', (select count(*) from public.automations where team_id = p_team_id and active),
    'automation_errors_24h', (select count(*) from public.automation_execution_logs where team_id = p_team_id and status = 'error' and started_at >= now() - interval '24 hours'),
    'automation_jobs_waiting', (select count(*) from public.automation_delayed_jobs where team_id = p_team_id and status in ('pending','processing')),
    'inbox_threads', (select count(*) from public.inbox_threads where team_id = p_team_id),
    'email_failures_7d', (select count(*) from public.email_delivery_logs where team_id = p_team_id and status in ('failed','bounced') and created_at >= now() - interval '7 days'),
    'audit_events_24h', (select count(*) from public.audit_logs where team_id = p_team_id and created_at >= now() - interval '24 hours'),
    'generated_at', now()
  );
end;
$$;

revoke all on function public.get_team_admin_overview(uuid) from public, anon;
grant execute on function public.get_team_admin_overview(uuid) to authenticated;
