# IBEX CRM Stability Bug Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop duplicate lead writes, reliably render the correct Pipeline
after session restoration, and remove repeated Pipeline event bindings.

**Architecture:** Keep the existing page-specific controller and shared UI.
Move Pipeline boot behind `Ibex.register`, use late stage lookup during each
render, and give `#kanban-board` one delegated event lifecycle. No backend or
database contract changes are required.

**Tech Stack:** Vanilla JavaScript, HTML5 drag-and-drop, Node built-in tests,
Supabase client adapter.

**Spec:** `docs/superpowers/specs/2026-11-05-stability-bugfix-design.md`

## Global Constraints

- Preserve the existing Vanilla JS architecture, Supabase/RLS and data.
- Do not execute remote database changes, migrations, deletes, resets or
  deploys.
- Use TDD: each production change follows a focused failing test.
- Keep Pipeline visual identity and existing routes/CRUD behavior.

## Review Focus

- A native submit on Pipeline must not reach the shared UI after the
  controller has handled it; Task 1 covers it.
- Session bootstrap must not render an empty board before data exist; Task 2
  covers it.
- A new/custom stage must render after storage is ready; Task 2 covers it.
- Repeated filters and storage events must not register extra DnD listeners;
  Task 3 covers it.
- A failed stage movement must leave the existing card state visible and not
  invoke extra moves; Task 3 covers it.

### Task 1: Make Pipeline the sole lead-form owner

**Files:**
- Modify: `js/ui.js:312-330`
- Test: `tests/pipeline-stability.test.cjs`

**Interfaces:**
- Consumes: `window._pipelineCtrl` exposed by `js/pipeline.js`.
- Produces: one `createLead` persistence path per Pipeline form submit.

- [x] **Step 1: Write the failing test**

Assert the shared UI submit guard skips `#form-lead-create` when either
`window._leadsCtrl` or `window._pipelineCtrl` owns the page.

- [x] **Step 2: Run test to verify it fails**

Run: `node --test --test-concurrency=1 tests/pipeline-stability.test.cjs`
Expected: failure because the guard only recognizes `_leadsCtrl`.

- [x] **Step 3: Extend the existing shared UI guard in `js/ui.js`**

Use the existing specialized-controller condition; do not add another submit
listener or change data validation.

- [x] **Step 4: Run focused regression tests**

Run: `node --test --test-concurrency=1 tests/pipeline-stability.test.cjs tests/lead-duplicates.test.cjs`
Expected: all pass.

### Task 2: Make Pipeline boot and stage lookup data-ready

**Files:**
- Modify: `js/pipeline.js:36-51, 150-169, 863-878`
- Test: `tests/pipeline-stability.test.cjs`

**Interfaces:**
- Consumes: `window.Ibex.register(callback)` and
  `storage.getPipelineStages()`.
- Produces: a Pipeline controller created only with initialized app state and
  stages evaluated per render.

- [x] **Step 1: Write failing tests**

Assert Pipeline boot registers through `Ibex.register`, not a standalone
`DOMContentLoaded` initializer, and that render paths call `getStages()`
after storage is available rather than using a module-level `STAGES` result.

- [x] **Step 2: Run test to verify it fails**

Run: `node --test --test-concurrency=1 tests/pipeline-stability.test.cjs`
Expected: failures for early boot and frozen stage lookup.

- [x] **Step 3: Implement late boot and late stage resolution**

Initialize the controller in the existing application registration hook,
populate selects from current stages, and use a local render-time stage list
for columns and drop labels. Preserve fallback stages for unavailable setup.

- [x] **Step 4: Run focused tests and syntax check**

Run: `node --check js/pipeline.js; node --test --test-concurrency=1 tests/pipeline-stability.test.cjs tests/pipeline-default-toggle.test.cjs`
Expected: all pass.

### Task 3: Bind Pipeline events once and avoid duplicate post-drop refreshes

**Files:**
- Modify: `js/pipeline.js:345-545`
- Test: `tests/pipeline-stability.test.cjs`

**Interfaces:**
- Consumes: persistent `#kanban-board`, `storage.moveLeadStage()` and lead
  mutation events.
- Produces: one delegated board binding lifecycle and at most one refresh per
  successful persisted drop.

- [x] **Step 1: Write failing tests**

Assert the board binding has an idempotent guard or abortable lifecycle, and
that post-drop relies on the storage event instead of an unconditional second
`_refresh()`.

- [x] **Step 2: Run test to verify it fails**

Run: `node --test --test-concurrency=1 tests/pipeline-stability.test.cjs`
Expected: failure because rendering currently invokes `_initDragDrop` each
time and drop calls `_refresh()`.

- [x] **Step 3: Implement one delegated board lifecycle**

Bind click, keyboard and DnD handlers once, resolve current cards from the
event target, and keep only local drag cleanup after drop. Await star writes
and restore UI on error. Do not persist same-column visual ordering.

- [x] **Step 4: Run focused and related tests**

Run: `node --check js/pipeline.js; node --test --test-concurrency=1 tests/pipeline-stability.test.cjs tests/deals-ui.test.cjs tests/lead-drawer-actions.test.cjs`
Expected: all pass.

### Task 4: Verify the candidate and document audit limits

**Files:**
- Modify: `docs/qa/controls-audit.md` only if a test coverage entry is needed
- Test: `tests/*.test.cjs`, relevant backend checks

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: evidence-backed status without claiming unexecuted Supabase/RLS
  validation.

- [x] **Step 1: Run the complete frontend Node test suite**

Run: PowerShell `Get-ChildItem .\\tests -Filter '*.test.cjs' | % FullName |
% { $_ }` supplied to `node --test --test-concurrency=1`.
Expected: zero failures.

- [x] **Step 2: Run syntax checks for changed scripts and inspect diff**

Run: `node --check js/ui.js; node --check js/pipeline.js` and inspect the
changed files.

- [x] **Step 3: Record the exact scope and limitations**

Document that live Supabase writes/RLS and browser drag gestures require an
authorized authenticated integration session; do not manufacture remote data
to test them.

## Plan self-review

Each confirmed root cause maps to a task: duplicate submit (1), early boot and
stages (2), repeated DnD/listener rebuilds (3), and full local verification
(4). The plan changes only frontend lifecycle code and tests, preserves all
data contracts, and contains no migration or remote operation.
