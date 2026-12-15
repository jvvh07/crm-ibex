# IBEX CRM Avançado Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar negociações, catálogo comercial, gestão e inteligência operacional ao IBEX CRM sem remover funcionalidades ou alterar o design system.

**Architecture:** Novas tabelas Supabase multi-tenant complementam `leads`, `tasks` e `proposals`; triggers e RLS mantêm isolamento por `team_id`. A camada `Storage` recebe uma API de negociações compatível com Supabase e fallback local, enquanto Pipeline, Leads, Propostas, Dashboard e Analytics consomem os novos dados dentro das estruturas de tela existentes.

**Tech Stack:** HTML, CSS, JavaScript puro, Supabase PostgreSQL/Auth/RLS/Realtime, Node test runner.

**Spec:** `docs/superpowers/specs/2026-10-26-advanced-crm-design.md`

## Global Constraints

- Preserve as rotas, layout, tokens, dark/light mode, atalhos e recursos atuais.
- Não remova nem sobrescreva dados existentes; migrations devem ser idempotentes.
- Cada nova tabela usa `team_id`, RLS, índices por equipe e validação de referências cruzadas.
- O backend SQLite legado não é caminho de produção.
- Não exponha segredos ou `service_role` no navegador.
- Métricas usam dados reais; não introduzir mocks em produção.

## Review Focus

- Membro de outra equipe não pode inferir nem alterar negociação, empresa, contato, item ou atividade.
- Uma perda sem motivo deve falhar tanto na UI quanto no banco.
- Migração repetida e lead já convertido não devem duplicar negociação, empresa ou contato.
- A atualização de uma proposta legada sem `deal_id` deve continuar funcionando.
- Itens comerciais com quantidade, preço ou desconto inválidos não podem alterar o total da negociação.

---

## Estrutura de arquivos

- `supabase/021_crm_core.sql`: entidades CRM, funções, RLS, triggers e backfill idempotente.
- `supabase/022_commercial_catalog.sql`: produtos, itens, propostas versionadas e totais.
- `supabase/023_sales_management.sql`: metas, filtros salvos e consultas de métricas.
- `js/storage.js`: adaptadores Supabase/local e cache para entidades avançadas.
- `js/deals.js`: controlador de detalhe/timeline e ações de negociação.
- `js/pipeline.js`, `js/leads.js`, `js/proposals.js`, `js/analytics.js`, `js/dashboard-premium.js`: pontos de extensão das telas existentes.
- `css/deals.css` e inclusões nas páginas existentes: somente componentes novos com tokens já existentes.
- `tests/*.test.cjs` e `backend/services/*.test.js`: contratos de UI/dados e regressões.

### Task 1: Schema seguro do CRM Core

**Files:**
- Create: `supabase/021_crm_core.sql`
- Modify: `supabase/README.md`
- Test: `backend/services/crm-core-schema.test.js`

**Interfaces:**
- Produces: tabelas `companies`, `contacts`, `deals`, `deal_activities`; RPCs `move_deal`, `close_deal`, `add_deal_activity`.
- Consumes: `teams`, `profiles`, `team_members`, `leads`, `tasks`, `has_team_permission`, `audit_logs`.

- [ ] **Step 1: Write failing schema contract tests**
  Assert that a deal de outra equipe, uma perda sem motivo e uma referência de contato/empresa de outra equipe são recusadas; assert que backfill repetido não cria duplicidade.
- [ ] **Step 2: Run the schema contract test to verify it fails**
  Run: `node --test backend/services/crm-core-schema.test.js`
  Expected: FAIL because migration/RPCs do not exist.
- [ ] **Step 3: Implement `021_crm_core.sql`**
  Criar tabelas e índices, RLS `crm.read`/`crm.write`, validação de mesmo `team_id`, trigger de auditoria, RPCs transacionais e backfill que usa um identificador determinístico por lead.
- [ ] **Step 4: Run schema contract and RLS smoke tests**
  Run: `node --test backend/services/crm-core-schema.test.js && npm.cmd run test:rls`
  Expected: PASS com ambiente Supabase configurado; documentar se o ambiente não estiver disponível.
