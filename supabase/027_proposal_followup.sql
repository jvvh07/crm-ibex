-- IBEX: modelo específico de follow-up. Pré-requisitos: 001–007 e Supabase Cron (pg_cron).
-- Aplicar uma vez no SQL Editor, com a função de agendamento disponível.
begin;

-- 007 compartilhava um teste de OLD.is_archived com tabelas sem essa coluna.
-- O IF externo impede o PostgreSQL de preparar a expressão para essas tabelas.
create or replace function public.audit_crm_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  row_data record;
  action_name text := lower(tg_op);
begin
  if tg_op='DELETE' then row_data := old; else row_data := new; end if;
  if tg_table_name='leads' and tg_op='UPDATE' then
    if old.is_archived is distinct from new.is_archived then
      action_name := case when new.is_archived then 'archive' else 'restore' end;
    end if;
  end if;
  insert into public.audit_logs(team_id,actor_id,action,entity_type,entity_id,metadata)
  values(row_data.team_id,auth.uid(),action_name,tg_table_name,row_data.id::text,jsonb_build_object('occurred_at',now()));
  return row_data;
end $$;

-- Uma única regra ativa por equipe. Rascunhos não disparam ações.
create unique index ibex_one_proposal_followup on public.automations(team_id)
  where active and definition->>'recipe' = 'proposal_followup_v1';

-- Discriminador reservado. Não reinterpretar payloads nem IDs de filas legadas.
alter table public.automation_delayed_jobs add column proposal_followup boolean not null default false;
create unique index ibex_one_proposal_wait on public.automation_delayed_jobs(team_id, lead_id)
  where proposal_followup and status = 'pending';
create function public.guard_proposal_job() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.proposal_followup and pg_trigger_depth() < 2 then
    raise exception 'Follow-up reservado para entrada de etapa';
  end if;
  return new;
end $$;
create trigger ibex_guard_proposal_job before insert or update of proposal_followup
on public.automation_delayed_jobs for each row execute function public.guard_proposal_job();

-- Mesma interface e limite da 004. O worker de e-mails não pode reservar o modelo SQL.
create or replace function public.claim_due_automation_jobs(p_limit integer default 25)
returns setof public.automation_delayed_jobs
language plpgsql security definer set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then raise exception 'worker authorization required'; end if;
  return query
  with due as (
    select id from public.automation_delayed_jobs
    where not proposal_followup and status = 'pending' and resume_at <= now()
    order by resume_at asc for update skip locked limit greatest(1, least(p_limit, 100))
  )
  update public.automation_delayed_jobs j set status='processing', locked_at=now(), attempts=attempts+1
  from due where j.id=due.id returning j.*;
end $$;
revoke all on function public.claim_due_automation_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_due_automation_jobs(integer) to service_role;

create function public.proposal_followup_ready() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from cron.job where jobname='ibex-proposal-followup-v1'
    and active and command='select public.run_proposal_followups()');
$$;
revoke all on function public.proposal_followup_ready() from public, anon;
grant execute on function public.proposal_followup_ready() to authenticated;

-- Conferir também no servidor o grafo que o executor conhece.
create function public.validate_proposal_recipe() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n jsonb := new.definition->'nodes';
  e jsonb := new.definition->'edges';
  cfg jsonb := n->3->'config';
