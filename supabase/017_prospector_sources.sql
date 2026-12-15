-- Reexecutável. A identidade de origem por equipe torna a importação concorrente
-- idempotente no banco; o backend usa ON CONFLICT (team_id, prospector_source_url).
-- Resolva eventuais URLs duplicadas preexistentes antes de criar este índice.
alter table public.leads add column if not exists prospector_source_url text;
create unique index if not exists leads_team_prospector_source_unique
  on public.leads(team_id, prospector_source_url);
