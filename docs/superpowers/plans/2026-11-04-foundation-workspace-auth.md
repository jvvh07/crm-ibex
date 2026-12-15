# IBEX CRM — Fundação de Sessão, Workspace e RBAC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolver sessão e equipe ativa de forma determinística antes de qualquer consulta administrativa dependente de tenant.

**Architecture:** Um coordenador Vanilla JS isolado controla Promises em voo por usuário e opções de resolução. `supabase-client.js` o usa para carregar contexto, processar convites antes de criar workspace e invalidar estado após logout, troca de usuário ou aceite; `storage.js` e os módulos passam a depender desse contexto pronto.

**Tech Stack:** HTML/CSS/Vanilla JavaScript, Supabase JS v2, Node.js `node:test` e Playwright já existentes.

**Spec:** `docs/superpowers/specs/2026-11-04-foundation-workspace-auth-design.md`

## Global Constraints

- Preservar Vanilla JS, Supabase Auth/RLS/RPCs, rotas, design premium e dados existentes.
- Não criar, aplicar ou alterar migrations; uma migration só poderá ser proposta após prova de defeito de banco e autorização explícita.
- Não executar DDL, DML remoto, Edge Functions, deploy, smoke test RLS remoto ou alteração de usuários reais.
- Não expor chaves, sessões, tokens ou PII em código, testes, documentação ou logs.
- Backend SQLite permanece exclusivo de desenvolvimento e nunca é fallback silencioso em produção.
- Cada comportamento novo nasce com teste focal em vermelho e é verificado em verde antes da próxima tarefa.

## Review Focus

- Convite válido não pode disparar a criação de workspace pessoal antes do aceite; testar em Task 2.
- Duas chamadas concorrentes do mesmo usuário/opções não podem criar duas equipes; testar em Task 1 e Task 2.
- Logout, troca de conta e aceite de convite devem invalidar a Promise/cache que poderia carregar contexto de outro usuário; testar em Task 1 e Task 2.
- Uma página não pode emitir consulta com `team_id` nulo enquanto o contexto está pendente; testar em Task 3.
- Membership salva removida ou suspensa deve ser descartada sem apagar uma preferência válida de outra equipe; testar em Task 1.

---

### Task 1: Coordenador de contexto de workspace

**Files:**
- Create: `js/workspace-context.js`
- Create: `tests/workspace-context.test.cjs`
- Modify: páginas HTML que já carregam `js/supabase-client.js`

**Interfaces:**
- Produces `window.IbexWorkspaceContext.createCoordinator()` e CommonJS `createCoordinator`.
- `coordinator.run({ userId, key, resolve })` retorna uma Promise compartilhada somente para a mesma chave.
- `coordinator.invalidate(userId?)` remove Promises pendentes e resultados cacheados do usuário indicado, ou de todos os usuários quando omitido.

- [ ] **Step 1: Write failing coordinator tests**

```js
test('shares one resolver for equal user and options', async () => {
  const coordinator = createCoordinator();
  let calls = 0;
  const resolve = async () => { calls += 1; return { membership: { team_id: 'team-a' } }; };
  const [first, second] = await Promise.all([
    coordinator.run({ userId: 'u1', key: 'ensure:0:invite:', resolve }),
    coordinator.run({ userId: 'u1', key: 'ensure:0:invite:', resolve }),
  ]);
  assert.equal(calls, 1);
  assert.equal(first.membership.team_id, second.membership.team_id);
});
```

Add separate assertions for distinct user/options and `invalidate('u1')` causing a new resolution.

- [ ] **Step 2: Run the focused test and confirm RED**

Run: `node --test --test-concurrency=1 tests/workspace-context.test.cjs`

Expected: module/function missing.

- [ ] **Step 3: Implement the coordinator**

Implement a small UMD helper. Keys are caller-defined and always include user ID
and options. Delete rejected in-flight Promises so a later retry is possible;
do not retain remote business data beyond the current resolution.

- [ ] **Step 4: Load the helper before `js/supabase-client.js`**

Add one script tag to every authenticated route that already loads the Supabase
adapter. Do not load it on the isolated 404 game unless that page loads Supabase.

- [ ] **Step 5: Verify GREEN**

Run: `node --check js/workspace-context.js; node --test --test-concurrency=1 tests/workspace-context.test.cjs`

Expected: all coordinator cases pass.

### Task 2: Integrar resolução, convite e invalidação no adaptador Supabase

**Files:**
- Modify: `js/supabase-client.js`
- Modify: `tests/workspace-context.test.cjs`

**Interfaces:**
- Consumes `IbexWorkspaceContext.createCoordinator`.
- Produces `resolveWorkspaceContext({ ensureWorkspace = false, invitationToken = null } = {})` and `invalidateWorkspaceContext({ userId } = {})` on `window.IbexSupabase`.
- Maintains compatibility: `getCurrentContext()` resolves without criação; `ensureWorkspace({ invitationToken })` resolves with creation enabled.

- [ ] **Step 1: Extend tests with a fake Supabase boundary**

Test that a supplied invitation token invokes accept before any create callback,
that no-membership context creates once with `ensureWorkspace: true`, and that
invalidating user `u1` cannot reuse its previous operation after an account swap.

- [ ] **Step 2: Run focused test and confirm RED**

Run: `node --test --test-concurrency=1 tests/workspace-context.test.cjs`

Expected: resolver/invalidation behavior is absent.

- [ ] **Step 3: Implement the adapter integration**

Keep private fetches for profile and active memberships. Obtain the session user
before selecting the coordinator key. The key includes user ID, `ensureWorkspace`
and invitation token presence/value. Process `accept_team_invitation` before
reading memberships or attempting creation. After successful invite acceptance,
team creation, sign-out or account change, invalidate stale work for the affected
user. Preserve the current active-team preference only when it remains an active
membership.

