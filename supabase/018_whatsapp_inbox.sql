-- WhatsApp inbox. Apply after 017. Re-executable; no provider credentials/QRs.
-- Media paths: <tenant UUID>/<conversation UUID>/<uploader UUID>/<random filename>.
-- Worker paths may use a generated UUID as uploader; browser upload is auth.uid().

alter table public.team_role_permissions drop constraint if exists team_role_permissions_permission_check;
alter table public.team_role_permissions add constraint team_role_permissions_permission_check check (permission in (
  '*','crm.read','crm.write','crm.delete','crm.bulk_delete','team.members.read','team.members.invite',
  'team.members.manage','team.settings.write','audit.read','whatsapp.read','whatsapp.send','whatsapp.assign','whatsapp.manage'
));
insert into public.role_permissions(role,permission) values
  ('manager','whatsapp.read'),('manager','whatsapp.send'),('manager','whatsapp.assign'),('manager','whatsapp.manage'),
  ('member','whatsapp.read'),('member','whatsapp.send'),('member','whatsapp.assign') on conflict do nothing;
-- Seed only on first installation: never undo a tenant's revoked permissions on reapply.
do $$ begin
  if to_regclass('public.whatsapp_teams') is null then
    insert into public.team_role_permissions(team_id,role,permission)
    select t.id,r.role,r.permission from public.teams t cross join public.role_permissions r
    where r.permission like 'whatsapp.%' on conflict do nothing;
  end if;
end $$;

create or replace function public.set_team_role_permission(p_team_id uuid,p_role public.team_role,p_permission text,p_enabled boolean)
returns void language plpgsql security definer set search_path=public as $$
declare actor_role public.team_role;
begin
  select role into actor_role from public.team_members where team_id=p_team_id and user_id=auth.uid() and status='active';
  if (actor_role is null or actor_role<>'admin') and not public.is_platform_admin() then
    raise exception 'only administrators may change role permissions' using errcode='42501';
  end if;
  if p_role='admin' then raise exception 'administrator permissions are immutable' using errcode='42501'; end if;
  if p_permission is null or p_permission not in ('crm.read','crm.write','crm.delete','crm.bulk_delete',
    'team.members.read','team.members.invite','team.members.manage','team.settings.write','audit.read',
    'whatsapp.read','whatsapp.send','whatsapp.assign','whatsapp.manage') then
    raise exception 'unknown permission' using errcode='22023';
  end if;
  if p_enabled then
    insert into public.team_role_permissions(team_id,role,permission) values(p_team_id,p_role,p_permission) on conflict do nothing;
  else delete from public.team_role_permissions where team_id=p_team_id and role=p_role and permission=p_permission; end if;
  insert into public.audit_logs(team_id,actor_id,action,entity_type,entity_id,metadata)
  values(p_team_id,auth.uid(),'rbac.permission.updated','team_role',p_role::text,jsonb_build_object('permission',p_permission,'enabled',p_enabled));
end $$;

