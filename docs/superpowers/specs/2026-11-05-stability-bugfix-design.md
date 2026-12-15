# IBEX CRM — Stability and Data Integrity Design

## Purpose and approval

The CRM must display one persisted lead once, keep Pipeline and Dashboard
consistent with the active team, and remain stable across direct navigation,
session restoration, filtering and drag-and-drop. This document applies the
user-approved stability operation from 2026-11-05. It preserves the Vanilla
JS architecture, Supabase/RLS, existing data and the approved visual system.

## Confirmed causes

1. `pipeline.html` loads `pipeline.js` before async storage boot completes.
   The controller renders its initially empty cache and does not subscribe to
   the ready event.
2. The shared UI and Pipeline controller both submit `#form-lead-create` on
   Pipeline, producing two `createLead` writes for one submit.
3. Pipeline binds drag listeners on the persistent board every time it
   renders. Lead events and a post-drop refresh therefore multiply handlers,
   writes and DOM rebuilds.
4. Pipeline resolves dynamic stages when the script is evaluated, before
   storage is ready. Leads in configured stages can have no matching column.
5. The dedicated Leads page had the same pre-bootstrap initialization pattern
   as Pipeline, which could read an empty cache or dereference a null store
   during a normal asynchronous session restore.

## Design decisions

- The specialized page controller is the sole owner of its lead form. Shared
  UI skips that form when a specialized controller is active.
- Pipeline initializes only after `Ibex.register` supplies ready state and
  storage. It obtains stages at render time, never at module evaluation.
- Pipeline uses one delegated listener set for the persistent board. Render
  only replaces cards/columns, while event listeners remain attached once.
- A successful write updates cache once and events cause one page refresh;
  callers must not add a redundant rebuild. Failed writes must preserve the
  prior rendered cache and show the existing error toast.
- Leads uses the same readiness gate and only creates one page controller.
- Local pipeline configuration remains browser-local pending a verified remote
  schema and approved migration. Its key is scoped by the authenticated
  Supabase team, so it survives a same-team reload without being visible to a
  different team. The legacy backend retains its historical key.

## Non-goals and safety

- No migrations, remote Supabase operations, RLS changes, deletions, resets,
  mocks or production data changes.
- No framework rewrite or visual redesign.
- No claimed live Supabase/RLS validation without explicit remote test
  authorization.

## Verification

Source and behavior tests must prove one form submit invokes `createLead`
once, boot waits for ready state, stage resolution is late-bound, and delegated
DnD listeners bind once. Existing frontend tests and relevant `node --check`
commands run before final reporting.
