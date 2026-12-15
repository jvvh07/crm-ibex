# Kanban Sales Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing Pipeline Kanban prioritize and expose the next sales action without changing its data contract or visual identity.

**Architecture:** Extend `PipelineController` with pure derived activity priority and a team/user-scoped display preference. Render new controls and card metadata through the existing delegated board events; quick actions route to existing lead/task behavior.

**Tech Stack:** Vanilla JavaScript, HTML, CSS tokens, Node built-in tests, existing browser test harness.

**Spec:** `docs/superpowers/specs/2026-11-11-kanban-sales-workspace-design.md`

## Global Constraints

- Keep current Vanilla modules, Supabase/RLS, storage contracts, DnD and lead CRUD.
- Do not add dependencies, migrations, backend routes, remote data writes or mock business data.
- Use test-first changes and preserve all existing Pipeline controls and responsive behavior.
- Use IBEX semantic tokens/classes; do not copy a competitor's interface or implementation.

## Review Focus

- Activity priority remains deterministic for missing, overdue, today and future tasks.
- A team/user preference never leaks into another team context.
- A quick action cannot accidentally begin a drag or navigate with an invalid lead.
- Existing owner/tag/search filters and DnD continue to work after sort changes.
- Cards remain readable and operable at narrow widths and with keyboard focus.

### Task 1: Derive Activity Priority and Sort Cards

**Files:**
- Modify: `js/pipeline.js`
- Test: `tests/pipeline-kanban-workspace.test.cjs`

**Interfaces:**
- Consumes: existing Lead records and `storage.getTasks()`.
- Produces: pure lead activity context plus stable sorting modes `activity`, `heat`, `value`, `closing`.

- [x] Write failing tests for overdue/today/no-task/future-task ordering and fallback ordering.
- [x] Confirm the current heat-only implementation fails those tests.
- [x] Add pure activity-context and comparator helpers without mutating leads or tasks.
- [x] Run focused tests and Pipeline regressions.

### Task 2: Add Sort Control, Scoped Preference and Card Context

**Files:**
- Modify: `pipeline.html`, `js/pipeline.js`, `css/pipeline.css`
- Test: `tests/pipeline-kanban-workspace.test.cjs`

**Interfaces:**
- Consumes: sort modes from Task 1 and active team/user context.
- Produces: accessible sort control, team/user-scoped persisted preference and activity state on each card.

- [x] Write failing browser/behavior tests for changing and restoring a scoped sort preference.
- [x] Add the minimal semantic control and token-based responsive styles.
- [x] Wire preference load/save and card activity metadata through the existing renderer.
- [x] Run focused, DnD and syntax regressions; inspect desktop/narrow rendering.

### Task 3: Add Card Quick Actions Without Breaking Drag

**Files:**
- Modify: `js/pipeline.js`, `css/pipeline.css`
- Test: `tests/pipeline-kanban-workspace.test.cjs`, `tests/pipeline-stability.test.cjs`

**Interfaces:**
- Consumes: delegated board click handling and existing Task create route/query contract.
- Produces: accessible “Criar tarefa” and “Abrir detalhes” actions for a valid lead.

- [x] Write failing tests proving quick actions route correctly and do not call stage move / start drag.
- [x] Implement delegated handling with target guards and existing error feedback.
- [x] Add focused action styles that remain visible with keyboard focus and compact mode.
- [x] Run focused and full Pipeline regressions; request independent review.

## Plan Self-Review

The three tasks cover the requested functional depth with data already present
in the CRM. Sorting is implemented before UI preference; actions are isolated
after card rendering is stable. No item requires schema or backend work.
