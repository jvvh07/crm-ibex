-- IBEX CRM — automações avançadas: definição de grafo e histórico.
-- Execute após 001, 002 e 003.

alter table public.automations add column if not exists definition jsonb not null default '{"nodes":[],"edges":[]}'::jsonb;
alter table public.automations add column if not exists trigger_config jsonb not null default '{}'::jsonb;
alter table public.automations add column if not exists version integer not null default 1;

-- Consultas frequentes do CRM: o primeiro campo preserva o isolamento
-- multi-tenant e os seguintes atendem filtros/ordenações da interface.
create index if not exists leads_team_stage_updated_idx on public.leads(team_id, stage, updated_at desc);
create index if not exists leads_team_owner_updated_idx on public.leads(team_id, owner_id, updated_at desc);
create index if not exists tasks_team_status_due_idx on public.tasks(team_id, status, due_at);
create index if not exists tasks_team_owner_due_idx on public.tasks(team_id, owner_id, due_at);
create index if not exists automations_team_active_updated_idx on public.automations(team_id, active, updated_at desc);

-- Mantém fluxos legados (steps) utilizáveis no novo formato.
update public.automations
set definition = jsonb_build_object('nodes', coalesce(steps, '[]'::jsonb), 'edges', '[]'::jsonb)
where definition = '{"nodes":[],"edges":[]}'::jsonb and jsonb_array_length(coalesce(steps, '[]'::jsonb)) > 0;

create table if not exists public.automation_execution_logs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  node_id text,
  status text not null check (status in ('pending','running','waiting','success','error','skipped')),
  message text,
  payload jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists automation_execution_logs_team_idx on public.automation_execution_logs(team_id, started_at desc);
create index if not exists automation_execution_logs_automation_idx on public.automation_execution_logs(automation_id, started_at desc);

-- Fila persistente de delays. A interface grava somente o agendamento; um
-- worker/Edge Function chamado por Supabase Cron retoma os jobs vencidos.
create table if not exists public.automation_delayed_jobs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  node_id text not null,
  resume_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','processing','completed','failed','cancelled')),
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0 check (attempts >= 0),
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists automation_delayed_jobs_due_idx on public.automation_delayed_jobs(status, resume_at) where status = 'pending';
create index if not exists automation_delayed_jobs_team_idx on public.automation_delayed_jobs(team_id, created_at desc);

alter table public.automation_execution_logs enable row level security;
alter table public.automation_delayed_jobs enable row level security;
-- Reafirma as políticas do recurso crítico, inclusive em bases onde uma
-- migration anterior tenha sido aplicada parcialmente.
drop policy if exists automations_read on public.automations;
drop policy if exists automations_create on public.automations;
drop policy if exists automations_update on public.automations;
drop policy if exists automations_delete on public.automations;
create policy automations_read on public.automations for select using (public.has_team_permission(team_id, 'crm.read'));
create policy automations_create on public.automations for insert with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_update on public.automations for update using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy automations_delete on public.automations for delete using (public.has_team_permission(team_id, 'crm.write'));

drop policy if exists automation_logs_read on public.automation_execution_logs;
drop policy if exists automation_logs_write on public.automation_execution_logs;
create policy automation_logs_read on public.automation_execution_logs for select using (public.has_team_permission(team_id, 'crm.read'));
create policy automation_logs_write on public.automation_execution_logs for insert with check (public.has_team_permission(team_id, 'crm.write'));
drop policy if exists automation_delays_read on public.automation_delayed_jobs;
drop policy if exists automation_delays_create on public.automation_delayed_jobs;
create policy automation_delays_read on public.automation_delayed_jobs for select using (public.has_team_permission(team_id, 'crm.read'));
create policy automation_delays_create on public.automation_delayed_jobs for insert with check (public.has_team_permission(team_id, 'crm.write'));

create or replace function public.log_automation_execution(
  p_automation_id uuid, p_lead_id uuid, p_node_id text, p_status text, p_message text default null, p_payload jsonb default '{}'::jsonb
) returns public.automation_execution_logs
language plpgsql security definer set search_path = public as $$
declare log_row public.automation_execution_logs; declare automation_row public.automations;
begin
  select * into automation_row from public.automations where id = p_automation_id;
  if not found or not public.has_team_permission(automation_row.team_id, 'crm.write') then raise exception 'not authorized'; end if;
  insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
  values(automation_row.team_id,p_automation_id,p_lead_id,p_node_id,p_status,p_message,coalesce(p_payload,'{}'::jsonb),case when p_status in ('success','error','skipped') then now() else null end)
  returning * into log_row;
  return log_row;
end; $$;

create or replace function public.enqueue_automation_delay(
  p_automation_id uuid, p_lead_id uuid, p_node_id text, p_resume_at timestamptz, p_payload jsonb default '{}'::jsonb
) returns public.automation_delayed_jobs
language plpgsql security definer set search_path = public as $$
declare job public.automation_delayed_jobs; declare automation_row public.automations;
begin
  select * into automation_row from public.automations where id = p_automation_id;
  if not found or not public.has_team_permission(automation_row.team_id, 'crm.write') then raise exception 'not authorized'; end if;
  if p_resume_at <= now() then raise exception 'resume_at must be in the future'; end if;
  insert into public.automation_delayed_jobs(team_id, automation_id, lead_id, node_id, resume_at, payload)
  values (automation_row.team_id, p_automation_id, p_lead_id, p_node_id, p_resume_at, coalesce(p_payload, '{}'::jsonb))
  returning * into job;
  return job;
end; $$;

-- Exclusiva do worker com service_role: bloqueia cada job para impedir que
-- duas execuções concorrentes retomem o mesmo fluxo.
create or replace function public.claim_due_automation_jobs(p_limit integer default 25)
returns setof public.automation_delayed_jobs
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() <> 'service_role' then raise exception 'worker authorization required'; end if;
  return query
  with due as (
    select id from public.automation_delayed_jobs
    where status = 'pending' and resume_at <= now()
    order by resume_at asc
    for update skip locked
    limit greatest(1, least(p_limit, 100))
  )
  update public.automation_delayed_jobs j
  set status = 'processing', locked_at = now(), attempts = attempts + 1
  from due where j.id = due.id
  returning j.*;
end; $$;

revoke all on function public.log_automation_execution(uuid, uuid, text, text, text, jsonb) from public;
revoke all on function public.enqueue_automation_delay(uuid, uuid, text, timestamptz, jsonb) from public;
revoke all on function public.claim_due_automation_jobs(integer) from public;
grant execute on function public.log_automation_execution(uuid, uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.enqueue_automation_delay(uuid, uuid, text, timestamptz, jsonb) to authenticated;

alter table public.automation_execution_logs replica identity full;
do $$ begin alter publication supabase_realtime add table public.automation_execution_logs; exception when duplicate_object then null; end $$;
