-- IBEX CRM WhatsApp runtime RPCs. Re-runnable; apply after 018_whatsapp_inbox.sql.
begin;

alter table public.whatsapp_signatures alter column template set default '{{name}} | {{role}}:';
update public.whatsapp_signatures set template='{{name}} | {{role}}:' where template='{{name}} | {{role}}';

create table if not exists public.whatsapp_commands (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  connection_id uuid not null references public.whatsapp_connections(id) on delete cascade,
  action text not null check(action in ('connect','disconnect','delete')),
  payload jsonb not null default '{}' check(jsonb_typeof(payload)='object'),
  status text not null default 'queued' check(status in ('queued','processing','completed','failed')),
  locked_by text, locked_at timestamptz, error_code text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.whatsapp_commands drop constraint if exists whatsapp_commands_action_check;
alter table public.whatsapp_commands add constraint whatsapp_commands_action_check check(action in ('connect','disconnect','delete'));
create index if not exists whatsapp_commands_queue_idx on public.whatsapp_commands(status,created_at) where status='queued';
alter table public.whatsapp_commands enable row level security;
revoke all on public.whatsapp_commands from anon,authenticated;
grant select,insert,update,delete on public.whatsapp_commands to service_role;

create or replace function public.mark_whatsapp_conversation_read(p_conversation_id uuid)
returns public.whatsapp_conversations language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations;
begin
  if not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.read') then raise exception 'not authorized' using errcode='42501'; end if;
  update public.whatsapp_conversations set unread_count=0 where id=p_conversation_id returning * into c;
  if not found then raise exception 'conversation not found' using errcode='P0002'; end if;
  return c;
end $$;

create or replace function public.link_whatsapp_conversation_lead(p_conversation_id uuid,p_lead_id uuid)
returns public.whatsapp_conversations language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_conversations;
begin
  select * into c from public.whatsapp_conversations where id=p_conversation_id for update;
  if not found or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.read') or not public.whatsapp_conversation_access(p_conversation_id,'whatsapp.assign') then raise exception 'not authorized' using errcode='42501'; end if;
  if p_lead_id is not null and not exists(select 1 from public.leads where id=p_lead_id and team_id=c.team_id) then raise exception 'lead not found in tenant' using errcode='42501'; end if;
  update public.whatsapp_conversations set lead_id=p_lead_id where id=c.id returning * into c; return c;
end $$;

create or replace function public.enqueue_whatsapp_command(p_connection_id uuid,p_action text,p_payload jsonb default '{}')
returns public.whatsapp_commands language plpgsql security definer set search_path=public as $$
declare c public.whatsapp_connections; cmd public.whatsapp_commands;
begin
  select * into c from public.whatsapp_connections where id=p_connection_id;
  if not found or not public.whatsapp_connection_access(c.id,'whatsapp.manage') then raise exception 'not authorized' using errcode='42501'; end if;
  if p_action not in ('connect','disconnect','delete') or jsonb_typeof(coalesce(p_payload,'{}'))<>'object' then raise exception 'invalid command' using errcode='22023'; end if;
  insert into public.whatsapp_commands(team_id,connection_id,action,payload) values(c.team_id,c.id,p_action,coalesce(p_payload,'{}')) returning * into cmd; return cmd;
end $$;

create or replace function public.lease_whatsapp_commands(p_worker_id text,p_limit int)
returns setof public.whatsapp_commands language plpgsql security definer set search_path=public as $$
begin
  if p_worker_id is null or char_length(btrim(p_worker_id)) not between 1 and 120 or p_limit not between 1 and 100 then raise exception 'invalid lease' using errcode='22023'; end if;
  return query with picked as (select id from public.whatsapp_commands where status='queued' order by created_at,id for update skip locked limit p_limit)
    update public.whatsapp_commands c set status='processing',locked_by=p_worker_id,locked_at=clock_timestamp() from picked where c.id=picked.id returning c.*;
end $$;

create or replace function public.complete_whatsapp_command(p_command_id uuid,p_worker_id text,p_error_code text default null)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.whatsapp_commands set status=case when p_error_code is null then 'completed' else 'failed' end,error_code=left(p_error_code,80),locked_by=null,locked_at=null
    where id=p_command_id and status='processing' and locked_by=p_worker_id; return found;
end $$;

create or replace function public.release_whatsapp_connection(p_connection_id uuid,p_worker_id text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  update public.whatsapp_connections set lease_owner=null,lease_expires_at=null where id=p_connection_id and lease_owner=p_worker_id; return found;
end $$;

create or replace function public.persist_whatsapp_inbound(p_connection_id uuid,p_provider_message_id text,p_remote_jid text,p_phone_e164 text,p_type text,p_body text,p_provider_timestamp timestamptz)
returns public.whatsapp_messages language plpgsql security definer set search_path=public as $$
declare wc public.whatsapp_connections; conv public.whatsapp_conversations; msg public.whatsapp_messages; lid uuid;
begin
  select * into wc from public.whatsapp_connections where id=p_connection_id;
  if not found or p_provider_message_id is null or p_remote_jid !~ '^[0-9]+@(s\.whatsapp\.net|lid)$' then raise exception 'invalid inbound event' using errcode='22023'; end if;
  if p_phone_e164 is not null then select id into lid from public.leads where team_id=wc.team_id and regexp_replace(coalesce(phone,''),'\D','','g')=regexp_replace(p_phone_e164,'\D','','g') order by updated_at desc limit 1; end if;
  insert into public.whatsapp_conversations(team_id,whatsapp_team_id,connection_id,remote_jid,phone_e164,lead_id,last_message_at)
    values(wc.team_id,wc.whatsapp_team_id,wc.id,p_remote_jid,p_phone_e164,lid,coalesce(p_provider_timestamp,now()))
    on conflict(connection_id,remote_jid) do update set phone_e164=coalesce(excluded.phone_e164,public.whatsapp_conversations.phone_e164),lead_id=coalesce(public.whatsapp_conversations.lead_id,excluded.lead_id)
    returning * into conv;
  insert into public.whatsapp_messages(team_id,conversation_id,connection_id,provider_message_id,direction,type,body,status,provider_timestamp)
    values(wc.team_id,conv.id,wc.id,p_provider_message_id,'inbound',case when p_type in ('text','image','gif','sticker','video','audio','document','location','contact','reaction') then p_type else 'unsupported' end,left(coalesce(p_body,''),20000),'sent',p_provider_timestamp)
    on conflict(connection_id,provider_message_id) do nothing returning * into msg;
  if found then
    update public.whatsapp_conversations set last_message_at=coalesce(p_provider_timestamp,now()),last_message_preview=left(coalesce(p_body,''),500),unread_count=unread_count+1 where id=conv.id;
  else select * into msg from public.whatsapp_messages where connection_id=wc.id and provider_message_id=p_provider_message_id;
  end if;
  return msg;
end $$;

create or replace function public.get_whatsapp_outbound_envelope(p_outbox_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare o public.whatsapp_outbox; m public.whatsapp_messages; c public.whatsapp_conversations; sig text; content jsonb;
begin
  select * into o from public.whatsapp_outbox where id=p_outbox_id;
  select * into m from public.whatsapp_messages where id=o.message_id;
  select * into c from public.whatsapp_conversations where id=m.conversation_id;
  if not found then raise exception 'outbox envelope missing' using errcode='P0002'; end if;
  select case when s.enabled then replace(replace(s.template,'{{name}}',coalesce(nullif(p.full_name,''),'Colaborador')),'{{role}}',coalesce(nullif(tm.job_title,''),case wm.role when 'manager' then 'Gestor' else 'Atendente' end)) end into sig
    from public.whatsapp_signatures s join public.profiles p on p.id=s.user_id join public.whatsapp_team_members wm on wm.whatsapp_team_id=s.whatsapp_team_id and wm.user_id=s.user_id
    join public.team_members tm on tm.team_id=c.team_id and tm.user_id=s.user_id
    where s.whatsapp_team_id=c.whatsapp_team_id and s.user_id=m.sender_user_id;
  if m.type='text' then content:=jsonb_build_object('text',case when sig is null then m.body else sig||E'\n'||m.body end);
  else content:=coalesce(o.request_attachment,'{}'::jsonb)||jsonb_build_object('caption',m.body||case when sig is null then '' else E'\n\n'||sig end); end if;
  update public.whatsapp_messages set signature_text=sig where id=m.id;
  return jsonb_build_object('connection_id',o.connection_id,'remoteJid',c.remote_jid,'content',content,'message_id',m.id,'message_type',m.type);
end $$;

create or replace function public.complete_whatsapp_outbox(p_outbox_id uuid,p_worker_id text,p_provider_message_id text)
returns boolean language plpgsql security definer set search_path=public as $$
declare mid uuid; cid uuid;
begin
  update public.whatsapp_outbox set status='sent',provider_message_id=p_provider_message_id,locked_at=null,locked_by=null,last_error_code=null
    where id=p_outbox_id and status='sending' and locked_by=p_worker_id returning message_id,connection_id into mid,cid;
  if not found then return false; end if;
  update public.whatsapp_messages set status='sent',provider_message_id=p_provider_message_id where id=mid; return true;
end $$;

create or replace function public.retry_whatsapp_outbox(p_outbox_id uuid,p_worker_id text,p_error_code text,p_error_message text)
returns boolean language plpgsql security definer set search_path=public as $$
declare mid uuid;
begin
  update public.whatsapp_outbox set status='queued',available_at=clock_timestamp()+make_interval(secs=>least(300,5*(2^least(attempts,6))::int)),locked_at=null,locked_by=null,last_error_code=left(p_error_code,80)
    where id=p_outbox_id and status='sending' and locked_by=p_worker_id returning message_id into mid;
  if not found then return false; end if; update public.whatsapp_messages set status='queued',error_code=left(p_error_code,80),error_message=left(p_error_message,500) where id=mid; return true;
end $$;

create or replace function public.quarantine_whatsapp_outbox(p_outbox_id uuid,p_worker_id text,p_error_code text,p_error_message text)
returns boolean language plpgsql security definer set search_path=public as $$
declare mid uuid;
begin
  update public.whatsapp_outbox set last_error_code=left(p_error_code,80),locked_at=clock_timestamp() where id=p_outbox_id and status='sending' and locked_by=p_worker_id returning message_id into mid;
  if not found then return false; end if; update public.whatsapp_messages set error_code=left(p_error_code,80),error_message=left(p_error_message,500) where id=mid; return true;
end $$;

create or replace function public.fail_whatsapp_outbox(p_outbox_id uuid,p_worker_id text,p_error_code text,p_error_message text)
returns boolean language plpgsql security definer set search_path=public as $$
declare mid uuid;
begin
  update public.whatsapp_outbox set status='failed',dead_letter_at=clock_timestamp(),locked_at=null,locked_by=null,last_error_code=left(p_error_code,80)
    where id=p_outbox_id and status='sending' and locked_by=p_worker_id returning message_id into mid;
  if not found then return false; end if; update public.whatsapp_messages set status='failed',error_code=left(p_error_code,80),error_message=left(p_error_message,500) where id=mid; return true;
end $$;

revoke all on function public.lease_whatsapp_commands(text,integer),public.complete_whatsapp_command(uuid,text,text),public.release_whatsapp_connection(uuid,text),public.persist_whatsapp_inbound(uuid,text,text,text,text,text,timestamptz),public.get_whatsapp_outbound_envelope(uuid),public.complete_whatsapp_outbox(uuid,text,text),public.retry_whatsapp_outbox(uuid,text,text,text),public.quarantine_whatsapp_outbox(uuid,text,text,text),public.fail_whatsapp_outbox(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.lease_whatsapp_commands(text,integer),public.complete_whatsapp_command(uuid,text,text),public.release_whatsapp_connection(uuid,text),public.persist_whatsapp_inbound(uuid,text,text,text,text,text,timestamptz),public.get_whatsapp_outbound_envelope(uuid),public.complete_whatsapp_outbox(uuid,text,text),public.retry_whatsapp_outbox(uuid,text,text,text),public.quarantine_whatsapp_outbox(uuid,text,text,text),public.fail_whatsapp_outbox(uuid,text,text,text) to service_role;
grant execute on function public.mark_whatsapp_conversation_read(uuid),public.link_whatsapp_conversation_lead(uuid,uuid),public.enqueue_whatsapp_command(uuid,text,jsonb) to authenticated,service_role;

commit;
