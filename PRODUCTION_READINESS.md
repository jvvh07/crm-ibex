# Ibex CRM — Diagnóstico executivo de produção

Data da revisão: 28/10/2026

## Decisão executiva

O núcleo comercial (autenticação, equipe, leads, pipeline, tarefas e agenda) está estruturalmente pronto para homologação, mas o deploy público ainda é **GO condicionado**. Antes da publicação é obrigatório aplicar e testar as migrations no projeto Supabase, rotacionar a chave secreta anteriormente compartilhada e executar um smoke test com pelo menos duas equipes. O módulo de automações deve permanecer inativo: o worker atual retoma delays e registra logs, mas não executa toda a cadeia de ações e gatilhos.

## 1. Status atual das alterações

- Autenticação Supabase com login, cadastro, recuperação de senha, persistência, logout e criação automática do primeiro workspace.
- Multi-tenancy por `team_id`, RBAC/RLS isolado por equipe, convites por link, gestão de membros, chat, notificações, transferência SDR → Closer e histórico.
- Leads, Pipeline, Tarefas, Agenda e dashboards ligados à camada Supabase.
- Workflow Builder com criação/edição de nós, conexões, validação de grafo, JSONB e histórico de execução.
- Tema claro/escuro, persistência da preferência, modais com overlay/scroll e correções de contraste.
- P0 aplicado: cache de dados de clientes desabilitado no modo Supabase; falhas de escrita não geram mais falso sucesso; dados só mudam na interface depois da confirmação remota.
- P0 aplicado: backend SQLite bloqueado em produção, CORS restrito, headers de segurança, rate limit de login, reset apenas para administrador e seed demo desabilitado em produção.
- P0 aplicado: troca de senha e revogação de sessões usam Supabase de verdade; credenciais demo ficam ocultas no modo Supabase.
- P0 aplicado: migration `005_production_hardening.sql` corrige leitura do próprio vínculo de equipe, grants de RPC e índices de contexto/convite.
- P0 aplicado: migrations `012` e `013` substituem a gestão fictícia de equipe/papéis por roster real, convites completos, hierarquia administrativa, matriz de permissões por tenant e auditoria.
- P1 aplicado: migration `014` e a aba Administração nas Configurações entregam visão operacional do tenant e consulta real dos logs de auditoria protegidas por `audit.read`.
- P1 aplicado: migration `015` persiste perfil, workspace e preferências por usuário/equipe; a aba Equipe agora exibe o roster real e não inventa papéis de acesso.
- P1 aplicado: importação CSV/JSON aguarda confirmação do banco, sanitiza os campos, limita lotes e reporta falhas reais; snapshots locais de dados de clientes permanecem bloqueados no modo Supabase.
- P1 aplicado: o Prospector permanece cache-only e agora cancela o job de busca também no servidor, por equipe, em vez de apenas interromper o polling da tela.
- P1 aplicado: rotas HTML inexistentes no servidor do Prospector retornam a página 404; rotas de API inexistentes mantêm resposta JSON.

## 2. Bugs críticos e gargalos

### Corrigidos nesta revisão

- Cache local global podia expor dados do tenant anterior em computador compartilhado.
- Escritas remotas falhavam silenciosamente enquanto a UI mostrava sucesso.
- Leads, Pipeline e Tarefas não aguardavam as Promises de persistência.
- Membro comum não conseguia ler o próprio `team_members`, impedindo o carregamento do CRM.
- Backend legado era single-tenant, possuía seed conhecido e podia ser publicado por engano.
- Configuração de chave de integração era gravada no navegador.
- Troca de senha e revogação de sessão eram apenas simulações visuais.
- Templates de automação eram gravados automaticamente, inclusive um fluxo marcado como ativo.
- O cancelamento da busca do Prospector deixava o processo de Maps ativo no servidor até o prazo máximo, mesmo após o usuário sair da tela.

### Ainda abertos

