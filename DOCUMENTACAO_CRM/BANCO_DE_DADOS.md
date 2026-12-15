# Banco de dados

O banco operacional é o Supabase PostgreSQL. O Git inclui os scripts históricos em supabase/ e as Edge Functions. Não contém registros, inventário privado, credenciais, dumps, sessões ou autenticação exportada. A captura de leitura e o dicionário detalhado ficam no backup cifrado. Trocar de computador não exige recriar tabelas. Não reaplique a pasta de migrations.

- Auth, profiles, teams, team_members, team_invitations, role_permissions e team_role_permissions definem identidade, associação e controle de acesso. Verificar equipe ativa, autorização e RLS.
- leads, deals, deal_activities, contacts, companies, clients e client_folders representam vínculos comerciais distintos. Conferir SQL 021, 023 e 024. Não fundir IDs.
- tasks, notifications, chat_messages e lead_transfers concentram rotina, atividades e alertas. Conferir SQL 002 para gatilhos anteriores.
- products, product_categories, inventory_movements, proposals, proposal_items e deal_items devem manter movimentação rastreável e preço histórico. Ver 022 e 025.
- Atendimento e e-mail usam as tabelas whatsapp_*, inbox_* e email_delivery_logs. Ver 009–011 e 018–020. O acesso a user_access_logs é restrito. Ver 026.
- automations, automation_delayed_jobs e automation_execution_logs dão suporte às receitas. 027 e 029 usam agendamentos, 028 é orientada a eventos. Revisar isolamento e prazos de tarefas antes da evolução 030.

SQLite pertence ao backend antigo. A recuperação de desastre exige backup do provedor e homologação em ambiente isolado. A cópia JSON offline não recompõe Auth e serviços gerenciados.
