# IBEX CRM Enterprise Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Audit and stabilize the existing CRM foundation before new ERP modules are introduced.

**Architecture:** Preserve the multipage vanilla frontend, Supabase-first production data path and Express development services. Implement only evidence-backed P0/P1 corrections at clear module boundaries; record external production gates rather than simulating them.

**Tech Stack:** Vanilla HTML/CSS/JS, Node.js, Express, Supabase, SQLite development database, Playwright, Node test runner.

**Spec:** `docs/superpowers/specs/2026-10-28-enterprise-foundation-design.md`

## Global Constraints

- Do not recreate the project, replace the database, expose secrets or execute destructive migrations.
- Preserve existing routes, user data, visual identity, external integrations and working business flows.
- Keep production on Supabase/RLS; legacy SQLite must remain blocked in production.
- Do not bypass CAPTCHAs, source protections, authentication or rate limits during Prospector work.
- Every production correction starts with a failing focused test and ends with an evidence-backed verification.

## Review Focus

- Unknown document routes must not turn unknown API requests into HTML; Task 1 tests both content contracts.
- A normal logo click must keep its navigation behavior while an intentional triple activation opens Sand Blast; Task 1 pins both paths.
- Search cancellation, timeouts and blocked providers must report a real failure state and never persist scraped records; Task 2 runs worker/API/UI coverage.
- Local session errors must distinguish invalid login, rate-limit and upstream outage; Task 3 preserves the existing error contract.
- Remote Supabase checks require a valid authorized environment and must remain documented blockers instead of being bypassed; Task 4 validates the smoke-test guard.

---

### Task 1: Repair browser fallback and logo Easter Egg routing

**Files:**
- Modify: `backend/scraper-app.js`
- Modify: `js/ui.js`
- Modify: `backend/services/scraper/api.test.js`
- Create: `tests/easter-egg.test.cjs`

**Interfaces:**
- Consumes: Express request `Accept` header and existing `.sidebar-logo` anchors.
- Produces: browser unknown paths respond with `404.html`; unknown `/api/*` paths keep JSON; three quick logo activations navigate to `404.html?easter=logo`.

- [x] **Step 1: Write focused failing route and logo tests.**
- [x] **Step 2: Confirm the old server returns JSON for an unknown browser route.**
- [x] **Step 3: Add document-only 404 fallback and a delayed triple-click logo trigger.**
- [x] **Step 4: Verify API contract, logo behavior source contract and JavaScript syntax.**

### Task 2: Reproduce and harden Prospector boundaries

**Files:**
- Inspect: `backend/services/scraper/`, `backend/scraper-app.js`, `js/utilitarios.js`
- Test: `backend/services/scraper/*.test.js`, `tests/prospector-ui.test.cjs`

**Interfaces:**
- Consumes: search request `{ query, limit }`, cache-only job store, normalized lead DTO.
- Produces: documented provider/error/cancellation behavior and only narrowly-scoped fixes where a test demonstrates a defect.

- [x] **Step 1: Map request → job → worker → normalizer → UI/export flow and run existing focused tests.**
- [x] **Step 2: Add a failing test only for a reproduced P0/P1 defect.**
- [x] **Step 3: Apply the smallest correction without changing cache-only import policy.**
- [x] **Step 4: Run scraper API/worker/UI regression groups.**

### Task 3: Audit active authentication and persistence boundaries

**Files:**
- Inspect: `js/supabase-client.js`, `js/storage.js`, `js/login.js`, `backend/server.js`, `supabase/README.md`
- Test: `tests/login-errors.test.cjs`, `backend/services/followup-security.test.js`

**Interfaces:**
- Consumes: authenticated session, tenant/team context, browser storage and backend authorization middleware.
- Produces: a written evidence matrix of active code paths and only test-proven safe P0/P1 corrections.

- [x] **Step 1: Trace login/session/error paths and compare Supabase versus legacy development paths.**
- [x] **Step 2: Run focused session and permission tests.**
- [x] **Step 3: Add and implement a minimal test-led fix if an active P0/P1 defect is reproduced.**
- [x] **Step 4: Record remote-only validation blockers without weakening RLS or permission checks.**

### Task 4: Produce deploy-safe foundation evidence

**Files:**
- Modify: `PRODUCTION_READINESS.md` only if a verified status changed.
- Modify: `LEIA-ME-PROXIMA-IA.md` only if a verified setup/run instruction changed.
- Test: stable frontend/backend groups and `backend/services/supabase-rls-smoke.js` guard.

**Interfaces:**
- Consumes: current environment placeholders and versioned test suites.
- Produces: explicit pass/fail/blocked evidence for local, remote and external-service validation.

- [x] **Step 1: Run stable explicit frontend and backend test groups; document aggregate-runner limitations if present.**
- [x] **Step 2: Confirm that the RLS smoke test fails safely without authorized service credentials.**
- [x] **Step 3: Update operational documents with only evidence-backed findings.**
- [x] **Step 4: Re-run the directly affected tests and report external gates.**

## Self-Review

- **Spec coverage:** the master prompt's initial diagnosis, stabilization, Prospector priority, authentication/security, test strategy and documentation are covered. Inventory, checkout and finance are intentionally deferred to separate schema designs because they share ledgers and irreversible business effects.
- **Step scan:** each task is independently verifiable and uses the established Node test runner.
- **Type consistency:** route responses retain existing HTML/JSON contracts; the logo change retains `.sidebar-logo` and dashboard navigation contracts.
- **Review focus:** each listed failure mode belongs to Tasks 1–4 and has a named test/guard.
- **Proportion:** this plan is restricted to the shared foundation, not an unreviewable all-in-one ERP rewrite.