- [ ] **Step 5: Document migration order**
  Acrescentar `021` após a fundação existente, com pré-requisito explícito de backup e sem comandos destrutivos.

### Task 2: Camada de dados e contratos de negociação

**Files:**
- Modify: `js/storage.js`
- Modify: `js/supabase-client.js`
- Test: `tests/deals-storage.test.cjs`

**Interfaces:**
- Consumes: Task 1 RPCs/tabelas.
- Produces: `Storage.listDeals(filters)`, `getDeal(id)`, `createDeal(input)`, `updateDeal(id, changes)`, `moveDeal(id, stageId)`, `closeDeal(id, outcome, reason)`, `listDealActivities(id)`.

- [ ] **Step 1: Write failing storage tests**
  Testar normalização de valores, inclusão de `team_id` pelo contexto ativo, bloqueio local de perda sem motivo e compatibilidade de lead sem deal.
- [ ] **Step 2: Run storage tests to verify they fail**
  Run: `node --test tests/deals-storage.test.cjs`
  Expected: FAIL because the Storage API does not exist.
- [ ] **Step 3: Implement the minimal Storage and Supabase adapters**
  Usar o cliente existente, cache e eventos `ibex:deals:updated`; manter fallback local explicitamente separado de operações Supabase.
- [ ] **Step 4: Run storage tests**
  Run: `node --test tests/deals-storage.test.cjs`
  Expected: PASS.

### Task 3: Pipeline e detalhe de negociação sem substituir o IBEX

**Files:**
- Create: `js/deals.js`
- Create: `css/deals.css`
- Modify: `pipeline.html`, `leads.html`, `js/pipeline.js`, `js/leads.js`
- Test: `tests/deals-ui.test.cjs`

**Interfaces:**
- Consumes: Task 2 Storage API e tokens de `css/variables.css`.
- Produces: card de negociação, drawer/detalhe, timeline e ações de mover/reatribuir/ganhar/perder.

- [ ] **Step 1: Write failing UI tests**
  Verificar que cards existentes continuam renderizando, mover pelo Kanban chama `moveDeal`, perda exige motivo, e timeline escapa texto de nota.
- [ ] **Step 2: Run UI tests to verify they fail**
  Run: `node --test tests/deals-ui.test.cjs`
  Expected: FAIL because os controles não existem.
- [ ] **Step 3: Implement controller and token-only styles**
  Adicionar seções dentro das telas atuais; corpo do card move negociação, botões de ação não iniciam drag, e modal/drawer reutiliza classes globais.
- [ ] **Step 4: Run UI tests and manual authenticated flow**
  Run: `node --test tests/deals-ui.test.cjs`
  Expected: PASS; validar criação, movimento, ganho/perda e timeline em `pipeline.html` e `leads.html`.

### Task 4: Catálogo, itens e propostas versionadas

**Files:**
- Create: `supabase/022_commercial_catalog.sql`
- Modify: `js/storage.js`, `js/proposals.js`, `proposals.html`
- Modify: `js/deals.js`, `css/deals.css`
- Test: `backend/services/commercial-catalog-schema.test.js`, `tests/proposals-deals.test.cjs`

**Interfaces:**
- Produces: `Storage.listProducts`, `saveProduct`, `saveDealItems`, `calculateDealTotal`; `proposals.deal_id` opcional e `version`.
- Consumes: deals da Task 1 e Storage da Task 2.

- [ ] **Step 1: Write failing catalog and proposal tests**
  Cobrir total com quantidade/preço/desconto, recusa de negativos, isolamento por equipe e atualização de proposta sem `deal_id`.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `node --test backend/services/commercial-catalog-schema.test.js tests/proposals-deals.test.cjs`
  Expected: FAIL porque tabelas/camadas não existem.
- [ ] **Step 3: Implement migration and minimal UI extensions**
  Criar catálogo, itens imutáveis de preço, trigger de total e versão de proposta; anexar seletor de negociação e itens às telas já existentes.
- [ ] **Step 4: Run tests**
  Run: `node --test backend/services/commercial-catalog-schema.test.js tests/proposals-deals.test.cjs`
  Expected: PASS.

### Task 5: Metas, filtros e métricas comerciais reais

