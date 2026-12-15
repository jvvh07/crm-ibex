-- IBEX CRM — histórico de acessos por equipe.
-- Artefato local: não executar automaticamente. Depende de 001 e 013.
-- Nenhuma tabela, política ou registro existente é alterado.

begin;

create table public.user_access_logs (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  ip_address inet,
  user_agent text not null default '' check (char_length(user_agent) <= 256),
  path text not null default '/' check (char_length(path) between 1 and 120),
  login_at timestamptz,
  created_at timestamptz not null default now()
);

create index user_access_logs_team_time_idx
  on public.user_access_logs(team_id, created_at desc, id desc);
create index user_access_logs_team_user_time_idx
  on public.user_access_logs(team_id, user_id, created_at desc, id desc);

alter table public.user_access_logs enable row level security;

create policy user_access_logs_admin_read
  on public.user_access_logs for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.team_members m
      where m.team_id = user_access_logs.team_id
        and m.user_id = auth.uid()
        and m.status = 'active'
        and m.role = 'admin'
    )
  );

-- Não há política de escrita do navegador; o backend valida a associação ativa.
revoke all on public.user_access_logs from public, anon, authenticated, service_role;
grant select on public.user_access_logs to authenticated;
grant insert on public.user_access_logs to service_role;
revoke all on sequence public.user_access_logs_id_seq from public, anon, authenticated, service_role;
grant usage on sequence public.user_access_logs_id_seq to service_role;

commit;
