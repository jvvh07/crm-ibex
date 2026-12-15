# Prospector Google Maps — design

## Intent and scope
Complete the existing IBEX HTML/JS + Supabase prospector for commercial B2B lead discovery. A user searches a segment/city, sees asynchronous partial/final company results on a table and map, selects them, and imports to the official tenant's leads. Preserve dark branding and existing CRM features. User explicitly requested planning, subagent implementation, parallel work where independent, and execution without further confirmation. This written design is authorized by that instruction.

## Approach
Extend the current Express services and Utilitários page. Rewriting the CRM adds migration risk; a paid Places API contradicts the request. Use Playwright-extra Chromium/stealth, bounded in-memory jobs, Cheerio enrichment, and Baileys with separate session folders per team. Node serves an allowlisted frontend and `/utilitarios` so file:// CORS is not necessary. Keep legacy SQLite isolated; no auth bypass in production and no service-role key for lead imports.

## Exact API contract
- POST `/api/scraper/search` body `{query:string,limit:10|20|50}` => 202 `{jobId,status:"processing"}`.
- GET `/api/scraper/status/:jobId` => `{jobId,status:"processing"|"completed"|"failed",data:Lead[],progress:0..100,message,logs,error?}`. Partial results have stable ids. Jobs scoped to originating user AND active team. Preserve `/jobs` and old import aliases.
- POST `/api/leads/import-bulk` body `{jobId,leads:[{id,...}]}`; resolve selected ids against server-owned results, ignore client business fields. Only completed jobs can import. Return `{imported,skipped,ids}`. Deduplicate against stable Maps source identity within a team and within batch. RLS with request bearer token.
- WhatsApp GET `/api/scraper/whatsapp/status`, POST `/api/scraper/whatsapp/connect`, POST `/api/scraper/whatsapp/disconnect`. All scoped to team, QR/session management requires `team.settings.write`; lead lookup requires `crm.write`. Status `{status:"disconnected"|"connecting"|"qr"|"connected"|"error",qrDataUrl?,message?}`. Never expose credentials or raw auth files.
- Auth requires Supabase Bearer and `X-Ibex-Team-Id` UUID; validate user and `has_team_permission` each request.

## Data and execution
Lead shape: `{id,name,phone,phoneE164,isMobile,whatsapp:"active"|"not_found"|"unknown",email,website,address,category,mapsUrl,latitude,longitude}`. Classify Brazilian mobile only for valid 11-digit national number with subscriber starting 9; valid fixed 10 digits; no inference of WhatsApp presence. Strip Maps icon glyphs. No invented coordinates; only place coordinate evidence, not viewport center. Email failure never drops the company.

Worker interface `runMapsJob({query,limit,teamId,signal,onProgress,onLead}) -> Promise<Lead[]>`; onProgress(percent,message), onLead(Lead) for fully processed partials. Queue concurrency 1, at most 5 waiting, at most one active job per user/team, deadline default 300000ms; expiry 1 hour after terminal state. Deadline aborts browser/network work, frees queue, disallows late mutation. Playwright always closes browser. Restricted outbound enrichment with DNS pinning, time/body limits and public destinations. Respect CAPTCHA/access-denial, surface failed state; no CAPTCHA bypass.

WhatsApp module exports `connect(teamId)`, `getStatus(teamId)`, `disconnect(teamId)`, `check(teamId,phone,{signal}={})`, `closeAll()`. Session paths use validated UUID, lazily restore per team, deduplicate concurrent connection starts, bound lookup/reconnect and retire old socket listeners. No session => unknown, never block search indefinitely. A live personal account needs user's QR scan, which code/tests cannot simulate as real authentication.

## UI and routes
Reuse Utilitários HTML/CSS and global tokens. Quantity 10/20/50, action “Buscar Leads”, reset stale results on new job, recursive bounded polling with AbortController and cleanup. Preserve selected ids across partial updates; import disabled during search/import, show counts/duplicates/errors. Failed/empty jobs recover without stuck loading. Auth/team changes must not import old job into another team. Responsive table with horizontal overflow, initial OSM map, graceful map/CDN failure. Mobile/fixed badge plus separate verified WhatsApp status. QR connect panel uses API status and clear disconnected state. Sidebar uses `/utilitarios` under HTTP and `.html` fallback for existing file pages.

## Validation
Real HTTP tests with injected auth/worker/storage boundaries (no production test-auth switch): 401/403, bad input, cross-tenant/user denial, partials, deadline queue advancement, duplicate imports, malicious client fields and dependency failures. Worker tests: phone DDD55, timeout/abort, coordinate evidence, enrichment and per-team socket/QR behavior. Frontend tests with Vercel agent-browser against an isolated test server using real page + injected fake auth/provider boundaries; success, partial selection, import, empty/failure, reload cleanup, mobile. Separately live Maps smoke. Never describe fixture or fake persistence as live Supabase verification.
