# Prospector Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox syntax for tracking.

**Goal:** Complete the existing native Node prospector, secure import, WhatsApp QR and tested UI.
**Architecture:** Existing HTML/JS consumes authenticated Express API backed by Supabase RLS. Independent API, worker and UI ownership permits parallel implementation as explicitly requested by user.
**Tech Stack:** Node, Express, Supabase JS, Playwright-extra, Baileys, Cheerio, Leaflet, agent-browser.
**Spec:** `docs/superpowers/specs/2026-09-28-prospector-design.md`

## Global Constraints
- Preserve existing CRM functionality and dark design tokens; no Docker, paid API/proxy, fake real data, service-role import or production auth bypass.
- POST `/api/scraper/search` returns 202 `{jobId,status:"processing"}` for limit 10/20/50.
- GET `/api/scraper/status/:jobId` returns `processing|completed|failed` and `data` with stable partial ids.
- POST `/api/leads/import-bulk` uses selected ids from server-owned job results and request user's RLS client.
- WhatsApp session and jobs isolated by team; jobs also by owner. Unverified mobile numbers are not labeled verified WhatsApp.
- No Git repository exists here: work in current project, keep baseline snapshot and review diff artifacts; no invented commits or broad cleanup.

## Review Focus
- Queue timeout must abort resources and unblock the next job without accepting late callbacks (Task 1+2).
- Duplicate/concurrent imports must not multiply leads or trust injected client fields (Task 1).
- QR credential/session leakage across teams and repeated sockets (Task 2).
- DDD55 and malformed numbers must not be misclassified; map viewport isn't business coordinates (Task 2).
- Slow/out-of-order polling, team changes, mobile overflow and missing map CDN must not trap user (Task 3).

### Task 1: Authenticated job API and native hosting
**Files:** Own backend/services/scraper/routes.js and new jobs.js/auth.js/import.js as needed, backend/scraper-app.js, scraper-server.js, server.js, API tests, supabase/017_prospector_sources.sql, .env.example, scraper README, PM2 config. Do not edit package.json, worker files or frontend.
**Interfaces:** consumes runMapsJob(options) from backend/services/mapsScraper.js and whatsapp module contract from spec. Produces createScraperApp(options={}) for real HTTP tests with injected authenticate/worker/persist boundaries, exact endpoints above, and safe static /utilitarios serving. Preserve server.js legacy behavior; allow SCRAPER_ONLY=true for standalone native node server.js without SQLite startup. Do not weaken production legacy guard.
- [ ] Write failing tests for 202/search validation, 401/403, owner/team isolation, partial stable data, deadline/queue advancement and import sanitization/dedupe.
- [ ] Implement testable job manager with per-job AbortController and bounded queue/retention. TTL only terminal jobs. Import in-flight protection plus database unique stable source.
- [ ] Implement API and WhatsApp routes, permission checks, JSON errors and static allowlist (root .html, css/js/assets only; deny .env/backend/supabase/node_modules/dotfiles). Host /utilitarios and /utilitarios.html consistently.
- [ ] Update SQL idempotently and README/env/PM2 instructions. Keep compatibility aliases.
- [ ] Run focused API tests then npm test, self-review, report exact results and owned paths. No commits because project isn't a repo.

### Task 2: Worker, enrichment, phones and team WhatsApp
**Files:** Own backend/services/mapsScraper.js, backend/services/scraper/maps.js, enrich.js, whatsapp.js, phone.js and worker tests; backend/package.json and lock. Do not edit routes/servers/frontend.
**Interfaces:** produce runMapsJob({query,limit,teamId,signal,onProgress,onLead}) per spec; whatsapp exports connect/getStatus/disconnect/check/closeAll per spec. QR is data URL generated server-side via qrcode. Only Task 2 mutates package files.
- [ ] Write failing tests for Brazilian mobile/fixed normalization (including DDD55), no session unknown, team-isolated socket status and QR, abort/browser close and email fallback.
- [ ] Implement worker partial callbacks and stable id, cancellation/deadline, Maps exhaustion detection, clean extraction, genuine place coordinates, stable source URL canonicalization.
- [ ] Fix enrichment DNS pinned lookup all option compatibility, hard wall deadline and bounded body, parse email and retain previous safe public destination protections.
- [ ] Install a supported pinned @whiskeysockets/baileys and qrcode; resolve Git transport within command scope if dependency uses git, no global Git mutation. Implement lazy restore, QR UI data, retries, state cleanup, disconnected fallback; never send messages.
- [ ] Run focused tests and npm test; update npm test to discover scraper tests; report commands/output, installed version and actual auth limitation.

### Task 3: Frontend integration
**Files:** Own utilitarios.html, js/utilitarios.js, css/utilitarios.css, js/components.js and frontend-focused tests. Do not edit backend/package files.
**Interfaces:** exact API/state/lead/QR contracts in spec. API default same-origin `/api`, file:// fallback localhost:3001/api with actionable HTTP link (no null-Origin allowlisting). API base override accepts documented value.
- [ ] Add tests capturing new endpoint contract and preventing overlapping/stale polling/duplicate import and errors. Do not mirror implementation or add production test bypass.
- [ ] Reuse UI with 10/20/50, “Buscar Leads”, table/map partial results, selection preservation, reset per new job, mobile/fixed vs WhatsApp flags, QR connect/status/disconnect, permission feedback.
- [ ] Use completion-driven polling with abort, pagehide cleanup, team boundary checks, useful empty/error/loading messages, import disabled while busy, accessible responsive controls.
- [ ] Update sidebar href to /utilitarios under HTTP and html under file context. Preserve shared navigation and styles; render no external strings as raw HTML.
- [ ] Run syntax/focused tests, self-review, report files and results. Root performs agent-browser integrated UI validation after implementation.

### Task 4: Integration and review
- [ ] Each task reviewed independently against baseline diff; fixes sent to original implementer.
- [ ] Run final test suite and real Maps smoke, launch isolated UI fixture server and Vercel agent-browser to exercise search/partial/selection/import/empty/failure/mobile. Capture screenshot and session output.
- [ ] Verify safe real API rejects anonymous calls and protected files. Do not claim real account WhatsApp/Supabase import unless actually verified.
- [ ] Final whole-feature review and bounded fixes, record deployment instructions and final evidence.
