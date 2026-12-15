# IBEX CRM — Operational Control Stability Design

## Purpose

Close the confirmed client-side control failures found in the post-stability
audit without changing Supabase schema, remote data, RLS, routes or the
Vanilla JS architecture.

## Confirmed causes

1. Task creation and member invitation do not retain an in-flight operation
   guard; repeated submit events reach persistence more than once.
2. CNPJ lookup and login only disable their visible button. A second synthetic
   or keyboard submit may still enter the asynchronous handler.
3. Task and automation deletion can reject without locally handling the error,
   leaving the user without feedback.
4. Analytics documents navigation shortcut `4` but omits it from the key map.

## Decisions

- Each independent form action owns a local pending flag, disables only its
  primary action, and restores it in `finally`.
- The Team invitation form validates locally before calling the existing API;
  backend validation and permission checks remain authoritative.
- Failed deletions retain the existing data/UI and use the established error
  feedback surface.
- No migrations, backend endpoint, credential, remote database or RLS changes
  are needed or permitted in this phase.

## Verification

Every fix begins with a focused failing regression test. Run focused module
tests, syntax checks and the full local frontend suite. Live external
providers, Supabase RLS and production data remain outside local validation.
