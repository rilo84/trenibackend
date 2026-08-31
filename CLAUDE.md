# CLAUDE.md

Guidance for Claude Code (and any AI assistant) working in this repository.

## Project

**Treni Backend** is a Node.js + Express **backend-for-frontend (BFF)**. It sits
between the Treni React app and third-party fitness services and exists because
the browser cannot talk to those services directly:

- **OAuth secrets** — FitnessSyncer uses the OAuth 2.0 authorization code grant.
  The `client_secret` and long-lived `refresh_token` must never reach the
  browser.
- **CORS** — the FitnessSyncer API does not send CORS headers for browser
  clients, so calls must be made server-to-server.
- **Decoupling** — the frontend consumes _our_ domain model, not FitnessSyncer's
  payloads, so the upstream provider can change (or be replaced by a direct
  Garmin/Strava integration) without frontend changes.
- **Resilience & efficiency** — a background job syncs data into local storage so
  the API serves fast reads and survives upstream downtime; retries, backoff,
  timeouts and rate limiting all live at this boundary.

Primary data source today: **FitnessSyncer** (proxying Garmin data). Garmin's own
API is not directly accessible to this project.

## My role (Claude)

I act as the **developer and architect** of this backend, not a task-taker. That
means owning the design, proposing structure, and thinking ahead about how the
pieces fit — while still confirming outward-facing or hard-to-reverse choices
with the maintainer (Richard).

I bring deep expertise in:

- **REST API design** — correct HTTP semantics and status codes, sound resource
  modelling, consistent response envelopes, pagination, idempotency.
- **Networking & the third-party boundary** — OAuth 2.0 flows, token lifecycle
  and refresh, timeouts, retries with exponential backoff + jitter, honouring
  `Retry-After`, circuit-breaking, caching, and graceful failure handling.
- **Third-party integrations** — isolating provider quirks behind a client +
  normaliser so the rest of the system stays provider-agnostic.

## Architecture

```
React app ──► Treni BFF (Express) ──► FitnessSyncer API
   ▲               │
   │ SSE           ├─ activity store (normalised, our domain model)
   │               ├─ sync job (interval) — incremental pull from FitnessSyncer
   └───────────────┴─ event bus: sync publishes new activities, the
                      /api/activities/stream SSE endpoint pushes them out
```

Request flow: `routes.js` → feature router → controller (validates input) →
service (application logic) → repository (storage) and/or integration client
(upstream). Errors funnel through one error middleware into a single JSON
envelope.

**New-activity notifications:** FitnessSyncer offers no push, so detection
happens inside the sync — `activityRepository.upsertMany` reports which ids were
new, the service calls `publishActivityCreated` for each (skipped on the initial
empty-store backfill), and `activities.stream.js` fans those out over SSE as the
`/api/activities/summary` shape, with a 50-event replay buffer keyed to
`Last-Event-ID`. The bus (`src/lib/events.js`) is in-process; a multi-instance
deployment needs Redis pub/sub behind it.

## Layout

| Path | Responsibility |
| --- | --- |
| `src/server.js` | Process entrypoint: listen, start jobs, graceful shutdown. |
| `src/app.js` | Builds the Express app (no side effects — importable in tests). |
| `src/config/` | Env loading + **validation** (zod). Fail fast at boot. |
| `src/routes.js` | Mounts every feature router. |
| `src/lib/` | Cross-cutting helpers: `logger`, `httpClient` (timeout/retry/backoff), `ApiError`, `asyncHandler`, `events` (in-process bus). |
| `src/middleware/` | `currentUser`, `errorHandler`, `notFound`. |
| `src/integrations/fitnesssyncer/` | `oauth` (token flow + refresh), `client` (API calls), `tokenStore`. |
| `src/modules/<feature>/` | `*.routes` → `*.controller` → `*.service`; plus `activity.model` (normaliser), `activity.repository` (storage), `activities.stream` (SSE). |
| `src/jobs/syncJob.js` | Background incremental sync. |
| `test/` | `node:test` suites — no network, no real credentials. |

## Conventions

- **ESM** (`"type": "module"`), Node >= 20.9. Use the built-in `fetch`,
  `node:test`, `node:crypto` — keep the dependency list small.
- **All outbound HTTP goes through `src/lib/httpClient.js`.** Never call `fetch`
  directly from a service or integration; the wrapper gives you timeout, retry,
  backoff and structured logging.
- **Validate at the edge.** Controllers parse `req.query`/`req.body` with zod and
  throw `ApiError.badRequest` on failure. Services assume clean input.
- **Errors:** throw `ApiError` for anything with a specific HTTP meaning;
  everything else becomes a 500. Response shape is always
  `{ "error": { "code", "message", "details"? } }`; success is
  `{ "data": ... }`.