- **Automação:** faltam disparador transacional e executor completo dos nós. O recurso está bloqueado por `automationEngineEnabled: false` para evitar falso funcionamento.
- **Validação live:** as migrations e policies não foram executadas/testadas nesta revisão contra o projeto remoto; validação estática não substitui teste RLS com usuários reais.
- **Segredo comprometido:** qualquer chave Supabase secret/service compartilhada fora do cofre deve ser rotacionada. A chave publishable pode permanecer no frontend.
- **Tema global:** ainda existem cores hexadecimais em CSS de componentes. Os overrides globais cobrem o tema, mas a eliminação literal de todos os hardcodes não está concluída e requer regressão visual página a página.
- **Módulos em homologação:** Propostas e Caixa de Entrada já possuem código, RLS e migrations (`008` e `009`), mas dependem da aplicação e do teste de isolamento no ambiente remoto. Respostas de threads de e-mail usam a Edge Function do Resend e são registradas no histórico somente após o envio; WhatsApp/manual permanecem internos até seus provedores serem configurados. A ingestão automática de e-mails recebidos ainda depende de webhook do provedor.
- **Testes:** o smoke test RLS/RBAC remoto está versionado, mas ainda depende de uma chave de serviço local válida para ser executado. Testes E2E visuais continuam pendentes.
- **Supply chain/CSP:** o SDK Supabase é importado por CDN; para maior previsibilidade, deve ser empacotado e servido com versão fixada e CSP do host.

## 3. Requisitos faltantes para o MVP

Obrigatórios para a primeira operação comercial:

1. Aplicar `001` → `015` em ambiente de staging e validar RLS entre duas equipes.
2. Rotacionar a chave secret anteriormente exposta e manter somente a publishable no frontend.
3. Configurar URLs de Site/Redirect, SMTP e confirmação de e-mail no Supabase Auth.
4. Homologar login, recuperação, convite, CRUD de lead, mudança de estágio, tarefa, agenda, logout e expiração de sessão.
5. Escolher uma das opções para Automações: completar o executor ou manter o módulo inativo/fora da oferta do MVP.
6. Definir domínio HTTPS e headers no host estático.

Inbox, Propostas, personalização total de pipeline e automações avançadas podem entrar após o primeiro deploy se não forem parte do contrato comercial inicial.

## 4. Matriz de ação

| Prioridade | Ação | Status | Critério de conclusão |
|---|---|---|---|
| P0 | Impedir cache cross-tenant e falso sucesso | Concluído | Escrita remota precede estado local; cache CRM removido em Supabase |
| P0 | Bloquear backend legado inseguro em produção | Concluído | Startup falha sem liberação explícita; demo não é semeada |
| P0 | Corrigir contexto de membro/RPCs | Código pronto | Aplicar `005` e validar usuário `member` |
| P0 | Gestão de equipe e RBAC por tenant | Código pronto | Aplicar `012` e `013`; validar Admin, Gerente e Membro |
| P0 | Autenticação operacional | Código pronto | Smoke test live de login, reset, convite e logout |
| P0 | Rotacionar chave secret exposta | Externo/pendente | Nova chave emitida; antiga revogada; segredo só no cofre |
| P0 | Executar migrations e testes RLS | Externo/pendente | Dois tenants não leem/escrevem dados entre si |
| P0 | Automações não podem falhar silenciosamente | Mitigado | Módulo permanece inativo até executor completo homologado |
| P0 | HTTPS/URLs Auth/SMTP | Externo/pendente | Recuperação e confirmação funcionam no domínio final |
| P1 | Remover todos os hardcodes de cor | Pendente | Varredura CSS + regressão visual em 15 páginas |
| P1 | Persistir Propostas no Supabase | Código pronto | Aplicar `008`, validar CRUD e isolamento entre duas equipes |
| P1 | Persistir Inbox no Supabase | Código pronto | Aplicar `009`, validar leitura/resposta e isolamento entre duas equipes |
| P1 | Bundle local, CSP, SRI e pin de dependências | Pendente | Build reproduzível sem imports não fixados |
| P1 | Testes CI de UI, integração e RLS | Em andamento | Smoke RLS pronto; pipeline automatizado ainda precisa bloquear regressões |
| P1 | Observabilidade e retenção de logs | Pendente | Alertas, correlação e política de retenção definidas |
| P1 | Persistência de Configurações | Código pronto | Aplicar `015`; validar perfil, workspace, preferências e roster real |

## Verificações executadas

- `node --check` nos módulos alterados de Utilitários e scraper: aprovado.
- Suite do scraper/API/worker: 22/22 aprovada; testes de interface do Prospector cobrem cache, seleção, cancelamento, retentativa, CSV e cópia.
- Login Supabase: 3/3 cenários de erro aprovados; função de follow-up: 6/6 cenários de autorização aprovados.
- `npm run test:rls`: runner validado e bloqueado corretamente enquanto `SUPABASE_SERVICE_ROLE_KEY` estiver como placeholder.
- Varredura de segredos no pacote: nenhuma chave `sb_secret_` encontrada.
- Migrations presentes: `000_reset` e `001` a `015`.

Não foram executados testes live no projeto Supabase nem testes visuais completos em navegador nesta revisão; esses itens permanecem nos critérios P0/P1 acima.
