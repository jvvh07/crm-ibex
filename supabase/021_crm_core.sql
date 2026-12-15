-- IBEX CRM — Núcleo de negociações, empresas, contatos e histórico.
-- Execute depois de 020_email_audit_hardening.sql.
-- Esta migration não remove nem altera dados existentes de leads.

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 180),
  legal_name text,
  cnpj text,
  website text,
  phone text,
  address text,
  segment text,
  owner_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists companies_team_cnpj_unique
  on public.companies(team_id, cnpj) where cnpj is not null and cnpj <> '';
create index if not exists companies_team_name_idx on public.companies(team_id, name);

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  first_name text not null default '',
  last_name text not null default '',
  full_name text not null default '',
  email text,
  phone text,
  role text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contacts_team_company_idx on public.contacts(team_id, company_id);
create index if not exists contacts_team_lead_idx on public.contacts(team_id, lead_id);
create index if not exists contacts_team_email_idx on public.contacts(team_id, lower(email)) where email is not null;

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  company_id uuid references public.companies(id) on delete set null,
  primary_contact_id uuid references public.contacts(id) on delete set null,
  pipeline_key text not null default 'default' check (char_length(btrim(pipeline_key)) between 1 and 80),
  stage text not null default 'new' check (char_length(btrim(stage)) between 1 and 80),
  title text not null check (char_length(btrim(title)) between 1 and 180),
  owner_id uuid references public.profiles(id) on delete set null,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  final_amount numeric(14,2) check (final_amount is null or final_amount >= 0),
  expected_close_date date,
  status text not null default 'open' check (status in ('open', 'won', 'lost', 'paused')),
  lost_reason text,
  won_at timestamptz,
  lost_at timestamptz,
  priority_score smallint not null default 0 check (priority_score between 0 and 100),
  priority_reasons jsonb not null default '[]'::jsonb check (jsonb_typeof(priority_reasons) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint deals_lost_requires_reason check (status <> 'lost' or char_length(btrim(coalesce(lost_reason, ''))) > 0),
  constraint deals_closed_dates check (
    (status <> 'won' or won_at is not null) and
    (status <> 'lost' or lost_at is not null)
  )
);
create index if not exists deals_team_pipeline_stage_idx on public.deals(team_id, pipeline_key, stage, updated_at desc);
create index if not exists deals_team_owner_status_idx on public.deals(team_id, owner_id, status, expected_close_date);
create index if not exists deals_team_lead_idx on public.deals(team_id, lead_id);

