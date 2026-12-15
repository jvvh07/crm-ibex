-- IBEX CRM — agenda, notificações, chat e passe de bastão.
-- Execute depois de 001_multitenant_rbac.sql.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (type in ('lead_assigned','lead_transferred','mention','task_overdue','system')),
  title text not null, body text, entity_type text, entity_id uuid,
  read_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists notifications_recipient_idx on public.notifications(recipient_id, read_at, created_at desc);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid references public.profiles(id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 4000),
  created_at timestamptz not null default now(), edited_at timestamptz
);
create index if not exists chat_messages_team_created_idx on public.chat_messages(team_id, created_at desc);
create index if not exists chat_messages_dm_idx on public.chat_messages(team_id, sender_id, recipient_id, created_at desc);

create table if not exists public.lead_transfers (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  from_user_id uuid not null references public.profiles(id) on delete restrict,
  to_user_id uuid not null references public.profiles(id) on delete restrict,
  notes text not null default '', recording_url text,
  previous_stage text not null, new_stage text not null,
  created_at timestamptz not null default now()
);
create index if not exists lead_transfers_lead_idx on public.lead_transfers(lead_id, created_at desc);

alter table public.notifications enable row level security;
alter table public.chat_messages enable row level security;
alter table public.lead_transfers enable row level security;

drop policy if exists notifications_read_own on public.notifications;
drop policy if exists notifications_update_own on public.notifications;
drop policy if exists chat_read_team_or_dm on public.chat_messages;
drop policy if exists transfers_read_team on public.lead_transfers;
create policy notifications_read_own on public.notifications for select using (recipient_id = auth.uid());
create policy notifications_update_own on public.notifications for update using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
create policy chat_read_team_or_dm on public.chat_messages for select using (
  public.is_team_member(team_id) and (recipient_id is null or sender_id = auth.uid() or recipient_id = auth.uid())
);
create policy transfers_read_team on public.lead_transfers for select using (public.is_team_member(team_id));

create or replace function public.notify_lead_assignment() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if new.owner_id is not null and (TG_OP = 'INSERT' or new.owner_id is distinct from old.owner_id) and new.owner_id is distinct from auth.uid() then
    insert into public.notifications(team_id,recipient_id,actor_id,type,title,body,entity_type,entity_id) values(new.team_id,new.owner_id,auth.uid(),'lead_assigned','Lead atribuído a você',coalesce(new.full_name,'Lead') || ' foi atribuído a você.','lead',new.id);
  end if; return new; end; $$;
drop trigger if exists leads_notify_assignment on public.leads;
create trigger leads_notify_assignment after insert or update of owner_id on public.leads for each row execute procedure public.notify_lead_assignment();

create or replace function public.notify_overdue_task() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if new.owner_id is not null and new.due_at < now() and new.status not in ('done','cancelled') then
    insert into public.notifications(team_id,recipient_id,actor_id,type,title,body,entity_type,entity_id) values(new.team_id,new.owner_id,auth.uid(),'task_overdue','Tarefa atrasada',new.title,'task',new.id);
  end if; return new; end; $$;
drop trigger if exists tasks_notify_overdue on public.tasks;
create trigger tasks_notify_overdue after insert or update of due_at,status on public.tasks for each row execute procedure public.notify_overdue_task();

create or replace function public.send_chat_message(p_team_id uuid, p_content text, p_recipient_id uuid default null) returns public.chat_messages
language plpgsql security definer set search_path = public as $$ declare message public.chat_messages; begin
  if not public.is_team_member(p_team_id) then raise exception 'not a team member'; end if;
  if p_recipient_id is not null and not exists (select 1 from public.team_members where team_id=p_team_id and user_id=p_recipient_id and status='active') then raise exception 'recipient is not an active team member'; end if;
  insert into public.chat_messages(team_id,sender_id,recipient_id,content) values(p_team_id,auth.uid(),p_recipient_id,trim(p_content)) returning * into message;
  return message;
end; $$;

create or replace function public.transfer_lead(p_lead_id uuid, p_to_user_id uuid, p_notes text default '', p_recording_url text default null, p_new_stage text default 'qualified') returns public.lead_transfers
language plpgsql security definer set search_path = public as $$ declare lead_row public.leads; declare transfer_row public.lead_transfers; begin
  select * into lead_row from public.leads where id=p_lead_id for update;
  if not found or not public.has_team_permission(lead_row.team_id, 'crm.write') then raise exception 'not authorized'; end if;
  if not exists (select 1 from public.team_members where team_id=lead_row.team_id and user_id=p_to_user_id and status='active') then raise exception 'closer is not an active team member'; end if;
  insert into public.lead_transfers(team_id,lead_id,from_user_id,to_user_id,notes,recording_url,previous_stage,new_stage)
    values(lead_row.team_id,p_lead_id,auth.uid(),p_to_user_id,coalesce(p_notes,''),nullif(trim(coalesce(p_recording_url,'')),''),lead_row.stage,p_new_stage) returning * into transfer_row;
  update public.leads set owner_id=p_to_user_id, stage=p_new_stage, updated_at=now() where id=p_lead_id;
  insert into public.notifications(team_id,recipient_id,actor_id,type,title,body,entity_type,entity_id)
    values(lead_row.team_id,p_to_user_id,auth.uid(),'lead_transferred','Novo lead transferido',coalesce(lead_row.full_name,'Lead') || ' foi passado para você.','lead',p_lead_id);
  insert into public.chat_messages(team_id,sender_id,recipient_id,content)
    values(lead_row.team_id,auth.uid(),p_to_user_id,'Passe de bastão: ' || coalesce(lead_row.full_name,'Lead') || '. ' || coalesce(nullif(trim(p_notes),''),'Confira os detalhes do lead.'));
  return transfer_row;
end; $$;

-- Funções são a única via de escrita para mensagens/transferências; não há policy INSERT direta.
alter table public.chat_messages replica identity full;
alter table public.notifications replica identity full;
alter table public.lead_transfers replica identity full;
do $$ begin alter publication supabase_realtime add table public.chat_messages; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end $$;
