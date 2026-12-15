-- IBEX 029. Requer 002, 004, 013 e Cron. Nenhuma equipe é ativada aqui.
begin;

create unique index if not exists ibex_one_stale_lead
  on public.automations(team_id) where active and definition->>'recipe'='stale_lead_v1';

-- O instante da última atualização identifica o período de inatividade.
-- Ler a notificação, pausar ou recriar o modelo não reinicia esse período.
alter table public.notifications add column if not exists stale_lead_updated_at timestamptz;
create unique index if not exists ibex_stale_lead_period
  on public.notifications(team_id,entity_id,recipient_id,stale_lead_updated_at)
  where entity_type='stale_lead';

-- Em instalações com UPDATE amplo na tabela, o leitor ainda pode marcar
-- como lida, mas não pode alterar a chave do período nem forjar outro alerta.
create or replace function public.guard_stale_lead_notification()
returns trigger language plpgsql set search_path='' as $$
begin
  if current_user in ('authenticated','anon')
     and (to_jsonb(new)-'read_at') is distinct from (to_jsonb(old)-'read_at') then
    raise exception 'Somente a leitura do alerta pode ser alterada' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_stale_lead_notification() from public,anon,authenticated,service_role;
create or replace trigger ibex_guard_stale_lead_notification before update on public.notifications
  for each row when (old.entity_type='stale_lead' or new.entity_type='stale_lead'
    or new.stale_lead_updated_at is not null)
  execute function public.guard_stale_lead_notification();

-- Complementa a regra de destinatário da 002 somente para estes avisos.
do $$
begin
  if not exists(select 1 from pg_catalog.pg_policy where polrelid='public.notifications'::regclass
    and polname='ibex_stale_lead_access') then
    create policy ibex_stale_lead_access on public.notifications as restrictive
      for all to authenticated using (
        entity_type is distinct from 'stale_lead' or
        (recipient_id=auth.uid() and public.is_team_member(team_id)
          and public.has_team_permission(team_id,'crm.read'))
      );
  end if;
end $$;

create or replace function public.validate_stale_lead_recipe()
returns trigger language plpgsql set search_path='' as $$
declare
  n jsonb := new.definition->'nodes';
  e jsonb := new.definition->'edges';
begin
  if not new.active or new.definition->>'recipe' is distinct from 'stale_lead_v1' then
    return new;
  end if;
  if (jsonb_array_length(n)=2 and jsonb_array_length(e)=1
      and n->0 @> '{"id":"stale","type":"trigger","tool":"trigger","config":{"triggerType":"lead_stale","hours":72}}'
      and n->1 @> '{"id":"notify","type":"action","tool":"chat_notification","config":{"recipient":"owner","channel":"bell"}}'
      and n->0->'next'='["notify"]' and n->1->'next'='[]'
      and not (n->0 ? 'branches') and not (n->1 ? 'branches')
      and e->0 @> '{"source":"stale","target":"notify"}') is not true then
    raise exception 'Configuração incompatível com o modelo de leads parados';
  end if;
  if not public.stale_lead_ready() then raise exception 'Agendamento de leads parados indisponível'; end if;
  return new;
end $$;
revoke all on function public.validate_stale_lead_recipe() from public,anon,authenticated,service_role;
create or replace trigger ibex_validate_stale_lead before insert or update of active,definition,team_id
  on public.automations for each row execute function public.validate_stale_lead_recipe();

create or replace function public.run_stale_lead_alerts() returns void
language plpgsql security definer set search_path='' as $$
begin
  -- A mesma consulta seleciona e bloqueia somente leads elegíveis. O índice
  -- impede repetição mesmo em execuções concorrentes. Alertas e logs são atômicos.
  with eligible as materialized (
    select l.id,l.team_id,l.owner_id,l.updated_at,a.id as automation_id,
      left(coalesce(nullif(trim(l.full_name),''),nullif(trim(l.company),''),'Lead sem nome'),140) as label
    from public.automations a
    join public.leads l on l.team_id=a.team_id
    join public.team_members m on m.team_id=l.team_id and m.user_id=l.owner_id and m.status='active'
    where a.active and a.definition->>'recipe'='stale_lead_v1'
      and not l.is_archived and l.stage not in ('won','lost')
      and l.updated_at<=now()-interval '72 hours'
      and (m.role='admin' or exists (
        select 1 from public.team_role_permissions p where p.team_id=m.team_id
          and p.role=m.role and p.permission in ('*','crm.read')))
      and not exists (
        select 1 from public.notifications n where n.team_id=l.team_id and n.entity_type='stale_lead'
          and n.entity_id=l.id and n.recipient_id=l.owner_id and n.stale_lead_updated_at=l.updated_at)
    order by l.updated_at,l.id limit 100
    for update of l skip locked for share of a,m skip locked
  ), alerts as (
    insert into public.notifications(team_id,recipient_id,type,title,body,entity_type,entity_id,stale_lead_updated_at)
    select team_id,owner_id,'system','Lead parado há 3 dias ou mais',
      label || ' está sem atualização. Abra o lead para definir o próximo passo.',
      'stale_lead',id,updated_at from eligible
    on conflict (team_id,entity_id,recipient_id,stale_lead_updated_at) where entity_type='stale_lead'
      do nothing
    returning id,entity_id,team_id
  )
  insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
    select e.team_id,e.automation_id,e.id,'notify','success','Responsável avisado sobre ' || e.label || '.',
      jsonb_build_object('notification_id',n.id,'last_update',e.updated_at),now()
    from eligible e join alerts n on n.team_id=e.team_id and n.entity_id=e.id;
end $$;
revoke all on function public.run_stale_lead_alerts() from public,anon,authenticated,service_role;

do $$
begin
  if not exists(select 1 from cron.job where jobname='ibex-stale-lead-v1') then
    perform cron.schedule('ibex-stale-lead-v1','*/5 * * * *','select public.run_stale_lead_alerts()');
  end if;
end $$;

create or replace function public.stale_lead_ready() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from cron.job where jobname='ibex-stale-lead-v1' and active
    and command='select public.run_stale_lead_alerts()');
$$;
revoke all on function public.stale_lead_ready() from public,anon;
grant execute on function public.stale_lead_ready() to authenticated;
commit;
