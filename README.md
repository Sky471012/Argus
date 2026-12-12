# Argus

Endpoint monitoring & detection platform — Windows agents report telemetry to a
central backend that stores it, evaluates detection rules, raises alerts and
streams everything to a React console in real time. Alerts can be enriched
with an optional AI investigation note.

## Stack

| Layer     | Tech |
|-----------|------|
| Console   | React 19, Vite, react-router 7, Socket.IO client |
| Backend   | Node 20+, Express, Socket.IO, Mongoose (MongoDB), JWT, Ed25519 device signatures |
| Database  | MongoDB 7 (Atlas or local) |
| Agent     | Node on Windows — system metrics, process snapshots, DPAPI-protected keys |
| AI (opt.) | Any OpenAI-compatible `/chat/completions` endpoint |

## Repository layout

```
backend/    REST API, telemetry ingestion, job worker, detection engine, Socket.IO
dashboard/  React console (devices, alerts, rules, enrollments, audit)
agent/      Windows endpoint agent (enroll → collect → ship → heartbeat)
docs/       Architecture notes
```

## Quickstart — development (PowerShell)

```powershell
# 1. Backend (needs a MongoDB — local docker or Atlas in backend\.env)
cd backend
npm install
copy .env.example .env      # set MONGO_URI + JWT_SECRET
npm start                   # http://localhost:4000

# 2. Dashboard
cd ..\dashboard
npm install
npm run dev                 # http://localhost:5173  (proxies /api + /socket.io to :4000)

# 3. Agent (on any Windows machine you want to monitor)
cd ..\agent
npm install
node src/index.js enroll --server http://localhost:4000 --token <one-time-token>
node src/index.js run
```

Enrollment tokens are created in the console (Enrollments page, admin only)
and are single-use with a 10-minute TTL. Approve the device in the console,
then the agent starts reporting.

## Quickstart — Docker

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)" > .env
docker compose up --build
# console:      http://localhost:8080
# backend API:  http://localhost:4000   (agents enroll here)
```

The dashboard container serves the built SPA through nginx and reverse-proxies
`/api` and `/socket.io` to the backend, so the browser is same-origin (no CORS
needed). `TRUST_PROXY=true` is set so audit logs record real client IPs.

## Detection & alerts

- **Rules** (`/rules`): `threshold` (sustained CPU/memory), `process_match`
  (suspicious process names), `device_offline` (missed heartbeats). Four sane
  defaults are seeded for every new organization.
- **Evaluator**: consecutive-sample streak counters live in memory; repeated
  hits bump the existing open alert instead of creating duplicates.
- **Alerts** (`/alerts`): `open → acknowledged → resolved`, org-scoped,
  pushed live over Socket.IO (`alert:new`, `alert:updated`).
- **AI investigator** (optional): set `AI_API_KEY` (and optionally
  `AI_BASE_URL`/`AI_MODEL`) in `backend/.env`. New alerts are analyzed
  automatically; every alert also has a manual *Investigate* button.

## Security model

- **Users**: JWT auth, roles `admin` / `analyst` / `viewer`, per-request role
  checks (revocation is immediate, even for open sockets).
- **Devices**: Ed25519 request signing over `METHOD\nPATH\nTIMESTAMP\nNONCE\nBODY`;
  nonce replay protection via unique index; pending/suspended/revoked states
  are enforced after signature verification. Private keys stay on the device
  (DPAPI).
- **Org isolation**: every query is scoped by `orgId` from the verified token.
- **Hardening**: helmet headers, CORS allowlist, body-size limits, per-route
  rate limits plus a shared `/api` budget, fail-fast env validation
  (placeholder secrets rejected in production), `TRUST_PROXY` for
  reverse-proxy deployments.

## Testing

```bash
cd backend && npm test     # node --test, isolated DBs per file (argus_test_*)
cd agent   && npm test     # signing + collector unit tests
```

## Environment

All backend settings are documented in [`backend/.env.example`](backend/.env.example).
The server fails fast at startup and lists every invalid value.

## Roadmap

Phases 1–8 are implemented (foundation → auth → enrollment → agent →
ingestion → console → detection → AI). Phase 9 adds hardening, Docker
packaging and documentation.
