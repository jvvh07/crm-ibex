# Supabase — implantação

1. Crie um projeto no Supabase e, em **Authentication > URL Configuration**, cadastre a URL do CRM e as URLs de redirecionamento para `login.html`.
2. Para uma instalação limpa, execute as migrations em ordem numérica, de `001_multitenant_rbac.sql` até `024_clients_mvp.sql`. Juntas criam equipes, RBAC/RLS por tenant, agenda, notificações, chat, passe de bastão, logs de automação, enriquecimento empresarial, propostas comerciais, caixa de entrada compartilhada, gestão real de colaboradores, configurações persistentes, painel administrativo, auditoria, o núcleo de empresas/contatos/negociações, catálogo comercial, metas, visões salvas, a Central de Clientes e as proteções de integridade do MVP.
3. `025_products_inventory.sql` é uma expansão local planejada para produtos, serviços, categorias e estoque. Aplique-a apenas depois de backup e validação em ambiente separado: ela preserva o catálogo e as propostas existentes, mas adiciona RPCs e regras de imutabilidade de movimentações. O rollback operacional de estoque é por estorno, nunca por exclusão de registros efetivados.
4. Em `js/supabase-client.js`, preencha somente a URL do projeto e a chave `anon` (Publishable). Não use a chave `service_role` no navegador.
5. Habilite Email/Password no Supabase. A confirmação de e-mail é recomendada em produção.
6. Migre os registros SQLite para as tabelas com `team_id` válido. Os antigos IDs `u1`/`u2` não podem ser usados como `auth.users.id`; faça o mapeamento para UUIDs Supabase.

O schema é a fonte de autorização: filtros no frontend são apenas conveniência. Toda leitura e escrita de CRM fica limitada pela RLS da equipe ativa.

## Histórico administrativo de acessos — 026

Implementação local adicionada em 10/12/2026, sem execução remota nesta etapa.

1. Execute uma única vez `026_access_audit.sql` no projeto Supabase usado pelo CRM, após as migrations base existentes. O script cria somente `user_access_logs`, índices e regras dessa nova tabela; não recria os dados do CRM.
2. No `.env` do backend, configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (ou `SUPABASE_ANON_KEY`) e `SUPABASE_SERVICE_ROLE_KEY` (ou `SUPABASE_SECRET_KEY`). As chaves privilegiadas ficam exclusivamente no servidor. As variáveis já constam do `.env.example`.
3. Reinicie o processo `backend/scraper-server.js` (`npm.cmd run start:scraper` na pasta `backend`). Abra o CRM por esse servidor, normalmente na porta 3001. Em hospedagem separada, direcione `/api` ao backend ou use a configuração existente `IBEX_SCRAPER_API_BASE` e a origem CORS autorizada.
4. Navegue pelo CRM autenticado. Em **Configurações → Administração → Logins e últimos acessos**, um administrador da equipe pode atualizar o histórico, filtrar usuários e percorrer páginas de 50 registros. Membros e gerentes não recebem acesso a esses dados, mesmo com `audit.read`.

O IP é observado no socket do servidor, sem confiar em `X-Forwarded-For` enviado pelo cliente. Em localhost aparece `127.0.0.1`/`::1`; atrás de proxy aparece o IP desse proxy. O horário de login vem de `auth.getUser`, e o horário do acesso vem do banco. O login é o último login confirmado da conta no momento do registro, não uma prova de que ocorreu naquele IP. Página e navegador são metadados declarados pelo dispositivo; consultas e parâmetros da URL não são armazenados.

O registro é amostrado a cada cinco minutos por usuário/equipe durante navegação ou retorno à janela; não é monitoramento contínuo de presença. Não inclui tentativas recusadas nem reconstrói histórico anterior. Deduplicação é por processo: múltiplas instâncias/reinício podem gerar mais de um registro na janela. Falhas de telemetria não bloqueiam o CRM; a consulta administrativa informa indisponibilidade. A tela suporta as primeiras 10.050 entradas por filtro. Não há expurgo automático; definir retenção antes de uso prolongado em produção.

