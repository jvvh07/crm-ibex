-- IBEX CRM — Gestão de equipe real e segura
-- Execute após 011_email_delivery_tracking.sql.

alter table public.team_members
  add column if not exists job_title text,
  add column if not exists department text not null default 'sales',
  add column if not exists phone text,
  add column if not exists monthly_quota numeric(14,2) not null default 0,
  add column if not exists admission_date date;

alter table public.team_invitations
  add column if not exists full_name text,
  add column if not exists job_title text,
  add column if not exists department text not null default 'sales',
  add column if not exists phone text,
  add column if not exists monthly_quota numeric(14,2) not null default 0,
  add column if not exists admission_date date;

alter table public.team_members drop constraint if exists team_members_monthly_quota_check;
alter table public.team_members add constraint team_members_monthly_quota_check check (monthly_quota >= 0);
alter table public.team_invitations drop constraint if exists team_invitations_monthly_quota_check;
alter table public.team_invitations add constraint team_invitations_monthly_quota_check check (monthly_quota >= 0);

create index if not exists team_members_team_status_role_idx
  on public.team_members(team_id, status, role);
create index if not exists team_invitations_team_status_created_idx
  on public.team_invitations(team_id, status, created_at desc);

-- Tokens de convite não podem ficar visíveis para todo membro da equipe.
drop policy if exists invitations_read on public.team_invitations;
create policy invitations_read on public.team_invitations for select using (
  public.has_team_permission(team_id, 'team.members.invite')
  or lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
);

create or replace function public.get_team_roster(p_team_id uuid)
returns table (
  user_id uuid,
  full_name text,
  email text,
  avatar_url text,
  role public.team_role,
  status public.member_status,
  joined_at timestamptz,
  job_title text,
  department text,
  phone text,
  monthly_quota numeric,
  admission_date date
)
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.has_team_permission(p_team_id, 'team.members.read') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return query
  select tm.user_id, coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1)),
         u.email::text, p.avatar_url, tm.role, tm.status, tm.joined_at,
         tm.job_title, tm.department, tm.phone, tm.monthly_quota, tm.admission_date
    from public.team_members tm
    join public.profiles p on p.id = tm.user_id
    join auth.users u on u.id = tm.user_id
   where tm.team_id = p_team_id
   order by (tm.status = 'active') desc, coalesce(nullif(p.full_name, ''), u.email);
end;
$$;

create or replace function public.get_team_pending_invitations(p_team_id uuid)
returns table (
  invitation_id uuid,
  email text,
  role public.team_role,
  expires_at timestamptz,
  full_name text,
  job_title text,
  department text,
  phone text,
  monthly_quota numeric,
  admission_date date
)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_team_permission(p_team_id, 'team.members.invite') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return query
  select i.id, i.email, i.role, i.expires_at, i.full_name, i.job_title,
         i.department, i.phone, i.monthly_quota, i.admission_date
    from public.team_invitations i
   where i.team_id = p_team_id and i.status = 'pending' and i.expires_at > now()
   order by i.created_at desc;
end;
$$;

create or replace function public.create_team_invitation_v2(
  p_team_id uuid,
  p_email text,
  p_role public.team_role default 'member',
  p_full_name text default null,
  p_job_title text default null,
  p_department text default 'sales',
  p_phone text default null,
  p_monthly_quota numeric default 0,
  p_admission_date date default null
) returns public.team_invitations
language plpgsql security definer set search_path = public, auth as $$
declare
  invitation public.team_invitations;
  actor_role public.team_role;
begin
  if not public.has_team_permission(p_team_id, 'team.members.invite') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if nullif(trim(p_email), '') is null or position('@' in p_email) < 2 then
    raise exception 'invalid email' using errcode = '22023';
  end if;
  if coalesce(p_monthly_quota, 0) < 0 then
    raise exception 'monthly quota cannot be negative' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.team_members tm join auth.users u on u.id = tm.user_id
     where tm.team_id = p_team_id and lower(u.email) = lower(trim(p_email)) and tm.status = 'active'
  ) then
    raise exception 'user is already an active team member' using errcode = '23505';
  end if;

  select tm.role into actor_role from public.team_members tm
   where tm.team_id = p_team_id and tm.user_id = auth.uid() and tm.status = 'active';
  if actor_role = 'manager' and p_role <> 'member' then
    raise exception 'managers may only invite members' using errcode = '42501';
  end if;

  insert into public.team_invitations(
    team_id, email, role, invited_by, full_name, job_title, department,
    phone, monthly_quota, admission_date
  ) values (
    p_team_id, lower(trim(p_email)), p_role, auth.uid(), nullif(trim(p_full_name), ''),
    nullif(trim(p_job_title), ''), coalesce(nullif(trim(p_department), ''), 'sales'),
    nullif(trim(p_phone), ''), coalesce(p_monthly_quota, 0), p_admission_date
  )
  on conflict (team_id, email, status) do update set
    role = excluded.role, invited_by = excluded.invited_by,
    full_name = excluded.full_name, job_title = excluded.job_title,
    department = excluded.department, phone = excluded.phone,
    monthly_quota = excluded.monthly_quota, admission_date = excluded.admission_date,
    token = gen_random_uuid(), expires_at = now() + interval '7 days'
  returning * into invitation;

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'team.invitation.created', 'team_invitation', invitation.id::text,
          jsonb_build_object('email', invitation.email, 'role', invitation.role));
  return invitation;
