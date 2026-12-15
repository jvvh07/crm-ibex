# IBEX CRM — arquitetura encontrada

Auditoria de 25/11/2026. Documentação do estado local; não é certificação de produção.

## Escopo e evidência

Inspeção somente leitura de frontend, backend, SQL e testes. Únicas entregas escritas: este documento e IBEX_TECHNICAL_DEBT.md. Nenhuma migration, correção de código, alteração remota, envio de mensagem ou modificação de dados foi executada.

Classificações: **verificado localmente** = comportamento coberto pelos testes executados; **parcial** = caminho implementado com lacunas comprovadas; **implementado, não homologado** = código real encontrado, sem validação operacional nesta auditoria; **simulado/indisponível** = caminho não realiza a função anunciada. Ausência de validação não significa falha comprovada.

Foram executados 36 testes, todos aprovados, em tests/whatsapp-contacts.test.cjs, whatsapp-contact-save-ui.test.cjs, clients-storage.test.cjs, clients-ui.test.cjs, lead-duplicates.test.cjs e whatsapp-inbox-ui.test.cjs. Incluem testes de navegador com serviços simulados, testes de lógica e contratos estáticos. Não demonstram RLS remoto, disponibilidade dos provedores ou deploy das migrations. Há 43 arquivos *.test.cjs na pasta tests; a suíte inteira não foi executada. Nenhum teste manual de todos os botões ou de todas as larguras de tela foi realizado.

## Estrutura e execução

- HTMLs na raiz: aplicação multipágina, não React/Vue. index, pipeline, pipeline-builder, leads, analytics, tasks, calendar, team, roles, clients, products, inbox, proposals, automations, integrations, settings, cnpj, utilitarios, login e 404.
- js/: controladores por módulo e serviços globais. storage.js concentra acesso a dados/adaptação Supabase, cache e CRUD; state.js inicializa armazenamento/estado e publica ibex:ready; app.js/ui.js integram shell e interações; components.js injeta controles compartilhados e normaliza sidebar. workspace-context.js/team-context.js coordenam equipe e inicialização.
- css/: estilos por módulo, componentes, tokens e camadas de tema; theme-engine.js e theme-engine-patch.js coexistem. Há dependência da ordem da cascata, não um único componente de layout.
- backend/: Express 5, Node, SDK Supabase, Baileys 6.7.24, Playwright, Cheerio, QRCode; também SQLite/JWT/bcrypt no caminho legado.
- supabase/: SQL sequencial 000–025 e Edge Functions em TypeScript/Deno. Ter um script local não prova que foi aplicado.
- tests/: testes Node, VM de JavaScript e navegador Playwright. backend/services contém testes adicionais.
- docs/superpowers/: especificações e planos históricos; README, AUDITORIA e PRODUCTION_READINESS contêm estados de datas anteriores e não substituem evidência atual.
- Raiz também contém configurações locais, caches, arquivos de handoff e ZIPs antigos. Valores de ambientes/segredos não foram copiados para a auditoria.

Não existe package.json na raiz. backend/package.json separa start (server.js legado), start:scraper (scraper-server.js, carrega ../.env) e start:whatsapp (whatsapp-worker.js). São processos diferentes. O servidor de suporte fornece frontend/API; o worker mantém conexões WhatsApp e fila. Iniciar somente o frontend não comprova que o worker está disponível. Há vestígios de configuração Neon; não foi demonstrado um caminho operacional Neon equivalente ao Supabase.

## Fluxo de dados e dependências

Página → controladores → IbexStorage/estado → SDK Supabase autenticado → tabelas/RPC/RLS.

WhatsApp/Prospector → HTTP Node → autenticação do token + equipe + permissão → repository/jobs. WhatsApp usa adicionalmente worker → Baileys e fila persistida. E-mails e consultas podem usar Edge Functions; execução depende de configuração e deploy externos.

storage.js inicializa várias coleções com Promise.all. Algumas falhas de módulos opcionais são convertidas em listas vazias; isso evita interromper tudo, mas pode confundir indisponibilidade com ausência de registros. Escritas atualizam cache após persistência. Em modo Supabase, _persistLocal não grava os registros no localStorage; modo legado ainda possui armazenamento local. Preferências visuais são persistidas separadamente.

## Autenticação, equipes e permissões

login.js tem caminhos Supabase e API local legada. supabase-client.js resolve cliente, sessão, workspace, membros, convites e permissões via RPC. workspace-context.js compartilha Promises por usuário/opções e processa convite antes de criar workspace. O comportamento completo de recuperação, logout, troca de usuário e convite não foi retestado nesta auditoria.

Backend services/scraper/auth.js valida Bearer com auth.getUser, exige UUID de equipe no cabeçalho e consulta has_team_permission usando o token do usuário. Falha temporária de autenticação resulta em 503; isso explica a mensagem de indisponibilidade, mas não comprova a causa de cada ocorrência histórica.

SQL define RLS por associação/permissão e isolamento específico de equipes/conexões WhatsApp. **RLS por equipe permitida não equivale a filtro da equipe ativa**: consultas sem eq(team_id) podem trazer registros de várias equipes autorizadas (Leads/clients corrigidos localmente na SEC-01). Atualização SEC-02 de 08/12/2026: o helper visual permissions-data.js nega por padrão e carrega permissões via has_team_permission para o usuário/equipe atuais; a matriz local fica restrita à demonstração. Papéis descarta carregamentos e escritas obsoletos na troca de contexto. O helper não substitui RLS/RPC e não adiciona restrições de navegação. Validação remota das políticas permanece pendente.