Validação desta entrega: `npm.cmd run test:access-audit` no backend executa 18 testes locais com Supabase simulado, Chromium de interface/bootstrap e contrato SQL. Mais 12 testes de autenticação/API passaram, assim como a sintaxe dos cinco scripts. A suíte geral `npm.cmd test` foi tentada e interrompida após falha no teste do Prospector: seu mock ainda fornece `getCurrentContext`, enquanto `utilitarios.js` exige `resolveWorkspaceContext`. Essa pendência não foi alterada nesta entrega. A RLS da migration e a gravação com credenciais reais ainda precisam de verificação após a implantação autorizada.

## Realtime (configuração)

Em **Database > Replication**, confirme a publicação `supabase_realtime` para `chat_messages` e `notifications` (a migration já tenta incluí-las). Após criar o primeiro usuário, chame uma vez no console autenticado:
O frontend cria automaticamente um workspace pessoal quando a conta ainda não pertence a nenhuma equipe. Convites geram um link com token; o destinatário precisa entrar com o mesmo e-mail convidado.

## Worker de automações

### Leads parados há 3 dias

1. Com a base até a 028 e o Cron disponível, aplique `029_stale_lead.sql`. Confira `select public.stale_lead_ready();`. A instalação agenda a verificação a cada cinco minutos, sem ativar nenhuma equipe.
2. Em **Automações → Adicionar Nó → Modelos → Leads parados há 3 dias**, ative e salve. A primeira verificação inclui leads existentes. Cada rodada processa até 100 avisos, começando pelos cadastros mais antigos.
3. O critério do Dashboard é o campo `leads.updated_at`. São necessárias 72 horas corridas sem atualizar o cadastro. Uma atualização do lead reinicia esse prazo. Tarefas e conversas que não atualizam o cadastro não reiniciam a contagem. Leads ganhos, perdidos, arquivados, sem responsável ativo ou sem acesso de leitura ficam de fora.
4. O responsável recebe um único aviso no sino por período, com acesso ao lead. Marcar como lido e pausar ou reativar o fluxo não duplicam avisos. Para interromper novos envios, desative o modelo e salve. Confira **Histórico de Execuções** e o job `ibex-stale-lead-v1` no Cron. O histórico registra a criação do aviso, não a leitura pelo destinatário.

### Primeiro contato com novo lead

1. Após a 027, aplique `028_first_contact.sql` em PostgreSQL 14 ou superior. Confira `select public.first_contact_ready();`. A instalação não ativa o modelo, não altera o Cron e não exige reaplicar a 027.
2. Em **Automações → Adicionar Nó → Modelos → Primeiro contato com novo lead**, abra a tarefa, ajuste o título e o prazo (1 a 720 horas corridas, padrão 1), ative e salve. A equipe pode ter um único fluxo ativo desse modelo. Mantenha o motor geral desativado.
3. Cada cadastro não arquivado na etapa padrão `new`, inclusive por importação, cria imediatamente uma tarefa de follow-up para o responsável ativo do lead. Sem responsável, ela fica sem atribuição. Não há envio ao cliente, processamento retroativo ou repetição ao mover ou editar o lead.
4. Confira **Histórico de Execuções** e **Tarefas**. Se a criação da tarefa falhar, consulte o registro de erro e crie a tarefa manualmente. Para pausar, desative o fluxo e salve. As tarefas já criadas permanecem.

### Modelo disponível — Follow-up de proposta · 48h

Este modelo usa a fila da 004 e uma rotina transacional do PostgreSQL. O Supabase Cron chama a rotina a cada minuto, em lotes de até 50. O telefone e o navegador podem ficar fechados. O modelo não envia e-mail ou WhatsApp e não depende da Edge Function.

