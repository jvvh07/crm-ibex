-- IBEX CRM — Caixa de Entrada compartilhada, multi-tenant e auditável.
-- Execute depois de 008_proposals_mvp.sql.

create table if not exists public.inbox_threads (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  channel text not null default 'email' check (channel in ('email','whatsapp','manual')),
  subject text not null check (char_length(btrim(subject)) between 1 and 200),
  contact_name text not null default '', contact_email text, company text,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  thread_id uuid not null references public.inbox_threads(id) on delete cascade,
  direction text not null check (direction in ('inbound','outbound')),
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_name text not null default '', sender_email text,
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  delivery_status text not null default 'received'
    check (delivery_status in ('received','internal','sent','failed')),
  provider_message_id text,
  created_at timestamptz not null default now()
);
alter table public.inbox_messages add column if not exists delivery_status text not null default 'received';
alter table public.inbox_messages add column if not exists provider_message_id text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='inbox_messages_delivery_status_check') then
    alter table public.inbox_messages add constraint inbox_messages_delivery_status_check
      check (delivery_status in ('received','internal','sent','failed'));
  end if;
end $$;
create table if not exists public.inbox_thread_reads (
  thread_id uuid not null references public.inbox_threads(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key(thread_id,user_id)
);
create table if not exists public.inbox_addresses (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  address text not null unique
    check (address = lower(btrim(address)) and address ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  label text not null default 'Caixa principal'
    check (char_length(btrim(label)) between 1 and 80),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inbox_threads_team_recent_idx on public.inbox_threads(team_id,last_message_at desc);
create index if not exists inbox_messages_thread_created_idx on public.inbox_messages(thread_id,created_at);
create unique index if not exists inbox_messages_provider_id_uidx
  on public.inbox_messages(provider_message_id) where provider_message_id is not null;
create index if not exists inbox_addresses_team_active_idx on public.inbox_addresses(team_id,is_active);

drop trigger if exists inbox_threads_updated on public.inbox_threads;
create trigger inbox_threads_updated before update on public.inbox_threads
for each row execute procedure public.set_updated_at();
drop trigger if exists inbox_addresses_updated on public.inbox_addresses;
create trigger inbox_addresses_updated before update on public.inbox_addresses
for each row execute procedure public.set_updated_at();

alter table public.inbox_threads enable row level security;
alter table public.inbox_messages enable row level security;
alter table public.inbox_thread_reads enable row level security;
alter table public.inbox_addresses enable row level security;

drop policy if exists inbox_threads_read on public.inbox_threads;
drop policy if exists inbox_threads_write on public.inbox_threads;
create policy inbox_threads_read on public.inbox_threads for select using (public.has_team_permission(team_id,'crm.read'));
create policy inbox_threads_write on public.inbox_threads for all using (public.has_team_permission(team_id,'crm.write')) with check (public.has_team_permission(team_id,'crm.write'));
drop policy if exists inbox_messages_read on public.inbox_messages;
drop policy if exists inbox_messages_write on public.inbox_messages;
create policy inbox_messages_read on public.inbox_messages for select using (public.has_team_permission(team_id,'crm.read'));
create policy inbox_messages_write on public.inbox_messages for insert with check (sender_user_id=auth.uid() and public.has_team_permission(team_id,'crm.write'));
drop policy if exists inbox_reads_own on public.inbox_thread_reads;
create policy inbox_reads_own on public.inbox_thread_reads for all using (user_id=auth.uid() and public.has_team_permission(team_id,'crm.read')) with check (user_id=auth.uid() and public.has_team_permission(team_id,'crm.read'));
drop policy if exists inbox_addresses_read on public.inbox_addresses;
drop policy if exists inbox_addresses_write on public.inbox_addresses;
create policy inbox_addresses_read on public.inbox_addresses for select
  using (public.has_team_permission(team_id,'crm.read'));
create policy inbox_addresses_write on public.inbox_addresses for all
  using (public.has_team_permission(team_id,'team.settings.write'))
  with check (public.has_team_permission(team_id,'team.settings.write'));

revoke all on public.inbox_threads,public.inbox_messages,public.inbox_thread_reads,public.inbox_addresses from public,anon;
grant select,insert,update,delete on public.inbox_threads to authenticated;
grant select,insert on public.inbox_messages to authenticated;
grant select,insert,update,delete on public.inbox_thread_reads to authenticated;
grant select,insert,update,delete on public.inbox_addresses to authenticated;
grant all on public.inbox_threads,public.inbox_messages,public.inbox_thread_reads,public.inbox_addresses to service_role;

create or replace function public.validate_inbox_team_reference()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if tg_table_name='inbox_threads' and new.lead_id is not null and not exists(select 1 from public.leads where id=new.lead_id and team_id=new.team_id) then
    raise exception using errcode='23514',message='inbox lead must belong to the same team';
  elsif tg_table_name in ('inbox_messages','inbox_thread_reads') and not exists(select 1 from public.inbox_threads where id=new.thread_id and team_id=new.team_id) then
    raise exception using errcode='23514',message='inbox thread must belong to the same team';
  end if;
  return new;
end; $$;
revoke all on function public.validate_inbox_team_reference() from public,anon,authenticated;
drop trigger if exists inbox_threads_validate_team on public.inbox_threads;
create trigger inbox_threads_validate_team before insert or update of team_id,lead_id on public.inbox_threads for each row execute procedure public.validate_inbox_team_reference();
drop trigger if exists inbox_messages_validate_team on public.inbox_messages;
create trigger inbox_messages_validate_team before insert or update of team_id,thread_id on public.inbox_messages for each row execute procedure public.validate_inbox_team_reference();
drop trigger if exists inbox_reads_validate_team on public.inbox_thread_reads;
create trigger inbox_reads_validate_team before insert or update of team_id,thread_id on public.inbox_thread_reads for each row execute procedure public.validate_inbox_team_reference();

drop trigger if exists inbox_threads_audit_change on public.inbox_threads;
create trigger inbox_threads_audit_change after insert or update or delete on public.inbox_threads
for each row execute procedure public.audit_crm_change();
drop trigger if exists inbox_messages_audit_change on public.inbox_messages;
create trigger inbox_messages_audit_change after insert or delete on public.inbox_messages
for each row execute procedure public.audit_crm_change();
drop trigger if exists inbox_addresses_audit_change on public.inbox_addresses;
create trigger inbox_addresses_audit_change after insert or update or delete on public.inbox_addresses
for each row execute procedure public.audit_crm_change();