## Banco: entidades e evolução local

| Scripts | Entidades/responsabilidade |
|---|---|
| 000 | Reset destrutivo; não é etapa normal de atualização |
| 001–005 | profiles, teams, team_members, invitations, role_permissions, leads, tasks, automations, settings, audit; chat_messages, notifications, lead_transfers; execution_logs e delayed_jobs; hardening |
| 006–011 | Consultas/e-mail; proposals; inbox_threads, inbox_messages, inbox_thread_reads, inbox_addresses; email_delivery_logs e webhooks |
| 012–016 | Gestão de equipe, team_role_permissions, observabilidade, user_preferences e operações destrutivas protegidas |
| 017–020 | Prospector; whatsapp_teams/members/connections/signatures/conversations/messages/attachments/assignments/outbox/audit_logs; whatsapp_commands e runtime; auditoria de e-mail |
| 021 | companies, contacts, deals, deal_activities |
| 022–023 | products, deal_items, proposal_items, sales_goals, saved_crm_views |
| 024–025 | clients, client_folders; product_categories, inventory_movements e funções de estoque |

teams é a raiz de isolamento; profiles associa usuários; leads vincula tarefas, propostas e conversas. deals associa company, primary_contact (contacts) e lead. clients possui source_lead e pasta, sendo outra entidade, distinta de contacts. Produtos aparecem em itens comerciais; estoque tem movimentações e estornos. O SQL 025 calcula saldo por movimentos, bloqueia produto durante operação e revalida idempotência. Isso é boa estrutura no código, não prova de integridade do banco remoto.

## Módulos e estado real

| Módulo | Implementação/dependências | Estado nesta auditoria |
|---|---|---|
| Dashboard | app/ui/charts, sales-insights, widgets, cache de leads/deals | Implementado; consistência entre fontes e contexto ativo pendente |
| Leads | leads.js/storage, formulário, filtros, drawer, duplicidade | Verificados localmente deduplicação de requests, falha/retry e eventos; CRUD remoto não homologado |
| Pipeline | pipeline.js/state/storage; cards e movimentação | Implementado, não retestado visualmente; configuração local separada |
| Configurar Pipeline | pipeline-builder.js, armazenamento local por equipe | Parcial: configuração não compartilhada entre dispositivos |
| Analytics | analytics.js, cálculos sobre dados do CRM | Implementado; dados/fontes e interação completa não homologados |
| Tarefas/Agenda | tasks.js/calendar.js e tasks no storage | Implementado; sem rodada funcional completa nesta etapa |
| Equipe/Papéis | team.js/roles.js, RPCs 012/013 e contexto | Implementado; autorização remota e matriz visual precisam confronto |
| Contatos (antes Clientes) | clients.html/clients.js → tabela clients | Testes locais aprovados; nome conflita com contacts já definido em 021 |
| Produtos/Estoque | products.js/storage, SQL 022/025 | Implementado, sem execução de estoque real nesta auditoria |
| Propostas | proposals.js, proposals/proposal_items | Implementado; preços históricos e fluxo comercial requerem homologação |
| Inbox e-mail | inbox.js, tabelas inbox, Resend/functions | Parcial operacional: depende de webhook/env/deploy; não enviado e-mail real |
| Inbox WhatsApp | whatsapp-admin/inbox/contacts, Node routes/repository e worker Baileys | Fluxos UI simulados aprovados; sincronização de recibos, mensagens próprias e mídia incompleta |
| Automações | Canvas/JSON, logs/jobs, automation-worker | Editor implementado; motor parcial, não executa todo o grafo |
| Integrações | integrations.js, catálogo e controles | Catálogo inclui conexões/testes/logs simulados; não equivale às integrações reais específicas |
| Utilitários | utilitarios.js, scraper jobs/cache/export/import | Caminho implementado; qualidade de extração e serviços externos não homologados |
| Consulta CNPJ | cnpj.js, company-lookup, serviços CNPJá/Puxa | Implementado condicionado ao provedor; v2 pausada conforme instrução do projeto |
| Configurações | settings.js e RPCs de perfil/equipe/preferências | Parcial: foto de perfil ainda anuncia disponibilidade futura |
| Chat/notificações | realtime-features.js, tabelas/RLS | Implementado; entrega/privacidade entre usuários não testadas no remoto |
| 404/jogo | 404.html/sandblast.js e servidor estático | Código existente; rota e interação não retestadas nesta auditoria |

## Interface e acessibilidade

Identidade dark roxa, shell lateral/topbar, tokens, seletores personalizados, modais e estados de carregamento existem. Sidebar estática mais injeções em components.js aumentam risco de divergência. A Inbox tem regras responsivas e correção recente de abas sobrepostas; os testes de navegador confirmaram cliques, troca de conversa e envio com mocks, não uma inspeção visual de todas as telas. Não há evidência suficiente para afirmar contraste WCAG, ausência global de sobreposição ou funcionamento de cada botão.

## Diagnóstico

O IBEX tem núcleo comercial substancial e uma base modular aproveitável. Não está comprovadamente pronto para produção integral: isolamento da equipe ativa, conceito duplicado de contatos, integração simulada, motor de automação parcial e sincronização WhatsApp incompleta são pontos concretos. A prioridade é corrigir esses contratos incrementalmente e homologar dois usuários/equipes com dados controlados, sem reescrever o CRM. Veja gravidades e critérios no documento de débitos.
