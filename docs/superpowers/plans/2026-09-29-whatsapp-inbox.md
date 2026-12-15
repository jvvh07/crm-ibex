# WhatsApp Multi-Team Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a production-oriented Baileys WhatsApp inbox with multiple service teams and numbers, personal/shared connections, assignment, signatures, media, persistent delivery and Supabase isolation.

**Architecture:** A dedicated Node worker owns Baileys sockets and consumes a persistent Supabase outbox. The existing Express service exposes authenticated commands while Postgres, private Storage and Realtime remain the source of truth. Existing email inbox behavior is preserved and WhatsApp is added as an isolated channel in the same page.

**Tech Stack:** Node.js 24, Express 5, Baileys 6.7.24, Supabase Postgres/RLS/Realtime/Storage, vanilla HTML/CSS/JS, Node test runner, Playwright.

**Spec:** `docs/superpowers/specs/2026-09-29-whatsapp-inbox-design.md`

## Global Constraints

- Direct chats only; ignore WhatsApp groups, status and channels.
- Support multiple WhatsApp teams and numbers per CRM tenant, including `shared` and `personal` connections.
- Claiming a conversation records responsibility but never prevents another authorized member from replying.
- Add `\n\n{{name}} | {{role}}` to text/captions; non-captionable reactions/stickers receive a linked signature message in the same outbox operation. Persist the exact applied signature.
- Enforce initial media limits: image 15 MB, audio 25 MB, video 64 MB and document 64 MB.
- Credentials and QR contents never reach logs, Postgres, public files or Git.
- Use private Storage with short-lived signed URLs for attachments.
- Keep the existing email inbox and current IBEX dark design intact.
- Do not introduce Docker or a paid dependency.
- The directory is not a Git repository. Do not initialize Git; replace commit checkpoints with baseline/diff/review artifacts under `.superpowers/sdd/whatsapp-inbox-20260929/`.

## Review Focus

- Duplicate/replayed Baileys events must create one message and one attachment only; covered in Task 2 inbound tests.
- Two worker processes racing for one connection or outbox item must result in one socket owner and one send; covered in Tasks 2 and 3 lease tests.
- Tenant/team/member changes during an open browser session must revoke data and sending immediately; covered in Tasks 1, 3 and 5 authorization tests.
- A restart between provider send and database acknowledgement must reconcile without a second customer message; covered in Task 3 idempotency tests.
- Oversized, misleading-MIME, unavailable or expired media must fail safely without breaking the thread; covered in Task 6 media tests.

---

## File Structure

- `supabase/018_whatsapp_inbox.sql` — tables, enums/checks, indexes, RLS, Storage policies and transactional RPCs.
- `backend/services/whatsapp/provider.js` — provider-neutral message/connection interface and Baileys adapter.
- `backend/services/whatsapp/session-manager.js` — per-connection socket lifecycle, leases, QR and reconnect.
- `backend/services/whatsapp/normalize.js` — provider event normalization and supported-media mapping.
- `backend/services/whatsapp/repository.js` — service-side Supabase persistence and outbox leasing.
- `backend/services/whatsapp/inbound.js` — idempotent inbound message/contact/attachment pipeline.
- `backend/services/whatsapp/outbox.js` — persistent send/retry/reconciliation processor.
- `backend/services/whatsapp/worker.js` — worker orchestration and graceful shutdown.
- `backend/services/whatsapp/routes.js` — authenticated management, conversation and message HTTP API.
- `backend/whatsapp-worker.js` — standalone process entrypoint.
- `js/whatsapp-admin.js` — Utilitários team/member/connection/signature UI.
- `js/whatsapp-inbox.js` — WhatsApp channel controller for the existing inbox.
- `css/whatsapp.css` — WhatsApp-specific components using global tokens only.
- `tests/whatsapp-*.test.cjs` and `backend/services/whatsapp/*.test.js` — UI, API and worker behavior.

### Task 1: Supabase schema, permissions and RLS

**Files:**
- Create: `supabase/018_whatsapp_inbox.sql`
- Create: `backend/services/whatsapp/schema-contract.test.js`
- Modify: `backend/services/supabase-rls-smoke.js`