end;
$$;

create or replace function public.update_team_member(
  p_team_id uuid,
  p_user_id uuid,
  p_role public.team_role default null,
  p_status public.member_status default null,
  p_job_title text default null,
  p_department text default null,
  p_phone text default null,
  p_monthly_quota numeric default null,
  p_admission_date date default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  actor_role public.team_role;
  target public.team_members;
  next_role public.team_role;
  next_status public.member_status;
begin
  select tm.role into actor_role from public.team_members tm
   where tm.team_id = p_team_id and tm.user_id = auth.uid() and tm.status = 'active';
  if actor_role is null or actor_role not in ('admin', 'manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if actor_role = 'manager' and not public.has_team_permission(p_team_id, 'team.members.manage') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select * into target from public.team_members
   where team_id = p_team_id and user_id = p_user_id for update;
  if not found then raise exception 'team member not found' using errcode = 'P0002'; end if;

  next_role := coalesce(p_role, target.role);
  next_status := coalesce(p_status, target.status);
  if actor_role = 'manager' and (target.role <> 'member' or next_role <> 'member') then
    raise exception 'managers may only update members' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and (next_role <> target.role or next_status <> target.status) then
    raise exception 'you cannot change your own access or status' using errcode = '42501';
  end if;
  if target.role = 'admin' and target.status = 'active'
     and (next_role <> 'admin' or next_status <> 'active')
     and (select count(*) from public.team_members where team_id = p_team_id and role = 'admin' and status = 'active') <= 1 then
    raise exception 'the team must keep at least one active admin' using errcode = '23514';
  end if;
  if p_monthly_quota is not null and p_monthly_quota < 0 then
    raise exception 'monthly quota cannot be negative' using errcode = '22023';
  end if;

  update public.team_members set
    role = next_role, status = next_status,
    job_title = coalesce(nullif(trim(p_job_title), ''), job_title),
    department = coalesce(nullif(trim(p_department), ''), department),
    phone = coalesce(nullif(trim(p_phone), ''), phone),
    monthly_quota = coalesce(p_monthly_quota, monthly_quota),
    admission_date = coalesce(p_admission_date, admission_date)
  where team_id = p_team_id and user_id = p_user_id;

  insert into public.audit_logs(team_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_team_id, auth.uid(), 'team.member.updated', 'team_member', p_user_id::text,
          jsonb_build_object('previous_role', target.role, 'role', next_role,
                             'previous_status', target.status, 'status', next_status));
end;
$$;

-- Convites novos carregam os dados profissionais para a associação aceita.
create or replace function public.accept_team_invitation(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare invitation public.team_invitations;
begin
  select * into invitation from public.team_invitations
   where token = p_token and status = 'pending' and expires_at > now()
     and lower(email) = lower(coalesce(auth.jwt()->>'email', '')) for update;
  if not found then raise exception 'invitation invalid or expired'; end if;

  update public.profiles set full_name = coalesce(nullif(invitation.full_name, ''), full_name)
   where id = auth.uid();
  insert into public.team_members(
    team_id, user_id, role, status, job_title, department, phone, monthly_quota, admission_date
  ) values (
    invitation.team_id, auth.uid(), invitation.role, 'active', invitation.job_title,
    invitation.department, invitation.phone, invitation.monthly_quota, invitation.admission_date
  ) on conflict(team_id, user_id) do update set
    role = excluded.role, status = 'active', job_title = excluded.job_title,
    department = excluded.department, phone = excluded.phone,
    monthly_quota = excluded.monthly_quota, admission_date = excluded.admission_date;
  update public.team_invitations set status = 'accepted' where id = invitation.id;
  return invitation.team_id;
end;
$$;

revoke all on function public.get_team_roster(uuid) from public, anon;
revoke all on function public.get_team_pending_invitations(uuid) from public, anon;
revoke all on function public.create_team_invitation_v2(uuid,text,public.team_role,text,text,text,text,numeric,date) from public, anon;
revoke all on function public.update_team_member(uuid,uuid,public.team_role,public.member_status,text,text,text,numeric,date) from public, anon;
grant execute on function public.get_team_roster(uuid) to authenticated;
grant execute on function public.get_team_pending_invitations(uuid) to authenticated;
grant execute on function public.create_team_invitation_v2(uuid,text,public.team_role,text,text,text,text,numeric,date) to authenticated;
grant execute on function public.update_team_member(uuid,uuid,public.team_role,public.member_status,text,text,text,numeric,date) to authenticated;
