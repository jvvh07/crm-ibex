-- IBEX CRM — fundação segura do MVP.
-- Execute depois de 006_integrations_cnpja_resend.sql.
--
-- Objetivos:
--   1. impedir que clientes alterem a matriz global de permissões;
--   2. limitar tabelas internas às operações realmente usadas pelo frontend;
--   3. rejeitar referências que misturem dados de equipes diferentes;
--   4. registrar mudanças nas entidades comerciais principais.

-- ---------------------------------------------------------------------------
-- RBAC: a matriz é configuração global da aplicação, não dado editável pelo
-- navegador. Funções SECURITY DEFINER continuam conseguindo consultá-la.
-- ---------------------------------------------------------------------------

alter table public.role_permissions enable row level security;

revoke all on table public.role_permissions from public, anon, authenticated;
grant select, insert, update, delete on table public.role_permissions to service_role;

-- Tabelas cuja escrita deve acontecer por trigger/RPC/Edge Function. As RLS
-- continuam ativas; os grants abaixo adicionam uma segunda camada de defesa.
revoke insert, delete on table public.notifications from anon, authenticated;
revoke insert, update, delete on table public.chat_messages from anon, authenticated;
revoke insert, update, delete on table public.lead_transfers from anon, authenticated;
revoke insert, update, delete on table public.audit_logs from anon, authenticated;

grant select on table public.notifications to authenticated;
grant update (read_at) on table public.notifications to authenticated;
grant select on table public.chat_messages to authenticated;
grant select on table public.lead_transfers to authenticated;
grant select on table public.audit_logs to authenticated;

-- Logs de entrega são imutáveis pelo cliente depois de criados.
revoke update, delete on table public.email_delivery_logs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Integridade multi-tenant.
-- UUIDs relacionados precisam pertencer ao mesmo team_id do registro gravado.
-- As validações ficam no banco e protegem inclusive novos clientes da API.
-- ---------------------------------------------------------------------------

create or replace function public.validate_crm_team_references()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_table_name = 'leads' then
    if new.owner_id is not null and not exists (
      select 1 from public.team_members
      where team_id = new.team_id and user_id = new.owner_id and status = 'active'
    ) then
      raise exception using errcode = '23514', message = 'lead owner must be an active member of the same team';
    end if;

  elsif tg_table_name = 'tasks' then
    if new.lead_id is not null and not exists (
      select 1 from public.leads where id = new.lead_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'task lead must belong to the same team';
    end if;
    if new.owner_id is not null and not exists (
      select 1 from public.team_members
      where team_id = new.team_id and user_id = new.owner_id and status = 'active'
    ) then
      raise exception using errcode = '23514', message = 'task owner must be an active member of the same team';
    end if;

  elsif tg_table_name = 'email_delivery_logs' then
    if new.lead_id is not null and not exists (
      select 1 from public.leads where id = new.lead_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'email lead must belong to the same team';
    end if;

  elsif tg_table_name in ('automation_execution_logs', 'automation_delayed_jobs') then
    if not exists (
      select 1 from public.automations where id = new.automation_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'automation must belong to the same team';
    end if;
    if new.lead_id is not null and not exists (
      select 1 from public.leads where id = new.lead_id and team_id = new.team_id
    ) then
      raise exception using errcode = '23514', message = 'automation lead must belong to the same team';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_crm_team_references() from public, anon, authenticated;

drop trigger if exists leads_validate_team_references on public.leads;
create trigger leads_validate_team_references
before insert or update of team_id, owner_id on public.leads
for each row execute procedure public.validate_crm_team_references();

drop trigger if exists tasks_validate_team_references on public.tasks;
create trigger tasks_validate_team_references
before insert or update of team_id, lead_id, owner_id on public.tasks
for each row execute procedure public.validate_crm_team_references();

drop trigger if exists email_logs_validate_team_references on public.email_delivery_logs;
create trigger email_logs_validate_team_references
before insert or update of team_id, lead_id on public.email_delivery_logs
for each row execute procedure public.validate_crm_team_references();

drop trigger if exists automation_logs_validate_team_references on public.automation_execution_logs;
create trigger automation_logs_validate_team_references
before insert or update of team_id, automation_id, lead_id on public.automation_execution_logs
for each row execute procedure public.validate_crm_team_references();

drop trigger if exists automation_jobs_validate_team_references on public.automation_delayed_jobs;
create trigger automation_jobs_validate_team_references
before insert or update of team_id, automation_id, lead_id on public.automation_delayed_jobs
for each row execute procedure public.validate_crm_team_references();

-- ---------------------------------------------------------------------------
-- Auditoria mínima do MVP. O log não replica dados sensíveis: registra autor,
-- entidade, operação e instante. UPDATE diferencia arquivamento de alteração.
-- ---------------------------------------------------------------------------

create or replace function public.audit_crm_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data record;
  action_name text;
begin
  if tg_op = 'DELETE' then
    row_data := old;
  else
    row_data := new;
  end if;
  action_name := lower(tg_op);

  if tg_table_name = 'leads' and tg_op = 'UPDATE'
     and old.is_archived is distinct from new.is_archived then
    action_name := case when new.is_archived then 'archive' else 'restore' end;
  end if;

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (
    row_data.team_id,
    auth.uid(),
    action_name,
    tg_table_name,
    row_data.id::text,
    jsonb_build_object('occurred_at', now())
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.audit_crm_change() from public, anon, authenticated;

drop trigger if exists leads_audit_change on public.leads;
create trigger leads_audit_change
after insert or update or delete on public.leads
for each row execute procedure public.audit_crm_change();

drop trigger if exists tasks_audit_change on public.tasks;
create trigger tasks_audit_change
after insert or update or delete on public.tasks
for each row execute procedure public.audit_crm_change();

drop trigger if exists automations_audit_change on public.automations;
create trigger automations_audit_change
after insert or update or delete on public.automations
for each row execute procedure public.audit_crm_change();

-- Índices para os filtros principais do MVP.
create index if not exists audit_logs_actor_created_idx
  on public.audit_logs(team_id, actor_id, created_at desc);
create index if not exists leads_team_archived_updated_idx
  on public.leads(team_id, is_archived, updated_at desc);
