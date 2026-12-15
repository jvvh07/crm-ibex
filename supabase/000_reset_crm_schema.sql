-- RESET DESTRUTIVO DO IBEX CRM
-- Apaga dados de CRM/equipes/chat/notificações, mas preserva auth.users.
-- Execute somente se quiser reiniciar o schema antes de aplicar 001 e 002.

drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.email_delivery_logs cascade;
drop table if exists public.user_preferences cascade;
drop table if exists public.inbox_addresses cascade;
drop table if exists public.inbox_thread_reads cascade;
drop table if exists public.inbox_messages cascade;
drop table if exists public.inbox_threads cascade;
drop table if exists public.lead_transfers cascade;
drop table if exists public.chat_messages cascade;
drop table if exists public.notifications cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.team_settings cascade;
drop table if exists public.proposals cascade;
drop table if exists public.automations cascade;
drop table if exists public.tasks cascade;
drop table if exists public.leads cascade;
drop table if exists public.team_invitations cascade;
drop table if exists public.team_role_permissions cascade;
drop table if exists public.team_members cascade;
drop table if exists public.role_permissions cascade;
drop table if exists public.teams cascade;
drop table if exists public.profiles cascade;
-- auth.users é preservada; 001 recria profiles para os usuários existentes.

drop function if exists public.handle_new_user() cascade;
drop function if exists public.set_updated_at() cascade;
drop function if exists public.is_team_member(uuid) cascade;
drop function if exists public.shares_active_team(uuid) cascade;
drop function if exists public.has_team_permission(uuid, text) cascade;
drop function if exists public.create_team_invitation(uuid, text, public.team_role) cascade;
drop function if exists public.create_team(text, text) cascade;
drop function if exists public.accept_team_invitation(uuid) cascade;
drop function if exists public.send_chat_message(uuid, text, uuid) cascade;
drop function if exists public.transfer_lead(uuid, uuid, text, text, text) cascade;
drop function if exists public.notify_lead_assignment() cascade;
drop function if exists public.notify_overdue_task() cascade;
drop function if exists public.validate_proposal_team_reference() cascade;
drop function if exists public.validate_inbox_team_reference() cascade;
drop function if exists public.apply_email_delivery_event(text,text,text,timestamptz) cascade;
drop function if exists public.get_team_roster(uuid) cascade;
drop function if exists public.get_team_pending_invitations(uuid) cascade;
drop function if exists public.create_team_invitation_v2(uuid,text,public.team_role,text,text,text,text,numeric,date) cascade;
drop function if exists public.update_team_member(uuid,uuid,public.team_role,public.member_status,text,text,text,numeric,date) cascade;
drop function if exists public.get_team_role_permissions(uuid) cascade;
drop function if exists public.set_team_role_permission(uuid,public.team_role,text,boolean) cascade;
drop function if exists public.get_team_admin_overview(uuid) cascade;
drop function if exists public.update_my_crm_profile(uuid,text,text,text,text,text,text) cascade;
drop function if exists public.update_workspace_settings(uuid,text,jsonb) cascade;
drop function if exists public.purge_team_crm_data(uuid,text) cascade;

drop type if exists public.invitation_status cascade;
drop type if exists public.member_status cascade;
drop type if exists public.team_role cascade;

-- Próximos passos: execute as migrations 001 a 016 em ordem.
