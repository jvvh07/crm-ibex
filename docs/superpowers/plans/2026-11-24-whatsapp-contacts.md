# WhatsApp Contacts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow a WhatsApp conversation to show its useful identity and be explicitly saved to the existing team-isolated Contatos directory or converted into a duplicate-protected Lead.

**Architecture:** Reuse the existing `clients` data model, storage layer and RLS as the user-facing Contatos directory. The WhatsApp inbox resolves a saved contact by normalized phone in the active team and uses existing `IbexStorage` creation methods; it does not add a table, store credentials locally, or write to WhatsApp conversations automatically. The existing persisted `lead_id` relationship remains the sole conversation linkage in this phase.

**Tech Stack:** Vanilla JavaScript, HTML, CSS, Supabase through the existing browser client and RLS, Node test runner, Playwright test already bundled in `backend`.

**Spec:** `docs/superpowers/specs/2026-11-24-whatsapp-contacts-design.md`

## Global Constraints

- Keep the existing Vanilla JS, HTML, CSS, Node and Supabase architecture.
- Reuse the existing `clients` entity, storage API and team-scoped RLS as the user-facing **Contatos** directory. Do not create a parallel contacts table.
- No remote migration, RLS change, data backfill or destructive operation is part of this work.
- Saving a Contact or a Lead is always an explicit user action. Existing duplicate safeguards remain in force.
- Do not invent a company or contact name; expose only available values or editable empty fields.
- Never store WhatsApp contact data, sessions, tokens or QR credentials in browser localStorage.
- Preserve existing conversations, Leads, Clients, route contracts, and the approved dark IBEX visual system.

## Review Focus

Implementation record (2026-11-24): the directory presentation, explicit save
dialog, normalized matching, team-scoped lookups, date/time/delivery display
and safe duplicate links are implemented. Contact data reuses clients;
no migration or remote write was executed during validation.
Focused validation: 33 contact/client/Lead tests and 3 inbox tests passed,
including browser tests with mocked services. Syntax checks passed.
The inbox tab switch was moved into normal document flow after the browser
test exposed its fixed layer covering the claim control.
Production RLS and live saving remain unverified; simultaneous inserts from
different browser sessions are not protected by a unique phone constraint.
The full repository suite and independent final review were not run.

- A same-team contact with the same formatted phone number must be found by its normalized digits; a contact from another team must never be displayed or updated.
- Double-clicking a save action must produce one persistence call and leave the form usable after an error.
- A duplicate Contact or Lead must open the existing record path or let the user cancel; it must not silently create another record.
- A missing WhatsApp name, invalid phone, empty company, or unsupported message must render a useful non-fabricated fallback.
- Changing the active conversation while an asynchronous save/load is in progress must not repaint the new conversation with stale data.

---

### Task 1: Present the existing directory as Contatos

**Files:**
- Modify: `js/components.js`
- Modify: `clients.html`
- Modify: `js/clients.js`
- Modify: `tests/clients-ui.test.cjs`

**Interfaces:**
- Consumes: existing route `clients.html`, `ClientsController`, and `IbexStorage` client API.
- Produces: one directory navigation and page label, **Contatos**, without changing route, storage keys, model names, permissions, or CRUD contracts.

- [ ] **Step 1: Write the failing UI contract test**

Add a test asserting that the shared navigation exposes `clients.html` with the user-visible label `Contatos`, and that the directory page uses the same label while retaining `ClientsController` and the existing creation controls.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test tests/clients-ui.test.cjs`

Expected: FAIL because the current UI names the directory `Clientes`.

- [ ] **Step 3: Relabel only the presentation layer**

Update `js/components.js`, `clients.html`, and visible copy in `js/clients.js` so the existing `clients.html` area is presented as **Contatos**. Preserve its identifiers, route, CRUD calls, keyboard controls, sidebar icon, and all data/storage field names.

- [ ] **Step 4: Run the focused test to verify it passes**

Run: `node --test tests/clients-ui.test.cjs`

Expected: PASS.

### Task 2: Render trusted conversation identity and message metadata

**Files:**
- Modify: `inbox.html`
- Modify: `css/whatsapp.css`
- Modify: `js/whatsapp-inbox.js`
- Modify: `tests/whatsapp-inbox-ui.test.cjs`

**Interfaces:**
- Consumes: `IbexStorage.getClients({ teamId })`, `findPotentialClientDuplicate(candidate, { teamId })`, selected WhatsApp conversation, and the existing `wa-*` inbox controls.
- Produces: `renderContactSummary(conversation)` and safe message rendering with calendar separators, full timestamp and delivery state.

- [ ] **Step 1: Write failing inbox UI tests**

Extend `tests/whatsapp-inbox-ui.test.cjs` with a conversation that has a phone matching an active-team client. Assert the header exposes the saved contact/company and phone, the other-team fixture is absent, and inbound/outbound messages render day separators, accessible full times, and outgoing delivery labels.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test tests/whatsapp-inbox-ui.test.cjs`