1. Em homologação, com as migrations anteriores do IBEX, habilite Supabase Cron (`pg_cron`). Revise `027_proposal_followup.sql` antes de aplicar uma vez como proprietário do banco. A migration reserva esses jobs na fila, ajusta a seleção da função da 004 e corrige a leitura indevida de `is_archived` na auditoria compartilhada da 007. Não substitua versões personalizadas dessas duas funções sem comparar.
2. Confira `select public.proposal_followup_ready();` e o histórico de execuções do job `ibex-proposal-followup-v1` no Cron. A consulta confirma que o agendamento existe e está ativo. Apenas o histórico comprova sua execução. Se o Cron estiver indisponível, salve o modelo como rascunho.
3. Com permissão de escrita, abra **Automações → Adicionar Nó → Modelos → Follow-up de proposta · 48h**. O modelo abre em fluxo separado. Se desejar, edite o título e o prazo da tarefa (1–720 horas a partir da criação, padrão 24). Marque o seletor de ativação e clique em **Salvar Fluxo**. Mantenha `automationEngineEnabled` desativado para o motor geral.
4. Novas entradas na etapa padrão `proposal` (inclusive criação nessa etapa) disparam uma espera por equipe e lead. Não há agendamento retroativo. Sair, arquivar, excluir ou pausar cancela a espera. Reentrar inicia novas 48 horas. Alterar o responsável ou a configuração da tarefa durante a espera afeta a tarefa futura. Sem responsável ativo, ela fica sem atribuição. As tarefas já criadas são preservadas.
5. Confira **Histórico** e **Tarefas** após o vencimento. Falhas na criação são repetidas após cinco minutos, até três tentativas. Para parar o fluxo, desmarque a ativação e salve. A pausa não apaga tarefas existentes.

Teste local com Node e Chromium em Windows, sem conexão com o projeto remoto:

```powershell
$testDir = Join-Path $env:TEMP 'ibex-followup-pg-test'
npm.cmd install --prefix $testDir --ignore-scripts --no-audit --no-fund @embedded-postgres/windows-x64 pg
$env:IBEX_TEST_PG_MODULES = Join-Path $testDir 'node_modules'
node --test --test-concurrency=1 tests/proposal-followup.test.cjs tests/proposal-followup-ui.test.cjs
```

O teste de banco inicia um cluster descartável com duas conexões locais. Simula Auth e a interface do Cron, antecipa o prazo e executa o comando agendado diretamente. O teste de navegador usa persistência simulada.

### Demais fluxos

`004_automations_advanced.sql` cria a fila `automation_delayed_jobs`, e `supabase/functions/automation-worker/index.ts` retoma jobs de delay com bloqueio concorrente. O `supabase/config.toml` permite a chamada do Cron sem JWT; por isso `AUTOMATION_CRON_SECRET` é obrigatório nos secrets da Edge Function e no header `x-automation-cron-secret` enviado pelo Cron.

O worker retorna HTTP 503 quando o segredo não está configurado (inclusive vazio/espaços) e HTTP 401 quando o header não corresponde. Nenhum job é reservado nesses casos. A correção SEC-03 é local: exige publicação autorizada para proteger a versão remota. Teste local: `node --test tests/automation-worker-auth.test.cjs` (handler real, serviços externos simulados; não valida o Cron implantado).

> **Importante:** o worker de e-mails ainda não executa cadeias arbitrárias de ações. Apenas o modelo de propostas validado acima possui ativação independente. Mantenha `automationEngineEnabled` em `false` em `js/supabase-client.js` até publicar e testar o executor completo.

O criador torna-se Admin. Cadastre a URL publicada do CRM em **Authentication > URL Configuration** para confirmação e recuperação de senha.

## CNPJá e Resend

Segurança de envio: a migration `020_email_audit_hardening.sql` retira a inserção direta de logs por usuários e exige a versão atualizada da função `send-followup`, que valida `crm.write` e registra o resultado com credencial de servidor. Revise e teste ambas em ambiente isolado, incluindo o worker, antes de implantar de forma coordenada; não execute em produção sem autorização. Se a gravação do log falhar após o provedor aceitar o envio, o envio ainda poderá ser confirmado sem registro de auditoria: essa limitação requer tratamento posterior.

Publique as funções e configure os segredos sem colocar chaves privadas no frontend:

```bash
supabase secrets set CNPJA_BASE_URL=https://api.cnpja.com CNPJA_API_KEY=SUA_CHAVE
supabase secrets set PUXAPENAS_BASE_URL=https://api.puxapenas.com/consultar PUXAPENAS_API_TOKEN=SUA_CHAVE PUXAPENAS_MODULE=cnpj_v1
supabase secrets set RESEND_API_KEY=re_SUA_CHAVE RESEND_FROM_EMAIL="Ibex CRM <crm@seu-dominio.com>" RESEND_WEBHOOK_SECRET=whsec_SEU_SEGREDO
supabase secrets set APP_URL=https://crm.seu-dominio.com
supabase functions deploy company-lookup
supabase functions deploy send-followup
supabase functions deploy resend-inbound --no-verify-jwt
```

