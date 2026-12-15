-- IBEX CRM — Propostas comerciais persistentes e isoladas por equipe.
-- Execute depois de 007_mvp_foundation_hardening.sql.

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  value numeric(14,2) not null default 0 check (value >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'viewed', 'signed', 'rejected')),
  expires_on date,
  notes text not null default '',
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists proposals_team_status_updated_idx
  on public.proposals(team_id, status, updated_at desc);
create index if not exists proposals_team_lead_idx
  on public.proposals(team_id, lead_id);

drop trigger if exists proposals_updated on public.proposals;
create trigger proposals_updated before update on public.proposals
for each row execute procedure public.set_updated_at();

alter table public.proposals enable row level security;
drop policy if exists proposals_read on public.proposals;
drop policy if exists proposals_create on public.proposals;
drop policy if exists proposals_update on public.proposals;
drop policy if exists proposals_delete on public.proposals;
create policy proposals_read on public.proposals for select
  using (public.has_team_permission(team_id, 'crm.read'));
create policy proposals_create on public.proposals for insert
  with check (created_by = auth.uid() and public.has_team_permission(team_id, 'crm.write'));
create policy proposals_update on public.proposals for update
  using (public.has_team_permission(team_id, 'crm.write'))
  with check (public.has_team_permission(team_id, 'crm.write'));
create policy proposals_delete on public.proposals for delete
  using (public.has_team_permission(team_id, 'crm.write'));

revoke all on table public.proposals from public, anon;
grant select, insert, update, delete on table public.proposals to authenticated;
grant all on table public.proposals to service_role;

create or replace function public.validate_proposal_team_reference()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.leads where id = new.lead_id and team_id = new.team_id
  ) then
    raise exception using errcode = '23514', message = 'proposal lead must belong to the same team';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_proposal_team_reference() from public, anon, authenticated;
drop trigger if exists proposals_validate_team_reference on public.proposals;
create trigger proposals_validate_team_reference
before insert or update of team_id, lead_id on public.proposals
for each row execute procedure public.validate_proposal_team_reference();

drop trigger if exists proposals_audit_change on public.proposals;
create trigger proposals_audit_change after insert or update or delete on public.proposals
for each row execute procedure public.audit_crm_change();