Expected: FAIL because the current inbox does not resolve a client contact or render the requested metadata contract.

- [ ] **Step 3: Add presentation-only contact resolution and metadata rendering**

In `js/whatsapp-inbox.js`, resolve a saved contact only from the active team's existing client cache by normalized phone. Render a compact header/inspector with known name, company, phone and current Lead state. Group messages by their local calendar date, include each full timestamp in a semantic `time` element, and provide an accessible textual delivery state for outbound messages. Use DOM APIs and `textContent`; never interpolate incoming content as HTML.

- [ ] **Step 4: Add responsive styles without changing the dark visual language**

In `inbox.html` and `css/whatsapp.css`, add semantic hooks for the contact summary, date separators, delivery marks and small-screen layout. Ensure long company/name values truncate safely and no header or message content overlaps.

- [ ] **Step 5: Run the focused test to verify it passes**

Run: `node --test tests/whatsapp-inbox-ui.test.cjs`

Expected: PASS.

### Task 3: Save explicitly as Contato or Lead through existing guarded APIs

**Files:**
- Modify: `inbox.html`
- Modify: `js/whatsapp-inbox.js`
- Modify: `css/whatsapp.css`
- Modify: `tests/whatsapp-inbox-ui.test.cjs`

**Interfaces:**
- Consumes: `IbexStorage.createClient(payload)`, `IbexStorage.findPotentialClientDuplicate(candidate, options)`, `IbexStorage.createLead(payload, options)`, `IbexStorage.findPotentialDuplicate(candidate, options)`, and `POST /api/whatsapp/conversations/:id/lead`.
- Produces: `openSaveContactDialog(conversation)`, `submitSaveContact()`, and one explicit save action guarded by `state.contactSaving`.

- [ ] **Step 1: Write failing save-flow tests**

In `tests/whatsapp-inbox-ui.test.cjs`, stub the existing storage methods and assert: the dialog is prefilled with available name and normalized phone; saving to Contatos calls `createClient` once with the active `teamId`; saving to Lead calls the existing duplicate-aware creation path and then the existing lead-link endpoint; a duplicate produces an existing-record action rather than a second write; rapid duplicate submit produces one write.

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test tests/whatsapp-inbox-ui.test.cjs`

Expected: FAIL because the save contact dialog and handlers do not exist.

- [ ] **Step 3: Add an accessible explicit-save dialog**

In `inbox.html`, add a native dialog/form for **Salvar contato** with name, phone, company, email and destination (`Contato` default; `Lead` alternative). It must use the global button/modal classes, preserve focus, support Escape/cancel, and never submit while no active conversation exists.

- [ ] **Step 4: Implement guarded client and lead saves**

In `js/whatsapp-inbox.js`, use the already initialized `IbexStorage` only after a resolved workspace context. For `Contato`, use its normalized duplicate lookup before `createClient`; for `Lead`, use its existing duplicate lookup and `createLead` confirmation pattern, then invoke only the existing conversation-to-lead endpoint. Disable the submit control while the single request is pending; on failure, re-enable it and keep user-entered fields. Resolve all visual updates only if the originally selected conversation is still active.

- [ ] **Step 5: Style the dialog and status feedback**

In `css/whatsapp.css`, style the dialog, error/status text, duplicate action and responsive fields with existing tokens. Do not use native alert/confirm or add inline hardcoded colors.

- [ ] **Step 6: Run the focused test to verify it passes**

Run: `node --test tests/whatsapp-inbox-ui.test.cjs`

Expected: PASS.

### Task 4: Verify compatibility and security boundaries

**Files:**
- Modify: `tests/clients-storage.test.cjs` only if an uncovered compatibility assertion is needed.
- Modify: `tests/whatsapp-inbox-ui.test.cjs` only for the review-focus cases above.

**Interfaces:**
- Consumes: all completed interfaces from Tasks 1–3.
- Produces: regression evidence that the new flow preserves team isolation and existing CRUD behavior without a database change.

- [ ] **Step 1: Add focused regressions for team isolation and recovery**

Assert that a client outside the selected team is not resolved, that a failed client/lead save returns controls to an enabled state without mutating the list, and that an existing Lead link still works without a saved Contact.

- [ ] **Step 2: Run focused regression tests**

Run: `node --test tests/clients-storage.test.cjs tests/clients-ui.test.cjs tests/whatsapp-inbox-ui.test.cjs`

Expected: PASS.

- [ ] **Step 3: Run the repository test suite and syntax checks**

Run: `node --test tests/*.test.cjs`

Run: `node --check js/whatsapp-inbox.js`

Expected: all available tests PASS and no JavaScript syntax error. If an unrelated existing test fails, record its exact name and output; do not conceal it.

- [ ] **Step 4: Independently review the implementation**

Use a fresh reviewer to inspect changed files for cross-team exposure, duplicate persistence, unsafe HTML, stale async UI writes, regressions in existing Lead linkage, and token/credential exposure. Correct only confirmed findings, then repeat the affected focused checks.