create table if not exists public.deal_activities (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  deal_id uuid not null references public.deals(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (type in ('created', 'updated', 'stage_changed', 'owner_changed', 'note', 'task_linked', 'lead_transferred', 'won', 'lost', 'paused', 'reopened')),
  body text not null default '',
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists deal_activities_team_deal_created_idx on public.deal_activities(team_id, deal_id, created_at desc);

create or replace function public.validate_deal_team_references()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'companies' then
    if new.owner_id is not null and not exists (
      select 1 from public.team_members where team_id = new.team_id and user_id = new.owner_id and status = 'active'
    ) then raise exception using errcode = '23514', message = 'company owner must be an active member of the same team'; end if;
  elsif tg_table_name = 'contacts' then
    if new.company_id is not null and not exists (select 1 from public.companies where id = new.company_id and team_id = new.team_id) then
      raise exception using errcode = '23514', message = 'contact company must belong to the same team';
    end if;
    if new.lead_id is not null and not exists (select 1 from public.leads where id = new.lead_id and team_id = new.team_id) then
      raise exception using errcode = '23514', message = 'contact lead must belong to the same team';
    end if;
  elsif tg_table_name = 'deals' then
    if new.lead_id is not null and not exists (select 1 from public.leads where id = new.lead_id and team_id = new.team_id) then raise exception using errcode = '23514', message = 'deal lead must belong to the same team'; end if;
    if new.company_id is not null and not exists (select 1 from public.companies where id = new.company_id and team_id = new.team_id) then raise exception using errcode = '23514', message = 'deal company must belong to the same team'; end if;
    if new.primary_contact_id is not null and not exists (select 1 from public.contacts where id = new.primary_contact_id and team_id = new.team_id) then raise exception using errcode = '23514', message = 'deal contact must belong to the same team'; end if;
    if new.owner_id is not null and not exists (select 1 from public.team_members where team_id = new.team_id and user_id = new.owner_id and status = 'active') then raise exception using errcode = '23514', message = 'deal owner must be an active member of the same team'; end if;
  elsif tg_table_name = 'deal_activities' then
    if not exists (select 1 from public.deals where id = new.deal_id and team_id = new.team_id) then raise exception using errcode = '23514', message = 'activity deal must belong to the same team'; end if;
  end if;
  return new;
end;
$$;

create or replace function public.record_deal_activity(p_deal_id uuid, p_type text, p_body text default '', p_metadata jsonb default '{}'::jsonb)
returns public.deal_activities language plpgsql security definer set search_path = public as $$
declare v_deal public.deals; v_activity public.deal_activities;
begin
  select * into v_deal from public.deals where id = p_deal_id;
  if not found or not public.has_team_permission(v_deal.team_id, 'crm.write') then raise exception using errcode = '42501', message = 'not authorized'; end if;
  insert into public.deal_activities(team_id, deal_id, actor_id, type, body, metadata)
  values(v_deal.team_id, p_deal_id, auth.uid(), p_type, coalesce(p_body, ''), coalesce(p_metadata, '{}'::jsonb))
  returning * into v_activity;
  return v_activity;
end;
$$;

create or replace function public.move_deal(p_deal_id uuid, p_stage text)
returns public.deals language plpgsql security definer set search_path = public as $$
declare v_before public.deals; v_result public.deals;
begin
  select * into v_before from public.deals where id = p_deal_id for update;
  if not found or not public.has_team_permission(v_before.team_id, 'crm.write') then raise exception using errcode = '42501', message = 'not authorized'; end if;
  if char_length(btrim(coalesce(p_stage, ''))) not between 1 and 80 then raise exception using errcode = '22023', message = 'invalid stage'; end if;
  update public.deals set stage = btrim(p_stage), updated_at = now() where id = p_deal_id returning * into v_result;
  if v_before.stage is distinct from v_result.stage then
    perform public.record_deal_activity(p_deal_id, 'stage_changed', '', jsonb_build_object('from', v_before.stage, 'to', v_result.stage));
  end if;
  return v_result;
end;
$$;

create or replace function public.close_deal(p_deal_id uuid, p_outcome text, p_reason text default null, p_final_amount numeric default null)
returns public.deals language plpgsql security definer set search_path = public as $$
declare v_deal public.deals; v_result public.deals;
begin
  select * into v_deal from public.deals where id = p_deal_id for update;
  if not found or not public.has_team_permission(v_deal.team_id, 'crm.write') then raise exception using errcode = '42501', message = 'not authorized'; end if;
  if p_outcome not in ('won', 'lost') then raise exception using errcode = '22023', message = 'outcome must be won or lost'; end if;
  if p_outcome = 'lost' and char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception using errcode = '22023', message = 'lost deals require a reason'; end if;
  if p_final_amount is not null and p_final_amount < 0 then raise exception using errcode = '22023', message = 'final amount cannot be negative'; end if;
  update public.deals set status = p_outcome, lost_reason = case when p_outcome = 'lost' then btrim(p_reason) else null end,
    final_amount = coalesce(p_final_amount, amount), won_at = case when p_outcome = 'won' then now() else null end,
    lost_at = case when p_outcome = 'lost' then now() else null end, updated_at = now() where id = p_deal_id returning * into v_result;
  perform public.record_deal_activity(p_deal_id, p_outcome, '', jsonb_build_object('reason', case when p_outcome = 'lost' then btrim(p_reason) else null end, 'final_amount', v_result.final_amount));
  return v_result;
end;
$$;

create or replace function public.deal_audit_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_row record; v_action text;
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;
  v_action := lower(tg_op);
  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values(v_row.team_id, auth.uid(), v_action, tg_table_name, v_row.id::text, jsonb_build_object('occurred_at', now()));
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.create_initial_deal_for_lead()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.is_archived then
    insert into public.deals(team_id, lead_id, title, owner_id, amount, expected_close_date, stage, pipeline_key)
    values (
      new.team_id,
      new.id,
      coalesce(nullif(btrim(new.full_name), ''), nullif(btrim(new.company), ''), 'Negociação sem título'),
      new.owner_id,
      coalesce(new.deal_value, 0),
      new.closing_date,
      coalesce(nullif(btrim(new.stage), ''), 'new'),
      'default'
    );
  end if;
  return new;
end;
$$;

do $$ begin
  alter table public.companies enable row level security;
  alter table public.contacts enable row level security;
  alter table public.deals enable row level security;
  alter table public.deal_activities enable row level security;
end $$;

drop policy if exists companies_read on public.companies; drop policy if exists companies_write on public.companies;
drop policy if exists contacts_read on public.contacts; drop policy if exists contacts_write on public.contacts;
drop policy if exists deals_read on public.deals; drop policy if exists deals_write on public.deals;
drop policy if exists deal_activities_read on public.deal_activities; drop policy if exists deal_activities_write on public.deal_activities;
create policy companies_read on public.companies for select using (public.has_team_permission(team_id, 'crm.read'));
create policy companies_write on public.companies for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy contacts_read on public.contacts for select using (public.has_team_permission(team_id, 'crm.read'));
create policy contacts_write on public.contacts for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy deals_read on public.deals for select using (public.has_team_permission(team_id, 'crm.read'));
create policy deals_write on public.deals for all using (public.has_team_permission(team_id, 'crm.write')) with check (public.has_team_permission(team_id, 'crm.write'));
create policy deal_activities_read on public.deal_activities for select using (public.has_team_permission(team_id, 'crm.read'));
create policy deal_activities_write on public.deal_activities for insert with check (actor_id = auth.uid() and public.has_team_permission(team_id, 'crm.write'));

grant select, insert, update, delete on public.companies, public.contacts, public.deals to authenticated;
grant select, insert on public.deal_activities to authenticated;
revoke update, delete on public.deal_activities from authenticated;
revoke all on function public.validate_deal_team_references() from public, anon, authenticated;
revoke all on function public.deal_audit_change() from public, anon, authenticated;
grant execute on function public.record_deal_activity(uuid, text, text, jsonb), public.move_deal(uuid, text), public.close_deal(uuid, text, text, numeric) to authenticated;

drop trigger if exists companies_updated on public.companies;
create trigger companies_updated before update on public.companies for each row execute procedure public.set_updated_at();
drop trigger if exists contacts_updated on public.contacts;
create trigger contacts_updated before update on public.contacts for each row execute procedure public.set_updated_at();
drop trigger if exists deals_updated on public.deals;
create trigger deals_updated before update on public.deals for each row execute procedure public.set_updated_at();
drop trigger if exists companies_validate_team_references on public.companies;
create trigger companies_validate_team_references before insert or update on public.companies for each row execute procedure public.validate_deal_team_references();
drop trigger if exists contacts_validate_team_references on public.contacts;
create trigger contacts_validate_team_references before insert or update on public.contacts for each row execute procedure public.validate_deal_team_references();
drop trigger if exists deals_validate_team_references on public.deals;
create trigger deals_validate_team_references before insert or update on public.deals for each row execute procedure public.validate_deal_team_references();
drop trigger if exists deal_activities_validate_team_references on public.deal_activities;
create trigger deal_activities_validate_team_references before insert or update on public.deal_activities for each row execute procedure public.validate_deal_team_references();
drop trigger if exists companies_audit_change on public.companies;
create trigger companies_audit_change after insert or update or delete on public.companies for each row execute procedure public.deal_audit_change();
drop trigger if exists contacts_audit_change on public.contacts;
create trigger contacts_audit_change after insert or update or delete on public.contacts for each row execute procedure public.deal_audit_change();
drop trigger if exists deals_audit_change on public.deals;
create trigger deals_audit_change after insert or update or delete on public.deals for each row execute procedure public.deal_audit_change();
drop trigger if exists leads_create_initial_deal on public.leads;
create trigger leads_create_initial_deal after insert on public.leads for each row execute procedure public.create_initial_deal_for_lead();

revoke all on function public.create_initial_deal_for_lead() from public, anon, authenticated;

-- Compatibilidade: cada lead existente gera no máximo uma negociação inicial.
insert into public.deals(team_id, lead_id, title, owner_id, amount, expected_close_date, stage, pipeline_key)
select l.team_id, l.id, coalesce(nullif(btrim(l.full_name), ''), nullif(btrim(l.company), ''), 'Negociação sem título'), l.owner_id, l.deal_value, l.closing_date, l.stage, 'default'
from public.leads l
where not l.is_archived
  and not exists (select 1 from public.deals d where d.lead_id = l.id);
