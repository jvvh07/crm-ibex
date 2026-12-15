-- IBEX CRM — bloqueadores de produção: acesso de membros e RPCs.
-- Execute depois de 004_automations_advanced.sql.

-- Um membro comum precisa consultar o roster para carregar seu próprio
-- contexto, responsáveis, chat e transferências. Escrita continua restrita.
insert into public.role_permissions(role, permission)
values ('member', 'team.members.read')
on conflict do nothing;

drop policy if exists members_read on public.team_members;
create policy members_read on public.team_members for select using (
  user_id = auth.uid() or public.has_team_permission(team_id, 'team.members.read')
);

-- SECURITY DEFINER não deve ficar executável por anon/public. Cada função
-- ainda valida tenant/permissão internamente; os grants são defesa adicional.
revoke all on function public.create_team(text, text) from public, anon;
revoke all on function public.create_team_invitation(uuid, text, public.team_role) from public, anon;
revoke all on function public.accept_team_invitation(uuid) from public, anon;
revoke all on function public.send_chat_message(uuid, text, uuid) from public, anon;
revoke all on function public.transfer_lead(uuid, uuid, text, text, text) from public, anon;

grant execute on function public.create_team(text, text) to authenticated;
grant execute on function public.create_team_invitation(uuid, text, public.team_role) to authenticated;
grant execute on function public.accept_team_invitation(uuid) to authenticated;
grant execute on function public.send_chat_message(uuid, text, uuid) to authenticated;
grant execute on function public.transfer_lead(uuid, uuid, text, text, text) to authenticated;

-- Índices usados na descoberta do contexto do usuário e convites pendentes.
create index if not exists team_members_user_status_idx on public.team_members(user_id, status, team_id);
create index if not exists team_invitations_email_status_idx on public.team_invitations(lower(email), status, expires_at);
