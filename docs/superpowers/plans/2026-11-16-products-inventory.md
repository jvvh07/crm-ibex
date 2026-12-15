# Produtos, Serviços e Estoque Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ampliar o catálogo IBEX com produtos, serviços, categorias e estoque auditável, sem romper propostas nem isolamento por equipe.

**Architecture:** `products` permanece o catálogo único e recebe campos aditivos. Categorias são entidades por equipe; estoque deriva exclusivamente do livro-razão `inventory_movements` e é alterado somente por RPCs transacionais idempotentes. A interface Vanilla JS consome a camada `Storage` existente e mantém a página Produtos como única rota comercial.

**Tech Stack:** HTML, CSS com tokens IBEX, JavaScript puro, Supabase PostgreSQL/RLS/RPC, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-16-products-inventory-design.md`

## Global Constraints

- Preservar `supabase/022_commercial_catalog.sql`, produtos existentes e preços históricos em `proposal_items`.
- Não executar migrações, alterar dados remotos, enfraquecer RLS ou expor segredos sem nova autorização explícita.
- Usar `team_id`, RLS e `crm.read`/`crm.write` em toda entidade e operação nova.
- Saldo é derivado de movimentações; não criar campo de saldo mutável no catálogo.
- Escritas aguardam persistência antes de atualizar interface; ações destrutivas usam `window.ibexConfirm`.
- Sem dependências novas, sem catálogo paralelo e sem baixa automática por proposta.

## Review Focus

- Repetir uma requisição com a mesma chave de idempotência deve produzir uma única movimentação e saldo único.
- Saída concorrente não pode ultrapassar saldo disponível quando estoque negativo estiver desabilitado.
- Produto pertencente a outra equipe não pode ser usado em categoria, movimentação, estorno ou consulta de saldo.
- Produto antigo sem campos novos deve continuar renderizando e entrando em propostas com o mesmo preço histórico.
- Estorno deve manter a movimentação original intacta e recusar estorno duplicado.

---

## Estrutura de arquivos

- `supabase/025_products_inventory.sql`: schema aditivo, RLS, funções transacionais, imutabilidade e views de saldo.
- `supabase/README.md`: ordem de aplicação, pré-requisitos e rollback lógico por estorno.
- `js/storage.js`: mapeadores Supabase/local, cache, leitura de saldo e métodos de catálogo/inventário.
- `products.html`, `js/products.js`, `css/products.css`: abas, formulários, filtros, tabela/cartões, categorias e operações de estoque.
- `js/proposals.js`: consumo do catálogo único com produtos e serviços ativos; sem mudar snapshots de itens.
- `tests/products-storage.test.cjs`, `tests/inventory-storage.test.cjs`, `tests/products-ui.test.cjs`, `tests/proposals-products-compatibility.test.cjs`: contratos e regressões focadas.

### Fase 1 — Auditoria de contratos e schema incremental

**Files:**
- Create: `supabase/025_products_inventory.sql`
- Modify: `supabase/README.md`
- Create: `backend/services/products-inventory-schema.test.js`

**Interfaces:**
- Produces: `product_categories`, `inventory_movements`, view `product_stock_status`, RPCs `record_inventory_movement` e `reverse_inventory_movement`.
- Consumes: `products`, `teams`, `profiles`, `has_team_permission`, `set_updated_at` e RLS da migration 022.

- [ ] **Step 1: Write failing schema tests**
  Verificar que o SQL preserva `products`, cria somente objetos aditivos, define `team_id`, RLS, chave de idempotência, imutabilidade e RPCs de movimentação/estorno.
- [ ] **Step 2: Run the schema test to verify it fails**
  Run: `node --test backend/services/products-inventory-schema.test.js`
  Expected: FAIL because `025_products_inventory.sql` does not exist.
- [ ] **Step 3: Implement `025_products_inventory.sql`**
  Criar schema idempotente, defaults compatíveis para registros existentes, políticas por equipe, função com bloqueio de produto e validação de saldo, e trigger que bloqueia `UPDATE`/`DELETE` diretos em movimentos.
- [ ] **Step 4: Run schema tests**
  Run: `node --test backend/services/products-inventory-schema.test.js`
  Expected: PASS. Não executar SQL em Supabase.
- [ ] **Step 5: Document migration order**
  Inserir `025` após `024`, pré-requisitos e instrução de teste em ambiente separado, sem comando remoto no documento.

### Fase 2 — Camada de catálogo, categorias e compatibilidade

**Files:**
- Modify: `js/storage.js`
- Create: `tests/products-storage.test.cjs`
- Modify: `tests/catalog-storage.test.cjs`

**Interfaces:**
- Produces: `getProducts(options)`, `getProductCategories()`, `saveProduct(input)`, `saveProductCategory(input)`, `deleteProductCategory(id)` e normalização de campos novos.
- Consumes: schema e contratos definidos na Fase 1.

- [ ] **Step 1: Write failing storage tests**
  Cobrir defaults de item legado, produto versus serviço, preço/custo não negativos, categoria do mesmo time e recusa de exclusão de categoria inexistente.
- [ ] **Step 2: Run storage tests to verify they fail**
  Run: `node --test tests/products-storage.test.cjs tests/catalog-storage.test.cjs`
  Expected: FAIL because os novos métodos e campos não existem.
- [ ] **Step 3: Extend Storage minimally**
  Adicionar mapeadores `/products` e `/product-categories`, cache por contexto ativo e eventos `ibex:products:updated`/`ibex:product-categories:updated`; manter a API de propostas compatível.
- [ ] **Step 4: Run storage regression tests**
  Run: `node --test tests/products-storage.test.cjs tests/catalog-storage.test.cjs`
  Expected: PASS.

### Fase 3 — Cadastro e navegação interna de Produtos e Serviços

**Files:**
- Modify: `products.html`
- Modify: `js/products.js`
- Modify: `css/products.css`
- Modify: `tests/products-ui.test.cjs`

**Interfaces:**
- Consumes: métodos da Fase 2 e tokens globais existentes.
- Produces: abas `overview`, `products`, `services`, `stock`, `movements`, `categories`; formulário com campos condicionais e filtros combináveis.

- [ ] **Step 1: Write failing UI tests**
  Verificar abas, filtros por tipo/status/categoria, formulário de produto, formulário de serviço e que textos do usuário entram por `textContent`.
- [ ] **Step 2: Run UI tests to verify they fail**
  Run: `node --test tests/products-ui.test.cjs`
  Expected: FAIL because os controles e renderizadores não existem.
- [ ] **Step 3: Implement the catalog views**
  Usar a rota e modal existentes, revelar controles de inventário somente para produto controlado e manter serviços fora de operações de estoque; cartões/tabela consomem a mesma lista filtrada.
- [ ] **Step 4: Run UI tests and syntax checks**
  Run: `node --check js/products.js && node --test tests/products-ui.test.cjs`
  Expected: PASS.

### Fase 4 — Livro-razão de estoque e regras transacionais

**Files:**
- Modify: `js/storage.js`
- Create: `tests/inventory-storage.test.cjs`
- Modify: `backend/services/products-inventory-schema.test.js`

**Interfaces:**
- Produces: `listInventoryMovements(filters)`, `getProductStock(productId)`, `recordInventoryMovement(input)` e `reverseInventoryMovement(id, reason)`.
- Consumes: RPCs da Fase 1; produtos normalizados da Fase 2.

- [ ] **Step 1: Write failing inventory tests**
  Cobrir entrada, saída, ajuste obrigatório com motivo, idempotência, saldo negativo bloqueado, serviço sem estoque e estorno único.
- [ ] **Step 2: Run inventory tests to verify they fail**
  Run: `node --test tests/inventory-storage.test.cjs`
  Expected: FAIL because a Storage API de inventário não existe.
- [ ] **Step 3: Implement inventory adapters**
  Chamar somente as RPCs para gravar; atualizar cache após retorno confirmado; nunca simular saldo local como fonte de verdade quando Supabase estiver habilitado.
- [ ] **Step 4: Run inventory and schema tests**
  Run: `node --test tests/inventory-storage.test.cjs backend/services/products-inventory-schema.test.js`
  Expected: PASS.

### Fase 5 — Estoque, movimentações, categorias e ações seguras na interface

**Files:**
- Modify: `products.html`
- Modify: `js/products.js`
- Modify: `css/products.css`
- Modify: `tests/products-ui.test.cjs`

**Interfaces:**
- Consumes: Fases 2 e 4.
- Produces: tabela de estoque, tabela de movimentações, modal de entrada/saída/ajuste/estorno, detalhe, filtros, busca, ordenação e ações em lote de catálogo.

- [ ] **Step 1: Write failing interaction tests**
  Verificar que saída exige produto controlado, ajuste exige motivo, estorno pede confirmação, ações em lote não fazem envio duplicado e exclusão de item vinculado é recusada.
- [ ] **Step 2: Run interaction tests to verify they fail**
  Run: `node --test tests/products-ui.test.cjs`
  Expected: FAIL because os controles de inventário ainda não existem.
- [ ] **Step 3: Implement UI incremental**
  Reutilizar modais, toasts, paginação e componentes do IBEX; adicionar skeleton local e estados vazios, sem CSS global agressivo ou dados fictícios.
- [ ] **Step 4: Run UI tests and manual local flow**
  Run: `node --check js/products.js && node --test tests/products-ui.test.cjs`
  Expected: PASS; validar no navegador os estados de salvar, cancelar, erro e confirmação.

### Fase 6 — Propostas, exportação e regressão comercial

**Files:**
- Modify: `js/proposals.js`
- Create: `tests/proposals-products-compatibility.test.cjs`
- Modify: `tests/catalog-storage.test.cjs`

**Interfaces:**
- Consumes: produtos/serviços ativos da Fase 2.
- Produces: seletor de itens ativo por tipo e exportação CSV do filtro atual sem dependência nova.

- [ ] **Step 1: Write failing compatibility tests**
  Garantir que proposta antiga preserva preço, serviço ativo aparece no seletor, produto inativo não aparece em inclusão nova e alteração de catálogo não baixa estoque.
- [ ] **Step 2: Run proposal compatibility tests to verify they fail**
  Run: `node --test tests/proposals-products-compatibility.test.cjs tests/catalog-storage.test.cjs`
  Expected: FAIL because os contratos de tipo/compatibilidade ainda não foram incluídos.
- [ ] **Step 3: Implement minimal Proposals integration**
  Atualizar apenas o seletor e os rótulos necessários; manter `proposal_items` como snapshot e exportar linhas com escape correto de CSV.
- [ ] **Step 4: Run commercial regression tests**
  Run: `node --test tests/proposals-products-compatibility.test.cjs tests/catalog-storage.test.cjs`
  Expected: PASS.

### Fase 7 — Verificação final e instruções de aplicação

**Files:**
- Modify: `README.md`
- Modify: `supabase/README.md`
- Test: suites das Fases 1–6 e testes existentes de catálogo/propostas.

**Interfaces:**
- Consumes: todo o plano.
- Produces: instruções de aplicação segura e relatório de testes sem segredos.

- [ ] **Step 1: Run all focused regressions**
  Run: `node --test tests/products-storage.test.cjs tests/inventory-storage.test.cjs tests/products-ui.test.cjs tests/proposals-products-compatibility.test.cjs tests/catalog-storage.test.cjs`
  Expected: PASS.
- [ ] **Step 2: Run existing project regressions**
  Run: `node --test tests/*.test.cjs`
  Expected: PASS; registrar qualquer teste ambiental não concluído.
- [ ] **Step 3: Validate the local route**
  Run: `Invoke-WebRequest -UseBasicParsing http://localhost:3001/products.html`
  Expected: HTTP 200 quando o servidor local estiver em execução.
- [ ] **Step 4: Update docs**
  Documentar ordem de migrations, backup obrigatório, testes em ambiente separado e rollback lógico exclusivamente por estorno. Não executar a migration remota.

## Self-review

- Cobertura: Fases 1–2 cobrem schema/catálogo; 3 cobre produtos e serviços; 4–5 cobrem estoque, imutabilidade, categorias e UI; 6 cobre propostas e exportação; 7 cobre regressão.
- Compatibilidade: `products` e `proposal_items` existentes permanecem a origem comercial; nenhum preço histórico é recalculado.
- Segurança: RLS, `team_id`, validações de mesma equipe, RPCs e imutabilidade pertencem à Fase 1 e são consumidos nas demais fases.
- Review Focus: idempotência e concorrência são testadas na Fase 4; isolamento na Fase 1/4; legado e snapshot na Fase 2/6; estorno na Fase 4.
- Limite deliberado: não há execução de SQL, upload de imagens, integração fiscal ou baixa automática por proposta.
