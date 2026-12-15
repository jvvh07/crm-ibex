# Proteção contra Leads Duplicados Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Alertar sobre possível lead duplicado antes de criar ou editar, sem bloquear dados legítimos nem alterar schema.

**Architecture:** `IbexStorage` centraliza normalização e comparação com o cache de leads não arquivados. `LeadsPageController` decide o fluxo visual por meio do diálogo compartilhado e só grava após a escolha explícita. A solução continua compatível com Supabase e com o backend local porque não altera o payload de persistência.

**Tech Stack:** Vanilla JavaScript, `node:test`, storage cache existente, `window.ibexConfirm`.

**Spec:** `docs/superpowers/specs/2026-10-29-crm-reliability-and-ui-design.md`

## Global Constraints

- Não alterar schema, RLS, migrations, rotas, dados existentes ou arquitetura Supabase.
- Não bloquear e-mail, telefone ou CNPJ vazios; não incluir leads arquivados; excluir o próprio registro em edição.
- Não expor dados de clientes em logs ou testes.
- A confirmação deve usar o diálogo IBEX; cancelar mantém formulário e não grava.
- Não trabalhar na Consulta CNPJ v2 nesta fase.

## Review Focus

- Formatação diferente do mesmo telefone/CNPJ deve encontrar o mesmo registro.
- Ao editar, o próprio lead não pode ser identificado como duplicado.
- O botão salvar não pode criar duas escritas durante a confirmação assíncrona.
- Escolher “abrir existente” não pode descartar ou persistir o formulário antes da decisão.
- Cache desatualizado pode não detectar duas abas simultâneas; isso é uma limitação documentada, não uma restrição de banco.

---

### Task 1: Comparação de candidatos no storage

**Files:**
- Modify: `js/storage.js:508-620`
- Create: `tests/lead-duplicates.test.cjs`

**Interfaces:**
- Produces: `findPotentialDuplicate(candidate, { excludeId } = {}) -> { lead, matchedFields } | null`.
- Consumes: `this._cache.leads`, com campos `email`, `phone`, `cnpj`, `isArchived` e `id`.

- [ ] **Step 1: Escrever os testes focais para e-mail case-insensitive, telefone/CNPJ normalizados, arquivados ignorados e autoedição excluída.**
- [ ] **Step 2: Executar `node --test tests/lead-duplicates.test.cjs` e confirmar falha pela ausência do método.**
- [ ] **Step 3: Implementar `findPotentialDuplicate` e helpers privados mínimos em `IbexStorage`.**
- [ ] **Step 4: Executar o teste focal e `node --check js/storage.js`; ambos devem passar.**

### Task 2: Decisão explícita no formulário de Lead

**Files:**
- Modify: `js/leads.js:926-970`
- Modify: `tests/lead-duplicates.test.cjs`

**Interfaces:**
- Consumes: `storage.findPotentialDuplicate(data, { excludeId })`.
- Produces: `LeadsPageController._resolvePotentialDuplicate(data, leadId) -> Promise<'save' | 'cancel' | 'open'>`.

- [ ] **Step 1: Estender o teste para exigir consulta antes de create/update, bloqueio do submit e cancelamento sem persistência.**
- [ ] **Step 2: Executar o teste e confirmar falha pelo fluxo ainda inexistente.**
- [ ] **Step 3: Implementar o diálogo com ações “Abrir registro”, “Salvar mesmo assim” e “Cancelar”; abrir o lead usa o drawer existente.**
- [ ] **Step 4: Executar o teste focal e `node --check js/leads.js`; ambos devem passar.**

### Task 3: Regressão e registro da fase

**Files:**
- Modify: `docs/superpowers/specs/2026-10-29-crm-reliability-and-ui-design.md` somente se a implementação exigir um ruling novo.
- Verify: `tests/lead-duplicates.test.cjs`, `tests/unsaved-changes.test.cjs`, `tests/destructive-actions.test.cjs`, `tests/login-errors.test.cjs`.

**Interfaces:**
- Consumes: resultados dos testes locais.
- Produces: evidência separada de teste automatizado e pendência de validação visual.

- [ ] **Step 1: Executar a regressão focal e inspecionar a sintaxe dos arquivos alterados.**
- [ ] **Step 2: Conferir os caminhos de salvar, cancelar e abrir registro sem declarar validação visual se não houver navegador disponível.**
- [ ] **Step 3: Registrar limitações reais no relatório da etapa, sem alterar documentação de produção sem evidência nova.**

## Self-Review

- **Spec coverage:** cobre regra de identificação, UX de três decisões, proteção contra dupla escrita e a limitação de concorrência declarada na especificação.
- **Step scan:** cada tarefa possui ciclo vermelho, implementação mínima e comando de verificação.
- **Type consistency:** Task 1 fornece exatamente o método consumido na Task 2; `excludeId` mantém edição segura.
- **Review Focus:** normalização, autoedição, duplo submit, abertura sem escrita e concorrência são cobertos por testes ou reportados como limitação.
- **Proportion:** o plano é restrito à primeira fase independente; auditoria de botões, loading e Pipeline Builder terão planos próprios após esta entrega verificável.