**Interfaces:**
- Produces RPCs `claim_whatsapp_conversation(p_conversation_id uuid)`, `assign_whatsapp_conversation(p_conversation_id uuid,p_user_id uuid)`, `enqueue_whatsapp_message(p_conversation_id uuid,p_type text,p_body text,p_attachment jsonb,p_idempotency_key text)`, `lease_whatsapp_outbox(p_worker_id text,p_limit int)` and `lease_whatsapp_connection(p_connection_id uuid,p_worker_id text,p_seconds int)`.
- Produces permission keys `whatsapp.read`, `whatsapp.send`, `whatsapp.assign`, `whatsapp.manage`.

- [ ] Write failing schema-contract tests that apply the migration to a disposable Postgres/Supabase test target and assert tables, unique constraints, RPC signatures and private bucket configuration.
- [ ] Run the focused test and verify it fails because migration `018` is absent.
- [ ] Implement enums/check constraints, tables and indexes from the spec; use check constraints rather than custom enum types so the migration stays re-executable.
- [ ] Implement transactional claim/assign/enqueue/lease RPCs; enqueue must create message and outbox atomically and deduplicate `idempotency_key` per tenant.
- [ ] Add RLS policies for tenant admins, WhatsApp team membership and personal-connection ownership; service-only inbound/outbox writes must not weaken browser policies.
- [ ] Create private `whatsapp-media` bucket and object policies scoped by the first path segment `team_id`.
- [ ] Extend the real RLS smoke test with tenant isolation, non-member denial, permission revocation and signed-media denial.
- [ ] Run focused SQL/RLS tests, then the existing backend suite; expected zero failures.
- [ ] Save migration/test diff and review checkpoint; do not initialize Git.

### Task 2: Provider adapter, sessions and inbound text

**Files:**
- Create: `backend/services/whatsapp/provider.js`
- Create: `backend/services/whatsapp/session-manager.js`
- Create: `backend/services/whatsapp/normalize.js`
- Create: `backend/services/whatsapp/inbound.js`
- Create: `backend/services/whatsapp/session-manager.test.js`
- Create: `backend/services/whatsapp/inbound.test.js`
- Modify: `backend/services/scraper/whatsapp.js` (delegate number validation to the new manager without breaking Prospector)
- Modify: `.gitignore`

**Interfaces:**
- Produces `createProviderAdapter(deps): { connect, disconnect, send, downloadMedia, close }`.
- Produces `createSessionManager({provider,repository,sessionRoot,clock}): {connect(connectionId),disconnect(connectionId,{logout}),status(connectionId),startConfigured(),closeAll()}`.
- Consumes Task 1 connection leases and persists normalized inbound records through `handleInbound(event)`.

- [ ] Write failing tests for QR redaction, team-isolated sessions, duplicate connect, bounded reconnect, logout cleanup, lease loss and graceful close.
- [ ] Write failing inbound tests for duplicate provider IDs, ignored groups/status, contact-to-Lead matching within tenant, unknown message fallback and event replay.
- [ ] Run focused tests and verify failures name the missing interfaces.
- [ ] Implement a provider-neutral normalized event shape: `{providerId,connectionId,remoteJid,fromMe,timestamp,type,body,replyTo,media}`.
- [ ] Implement connection session directories keyed only by validated UUID connection IDs and protect them from static serving/Git.
- [ ] Implement database lease renewal before socket ownership and immediate socket retirement on lease loss.
- [ ] Implement idempotent inbound text persistence and Lead phone association; do not download media yet.
- [ ] Adapt Prospector WhatsApp checks to use a connected shared manager or return `unknown` without opening a second socket.
- [ ] Run focused tests and full backend tests; expected zero failures and no open handles.
- [ ] Save diff and pass an independent task review.

### Task 3: Persistent outbox and authenticated API

**Files:**
- Create: `backend/services/whatsapp/repository.js`
- Create: `backend/services/whatsapp/outbox.js`
- Create: `backend/services/whatsapp/routes.js`
- Create: `backend/services/whatsapp/api.test.js`
- Create: `backend/services/whatsapp/outbox.test.js`
- Modify: `backend/scraper-app.js`
- Modify: `backend/scraper-server.js`

