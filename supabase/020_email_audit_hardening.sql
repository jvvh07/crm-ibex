-- Implantar junto da versão atualizada da Edge Function send-followup.
-- Os registros de entrega são produzidos somente por serviços confiáveis;
-- leitura por membros autorizados continua sujeita à política RLS existente.
begin;
drop policy if exists email_logs_create on public.email_delivery_logs;
revoke insert on public.email_delivery_logs from public, anon, authenticated;
grant insert on public.email_delivery_logs to service_role;
commit;
