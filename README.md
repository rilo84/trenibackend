# Treni Backend

A small Node.js + Express **backend-for-frontend** that pulls training data from
**FitnessSyncer** (which in turn holds your Garmin data) and serves it to the
Treni React app through a clean, provider-agnostic REST API.

## Why a backend at all?

The React app can't call FitnessSyncer directly:

- OAuth 2.0 needs a `client_secret` and a long-lived refresh token — secrets that
  must stay server-side.
- FitnessSyncer's API has no CORS support for browsers.
- A backend lets us cache data locally (fast reads, works when upstream is down)
  and expose a data model shaped for the app rather than the provider.

## Requirements

- Node.js **>= 20.9**
- A FitnessSyncer API application (`client_id` / `client_secret`) from
  <https://www.fitnesssyncer.com/api>

## Setup

```bash
npm install
cp .env.example .env
# edit .env: FITNESSSYNCER_CLIENT_ID / _SECRET / _REDIRECT_URI, and CORS_ORIGINS
npm run dev
```

Then connect your account once:

1. Open <http://localhost:3000/auth/fitnesssyncer> in a browser and authorize.
2. **Personal FitnessSyncer app** (redirect hard-coded to
   `personal.fitnesssyncer.com`): copy the `code` query parameter from the URL
   you land on and `POST` it to `/auth/fitnesssyncer/code` as
   `{ "code": "..." }` (easiest via `/docs`).
3. **Standard app**: the redirect returns to `/auth/fitnesssyncer/callback`
   automatically.

Set `SYNC_ENABLED=true` and restart to have the background job keep importing,
or call `POST /api/activities/sync` on demand.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start with reload on change (nodemon). |
| `npm start` | Start once (production). |
| `npm test` | Run the `node:test` suites (no network needed). |
| `npm run lint` | ESLint. |
| `npm run format` | Prettier. |

## API

Success responses are `{ "data": ... }`; errors are
`{ "error": { "code", "message", "details"? } }`.

| Method & path | Purpose |
| --- | --- |
| `GET /health` | Liveness and config status. |
| `GET /docs` | Swagger UI (`/docs.json` for the raw spec). |
| `GET /auth/fitnesssyncer` | Redirects to the FitnessSyncer consent screen. |
| `GET /auth/fitnesssyncer/callback` | OAuth redirect target for **standard** apps. |
| `POST /auth/fitnesssyncer/code` | Paste the `code` here for **personal** apps (`{ "code": "..." }`). |
| `GET /api/activities` | List activities (full shape). Query params: `type`, `from`, `to` (ISO 8601), `limit` (≤200), `offset`. |
| `GET /api/activities/summary` | Trimmed list for the frontend — `id`, `startedAt`, `type`, `name`, `durationMin`. `?from=` (ISO 8601 or `YYYY-MM-DD`) and optional `?type=`; returns all matches, newest first. |
| `GET /api/activities/stream` | Server-Sent Events: one `activity` event (summary shape) per newly synced activity. |
| `GET /api/activities/:id` | A single activity. |
| `POST /api/activities/sync` | Trigger an incremental import now (`202`); response `data.created` lists the new activities in summary shape. |

### Activity shape

```jsonc
{
  "id": "fs_123",
  "source": "garmin",
  "type": "run",
  "startedAt": "2026-08-30T06:15:00.000Z",
  "durationSec": 1830,
  "distanceM": 5200,
  "elevationGainM": 40,
  "avgHeartRate": 152,
  "calories": 410,
  "name": "Morning run"
}
```

### Activity summary shape (`/api/activities/summary`)

```jsonc
{
  "id": "fs_24181758716",
  "startedAt": "2026-08-31T10:22:47.000Z",
  "type": "run",
  "name": "Running",
  "durationMin": 0
}
```

`durationMin` is `durationSec` rounded to the nearest whole minute; `name` is
`null` when the provider gives none.

## Live updates (frontend)

The backend can't get a push from FitnessSyncer, so it polls (the background
sync job — set `SYNC_ENABLED=true`). Whenever a sync stores an activity it
hadn't seen before, it emits it on `GET /api/activities/stream` as a
Server-Sent Event. Consume it with the browser's `EventSource`:

```js
const es = new EventSource(
  'http://localhost:3000/api/activities/stream',
  { withCredentials: true },
);

es.addEventListener('activity', (e) => {
  const activity = JSON.parse(e.data);
  // { id, startedAt, type, name, durationMin } — same shape as /summary
  addToList(activity);
});

// EventSource reconnects on its own and sends Last-Event-ID, so a brief
// drop won't lose an activity (50-event replay buffer on the server).
```

End-to-end latency is roughly `SYNC_INTERVAL_MS` plus FitnessSyncer's own
Garmin polling lag. Lower `SYNC_INTERVAL_MS` for snappier updates at the cost of
more upstream calls. A manual `POST /api/activities/sync` also fires the events
(and returns the new activities in `data.created`).

## Configuration

All configuration is via environment variables, loaded and validated at boot in
[`src/config/index.js`](src/config/index.js). See [`.env.example`](.env.example)
for the full list, including outbound HTTP tuning (`HTTP_TIMEOUT_MS`,
`HTTP_MAX_RETRIES`, `HTTP_RETRY_BASE_DELAY_MS`) and the sync job
(`SYNC_ENABLED`, `SYNC_INTERVAL_MS`).

## Project status

Early scaffold. Storage (tokens and activities) is in-memory and resets on
restart; authentication is single-user. See [CLAUDE.md](CLAUDE.md) for the
architecture and the list of placeholders to replace before this is
production-ready.