**Interfaces:**
- Consumes Task 1 RPCs and Task 2 `provider.send`.
- Produces Express routes under `/api/whatsapp` exactly as specified in the design.
- Produces `createOutboxWorker({repository,provider,clock,workerId}).runOnce()` and `.close()`.

- [ ] Write failing API tests for bearer auth, team header, four permissions, team membership, personal/shared connection ownership, payload limits and cursor pagination.
- [ ] Write failing outbox tests for concurrent workers, retry/backoff, permanent failure, restart after provider success, provider-ID reconciliation and idempotency.
- [ ] Run tests and verify expected interface-not-found failures.
- [ ] Implement repository operations with service client only in worker paths; API mutations use the caller's RLS-bound Supabase client.
- [ ] Implement routes for teams, members, connections, status, conversations, claim/assign/release/read, Lead association and message enqueue.
- [ ] Implement outbox state transitions `queued -> sending -> sent|failed`, maximum attempts and dead-letter metadata.
- [ ] Reconcile an uncertain send by idempotency/provider ID before any retry.
- [ ] Register routes in the existing scraper app and close outbox/session resources during shutdown.
- [ ] Run focused tests and the full suite; expected zero failures.
- [ ] Save diff and pass an independent task review.

### Task 4: Worker process and operational packaging

**Files:**
- Create: `backend/services/whatsapp/worker.js`
- Create: `backend/services/whatsapp/worker.test.js`
- Create: `backend/whatsapp-worker.js`
- Modify: `backend/ecosystem.config.cjs`
- Modify: `backend/package.json`
- Modify: `.env.example`
- Create: `backend/services/whatsapp/README.md`

**Interfaces:**
- Consumes Tasks 2-3 managers.
- Produces process lifecycle `startWhatsappWorker(options)` returning `{close(),ready}`.

- [ ] Write failing lifecycle tests for startup restore, lease conflict, periodic outbox consumption, SIGTERM and partial startup failure cleanup.
- [ ] Run focused tests and verify failure because worker entrypoint is missing.
- [ ] Implement orchestration with condition-based loops, abort signals and no blocking sleeps.
- [ ] Add separate PM2 app `ibex-whatsapp-worker`; API and worker must be independently restartable.
- [ ] Add environment documentation for service-role key, session directory, polling intervals, size limits and worker identity.
- [ ] Add startup health logging without message bodies, QR values, phone numbers or credentials.
- [ ] Run lifecycle tests, full suite and start/stop smoke for both PM2 entrypoints.
- [ ] Save diff and pass an independent task review.

### Task 5: Utilitários WhatsApp administration

**Files:**
- Create: `js/whatsapp-admin.js`
- Create: `css/whatsapp.css`
- Modify: `utilitarios.html`
- Create: `tests/whatsapp-admin-ui.test.cjs`

**Interfaces:**
- Consumes Task 3 team/member/connection/status routes.
- Produces UI state keyed by `whatsappTeamId` and `connectionId`; no provider credentials in browser state.

- [ ] Write failing browser tests for creating two teams, adding members, shared/personal connection creation, QR lifecycle, signature preview, permission denial and reconnect/remove.
- [ ] Run tests and verify missing WhatsApp administration UI.
- [ ] Add a WhatsApp section/tab without changing the Prospector section or global navigation.
- [ ] Render teams, numbers, member roles, status and signature forms using existing design tokens and modal/focus patterns.
- [ ] Poll only QR/connecting states; use Realtime for durable status changes and cancel stale requests on team/page changes.
- [ ] Never inject external names/status messages as HTML; add useful empty/loading/error states.
- [ ] Run desktop/mobile browser tests and automated accessibility checks; expected zero application-owned violations.
- [ ] Save diff and pass an independent task review.

### Task 6: Inbox direct chats and realtime collaboration

