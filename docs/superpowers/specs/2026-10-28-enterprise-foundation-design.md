# IBEX CRM — Enterprise Foundation Design

## Goal

Stabilize the existing IBEX CRM before expanding it into inventory, checkout and finance: preserve its Supabase-first multi-tenant architecture, repair P0/P1 risks that are demonstrably safe to change locally, and produce evidence for every shipped correction.

## Scope and sequencing

The master request contains several independent systems. This design deliberately scopes the first implementation cycle to the dependencies shared by all of them:

1. Audit the runtime, data-access layers, migrations, environment contracts and test commands.
2. Stabilize the Prospector because it is an existing high-value flow with known provider volatility.
3. Close safe authentication/session, route, authorization and data-boundary gaps found by evidence.
4. Document the blocked external work: Supabase remote migration/RLS smoke tests, secret rotation, SMTP and payment credentials.

Products, inventory, checkout and finance are separate follow-on designs. They cannot safely be built as a single change because their ledgers, inventory movements and order state machines must share a reviewed source of truth.

## Existing architecture to preserve

- Frontend: multipage vanilla HTML/CSS/JS. `js/storage.js` selects the current persistence integration; `js/supabase-client.js` is the Supabase path.
- Backend: Express services in `backend/`. `server.js` is legacy SQLite/development only; `scraper-server.js` hosts the Prospector UI/API; `whatsapp-worker.js` is a separate runtime.
- Production data: Supabase Auth/Postgres/RLS, versioned SQL in `supabase/`. The SQLite database is not a production authority and must stay blocked when `NODE_ENV=production`.
- Visual system: preserve the approved IBEX dark/purple design and the global semantic layer in `css/glass-system.css`; no product behavior is replaced with visual mock data.

## Foundation decisions

### Source of truth and data isolation

Supabase remains the production source of truth. Team-scoped records must be protected by RLS and backend permission checks; browser caches are convenience state only and must never become a cross-tenant source. Legacy SQLite remains explicitly development-only.

### Error contracts

Browser navigation to an unknown document route renders the existing Sand Blast 404 page. Unknown API routes always return JSON. External-provider errors state the verified cause without exposing tokens, stack traces or invented data.

### Prospector recovery

The Prospector stays cache-only until an explicit server-side import workflow is authorized. Search jobs retain stable provider identifiers, normalize records, expose partial/cancelled/failed states, and report real verification/time-out failures. It does not circumvent CAPTCHAs, rate limits or access restrictions.

### Delivery boundary

Every foundation change receives a focused regression test. Remote Supabase/RLS testing, secret rotation and third-party provider verification remain external gates and are recorded rather than simulated.

## Risks and acceptance criteria

| Priority | Risk | Acceptance criterion |
|---|---|---|
| P0 | Cross-tenant data exposure or insecure legacy production backend | Production legacy startup is refused; RLS/permission tests remain versioned and no client secret is introduced. |
| P0 | Route/API mismatch hides errors from users | Browser unknown path serves `404.html`; unknown `/api/*` path returns JSON. |
| P1 | Prospector reports fabricated or ambiguous results | Tests prove cache-only storage, normalized records, cancellation/error behavior and no persistence through import endpoints. |
| P1 | Session/provider errors send users to the wrong recovery flow | Tests distinguish invalid credentials, rate limits and service outage. |
| P1 | Unapplied migrations or exposed credentials | No destructive migration runs automatically; documentation names the exact operator-owned actions. |

## Verification strategy

- Run focused Node tests for every changed frontend/backend boundary.
- Run the stable explicit frontend and backend test groups when aggregate test runners are affected by Playwright worker teardown.
- Use HTTP smoke checks against the local Prospector server for document/API routing.
- Do not describe remote RLS, SMTP, Resend, CNPJá, WhatsApp or payment integrations as live until their authorized environment checks complete.

## Follow-on design boundaries

1. Commercial catalog and inventory ledger: products, suppliers, immutable stock movements, reservations and reconciliation.
2. Orders and checkout: order/payment state machine, idempotent payment webhooks, stock reservation/confirmation.
3. Financial ledger: accounts receivable/payable, settlements, audit trail and cash-flow reporting.

Each follow-on requires its own schema/RLS design, migration/reversal policy and test suite before implementation.
