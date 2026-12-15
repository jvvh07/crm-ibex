# Operational Controls Stability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prevent duplicate operational requests and make confirmed client-side failures recover visibly.

**Architecture:** Keep the existing Vanilla controllers and storage contracts. Add narrow action-local state at form boundaries, before existing persistence calls, and preserve current UI and authorization paths.

**Tech Stack:** Vanilla JavaScript, existing Node built-in tests, Playwright test harnesses.

**Spec:** `docs/superpowers/specs/2026-11-10-operational-controls-design.md`

## Global Constraints

- Preserve current routes, Supabase/RLS, backend contracts, data and visual design.
- Do not make remote database, migration, credential or dependency changes.
- Use TDD: focused red test, minimal guard/error handling, focused green test.
- Keep one writer per production file and require an independent review before a task is closed.

## Review Focus

- A repeated submit while a request is pending must produce one persistence call and leave the primary action restored on failure.
- Local validation must prevent malformed member invitations without bypassing backend validation.
- Failed destructive calls must preserve the visible record and show a local error rather than an unhandled rejection.
- Keyboard and programmatic submits must have the same idempotency as pointer clicks.
- Existing cancel and close actions must remain available unless the operation itself is blocking.

### Task 1: Serialize Task Creation and Handle Task Deletion Failures

**Files:**
- Modify: `js/tasks.js`
- Test: focused new task controller test in `tests/`

**Interfaces:**
- Consumes: existing `storage.createTask`, `storage.deleteTask` and task form handlers.
- Produces: one in-flight create action and visible safe feedback for a rejected delete.

- [x] Write failing tests for two task form submits before the first create settles and for a rejected delete.
- [x] Run the focused test and confirm the duplicate write/unhandled-delete behavior fails.
- [x] Add an action-local pending guard, primary-button state restoration, and existing-style error feedback without changing task payloads.
- [x] Run focused tests and syntax check; request independent review.

### Task 2: Serialize and Validate Team Member Invitations

**Files:**
- Modify: `js/team.js`
- Test: `tests/team-context.test.cjs` or a focused Team UI test

**Interfaces:**
- Consumes: the existing member dialog and `inviteMember` path.
- Produces: one pending invite per form, local required name/e-mail validation and recovery after rejected API calls.

- [x] Write failing tests for double submit and invalid member input.
- [x] Confirm the tests fail against the unguarded current handler.
- [x] Add the minimal local form validation plus pending guard and `finally` recovery.
- [x] Run Team/context regressions and syntax check; request independent review.

### Task 3: Guard External Lookup and Authentication Submits

**Files:**
- Modify: `js/cnpj.js`, `js/login.js`
- Test: `tests/cnpj-provider-ui.test.cjs`, `tests/login-errors.test.cjs`

**Interfaces:**
- Consumes: existing lookup and `signInWithPassword` handlers.
- Produces: one request per in-flight CNPJ lookup/login attempt with current errors and redirects unchanged.

- [x] Add failing rapid-submit regression tests for both forms.
- [x] Confirm duplicate request counts before implementation.
- [x] Add independent flags and `finally` recovery around existing handlers.
- [x] Run the focused tests and syntax checks; request independent review.

### Task 4: Recover from Failed Automation Deletion and Repair Analytics Shortcut

**Files:**
- Modify: `js/automations.js`, `js/analytics.js`
- Test: `tests/workflow-handles.test.cjs` and focused Analytics keyboard regression

**Interfaces:**
- Consumes: existing delete action and canonical sidebar route mapping.
- Produces: handled deletion error feedback and working `4` → Analytics shortcut.

- [x] Write failing tests for a rejected automation delete and the missing analytics shortcut.
- [x] Confirm both failures against the current code.
- [x] Add only local error handling and the missing key mapping.
- [x] Run focused tests and syntax checks; request independent review.

## Plan Self-Review

The plan maps every confirmed audit finding to one bounded task. Data-integrity risks are ordered before P2 feedback and keyboard consistency. No task changes remote state or overlaps production file ownership. Each review-focus item is exercised by its owning task's test.