**Files:**
- Create: `js/whatsapp-inbox.js`
- Modify: `inbox.html`
- Modify: `js/inbox.js`
- Modify: `css/inbox.css`
- Modify: `css/whatsapp.css`
- Create: `tests/whatsapp-inbox-ui.test.cjs`

**Interfaces:**
- Consumes Task 3 conversation/message/assignment endpoints and Supabase Realtime tables.
- Produces WhatsApp channel UI while preserving existing email channel behavior.

- [ ] Write failing browser tests for channel switching, filters, cursor pagination, non-member revocation, claim without reply lock, simultaneous responders, transfer/release, Lead association and reconnect after Realtime loss.
- [ ] Run tests and verify the WhatsApp channel is absent.
- [ ] Add Email/WhatsApp channel selector and isolate both controllers so current email state is not rewritten.
- [ ] Implement conversation list, unread counts, thread rendering, assignment controls and Lead association/create CTA.
- [ ] Implement text composer with signature preview and idempotency key per submit; disable duplicate submit until enqueue resolves.
- [ ] Add ephemeral typing channel with TTL and cleanup; never use typing presence as authorization.
- [ ] Add virtualized/paged history loading and keyboard/focus behavior.
- [ ] Run desktop/mobile browser tests, existing inbox regression and accessibility checks.
- [ ] Save diff and pass an independent task review.

### Task 7: Media, replies, forwarding and reactions

**Files:**
- Create: `backend/services/whatsapp/media.js`
- Create: `backend/services/whatsapp/media.test.js`
- Modify: `backend/services/whatsapp/inbound.js`
- Modify: `backend/services/whatsapp/outbox.js`
- Modify: `backend/services/whatsapp/routes.js`
- Modify: `js/whatsapp-inbox.js`
- Modify: `css/whatsapp.css`
- Modify: `tests/whatsapp-inbox-ui.test.cjs`

**Interfaces:**
- Produces normalized media types `image|gif|sticker|audio|video|document|location|contact`.
- Produces signed upload flow and private signed download URLs; caller never supplies arbitrary storage paths.

- [ ] Write failing tests for every supported type, voice recording metadata, MIME mismatch, size limits, failed download, expired URL, duplicate attachment hash, reply, forward and reaction.
- [ ] Run focused tests and verify failures correspond to unsupported media paths.
- [ ] Implement inbound media streaming to the private bucket with byte limits and SHA-256; avoid buffering large files in memory.
- [ ] Implement signed upload requests bound to tenant/conversation and verify stored object metadata before enqueue.
- [ ] Implement provider mapping for outbound media, reply context, forwarding and reactions.
- [ ] Implement previews, audio recorder/player, download, upload progress and accessible failure states.
- [ ] Ensure unsupported or deleted media remains a stable message placeholder.
- [ ] Run focused backend/UI tests and the full suite; expected zero failures.
- [ ] Save diff and pass an independent task review.

### Task 8: Integrated verification and deployment handoff

**Files:**
- Modify: `backend/services/whatsapp/README.md`
- Modify: `.superpowers/sdd/whatsapp-inbox-20260929/progress.md`
- Test: all WhatsApp and existing CRM suites

**Interfaces:**
- Verifies all earlier task interfaces as one running system.

- [ ] Apply migration to an approved test Supabase project and run the destructive-temporary-data RLS smoke with cleanup.
- [ ] Start API and worker as separate processes; verify health and graceful restart while one outbox item is pending.
- [ ] Connect two authorized test numbers: one shared and one personal; do not message unconsenting third parties.
- [ ] Verify inbound/outbound text and every media type, signatures for two users, assignment, simultaneous visibility and Lead association.
- [ ] Restart API, worker and browser independently; verify no duplicate/lost message and session recovery.
- [ ] Run `npm test` and record exact pass/fail counts.
- [ ] Run agent-browser desktop/mobile flows and accessibility checks; capture screenshots and console/network errors.
- [ ] Verify `.env`, session directories, service key and private media cannot be fetched from static hosting.
- [ ] Complete whole-feature independent code review and resolve all Critical/Important findings.
- [ ] Document the unavoidable user action: scan each real QR and keep the WhatsApp account compliant with platform policies.
