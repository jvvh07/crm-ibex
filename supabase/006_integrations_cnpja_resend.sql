-- IBEX CRM — enriquecimento CNPJ e auditoria de e-mails.
-- Execute depois de 005_production_hardening.sql.

alter table public.leads add column if not exists cnpj text;
alter table public.leads add column if not exists legal_name text;
alter table public.leads add column if not exists company_address text;
alter table public.leads add column if not exists company_status text;
alter table public.leads add column if not exists company_active boolean;

alter table public.leads drop constraint if exists leads_cnpj_format_check;
alter table public.leads add constraint leads_cnpj_format_check
  check (cnpj is null or cnpj = '' or cnpj ~ '^[0-9]{14}$');

create index if not exists leads_team_cnpj_idx
  on public.leads(team_id, cnpj) where cnpj is not null and cnpj <> '';

create table if not exists public.email_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  sent_by uuid references public.profiles(id) on delete set null default auth.uid(),
  provider text not null default 'resend',
  provider_message_id text,
  recipient text not null,
  subject text not null,
  status text not null check (status in ('queued', 'sent', 'failed')),
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists email_delivery_logs_team_created_idx
  on public.email_delivery_logs(team_id, created_at desc);
create index if not exists email_delivery_logs_lead_created_idx
  on public.email_delivery_logs(lead_id, created_at desc);

alter table public.email_delivery_logs enable row level security;
drop policy if exists email_logs_read on public.email_delivery_logs;
drop policy if exists email_logs_create on public.email_delivery_logs;
create policy email_logs_read on public.email_delivery_logs for select using (
  public.has_team_permission(team_id, 'crm.read')
);
create policy email_logs_create on public.email_delivery_logs for insert with check (
  sent_by = auth.uid() and public.has_team_permission(team_id, 'crm.write')
);

revoke all on table public.email_delivery_logs from anon;
grant select, insert on table public.email_delivery_logs to authenticated;