**Files:**
- Create: `supabase/023_sales_management.sql`
- Modify: `js/storage.js`, `js/analytics.js`, `js/dashboard-premium.js`, `settings.html`, `js/settings.js`
- Test: `backend/services/sales-management-schema.test.js`, `tests/sales-metrics.test.cjs`

**Interfaces:**
- Produces: `Storage.listSalesGoals`, `saveSalesGoal`, `listSavedViews`, `saveView`, `getSalesMetrics`.
- Consumes: deals e deal_activities.

- [ ] **Step 1: Write failing reporting tests**
  Cobrir filtro salvo por usuário/equipe, meta mensal, receita ganha, conversão, ciclo médio e ausência de dados sem valores monetários incorretos.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `node --test backend/services/sales-management-schema.test.js tests/sales-metrics.test.cjs`
  Expected: FAIL porque fontes de dados ainda não existem.
- [ ] **Step 3: Implement migration, queries e widgets dentro das telas atuais**
  Criar metas/views com RLS e funções de agregação por período; atualizar indicadores existentes sem alterar a composição visual.
- [ ] **Step 4: Run tests**
  Run: `node --test backend/services/sales-management-schema.test.js tests/sales-metrics.test.cjs`
  Expected: PASS.

### Task 6: Priorização explicável e integrações de atividade

**Files:**
- Modify: `supabase/023_sales_management.sql`
- Modify: `js/storage.js`, `js/deals.js`, `js/pipeline.js`, `js/automations.js`, `js/calendar.js`, `js/inbox.js`
- Test: `tests/deal-priority.test.cjs`, `tests/deal-reference-compatibility.test.cjs`

**Interfaces:**
- Produces: `getDealPriority(deal, activities, tasks, today)` e referências opcionais `deal_id` nas criações futuras de tarefa/evento/mensagem.
- Consumes: Tasks 1–5.

- [ ] **Step 1: Write failing priority and compatibility tests**
  Validar motivos ordenados e determinísticos, tarefa atrasada e inatividade, e que fluxos que enviam somente `lead_id` continuam válidos.
- [ ] **Step 2: Run tests to verify they fail**
  Run: `node --test tests/deal-priority.test.cjs tests/deal-reference-compatibility.test.cjs`
  Expected: FAIL porque a função e referências não existem.
- [ ] **Step 3: Implement score determinístico e links opcionais**
  Mostrar razões humanas no card/detalhe; não declarar probabilidade nem usar serviço de IA.
- [ ] **Step 4: Run tests**
  Run: `node --test tests/deal-priority.test.cjs tests/deal-reference-compatibility.test.cjs`
  Expected: PASS.

### Task 7: Regressão e verificação de entrega

**Files:**
- Modify: `README.md`, `supabase/README.md`
- Test: suites existentes e as novas suites das tarefas 1–6.

**Interfaces:**
- Consumes: todo o plano.
- Produces: instruções de aplicação ordenada e evidência de verificação.

- [ ] **Step 1: Run complete test suite**
  Run: `cd backend; npm.cmd test`
  Expected: PASS; registrar separadamente qualquer teste ambiental intermitente.
- [ ] **Step 2: Run SQL/RLS verification in configured Supabase environment**
  Run: `cd backend; npm.cmd run test:rls`
  Expected: PASS ou bloqueio documentado por credenciais/ambiente indisponíveis.
- [ ] **Step 3: Execute manual regression checklist**
  Autenticar, navegar pelas páginas existentes, criar/mover/fechar negócio, criar proposta e tarefa, verificar dashboard/analytics e alternar tema.
- [ ] **Step 4: Update deployment documentation**
  Registrar ordem `001…023`, variáveis necessárias e rollback não destrutivo; não incluir segredos.

## Self-review

- Cobertura: Tasks 1–3 atendem CRM Core; Task 4 Comercial; Task 5 Gestão; Task 6 Inteligência e compatibilidade; Task 7 validação e documentação.
- Consistência: `deal_id` permanece opcional em integrações existentes; `lead_id` continua suportado.
- Riscos do Review Focus: cobertos respectivamente pelas Tasks 1, 1/3, 1, 4 e 4.
- Proporção: plano define contratos e testes sem transcrever implementações.
