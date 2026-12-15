-- IBEX CRM — rastreamento de entrega de e-mails enviados pela Resend.
-- Execute depois de 010_resend_inbound.sql. Preserva os dados atuais.

alter table public.inbox_messages
  add column if not exists delivery_error text;
alter table public.inbox_messages
  add column if not exists delivery_updated_at timestamptz;

alter table public.inbox_messages
  drop constraint if exists inbox_messages_delivery_status_check;
alter table public.inbox_messages
  add constraint inbox_messages_delivery_status_check
  check (delivery_status in ('received','internal','sent','delivered','delayed','bounced','failed'));

alter table public.email_delivery_logs
  add column if not exists delivery_updated_at timestamptz;

alter table public.email_delivery_logs
  drop constraint if exists email_delivery_logs_status_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_status_check
  check (status in ('queued','sent','delivered','delayed','bounced','failed'));

create index if not exists inbox_messages_delivery_status_idx
  on public.inbox_messages(team_id,delivery_status,created_at desc)
  where direction = 'outbound';
create index if not exists email_delivery_logs_provider_message_idx
  on public.email_delivery_logs(provider_message_id)
  where provider_message_id is not null;

grant update on public.inbox_messages,public.email_delivery_logs to service_role;

create or replace function public.apply_email_delivery_event(
  p_provider_message_id text,
  p_status text,
  p_error text default null,
  p_event_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inbox_count integer := 0;
  log_count integer := 0;
begin
  if nullif(btrim(p_provider_message_id),'') is null then
    raise exception using errcode='22023',message='provider message id is required';
  end if;
  if p_status not in ('sent','delivered','delayed','bounced','failed') then
    raise exception using errcode='22023',message='invalid delivery status';
  end if;

  update public.inbox_messages
  set delivery_status = p_status,
      delivery_error = nullif(left(coalesce(p_error,''),1000),''),
      delivery_updated_at = coalesce(p_event_at,now())
  where provider_message_id = p_provider_message_id
    and direction = 'outbound'
    and (case delivery_status
      when 'internal' then 0 when 'sent' then 1 when 'delayed' then 2
      when 'delivered' then 3 when 'bounced' then 4 when 'failed' then 4 else 0 end)
      <= (case p_status
      when 'sent' then 1 when 'delayed' then 2 when 'delivered' then 3
      when 'bounced' then 4 when 'failed' then 4 else 0 end);
  get diagnostics inbox_count = row_count;

  update public.email_delivery_logs
  set status = p_status,
      error_message = nullif(left(coalesce(p_error,''),1000),''),
      delivery_updated_at = coalesce(p_event_at,now())
  where provider_message_id = p_provider_message_id
    and (case status
      when 'queued' then 0 when 'sent' then 1 when 'delayed' then 2
      when 'delivered' then 3 when 'bounced' then 4 when 'failed' then 4 else 0 end)
      <= (case p_status
      when 'sent' then 1 when 'delayed' then 2 when 'delivered' then 3
      when 'bounced' then 4 when 'failed' then 4 else 0 end);
  get diagnostics log_count = row_count;

  return jsonb_build_object('inbox_messages',inbox_count,'email_logs',log_count);
end;
$$;

revoke all on function public.apply_email_delivery_event(text,text,text,timestamptz)
  from public,anon,authenticated;
grant execute on function public.apply_email_delivery_event(text,text,text,timestamptz)
  to service_role;

do $$ begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='inbox_messages'
  ) then
    alter publication supabase_realtime add table public.inbox_messages;
  end if;
end $$;
