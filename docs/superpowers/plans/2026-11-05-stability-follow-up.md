# IBEX CRM Stability Follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the confirmed remaining duplicate-write, bootstrap, stale-response and Dashboard render-race defects without changing data contracts or Supabase configuration.

**Architecture:** Retain Vanilla controllers and the existing `Ibex.register` bootstrap. Put idempotency at the storage/event boundary, make page setup wait for the resolved application context, and ensure a single Dashboard renderer owns each refresh. Each asynchronous UI operation keeps its own local pending or request-generation state.

**Tech Stack:** Vanilla JavaScript, existing Node built-in tests, Supabase adapter.

**Spec:** `docs/superpowers/specs/2026-11-05-stability-bugfix-design.md` (expanded only by confirmed audit evidence on 2026-11-05).

## Global Constraints

- Preserve existing Vanilla JS, Supabase/RLS, workspace isolation, data and routes.
- Do not execute remote migrations, RLS changes, deletions, resets, deploys or production data writes.
- Use test-first changes and keep each operation backward-compatible.
- Do not replace authenticated data with mocks or loosen permission checks.

## Review Focus

- Two callers that create semantically identical lead payloads concurrently must produce one persisted write and one state record.
- A direct cold route load must not construct a team-dependent controller before `Ibex.register` delivers ready state.
- A stale WhatsApp request must never overwrite the messages for the newly selected conversation.
- A rapidly repeated WhatsApp Admin submit must issue one request and recover its control after failure.
- Dashboard startup and navigation must schedule one authoritative visual refresh, preserving current data semantics.

---

### Task 1: Guard Lead Creation at the Storage Boundary

**Files:**
- Modify: `js/storage.js`, `js/state.js`
- Test: `tests/lead-duplicates.test.cjs`

**Interfaces:**
- Consumes: `storage.createLead(payload)` and the existing `ibex:lead:created` event.
- Produces: one in-flight persistence promise per semantically identical create request and ID-idempotent state insertion.

- [x] Write focused failing tests for concurrent identical creates and repeated create events.
- [x] Run the focused test and confirm each new assertion fails before production changes.
- [x] Add the smallest in-flight guard in storage and ID-aware state insertion; keep distinct payloads independent.
- [x] Re-run focused tests plus Pipeline/Leads regressions and syntax checks.

### Task 2: Consolidate Dashboard Refresh Ownership

**Files:**
- Modify: `js/app.js`, `js/ui.js`, `js/dashboard-premium.js`
- Test: `tests/dashboard.test.cjs` or a focused new Dashboard lifecycle test

**Interfaces:**
- Consumes: current page navigation and the premium Dashboard controller.
- Produces: a single authoritative Dashboard render path per initialization or navigation event.

- [x] Write a failing lifecycle test that counts scheduled renders on initial load and Dashboard navigation.
- [x] Confirm it fails against the concurrent `app.js`, `ui.js` and premium renders.
- [x] Remove only redundant schedules, retaining the existing premium data/render API and non-Dashboard navigation behavior.
- [x] Re-run Dashboard and global-loading regressions with syntax checks.

### Task 3: Gate Team-Dependent Page Bootstrap

**Files:**
- Modify: `js/team.js`, `js/roles.js`, `js/integrations.js`, `js/pipeline-builder.js`, `js/analytics.js`
- Test: focused bootstrap source/behavior tests in `tests/`

**Interfaces:**
- Consumes: `window.Ibex.register(callback)`.
- Produces: singleton page controllers constructed only after ready application context.

- [x] Write failing tests that model an async cold boot and assert no named controller initializes before the registered ready callback.
- [x] Confirm the tests fail for each affected page bootstrap.
- [x] Replace early DOM-ready initialization with the established registered/singleton pattern, without changing controller APIs.
- [x] Run focused context/bootstrap regressions and `node --check` for each changed script.

### Task 4: Prevent Stale WhatsApp Inbox Responses

**Files:**
- Modify: `js/whatsapp-inbox.js`
- Test: `tests/whatsapp-inbox-ui.test.cjs`

**Interfaces:**
- Consumes: active conversation ID and existing API methods.
- Produces: render updates only when the response still belongs to the active conversation/request generation.

- [x] Write a failing delayed-response test for A → B selection and message send when A completes after B.
- [x] Confirm stale A data currently overwrites B.
- [x] Capture the request identity before await and ignore stale completions; preserve normal error feedback for active requests.
- [x] Run the Inbox UI regression tests and syntax check.

### Task 5: Serialize WhatsApp Admin Writes

**Files:**
- Modify: `js/whatsapp-admin.js`
- Test: `tests/whatsapp-admin-ui.test.cjs`

**Interfaces:**
- Consumes: existing `addMember`, `createConnection` and `saveSignature` form handlers.
- Produces: one pending request per action, loading/disabled feedback, and guaranteed recovery in `finally`.

- [x] Add a failing test for rapid repeated submissions of every currently unguarded write action.
- [x] Confirm duplicate request assertions fail before code changes.
- [x] Add local per-action pending guards and restore controls on success or failure, preserving existing response handling.
- [x] Run the admin UI tests and related backend source checks.

## Plan Self-Review

All five confirmed audit causes map to a bounded task. Tasks do not overlap in ownership except that Task 3 includes only bootstrap modules, and no task changes backend, schema or remote data. The plan adds tests for every review-focus failure mode and leaves live Supabase/RLS/browser validation explicitly outside this local phase.