- [ ] **Step 4: Subscribe to Supabase auth state changes**

On sign-out and user ID transition, invalidate coordinator state and active-team
preference for the outgoing user only. Do not clear a different user's
preference. Do not redirect or create workspace from this listener.

- [ ] **Step 5: Verify GREEN and compatibility**

Run: `node --check js/supabase-client.js; node --test --test-concurrency=1 tests/workspace-context.test.cjs tests/team-context.test.cjs tests/login-errors.test.cjs`

Expected: all tests pass.

### Task 3: Gate storage and application bootstrap on resolved context

**Files:**
- Modify: `js/storage.js`
- Modify: `js/app.js`
- Create or modify: `tests/workspace-bootstrap.test.cjs`

**Interfaces:**
- Consumes `IbexSupabase.resolveWorkspaceContext({ ensureWorkspace: true })`.
- Produces a ready storage state only after session and active team are resolved.

- [ ] **Step 1: Write failing bootstrap tests**

Cover a valid session with no membership: storage must await workspace resolution
before calling remote CRM paths. Cover resolution error: it must expose a generic
blocked/offline state and must not issue a query with null `team_id`.

- [ ] **Step 2: Run focused test and confirm RED**

Run: `node --test --test-concurrency=1 tests/workspace-bootstrap.test.cjs`

Expected: pre-bootstrap data path or missing tested helper.

- [ ] **Step 3: Implement the minimal bootstrap gate**

Replace only the Supabase branch of storage initialization with the shared
resolver. Keep legacy local mode unchanged. `app.js` may consume an existing
ready event/state but cannot add a permanent global loading overlay.

- [ ] **Step 4: Verify GREEN**

Run: `node --check js/storage.js; node --check js/app.js; node --test --test-concurrency=1 tests/workspace-bootstrap.test.cjs tests/loading-lifecycle.test.cjs tests/login-errors.test.cjs`

Expected: all tests pass.

### Task 4: Align team page with the resolved context

**Files:**
- Modify: `js/team.js`
- Modify: `team.html` only if an existing state container is required
- Modify: `tests/team-context.test.cjs`

**Interfaces:**
- Consumes `resolveWorkspaceContext` through the existing Supabase adapter.
- Produces a real recovery/empty state and guarded invite action.

- [ ] **Step 1: Write failing team tests**

Assert that a user with no active team sees an actionable recovery state and
never calls `inviteMember`. Assert that an Admin with resolved team keeps the
existing invitation flow.

- [ ] **Step 2: Run focused test and confirm RED**

Run: `node --test --test-concurrency=1 tests/team-context.test.cjs`

Expected: no tested recovery rendering/guard.

- [ ] **Step 3: Implement targeted consumption of resolved context**

Use the shared resolver in hydration. Render no local mock members when Supabase
is enabled but context is unresolved or failed. Preserve local demo behavior only
when Supabase is disabled.

- [ ] **Step 4: Verify GREEN**

Run: `node --check js/team.js; node --test --test-concurrency=1 tests/team-context.test.cjs`

Expected: all team-context cases pass.

### Task 5: Align dependent administrative modules

**Files:**
- Modify only verified call sites in: `js/roles.js`, `js/settings.js`, `js/inbox.js`, `js/whatsapp-admin.js`
- Modify: corresponding tests already present under `tests/`

**Interfaces:**
- Consumes `resolveWorkspaceContext` or a context returned by the storage gate.
- Produces no request that uses missing `membership.team_id`.

- [ ] **Step 1: Identify and add one regression assertion per affected module**

Use existing tests for roles/settings when present; otherwise add a focused
behavioral test only for an actual unguarded team-dependent request.

- [ ] **Step 2: Run affected tests and confirm RED where a defect exists**

Run the selected test commands individually. Do not alter modules with no
unguarded call site.

- [ ] **Step 3: Apply minimum guards**

Replace direct context reads only where inspection proves an administrative
request can run early. Reuse the resolver; do not duplicate tenant logic.

- [ ] **Step 4: Verify dependent modules**

Run: `node --check` for each modified module plus `node --test --test-concurrency=1 tests/whatsapp-admin-ui.test.cjs tests/whatsapp-inbox-ui.test.cjs tests/unsaved-changes.test.cjs`.

Expected: all selected tests pass.

### Task 6: Regression and documented external verification

**Files:**
- Modify: `docs/qa/controls-audit.md`
- No production schema changes.

**Interfaces:**
- Consumes all prior completed tasks.
- Produces factual evidence of local coverage and explicit homologation gaps.

- [ ] **Step 1: Run full local frontend suite**

Run: `node --test --test-concurrency=1 tests/*.test.cjs`

Expected: zero failures.

- [ ] **Step 2: Run relevant backend suite without remote effects**

Run from `backend/`: `npm.cmd test`

Expected: zero failures; do not run `test:rls`.

- [ ] **Step 3: Record evidence and limitations**

Update the QA document with commands/results actually observed and mark real
Supabase RLS, invitation email delivery and cross-tenant checks as pending
homologation.

- [ ] **Step 4: Review working changes**

Because this workspace has no accessible Git metadata, inspect changed files,
syntax-check them and report the limitation instead of claiming a branch diff.

## Self-Review

- Session/workspace, invitation ordering, active-team persistence and invalidation
  are covered by Tasks 1–2.
- Storage gate and no-null-team request behavior are covered by Task 3.
- Team UI and actual invitation protection are covered by Task 4.
- Dependent administrative modules are intentionally scoped to proven unguarded
  calls in Task 5.
- Cross-tenant RLS remains a homologation-only check in Task 6; no local mock is
  represented as a remote RLS result.
- No task adds a migration, remote write, deploy or destructive action.