create table if not exists public.whatsapp_teams (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check(char_length(btrim(name)) between 1 and 120), description text not null default '' check(char_length(description)<=2000),
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id,team_id)
);
create table if not exists public.whatsapp_team_members (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id) on delete cascade,
  whatsapp_team_id uuid not null, user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'agent' check(role in ('manager','agent')),
  can_manage_connections boolean not null default false, can_send boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(whatsapp_team_id,user_id),
  foreign key(whatsapp_team_id,team_id) references public.whatsapp_teams(id,team_id) on delete cascade,
  foreign key(team_id,user_id) references public.team_members(team_id,user_id) on delete cascade
);
create table if not exists public.whatsapp_connections (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id) on delete cascade,
  whatsapp_team_id uuid not null, owner_user_id uuid references public.profiles(id) on delete restrict,
  kind text not null check(kind in ('shared','personal')),
  phone_e164 text check(phone_e164 ~ '^\+[1-9][0-9]{6,14}$'), display_name text not null default '' check(char_length(display_name)<=120),
  status text not null default 'disconnected' check(status in ('disconnected','connecting','qr','connected','reconnecting','paused','logged_out','error')),
  session_key uuid not null default gen_random_uuid() unique, last_connected_at timestamptz, last_error text check(char_length(last_error)<=500),
  lease_owner text, lease_expires_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check((kind='personal' and owner_user_id is not null) or (kind='shared' and owner_user_id is null)),
  check((lease_owner is null)=(lease_expires_at is null)),
  unique(id,team_id,whatsapp_team_id), unique(id,team_id),
  foreign key(whatsapp_team_id,team_id) references public.whatsapp_teams(id,team_id) on delete cascade
);
create unique index if not exists whatsapp_connections_phone_uidx on public.whatsapp_connections(phone_e164) where phone_e164 is not null;
create table if not exists public.whatsapp_signatures (
  id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id) on delete cascade,
  whatsapp_team_id uuid not null,user_id uuid not null references public.profiles(id) on delete cascade,
  enabled boolean not null default true, template text not null default '{{name}} | {{role}}:' check(char_length(template)<=500),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(whatsapp_team_id,user_id),
  foreign key(whatsapp_team_id,team_id) references public.whatsapp_teams(id,team_id) on delete cascade,
  foreign key(whatsapp_team_id,user_id) references public.whatsapp_team_members(whatsapp_team_id,user_id) on delete cascade
);
create table if not exists public.whatsapp_conversations (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,
  whatsapp_team_id uuid not null,connection_id uuid not null,
  remote_jid text not null check(remote_jid ~ '^[0-9]+@(s\.whatsapp\.net|lid)$'),
  phone_e164 text check(phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),contact_name text not null default '' check(char_length(contact_name)<=200),
  lead_id uuid references public.leads(id) on delete set null,assigned_user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'open' check(status in ('open','waiting','resolved','archived')),
  last_message_at timestamptz,last_message_preview text not null default '' check(char_length(last_message_preview)<=500),
  unread_count integer not null default 0 check(unread_count>=0),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(connection_id,remote_jid),unique(id,team_id,connection_id),unique(id,team_id),
  foreign key(connection_id,team_id,whatsapp_team_id) references public.whatsapp_connections(id,team_id,whatsapp_team_id) on delete cascade
);
create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,
  conversation_id uuid not null,connection_id uuid not null,provider_message_id text check(char_length(provider_message_id) between 1 and 200),
  direction text not null check(direction in ('inbound','outbound')),
  type text not null check(type in ('text','image','gif','sticker','video','audio','document','location','contact','reaction','unsupported')),
  body text not null default '' check(char_length(body)<=20000),sender_user_id uuid references public.profiles(id) on delete set null,
  signature_text text,reply_to_message_id uuid references public.whatsapp_messages(id) on delete set null,
  status text not null default 'queued' check(status in ('queued','sending','sent','delivered','read','failed')),
  provider_timestamp timestamptz,error_code text,error_message text check(char_length(error_message)<=500),
  raw_metadata jsonb not null default '{}' check(jsonb_typeof(raw_metadata)='object' and raw_metadata - array['location','contact','reaction','forwarded','provider_type','signature_message_id']::text[]='{}'::jsonb),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(connection_id,provider_message_id),unique(id,team_id,connection_id),unique(id,team_id),
  foreign key(conversation_id,team_id,connection_id) references public.whatsapp_conversations(id,team_id,connection_id) on delete cascade
);
create table if not exists public.whatsapp_attachments (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,message_id uuid not null,
  storage_path text not null unique,mime_type text not null,file_name text not null check(char_length(file_name) between 1 and 255),
  size_bytes bigint not null check(size_bytes between 1 and 67108864),duration_seconds numeric check(duration_seconds>=0),
  width integer check(width>0),height integer check(height>0),thumbnail_path text,sha256 text check(sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(message_id,sha256),foreign key(message_id,team_id) references public.whatsapp_messages(id,team_id) on delete cascade
);
create table if not exists public.whatsapp_assignments (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,conversation_id uuid not null,
  from_user_id uuid references public.profiles(id) on delete set null,to_user_id uuid references public.profiles(id) on delete set null,
  changed_by uuid references public.profiles(id) on delete set null,action text not null check(action in ('claim','transfer','release','resolve','reopen')),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  foreign key(conversation_id,team_id) references public.whatsapp_conversations(id,team_id) on delete cascade
);
create table if not exists public.whatsapp_outbox (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,
  connection_id uuid not null,message_id uuid not null unique,
  idempotency_key text not null check(char_length(btrim(idempotency_key)) between 1 and 200),
  request_attachment jsonb,
  status text not null default 'queued' check(status in ('queued','sending','sent','failed')),
  attempts integer not null default 0 check(attempts>=0),available_at timestamptz not null default now(),locked_at timestamptz,locked_by text,
  provider_message_id text,last_error_code text,dead_letter_at timestamptz,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(team_id,idempotency_key),foreign key(message_id,team_id,connection_id) references public.whatsapp_messages(id,team_id,connection_id) on delete cascade
);
alter table public.whatsapp_outbox add column if not exists request_attachment jsonb;
create table if not exists public.whatsapp_audit_logs (
  id uuid primary key default gen_random_uuid(),team_id uuid not null references public.teams(id) on delete cascade,
  whatsapp_team_id uuid,actor_id uuid references public.profiles(id) on delete set null,action text not null,
  entity_type text not null,entity_id uuid,metadata jsonb not null default '{}' check(jsonb_typeof(metadata)='object' and metadata-array['status','kind','error_code','from_user_id','to_user_id']::text[]='{}'::jsonb),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  foreign key(whatsapp_team_id,team_id) references public.whatsapp_teams(id,team_id) on delete cascade
);

create index if not exists whatsapp_members_user_idx on public.whatsapp_team_members(user_id,team_id);
create index if not exists whatsapp_connections_team_idx on public.whatsapp_connections(team_id,whatsapp_team_id);
create index if not exists whatsapp_conversations_recent_idx on public.whatsapp_conversations(team_id,whatsapp_team_id,last_message_at desc,id);
create index if not exists whatsapp_conversations_assigned_idx on public.whatsapp_conversations(team_id,assigned_user_id,status);
create index if not exists whatsapp_messages_cursor_idx on public.whatsapp_messages(conversation_id,created_at desc,id);
create index if not exists whatsapp_attachments_message_idx on public.whatsapp_attachments(message_id);
create index if not exists whatsapp_assignments_conversation_idx on public.whatsapp_assignments(conversation_id,created_at);
create index if not exists whatsapp_outbox_available_idx on public.whatsapp_outbox(available_at,created_at) where status='queued';
create index if not exists whatsapp_audit_team_idx on public.whatsapp_audit_logs(team_id,created_at desc);

-- Helpers are SECURITY DEFINER to avoid recursive RLS; every authorization uses
-- live membership and RBAC, never an authorization claim cached in the JWT.
create or replace function public.whatsapp_tenant_admin(p_team_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.team_members where team_id=p_team_id and user_id=auth.uid() and status='active' and role='admin');
$$;
create or replace function public.whatsapp_team_access(p_whatsapp_team_id uuid,p_permission text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.whatsapp_teams t where t.id=p_whatsapp_team_id
    and (t.is_active or p_permission='whatsapp.manage') and public.has_team_permission(t.team_id,p_permission)
    and (public.whatsapp_tenant_admin(t.team_id) or exists(
      select 1 from public.whatsapp_team_members m join public.team_members tm on tm.team_id=m.team_id and tm.user_id=m.user_id
      where m.whatsapp_team_id=t.id and m.user_id=auth.uid() and tm.status='active'
      and (p_permission<>'whatsapp.send' or m.can_send) and (p_permission<>'whatsapp.manage' or m.role='manager'))));
$$;
create or replace function public.whatsapp_connection_access(p_connection_id uuid,p_permission text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.whatsapp_connections c where c.id=p_connection_id
    and public.whatsapp_team_access(c.whatsapp_team_id,p_permission)
    and (c.kind='shared' or c.owner_user_id=auth.uid() or public.whatsapp_tenant_admin(c.team_id)));
$$;
create or replace function public.whatsapp_manage_connection(p_team_id uuid,p_whatsapp_team_id uuid,p_kind text,p_owner_user_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.whatsapp_teams t where t.id=p_whatsapp_team_id and t.team_id=p_team_id)
    and (public.whatsapp_tenant_admin(p_team_id)
      or (p_kind='personal' and p_owner_user_id=auth.uid()
        and public.whatsapp_team_access(p_whatsapp_team_id,'whatsapp.read'))
      or (public.has_team_permission(p_team_id,'whatsapp.manage') and exists(
        select 1 from public.whatsapp_team_members m join public.team_members tm on tm.team_id=m.team_id and tm.user_id=m.user_id
        where m.team_id=p_team_id and m.whatsapp_team_id=p_whatsapp_team_id and m.user_id=auth.uid() and tm.status='active'
        and (m.role='manager' or m.can_manage_connections) and (p_kind='shared' or p_owner_user_id=auth.uid()))));
$$;
create or replace function public.whatsapp_conversation_access(p_conversation_id uuid,p_permission text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.whatsapp_conversations c where c.id=p_conversation_id
    and public.whatsapp_connection_access(c.connection_id,p_permission));
$$;

create or replace function public.validate_whatsapp_references()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_conversation uuid; v_prefix text;
begin
  if tg_table_name='whatsapp_team_members' then
    if not exists(select 1 from public.team_members where team_id=new.team_id and user_id=new.user_id and status='active') then
      raise exception 'WhatsApp member must be active in same team' using errcode='23514'; end if;
  elsif tg_table_name='whatsapp_connections' then
    if new.owner_user_id is not null and not exists(select 1 from public.whatsapp_team_members m join public.team_members t on t.team_id=m.team_id and t.user_id=m.user_id
      where m.whatsapp_team_id=new.whatsapp_team_id and m.team_id=new.team_id and m.user_id=new.owner_user_id and t.status='active') then
      raise exception 'personal owner must be active WhatsApp member of same team' using errcode='23514'; end if;
  elsif tg_table_name='whatsapp_conversations' then
    if new.lead_id is not null and not exists(select 1 from public.leads where id=new.lead_id and team_id=new.team_id) then
      raise exception 'Lead must belong to same team' using errcode='23514'; end if;
  elsif tg_table_name='whatsapp_messages' then
    if new.reply_to_message_id is not null and not exists(select 1 from public.whatsapp_messages where id=new.reply_to_message_id and conversation_id=new.conversation_id and team_id=new.team_id) then
      raise exception 'reply must reference same conversation' using errcode='23514'; end if;
  elsif tg_table_name='whatsapp_attachments' then
    select conversation_id into v_conversation from public.whatsapp_messages where id=new.message_id and team_id=new.team_id;
    v_prefix:=new.team_id::text||'/'||v_conversation::text||'/';
    if v_conversation is null or new.storage_path not like v_prefix||'%' or
      (new.thumbnail_path is not null and new.thumbnail_path not like v_prefix||'%') or new.storage_path like '%..%' then
      raise exception 'attachment path must belong to same conversation' using errcode='23514'; end if;
  end if;
  return new;
end $$;

do $$ declare n text; begin
  foreach n in array array['whatsapp_teams','whatsapp_team_members','whatsapp_connections','whatsapp_signatures','whatsapp_conversations',
    'whatsapp_messages','whatsapp_attachments','whatsapp_assignments','whatsapp_outbox','whatsapp_audit_logs'] loop
    execute format('alter table public.%I enable row level security',n);
    execute format('revoke all on public.%I from public,anon,authenticated',n);
    execute format('grant select on public.%I to authenticated',n);
    execute format('grant all on public.%I to service_role',n);
    execute format('drop trigger if exists whatsapp_updated on public.%I',n);
    execute format('create trigger whatsapp_updated before update on public.%I for each row execute function public.set_updated_at()',n);
  end loop;
  foreach n in array array['whatsapp_team_members','whatsapp_connections','whatsapp_conversations','whatsapp_messages','whatsapp_attachments'] loop
    execute format('drop trigger if exists whatsapp_validate on public.%I',n);
    execute format('create trigger whatsapp_validate before insert or update on public.%I for each row execute function public.validate_whatsapp_references()',n);
  end loop;
end $$;
-- Restrict mutable browser columns so RLS cannot be used to forge worker state
-- or to move existing relationships into another team.
grant insert(team_id,name,description,is_active),update(name,description,is_active),delete on public.whatsapp_teams to authenticated;
grant insert(team_id,whatsapp_team_id,user_id,role,can_manage_connections,can_send),update(role,can_manage_connections,can_send),delete on public.whatsapp_team_members to authenticated;
grant insert(team_id,whatsapp_team_id,kind,owner_user_id,display_name),update(display_name),delete on public.whatsapp_connections to authenticated;
grant insert(team_id,whatsapp_team_id,user_id,enabled,template),update(enabled,template),delete on public.whatsapp_signatures to authenticated;
grant update(lead_id,unread_count) on public.whatsapp_conversations to authenticated;

drop policy if exists whatsapp_teams_read on public.whatsapp_teams;
create policy whatsapp_teams_read on public.whatsapp_teams for select to authenticated using (public.whatsapp_team_access(id,'whatsapp.read') or public.whatsapp_team_access(id,'whatsapp.manage'));
drop policy if exists whatsapp_teams_insert on public.whatsapp_teams;
create policy whatsapp_teams_insert on public.whatsapp_teams for insert to authenticated with check(public.whatsapp_tenant_admin(team_id));
drop policy if exists whatsapp_teams_update on public.whatsapp_teams;
create policy whatsapp_teams_update on public.whatsapp_teams for update to authenticated using(public.whatsapp_team_access(id,'whatsapp.manage')) with check(public.whatsapp_team_access(id,'whatsapp.manage'));
drop policy if exists whatsapp_teams_delete on public.whatsapp_teams;
create policy whatsapp_teams_delete on public.whatsapp_teams for delete to authenticated using(public.whatsapp_tenant_admin(team_id));
drop policy if exists whatsapp_members_read on public.whatsapp_team_members;
create policy whatsapp_members_read on public.whatsapp_team_members for select to authenticated using(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.read'));
drop policy if exists whatsapp_members_manage on public.whatsapp_team_members;
create policy whatsapp_members_manage on public.whatsapp_team_members for all to authenticated using(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.manage')) with check(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.manage'));
drop policy if exists whatsapp_connections_read on public.whatsapp_connections;
create policy whatsapp_connections_read on public.whatsapp_connections for select to authenticated using(public.whatsapp_connection_access(id,'whatsapp.read'));
drop policy if exists whatsapp_connections_manage on public.whatsapp_connections;
create policy whatsapp_connections_manage on public.whatsapp_connections for all to authenticated
  using(public.whatsapp_manage_connection(team_id,whatsapp_team_id,kind,owner_user_id))
  with check(public.whatsapp_manage_connection(team_id,whatsapp_team_id,kind,owner_user_id));
drop policy if exists whatsapp_signatures_read on public.whatsapp_signatures;
create policy whatsapp_signatures_read on public.whatsapp_signatures for select to authenticated using(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.read'));
drop policy if exists whatsapp_signatures_manage on public.whatsapp_signatures;
create policy whatsapp_signatures_manage on public.whatsapp_signatures for all to authenticated using(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.manage')) with check(public.whatsapp_team_access(whatsapp_team_id,'whatsapp.manage'));
drop policy if exists whatsapp_conversations_read on public.whatsapp_conversations;
create policy whatsapp_conversations_read on public.whatsapp_conversations for select to authenticated using(public.whatsapp_connection_access(connection_id,'whatsapp.read'));
drop policy if exists whatsapp_conversations_update on public.whatsapp_conversations;
create policy whatsapp_conversations_update on public.whatsapp_conversations for update to authenticated
  using(public.whatsapp_connection_access(connection_id,'whatsapp.read') and public.whatsapp_connection_access(connection_id,'whatsapp.send'))
  with check(public.whatsapp_connection_access(connection_id,'whatsapp.read') and public.whatsapp_connection_access(connection_id,'whatsapp.send'));
drop policy if exists whatsapp_messages_read on public.whatsapp_messages;
create policy whatsapp_messages_read on public.whatsapp_messages for select to authenticated using(public.whatsapp_conversation_access(conversation_id,'whatsapp.read'));
drop policy if exists whatsapp_attachments_read on public.whatsapp_attachments;
create policy whatsapp_attachments_read on public.whatsapp_attachments for select to authenticated using(exists(select 1 from public.whatsapp_messages m where m.id=message_id and public.whatsapp_conversation_access(m.conversation_id,'whatsapp.read')));
drop policy if exists whatsapp_assignments_read on public.whatsapp_assignments;
create policy whatsapp_assignments_read on public.whatsapp_assignments for select to authenticated using(public.whatsapp_conversation_access(conversation_id,'whatsapp.read'));
-- Outbox has NO browser policy. Audit visibility is limited to administrators/managers.
drop policy if exists whatsapp_audit_read on public.whatsapp_audit_logs;
create policy whatsapp_audit_read on public.whatsapp_audit_logs for select to authenticated using(public.whatsapp_tenant_admin(team_id) or public.whatsapp_team_access(whatsapp_team_id,'whatsapp.manage'));

-- Creation RPC enrolls a tenant manager atomically, so creating a first team
-- does not require membership of a team which does not exist yet.
create or replace function public.create_whatsapp_team(p_team_id uuid,p_name text,p_description text default '')
returns public.whatsapp_teams language plpgsql security definer set search_path=public as $$
declare t public.whatsapp_teams;
begin
  if not public.is_team_member(p_team_id) or not public.has_team_permission(p_team_id,'whatsapp.manage') then
    raise exception 'not authorized to create WhatsApp team' using errcode='42501'; end if;
  insert into public.whatsapp_teams(team_id,name,description) values(p_team_id,p_name,coalesce(p_description,'')) returning * into t;
  insert into public.whatsapp_team_members(team_id,whatsapp_team_id,user_id,role,can_manage_connections)
  values(p_team_id,t.id,auth.uid(),'manager',true);
  return t;
end $$;
create or replace function public.set_whatsapp_conversation_status(p_conversation_id uuid,p_status text)
returns public.whatsapp_conversations language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations; v_previous text;
begin
  select * into c from public.whatsapp_conversations where id=p_conversation_id for update;
  if not found or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.read')
    or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.assign') then
    raise exception 'not authorized to change conversation status' using errcode='42501'; end if;
  if p_status is null or p_status not in ('open','waiting','resolved','archived') then
    raise exception 'invalid conversation status' using errcode='22023'; end if;
  v_previous:=c.status;
  if v_previous=p_status then return c; end if;
  update public.whatsapp_conversations set status=p_status where id=c.id returning * into c;
  if p_status='resolved' or (v_previous in ('resolved','archived') and p_status='open') then
    insert into public.whatsapp_assignments(team_id,conversation_id,from_user_id,to_user_id,changed_by,action)
    values(c.team_id,c.id,c.assigned_user_id,c.assigned_user_id,auth.uid(),case when p_status='resolved' then 'resolve' else 'reopen' end);
  end if;
  insert into public.whatsapp_audit_logs(team_id,whatsapp_team_id,actor_id,action,entity_type,entity_id,metadata)
  values(c.team_id,c.whatsapp_team_id,auth.uid(),'status','conversation',c.id,jsonb_build_object('status',p_status));
  return c;
end $$;
create or replace function public.assign_whatsapp_conversation(p_conversation_id uuid,p_user_id uuid)
returns public.whatsapp_conversations language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations; v_previous uuid; v_action text;
begin
  select * into c from public.whatsapp_conversations where id=p_conversation_id for update;
  if not found or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.read') or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.assign') then
    raise exception 'not authorized to assign conversation' using errcode='42501'; end if;
  if p_user_id is not null and not exists(
    select 1 from public.team_members tm where tm.team_id=c.team_id and tm.user_id=p_user_id and tm.status='active'
      and (tm.role='admin' or exists(select 1 from public.whatsapp_team_members m where m.whatsapp_team_id=c.whatsapp_team_id and m.user_id=p_user_id))
      and exists(select 1 from public.whatsapp_connections wc where wc.id=c.connection_id and (wc.kind='shared' or wc.owner_user_id=p_user_id or tm.role='admin'))
  ) then raise exception 'assignee must be authorized member' using errcode='42501'; end if;
  v_previous:=c.assigned_user_id;
  if v_previous is not distinct from p_user_id then return c; end if;
  v_action:=case when p_user_id is null then 'release' when p_user_id=auth.uid() then 'claim' else 'transfer' end;
  update public.whatsapp_conversations set assigned_user_id=p_user_id where id=c.id returning * into c;
  insert into public.whatsapp_assignments(team_id,conversation_id,from_user_id,to_user_id,changed_by,action)
  values(c.team_id,c.id,v_previous,p_user_id,auth.uid(),v_action);
  insert into public.whatsapp_audit_logs(team_id,whatsapp_team_id,actor_id,action,entity_type,entity_id,metadata)
  values(c.team_id,c.whatsapp_team_id,auth.uid(),v_action,'conversation',c.id,jsonb_build_object('from_user_id',v_previous,'to_user_id',p_user_id));
  return c;
end $$;
create or replace function public.claim_whatsapp_conversation(p_conversation_id uuid)
returns public.whatsapp_conversations language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations;
begin
  select * into c from public.whatsapp_conversations where id=p_conversation_id for update;
  if not found or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.assign') then
    raise exception 'not authorized to claim conversation' using errcode='42501'; end if;
  if c.assigned_user_id is not null and c.assigned_user_id<>auth.uid() then
    raise exception 'conversation already assigned; use explicit transfer' using errcode='40001'; end if;
  return public.assign_whatsapp_conversation(p_conversation_id,auth.uid());
end $$;

create or replace function public.enqueue_whatsapp_message(p_conversation_id uuid,p_type text,p_body text,p_attachment jsonb,p_idempotency_key text)
returns public.whatsapp_messages language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations; m public.whatsapp_messages; v_path text; v_object jsonb; v_size bigint; v_prior_attachment jsonb;
begin
  select * into c from public.whatsapp_conversations where id=p_conversation_id;
  if not found or not public.whatsapp_conversation_access(c.id,'whatsapp.read') or not public.whatsapp_conversation_access(c.id,'whatsapp.send') then
    raise exception 'not authorized to send message' using errcode='42501'; end if;
  if p_idempotency_key is null or char_length(btrim(p_idempotency_key)) not between 1 and 200 then
    raise exception 'invalid idempotency key' using errcode='22023'; end if;
  -- Serialize by tenant + key, including simultaneous calls on different conversations.
  perform pg_advisory_xact_lock(hashtextextended(c.team_id::text||':'||p_idempotency_key,0));
  select msg.* into m from public.whatsapp_outbox o join public.whatsapp_messages msg on msg.id=o.message_id
    where o.team_id=c.team_id and o.idempotency_key=p_idempotency_key;
  if found then
    select o.request_attachment into v_prior_attachment from public.whatsapp_outbox o
      where o.team_id=c.team_id and o.idempotency_key=p_idempotency_key;
    if m.conversation_id<>c.id or m.sender_user_id is distinct from auth.uid() or m.type is distinct from p_type or m.body is distinct from coalesce(p_body,'')
      or v_prior_attachment is distinct from p_attachment then
      raise exception 'idempotency key already used for another request' using errcode='22023'; end if;
    return m;
  end if;
  if p_type is null or p_type not in ('text','image','gif','sticker','video','audio','document','location','contact','reaction')
    or char_length(coalesce(p_body,''))>20000 or (p_type='text' and btrim(coalesce(p_body,''))='') then
    raise exception 'invalid message payload' using errcode='22023'; end if;
  if p_attachment is not null then
    if jsonb_typeof(p_attachment)<>'object' then raise exception 'invalid attachment' using errcode='22023'; end if;
    v_path:=p_attachment->>'storage_path';
    if v_path is not null then
      if v_path not like c.team_id::text||'/'||c.id::text||'/'||auth.uid()::text||'/%' or v_path like '%..%' then
        raise exception 'attachment path not authorized' using errcode='42501'; end if;
      select metadata into v_object from storage.objects where bucket_id='whatsapp-media' and name=v_path;
      if not found then raise exception 'attachment object missing' using errcode='22023'; end if;
      v_size:=(v_object->>'size')::bigint;
      if v_size is null or v_size<1 or v_size>(case when p_type in ('image','gif','sticker') then 15728640 when p_type='audio' then 26214400 else 67108864 end)
        or v_object->>'mimetype' is distinct from p_attachment->>'mime_type' then
        raise exception 'attachment size or MIME mismatch' using errcode='22023'; end if;
    else
      if p_type not in ('location','contact','reaction') then raise exception 'attachment storage path required' using errcode='22023'; end if;
    end if;
  elsif p_type in ('image','gif','sticker','video','audio','document','location','contact','reaction') then
    raise exception 'attachment payload required' using errcode='22023';
  end if;
  insert into public.whatsapp_messages(team_id,conversation_id,connection_id,direction,type,body,sender_user_id,raw_metadata,reply_to_message_id)
  values(c.team_id,c.id,c.connection_id,'outbound',p_type,coalesce(p_body,''),auth.uid(),coalesce(p_attachment->'metadata','{}'::jsonb),(p_attachment->>'reply_to_message_id')::uuid) returning * into m;
  if v_path is not null then
    insert into public.whatsapp_attachments(team_id,message_id,storage_path,mime_type,file_name,size_bytes,sha256)
    values(c.team_id,m.id,v_path,p_attachment->>'mime_type',p_attachment->>'file_name',v_size,p_attachment->>'sha256');
  end if;
  insert into public.whatsapp_outbox(team_id,connection_id,message_id,idempotency_key,request_attachment)
  values(c.team_id,c.connection_id,m.id,p_idempotency_key,p_attachment);
  return m;
end $$;

create or replace function public.lease_whatsapp_connection(p_connection_id uuid,p_worker_id text,p_seconds int)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if p_worker_id is null or char_length(btrim(p_worker_id)) not between 1 and 120 or p_seconds is null or p_seconds not between 5 and 300 then
    raise exception 'invalid lease parameters' using errcode='22023'; end if;
  update public.whatsapp_connections set lease_owner=p_worker_id,lease_expires_at=clock_timestamp()+make_interval(secs=>p_seconds)
  where id=p_connection_id and (lease_owner=p_worker_id or lease_expires_at is null or lease_expires_at<=clock_timestamp());
  return found;
end $$;
create or replace function public.lease_whatsapp_outbox(p_worker_id text,p_limit int)
returns setof public.whatsapp_outbox language plpgsql security definer set search_path=public as $$
begin
  if p_worker_id is null or char_length(btrim(p_worker_id)) not between 1 and 120 or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'invalid outbox lease parameters' using errcode='22023'; end if;
  return query
  with candidates as (
    select o.id from public.whatsapp_outbox o join public.whatsapp_connections c on c.id=o.connection_id
    where o.status='queued' and o.available_at<=now() and c.lease_owner=p_worker_id and c.lease_expires_at>clock_timestamp()
    order by o.available_at,o.created_at,o.id for update of o,c skip locked limit p_limit
  ), leased as (
    update public.whatsapp_outbox o set status='sending',attempts=o.attempts+1,locked_at=clock_timestamp(),locked_by=p_worker_id
    from candidates candidate where o.id=candidate.id and exists(
      select 1 from public.whatsapp_connections c where c.id=o.connection_id
        and c.lease_owner=p_worker_id and c.lease_expires_at>clock_timestamp()) returning o.*
  ), messages as (
    update public.whatsapp_messages m set status='sending' from leased l where m.id=l.message_id returning m.id
  ) select l.* from leased l;
  -- A stale sending row is deliberately not leased again. Worker reconciliation
  -- must establish provider outcome before returning it to queued or marking sent.
end $$;

-- The worker calls this immediately before provider.send. A queue claim alone
-- cannot authorize a send after the connection lease has moved to another worker.
create or replace function public.whatsapp_outbox_send_allowed(p_outbox_id uuid,p_worker_id text)
returns boolean language sql volatile security definer set search_path=public as $$
  select exists(select 1 from public.whatsapp_outbox o
    join public.whatsapp_connections c on c.id=o.connection_id
    where o.id=p_outbox_id and o.status='sending' and o.locked_by=p_worker_id
      and c.lease_owner=p_worker_id and c.lease_expires_at>clock_timestamp());
$$;

create or replace function public.whatsapp_media_access(p_path text,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path=public as $$
declare v_parts text[]; c public.whatsapp_conversations;
begin
  v_parts:=string_to_array(p_path,'/');
  if array_length(v_parts,1)<>4 or p_path like '%..%' or v_parts[4]='' then return false; end if;
  begin select * into c from public.whatsapp_conversations where id=v_parts[2]::uuid and team_id=v_parts[1]::uuid;
  exception when invalid_text_representation then return false; end;
  if not found or not public.whatsapp_conversation_access(c.id,'whatsapp.read') then return false; end if;
  return not p_write or (v_parts[3]=auth.uid()::text and public.whatsapp_conversation_access(c.id,'whatsapp.send'));
end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('whatsapp-media','whatsapp-media',false,67108864,array['image/jpeg','image/png','image/webp','image/gif','audio/ogg','audio/mpeg','audio/mp4','audio/webm','audio/wav','video/mp4','video/webm','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists whatsapp_media_read on storage.objects;
create policy whatsapp_media_read on storage.objects for select to authenticated using(bucket_id='whatsapp-media' and public.whatsapp_media_access(name,false));
drop policy if exists whatsapp_media_insert on storage.objects;
create policy whatsapp_media_insert on storage.objects for insert to authenticated with check(bucket_id='whatsapp-media' and public.whatsapp_media_access(name,true));
-- No client UPDATE/DELETE policy: uploaded attachments cannot be replaced.

revoke all on function public.set_team_role_permission(uuid,public.team_role,text,boolean) from public,anon;
grant execute on function public.set_team_role_permission(uuid,public.team_role,text,boolean) to authenticated;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (p.proname like 'whatsapp_%' or p.proname in ('create_whatsapp_team','set_whatsapp_conversation_status','validate_whatsapp_references','claim_whatsapp_conversation','assign_whatsapp_conversation','enqueue_whatsapp_message','lease_whatsapp_connection','lease_whatsapp_outbox')) loop
    execute format('revoke all on function %s from public,anon,authenticated',f);
    execute format('grant execute on function %s to service_role',f);
    if f::text not like '%lease_whatsapp_%' and f::text not like '%validate_whatsapp_%'
      and f::text not like '%whatsapp_outbox_send_allowed%' then
      execute format('grant execute on function %s to authenticated',f);
    end if;
  end loop;
end $$;
do $$ declare n text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach n in array array['whatsapp_teams','whatsapp_team_members','whatsapp_connections','whatsapp_signatures','whatsapp_conversations','whatsapp_messages','whatsapp_attachments','whatsapp_assignments'] loop
      if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=n) then
        execute format('alter publication supabase_realtime add table public.%I',n);
      end if;
    end loop;
  end if;
end $$;