begin
  if not new.active or new.definition->>'recipe' is distinct from 'proposal_followup_v1' then return new; end if;
  if not public.proposal_followup_ready() then raise exception 'Agendamento de propostas indisponível'; end if;
  if (jsonb_array_length(n)=5 and jsonb_array_length(e)=4
    and n->0 @> '{"id":"entered","type":"trigger","tool":"trigger_stage","config":{"triggerType":"stage_changed","filter":"proposal"}}'
    and n->1 @> '{"id":"wait","type":"action","tool":"delay","config":{"amount":2,"unit":"days"}}'
    and n->2 @> '{"id":"check","type":"condition","tool":"decision","config":{"field":"stage","operator":"equals","value":"proposal"}}'
    and n->3 @> '{"id":"task","type":"action","tool":"task","config":{"assignee":"owner"}}'
    and n->4 @> '{"id":"stop","type":"action","tool":"note"}'
    and n->0->'next'='["wait"]' and n->1->'next'='["check"]' and n->2->'next'='[]'
    and n->2->'branches'='{"yes":["task"],"no":["stop"]}'
    and n->3->'next'='[]' and n->4->'next'='[]'
    and e @> '[{"source":"entered","target":"wait"},{"source":"wait","target":"check"},
      {"source":"check","target":"task","sourceHandle":"right"},{"source":"check","target":"stop","sourceHandle":"bottom"}]'
    and jsonb_typeof(cfg->'taskTitle')='string' and length(trim(cfg->>'taskTitle')) between 1 and 180
    and jsonb_typeof(cfg->'dueHours')='number' and cfg->>'dueHours' ~ '^[1-9][0-9]{0,2}$'
    and (cfg->>'dueHours')::int <= 720) is not true then
    raise exception 'Configuração incompatível com o modelo de proposta';
  end if;
  return new;
end $$;
create trigger ibex_validate_proposal before insert or update of active,definition,team_id
on public.automations for each row execute function public.validate_proposal_recipe();

-- Cancelamentos ficam registrados mesmo se o lead retornar à etapa ou o fluxo for reativado.
create function public.cancel_proposal_waits(p_team uuid,p_lead uuid,p_automation uuid,p_reason text)
returns void language sql security definer set search_path = '' as $$
  with cancelled as (
    update public.automation_delayed_jobs set status='cancelled',completed_at=now()
    where proposal_followup and team_id=p_team and status='pending'
      and (lead_id=p_lead or automation_id=p_automation)
    returning *
  )
  insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
  select team_id,automation_id,lead_id,'stop','skipped',p_reason,jsonb_build_object('job_id',id),now() from cancelled;
$$;
revoke all on function public.cancel_proposal_waits(uuid,uuid,uuid,text) from public, anon, authenticated;

create function public.on_proposal_pause() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.active and old.definition->>'recipe'='proposal_followup_v1' and
     (not new.active or new.definition->>'recipe' is distinct from 'proposal_followup_v1') then
    perform public.cancel_proposal_waits(old.team_id,null,old.id,'Automação pausada.');
  end if;
  return new;
end $$;
create trigger ibex_proposal_pause after update of active,definition on public.automations
for each row execute function public.on_proposal_pause();

create function public.on_proposal_stage() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rule_id uuid;
  job_id uuid;
  deadline timestamptz := clock_timestamp() + interval '48 hours';
begin
  if tg_op <> 'INSERT' then
    if old.stage='proposal' and (tg_op='DELETE' or new.stage is distinct from old.stage or new.is_archived) then
      perform public.cancel_proposal_waits(old.team_id,old.id,null,'Lead saiu da etapa, foi arquivado ou removido.');
    end if;
    if tg_op='DELETE' then return old; end if;
    if old.stage is not distinct from new.stage then return null; end if;
  end if;
  if new.stage <> 'proposal' or new.is_archived then return null; end if;
  select id into rule_id from public.automations where team_id=new.team_id and active
    and definition->>'recipe'='proposal_followup_v1' for share;
  if not found then return null; end if;
  insert into public.automation_delayed_jobs(team_id,automation_id,lead_id,node_id,resume_at,proposal_followup)
    values(new.team_id,rule_id,new.id,'wait',deadline,true) returning id into job_id;
  insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload)
    values(new.team_id,rule_id,new.id,'wait','waiting','Proposta enviada. Aguardando 48 horas.',
      jsonb_build_object('job_id',job_id,'resume_at',deadline));
  return null;
end $$;
create trigger ibex_proposal_stage after insert or update of stage,is_archived on public.leads
for each row execute function public.on_proposal_stage();