Para a API pública gratuita, use `CNPJA_BASE_URL=https://open.cnpja.com` e não defina `CNPJA_API_KEY`. O limite oficial é de 5 consultas por minuto por IP. No Resend, o domínio de `RESEND_FROM_EMAIL` precisa estar verificado antes dos envios de produção.

O módulo **Consulta CNPJ v2** envia `modulo=cnpj_v1` e o CNPJ limpo ao PuxaApenas. Mantenha `PUXAPENAS_API_TOKEN` somente nos secrets do Supabase ou no `.env` do backend; ele nunca deve ser incluído no HTML ou no JavaScript do navegador.

As respostas de conversas com canal `email` na Caixa de Entrada reutilizam `send-followup`; portanto, exigem `RESEND_API_KEY`, `RESEND_FROM_EMAIL` e a Edge Function publicada. Canais `manual` e `whatsapp` ficam registrados internamente até um provedor específico ser conectado.

### Recebimento de respostas na Caixa de Entrada

1. Execute `010_resend_inbound.sql`. O script preserva os dados existentes e adiciona `inbox_addresses` e a proteção contra mensagens duplicadas.
2. Na Resend, copie o endereço criado em **Receiving** (por exemplo, `vendas@seu-id.resend.app`) e cadastre-o em minúsculas para a equipe:

```sql
insert into public.inbox_addresses (team_id, address, label)
values ('UUID_DA_EQUIPE', 'vendas@seu-id.resend.app', 'Vendas');
```

3. Execute `011_email_delivery_tracking.sql`, publique `resend-inbound` e cadastre na Resend um webhook com os eventos `email.received`, `email.delivered`, `email.delivery_delayed`, `email.bounced` e `email.failed` apontando para:

```text
https://SEU_PROJECT_REF.supabase.co/functions/v1/resend-inbound
```

4. Copie o signing secret desse webhook (`whsec_...`) para `RESEND_WEBHOOK_SECRET` nos secrets do Supabase.

O endpoint não usa JWT porque é chamado pela Resend; a autenticação é feita com a assinatura criptográfica do corpo bruto. Mensagens para endereços não cadastrados são aceitas e ignoradas, evitando retentativas inúteis. Falhas temporárias ao consultar a API ou gravar no banco retornam erro para que a Resend tente novamente. O corpo HTML nunca é renderizado no CRM: a função armazena somente texto simples.

## Reset completo (destrutivo)

Se o projeto tiver migrations parciais ou dados que podem ser descartados, execute antes `000_reset_crm_schema.sql`. Ele remove somente o schema e dados do IBEX CRM; preserva contas em `auth.users`. Em seguida execute 001 a 015 na ordem acima. A migration 001 recria automaticamente os perfis das contas existentes.

## Checklist de segurança do MVP

Depois de aplicar `007_mvp_foundation_hardening.sql`:

1. Entre com um usuário `member` e confirme que ele não consegue inserir, alterar ou excluir linhas de `role_permissions`.
2. Crie duas equipes de teste. Confirme que um usuário da equipe A não consegue ler nem relacionar um Lead da equipe B em tarefas, e-mails ou automações.
3. Crie, edite, arquive e exclua um Lead. Confirme as quatro operações em `audit_logs` usando um administrador da mesma equipe.
4. Confirme que mensagens e transferências continuam sendo criadas somente pelos RPCs `send_chat_message` e `transfer_lead`.
5. Nunca execute o checklist com uma chave `service_role`: ela ignora RLS e produziria um resultado enganoso.

### Smoke test automatizado

Depois de aplicar todas as migrations e preencher o `.env` local, execute em `backend/`:

```bash
npm run test:rls
```

O teste usa a chave de serviço somente para criar e remover quatro identidades temporárias. As verificações de acesso são feitas com JWTs reais de Admin, Gerente, Membro e usuário externo. Ele valida leitura e escrita cross-tenant, prevenção de autoelevação, alteração da matriz RBAC, revogação imediata e auditoria. As equipes e contas temporárias são removidas no bloco de limpeza mesmo quando uma asserção falha.
