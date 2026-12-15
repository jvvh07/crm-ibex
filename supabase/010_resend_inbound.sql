-- IBEX CRM — recebimento de e-mails Resend na Caixa de Entrada.
-- Execute depois de 009_inbox_mvp.sql. É idempotente e preserva os dados atuais.

alter table public.inbox_messages
  add column if not exists delivery_status text not null default 'received';
alter table public.inbox_messages
  add column if not exists provider_message_id text;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'inbox_messages_delivery_status_check'
      and conrelid = 'public.inbox_messages'::regclass
  ) then
    alter table public.inbox_messages
      add constraint inbox_messages_delivery_status_check
      check (delivery_status in ('received','internal','sent','failed'));
  end if;
end $$;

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

create unique index if not exists inbox_messages_provider_id_uidx
  on public.inbox_messages(provider_message_id)
  where provider_message_id is not null;
create index if not exists inbox_addresses_team_active_idx
  on public.inbox_addresses(team_id,is_active);

drop trigger if exists inbox_addresses_updated on public.inbox_addresses;
create trigger inbox_addresses_updated
before update on public.inbox_addresses
for each row execute procedure public.set_updated_at();

alter table public.inbox_addresses enable row level security;

drop policy if exists inbox_addresses_read on public.inbox_addresses;
drop policy if exists inbox_addresses_write on public.inbox_addresses;
create policy inbox_addresses_read on public.inbox_addresses
for select using (public.has_team_permission(team_id,'crm.read'));
create policy inbox_addresses_write on public.inbox_addresses
for all
using (public.has_team_permission(team_id,'team.settings.write'))
with check (public.has_team_permission(team_id,'team.settings.write'));

revoke all on public.inbox_addresses from public,anon;
grant select,insert,update,delete on public.inbox_addresses to authenticated;
grant all on public.inbox_addresses to service_role;

drop trigger if exists inbox_addresses_audit_change on public.inbox_addresses;
create trigger inbox_addresses_audit_change
after insert or update or delete on public.inbox_addresses
for each row execute procedure public.audit_crm_change();
