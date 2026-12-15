# IBEX CRM — Segurança e Operação, Fase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consolidar operações destrutivas e navegação compartilhada sem alterar a arquitetura Supabase, dados ou design do CRM.

**Architecture:** Reutilizar `window.ibexConfirm` como o único diálogo visual para ações destrutivas. Manter os controladores de página responsáveis por aguardar sua persistência antes de atualizar a interface; preservar o menu estático e deixar `components.js` inserir itens dinâmicos quando necessário.

**Tech Stack:** Vanilla HTML/CSS/JS, Node.js test runner, Supabase-first frontend.

**Spec:** `docs/superpowers/specs/2026-10-29-security-and-operations-design.md`

## Global Constraints

- Não migrar autenticação para Firebase, alterar schema, migrations, rotas, dados ou identidade visual.
- Não tocar na integração CNPJ enquanto o provedor externo estiver indisponível.
- Nunca expor chaves, tokens ou dados de clientes em testes, logs ou documentação.
- Toda mudança funcional deve ter teste focal vermelho antes da implementação e verificação de regressão após.

## Review Focus

- Cancelar uma confirmação não pode iniciar escrita, limpeza de seleção ou navegação.
- Falha parcial em ação de lote não pode exibir sucesso ou remover itens da interface como se tivesse persistido.
- O fallback nativo só pode ser usado quando o diálogo compartilhado não estiver carregado.
- Menu de Utilitários precisa conservar rotas estáticas e marcar apenas seu item como ativo.
- Funções de desenvolvimento não podem contornar a confirmação visual na página carregada.

---

### Task 1: Completar a confirmação compartilhada em ações remanescentes

**Files:**
- Modify: `js/app.js:68-76`
- Test: `tests/destructive-actions.test.cjs`

**Interfaces:**
- Consumes: `window.ibexConfirm({ title, message, confirmLabel, isDanger }) -> Promise<boolean>`.
- Produces: `window.ibexReset() -> Promise<void>` que respeita cancelamento e só restaura após confirmação.

- [ ] **Step 1: Escrever teste focal para `ibexReset` usar `window.ibexConfirm` e não chamar `confirm()` diretamente.**
- [ ] **Step 2: Executar `node --test tests/destructive-actions.test.cjs` e confirmar falha pelo uso de confirmação nativa.**
- [ ] **Step 3: Implementar a versão assíncrona de `window.ibexReset` em `js/app.js`.**
- [ ] **Step 4: Executar o teste focal e `node --check js/app.js`; ambos devem passar.**

### Task 2: Verificar operações em lote e menu compartilhado

**Files:**
- Verify: `js/leads.js`, `js/settings.js`, `utilitarios.html`, `js/components.js`
- Test: `tests/destructive-actions.test.cjs`, `tests/utilities-sidebar.test.cjs`

**Interfaces:**
- Consumes: `archiveLead(id) -> Promise`, `window.ibexConfirm`, links `.sidebar-nav-item[data-page]`.
- Produces: confirmação e persistência antes de renderização; menu de Utilitários com as rotas canônicas.

- [ ] **Step 1: Executar as duas suítes e conferir que as ações de lote aguardam todas as Promises e preservam a contagem selecionada.**
- [ ] **Step 2: Executar `node --check js/leads.js`, `node --check js/settings.js` e `node --check js/components.js`.**
- [ ] **Step 3: Registrar qualquer limitação de navegador/ambiente sem declarar validação visual inexistente.**

### Task 3: Consolidar evidências da fase

**Files:**
- Modify: `PRODUCTION_READINESS.md` somente se houver evidência nova.
- Verify: `tests/destructive-actions.test.cjs`, `tests/utilities-sidebar.test.cjs`, `tests/login-errors.test.cjs`.

**Interfaces:**
- Consumes: resultados locais dos testes.
- Produces: relatório de fase que distingue testes locais, dependências remotas e pendências externas.

- [ ] **Step 1: Executar o grupo de regressão local.**
- [ ] **Step 2: Não alterar o relatório de produção se não houver mudança de estado comprovada.**
- [ ] **Step 3: Revisar os arquivos alterados; como esta pasta não é um repositório Git, usar inspeção direta e reportar a limitação.**

## Self-Review

- **Spec coverage:** confirmações, persistência em lote, navegação de Utilitários, testes e limites remotos estão cobertos pelas três tarefas.
- **Step scan:** cada passo determina um teste, uma alteração ou uma verificação específica.
- **Type consistency:** `ibexConfirm` retorna `Promise<boolean>` em todos os chamadores; persistência de lote continua usando os métodos existentes de storage.
- **Review Focus:** cancelamento, falhas parciais, fallback, rotas e ferramenta de desenvolvimento são testados ou explicitamente revisados.
- **Proportion:** o plano limita-se à fase aprovada e não tenta implementar chat, Firebase, CNPJ ou mudanças de pipeline.