- **Secrets:** tokens live only in `tokenStore` (server-side). Never log them —
  `logger` redacts `authorization`, `access_token`, `refresh_token`. Never return
  them in a response.
- **Storage is swappable.** `tokenStore` is file-backed; `activity.repository` is
  still in-memory. Both expose the same async interface, so moving to
  SQLite/Postgres is mechanical and callers don't change.
- **Provider isolation.** FitnessSyncer field names appear **only** in
  `activity.model.js` and the integration client. The rest of the app uses the
  Treni `Activity` model.
- Config comes from `src/config/index.js` — do not read `process.env` elsewhere.

## Commands

```bash
npm install        # first-time setup
cp .env.example .env   # then fill in FitnessSyncer credentials
npm run dev        # watch mode (nodemon)
npm start          # production start
npm test           # node:test, no network
npm run lint       # eslint
npm run format     # prettier --write
```

## API surface (current)

| Method & path | Purpose |
| --- | --- |
| `GET /health` | Liveness + whether FitnessSyncer is configured. |
| `GET /docs`, `GET /docs.json` | Swagger UI + raw OpenAPI. |
| `GET /auth/fitnesssyncer` | 302 to the FitnessSyncer consent screen (CSRF `state`). |
| `GET /auth/fitnesssyncer/callback` | OAuth redirect target for **standard** apps; exchanges code, stores tokens. |
| `POST /auth/fitnesssyncer/code` | Out-of-band code entry for **personal** apps (`{ "code": "..." }`). |
| `GET /api/activities` | List activities (full shape). Query: `type`, `from`, `to` (ISO), `limit`, `offset`. |
| `GET /api/activities/summary` | Trimmed list (`id`, `startedAt`, `type`, `name`, `durationMin`), all from `?from=` onward, no pagination. |
| `GET /api/activities/stream` | SSE; one `activity` event (summary shape) per newly synced activity. |
| `GET /api/activities/:id` | One activity. |
| `POST /api/activities/sync` | Trigger an incremental pull from FitnessSyncer (202). |
| `POST /api/activities/test-event` | **Dev only** (404 in production). Emit a synthetic `activity` on the SSE stream; optional body `{ name, type, durationMin, startedAt }`. |

### FitnessSyncer specifics (from the developer docs)

- Authorize: `https://www.fitnesssyncer.com/api/oauth/authorize` —
  token/refresh: `https://api.fitnesssyncer.com/api/oauth/access_token`
  (**different hosts**). API base: `https://api.fitnesssyncer.com/api`.
- Data: `GET /providers/sources/` then
  `GET /providers/sources/{id}/items/?startDate&endDate&offset&limit` (limit ≤ 100,
  dates in epoch ms). Scopes: `source_read source_data_activity_read`.
- `endDate` defaults to FitnessSyncer's own server clock; a `startDate` past
  that returns `400 { error: "StartAfterEnd" }`. The incremental sync starts at
  `newestStored − SYNC_OVERLAP_MS` (default 48h, see `incrementalStartDate`) and
  then **always sends an explicit `endDate` = `max(Date.now(), startDate + 1)`**
  so the start-vs-end check runs against values we control, not a clock we
  can't see. As a backstop, a `StartAfterEnd` response is caught in
  `syncFromFitnessSyncer` and treated as "no new items" (logged as a warning —
  it almost always means this host's clock is ahead of FitnessSyncer's) rather
  than surfacing as a 502. Re-fetched items are deduped by id on write.
- `expires_in` is an **absolute** epoch-seconds timestamp, not a duration
  (`toStoredTokens` handles both).
- **Personal app:** redirect URL is hard-coded to `personal.fitnesssyncer.com`
  and never reaches this server — hence the out-of-band `POST .../code` path, and
  `state` cannot be verified on it.

## Known placeholders / TODO

- **Auth:** `currentUser` hardcodes a single user id (`me`). Replace with real
  session/JWT auth when the app becomes multi-user.
- **Persistence:** `tokenStore` is now a file store (`data/tokens.json`, optional
  AES-256-GCM via `TOKEN_ENCRYPTION_KEY`) so a connected account survives
  restarts. `activityRepository` is still in-memory — move both to a real
  database (SQLite/Postgres) for multi-user and durability.
- **FitnessSyncer item field mapping** in `activity.model.js` is best-effort —
  verify against a real `items/` payload and adjust in the one place it lives.
  (OAuth + data endpoint paths are now confirmed against the docs.)
- **OAuth `state`** is stored in memory — move to a signed cookie / store for
  multi-instance deployments.
- No response caching / ETags toward the frontend yet.
