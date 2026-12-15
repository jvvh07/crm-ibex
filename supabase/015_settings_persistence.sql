-- IBEX CRM — persistência real de perfil, workspace e preferências
-- Execute após 014_admin_observability.sql.

alter table public.profiles
  add column if not exists phone text,
  add column if not exists bio text,
  add column if not exists linkedin_url text;

create table if not exists public.user_preferences (
  user_id uuid not null references public.profiles(id) on delete cascade,
  key text not null check (char_length(key) between 1 and 80),
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.user_preferences enable row level security;
drop policy if exists user_preferences_own on public.user_preferences;
create policy user_preferences_own on public.user_preferences for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.user_preferences from public, anon;
grant select, insert, update, delete on public.user_preferences to authenticated;

drop trigger if exists user_preferences_updated on public.user_preferences;
create trigger user_preferences_updated before update on public.user_preferences
for each row execute procedure public.set_updated_at();

create or replace function public.update_my_crm_profile(
  p_team_id uuid,
  p_full_name text,
  p_phone text default null,
  p_bio text default null,
  p_linkedin_url text default null,
  p_job_title text default null,
  p_department text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_team_member(p_team_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_full_name, ''))) not between 2 and 120 then
    raise exception 'full name must have between 2 and 120 characters' using errcode = '22023';
  end if;
  if p_linkedin_url is not null and trim(p_linkedin_url) <> '' and trim(p_linkedin_url) !~ '^https://([a-z]{2,3}\.)?linkedin\.com/' then
    raise exception 'invalid LinkedIn URL' using errcode = '22023';
  end if;

  update public.profiles set
    full_name = trim(p_full_name),
    phone = nullif(left(trim(coalesce(p_phone, '')), 40), ''),
    bio = nullif(left(trim(coalesce(p_bio, '')), 600), ''),
    linkedin_url = nullif(left(trim(coalesce(p_linkedin_url, '')), 300), '')
  where id = auth.uid();

  update public.team_members set
    job_title = coalesce(nullif(left(trim(coalesce(p_job_title, '')), 120), ''), job_title),
    department = coalesce(nullif(left(trim(coalesce(p_department, '')), 80), ''), department)
  where team_id = p_team_id and user_id = auth.uid();

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'profile.updated', 'profile', auth.uid()::text,
          jsonb_build_object('job_title', nullif(trim(coalesce(p_job_title, '')), ''), 'department', nullif(trim(coalesce(p_department, '')), '')));
end;
$$;

create or replace function public.update_workspace_settings(
  p_team_id uuid,
  p_name text,
  p_settings jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare settings jsonb := coalesce(p_settings, '{}'::jsonb);
begin
  if not public.has_team_permission(p_team_id, 'team.settings.write') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'workspace name must have between 2 and 120 characters' using errcode = '22023';
  end if;
  if coalesce(settings->>'currency', 'BRL') not in ('BRL','USD','EUR') then
    raise exception 'invalid currency' using errcode = '22023';
  end if;
  if coalesce(settings->>'date_format', 'DD/MM/AAAA') not in ('DD/MM/AAAA','MM/DD/AAAA','AAAA-MM-DD') then
    raise exception 'invalid date format' using errcode = '22023';
  end if;
  if coalesce((settings->>'fiscal_start_month')::integer, 1) not between 1 and 12 then
    raise exception 'invalid fiscal start month' using errcode = '22023';
  end if;

  update public.teams set name = trim(p_name) where id = p_team_id;
  insert into public.team_settings(team_id, key, value)
  values (p_team_id, 'workspace', jsonb_build_object(
    'currency', coalesce(settings->>'currency', 'BRL'),
    'timezone', left(coalesce(settings->>'timezone', 'America/Sao_Paulo'), 80),
    'date_format', coalesce(settings->>'date_format', 'DD/MM/AAAA'),
    'fiscal_start_month', coalesce((settings->>'fiscal_start_month')::integer, 1)
  )) on conflict(team_id, key) do update set value = excluded.value, updated_at = now();

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'workspace.updated', 'team', p_team_id::text,
          jsonb_build_object('name', trim(p_name)));
end;
$$;

revoke all on function public.update_my_crm_profile(uuid,text,text,text,text,text,text) from public, anon;
revoke all on function public.update_workspace_settings(uuid,text,jsonb) from public, anon;
grant execute on function public.update_my_crm_profile(uuid,text,text,text,text,text,text) to authenticated;
grant execute on function public.update_workspace_settings(uuid,text,jsonb) to authenticated;
