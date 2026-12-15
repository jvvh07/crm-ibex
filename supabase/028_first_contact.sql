  -- Requer o esquema do IBEX até a 027. Não ativa regras nem processa cadastros antigos.
  begin;

  create unique index if not exists ibex_one_first_contact
    on public.automations(team_id)
    where active and definition->>'recipe' = 'first_contact_v1';

  -- O editor permite configurar a tarefa, mas não trocar o gatilho ou o destino.
  create or replace function public.validate_first_contact_recipe()
  returns trigger language plpgsql set search_path = '' as $$
  declare
    nodes jsonb := new.definition->'nodes';
    edges jsonb := new.definition->'edges';
    cfg jsonb := nodes->1->'config';
  begin
    if not new.active or new.definition->>'recipe' is distinct from 'first_contact_v1' then
      return new;
    end if;
    if (jsonb_array_length(nodes)=2 and jsonb_array_length(edges)=1
      and nodes->0 @> '{"id":"created","type":"trigger","tool":"trigger","config":{"triggerType":"lead_created","filter":"new"}}'
      and nodes->1 @> '{"id":"task","type":"action","tool":"task","config":{"assignee":"owner"}}'
      and nodes->0->'next'='["task"]' and nodes->1->'next'='[]'
      and not (nodes->0 ? 'branches') and not (nodes->1 ? 'branches')
      and edges->0 @> '{"source":"created","target":"task"}'
      and jsonb_typeof(cfg->'taskTitle')='string'
      and length(trim(cfg->>'taskTitle')) between 1 and 180
      and jsonb_typeof(cfg->'dueHours')='number'
      and cfg->>'dueHours' ~ '^[1-9][0-9]{0,2}$'
      and (cfg->>'dueHours')::int <= 720) is not true then
      raise exception 'Configuração incompatível com o modelo de primeiro contato';
    end if;
    return new;
  end $$;
  revoke all on function public.validate_first_contact_recipe() from public,anon,authenticated,service_role;
  create or replace trigger ibex_validate_first_contact
    before insert or update of active,definition,team_id on public.automations
    for each row execute function public.validate_first_contact_recipe();

  -- A inserção do lead é o único evento. Edições, reentradas e reativações não repetem a tarefa.
  create or replace function public.on_first_contact()
  returns trigger language plpgsql security definer set search_path = '' as $$
  declare
    rule_id uuid;
    cfg jsonb;
    task_id uuid;
    assignee uuid;
  begin
    select id,definition->'nodes'->1->'config' into rule_id,cfg
      from public.automations
      where team_id=new.team_id and active and definition->>'recipe'='first_contact_v1'
      for share;
    if not found then return null; end if;

    begin
      select user_id into assignee from public.team_members
        where team_id=new.team_id and user_id=new.owner_id and status='active' for share;
      insert into public.tasks(team_id,lead_id,title,company,type,status,priority,due_at,owner_id)
        values(new.team_id,new.id,trim(cfg->>'taskTitle'),new.company,'follow_up','pending','medium',
          now()+make_interval(hours=>(cfg->>'dueHours')::integer),assignee)
        returning id into task_id;
      insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
        values(new.team_id,rule_id,new.id,'task','success',
          'Primeiro contato criado para ' || coalesce(nullif(new.full_name,''),nullif(new.company,''),'lead sem nome') || '.',
          jsonb_build_object('task_id',task_id,'due_hours',cfg->'dueHours'),now());
    exception when others then
      -- A tarefa e seu log de sucesso são atômicos. Falha na tarefa não descarta o cadastro.
      insert into public.automation_execution_logs(team_id,automation_id,lead_id,node_id,status,message,payload,finished_at)
        values(new.team_id,rule_id,new.id,'task','error','Tarefa de primeiro contato não criada. Confira o lead.',
          jsonb_build_object('sqlstate',sqlstate,'lead_id',new.id),now());
    end;
    return null;
  end $$;
  revoke all on function public.on_first_contact() from public,anon,authenticated,service_role;
  create or replace trigger ibex_first_contact after insert on public.leads
    for each row when (new.stage='new' and not new.is_archived)
    execute function public.on_first_contact();

  create or replace function public.first_contact_ready() returns boolean
  language sql stable set search_path = '' as $$
    select exists(select 1 from pg_catalog.pg_trigger
      where tgrelid='public.leads'::regclass and tgname='ibex_first_contact'
        and tgfoid='public.on_first_contact()'::regprocedure and tgenabled in ('O','A'))
      and exists(select 1 from pg_catalog.pg_trigger
        where tgrelid='public.automations'::regclass and tgname='ibex_validate_first_contact'
          and tgfoid='public.validate_first_contact_recipe()'::regprocedure and tgenabled in ('O','A'))
      and exists(select 1 from pg_catalog.pg_index
        where indexrelid=pg_catalog.to_regclass('public.ibex_one_first_contact')
          and indrelid='public.automations'::regclass and indisunique and indisvalid);
  $$;
  revoke all on function public.first_contact_ready() from public,anon;
  grant execute on function public.first_contact_ready() to authenticated;
  commit;