-- Executado pelo proprietário do agendamento. A tarefa, o status e o histórico
-- são confirmados juntos. Nenhum pedido de rede ocorre durante o bloqueio.
create function public.run_proposal_followups() returns void
language plpgsql security definer set search_path = '' as $$
declare
  job public.automation_delayed_jobs;
  prospect public.leads;
  cfg jsonb;
  task_id uuid;
  assignee uuid;
begin
  for job in select * from public.automation_delayed_jobs
    where proposal_followup and status='pending' and resume_at<=now()
    order by resume_at,id limit 50 for update skip locked
  loop
    begin
      -- NOWAIT evita esperar por uma mudança de etapa ou pausa que está cancelando o job.
      select * into prospect from public.leads where id=job.lead_id and team_id=job.team_id for share nowait;
      select definition->'nodes'->3->'config' into cfg from public.automations
        where id=job.automation_id and team_id=job.team_id and active
        and definition->>'recipe'='proposal_followup_v1' for share nowait;
      if cfg is null or prospect.id is null or prospect.is_archived or prospect.stage is distinct from 'proposal' then
        update public.automation_delayed_jobs set status='cancelled',completed_at=now() where id=job.id;
        insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
        values(job.team_id,job.automation_id,prospect.id,'stop','skipped','Condição não atendida. Nenhuma tarefa criada.',
          jsonb_build_object('job_id',job.id),now());
        continue;
      end if;
      select user_id into assignee from public.team_members where team_id=job.team_id
        and user_id=prospect.owner_id and status='active' for share nowait;
      insert into public.tasks(team_id,lead_id,title,company,type,status,priority,due_at,owner_id)
        values(job.team_id,prospect.id,trim(cfg->>'taskTitle'),prospect.company,'follow_up','pending','medium',
          now()+make_interval(hours=>(cfg->>'dueHours')::integer),assignee)
        returning id into task_id;
      update public.automation_delayed_jobs set status='completed',completed_at=now(),attempts=attempts+1 where id=job.id;
      insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
        values(job.team_id,job.automation_id,prospect.id,'task','success','Follow-up criado para ' ||
          coalesce(nullif(prospect.full_name,''),nullif(prospect.company,''),'lead sem nome') || '.',
          jsonb_build_object('job_id',job.id,'task_id',task_id),now());
    exception
      when lock_not_available then continue;
      when others then
        -- O sub-bloco desfaz inclusive um INSERT de tarefa já executado.
        update public.automation_delayed_jobs set attempts=attempts+1,
          status=case when attempts>=2 then 'failed' else 'pending' end,
          resume_at=now()+interval '5 minutes' where id=job.id;
        insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
          values(job.team_id,job.automation_id,job.lead_id,'task','error',
            case when job.attempts>=2 then 'Falha após três tentativas.' else 'Falha temporária. Nova tentativa em 5 minutos.' end,
            jsonb_build_object('job_id',job.id,'sqlstate',sqlstate),now());
    end;
  end loop;
end $$;
revoke all on function public.run_proposal_followups() from public, anon, authenticated, service_role;

create function public.close_proposal_wait_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.automation_execution_logs set finished_at=now(),
    status=case new.status when 'completed' then 'success' when 'failed' then 'error' else 'skipped' end,
    message=case new.status when 'completed' then 'Espera de 48 horas concluída.' when 'failed' then 'Espera encerrada com erro.' else 'Espera cancelada.' end
    where team_id=new.team_id and automation_id=new.automation_id and status='waiting'
      and payload->>'job_id'=new.id::text;
  return null;
end $$;
create trigger ibex_close_wait after update of status on public.automation_delayed_jobs
for each row when (new.proposal_followup and new.status in ('completed','cancelled','failed'))
execute function public.close_proposal_wait_log();

select cron.schedule('ibex-proposal-followup-v1','* * * * *','select public.run_proposal_followups()');

create trigger ibex_proposal_remove before delete on public.leads
for each row execute function public.on_proposal_stage();

commit;
