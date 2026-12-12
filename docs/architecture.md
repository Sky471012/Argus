# Argus — architecture

## Data flow

```
 Windows endpoint (agent)
   │  Ed25519-signed POSTs: /api/agent/{enroll,heartbeat,telemetry}
   ▼
 Express backend
   ├─ auth layer      JWT for users, device signatures for agents
   ├─ ingest route    validates batch → enqueues Job (MongoDB)
   ├─ job worker      claims jobs → upserts Metric / ProcessEvent / SystemProfile
   │                    └─► evaluator: rules → Alert (dedup by rule+device)
   ├─ offline watch   15 s timer → device_offline alerts
   ├─ AI investigator auto (on new alert) + manual POST /alerts/:id/investigate
   └─ Socket.IO       org rooms; pushes metrics:new, device:*, alert:*
   ▼
 React dashboard (same-origin via Vite dev proxy or nginx in Docker)
```

## Why these choices (MVP scope)

- **MongoDB job queue instead of Redis/Kafka** — telemetry volume for an MVP
  is tiny; a `Job` collection with atomic `findOneAndUpdate` claiming gives
  at-least-once processing with zero extra infrastructure. Handlers are
  idempotent (upserts keyed by `deviceId+collectedAt`).
- **Detection in-process** — rules are evaluated right after persisting a
  batch (streak counters in a `Map`) plus a 15 s offline scan. Alert
  dedupe: one live alert per `ruleId+deviceId`; repeats bump `count`.
- **Ed25519 device auth** — each device holds a keypair; the private key is
  DPAPI-protected on disk. The signed payload covers method, path, timestamp,
  nonce and the raw body hash, so nothing can be replayed or tampered with.
- **Socket.IO server→client only** — the dashboard is a viewer; every action
  goes through REST. Handshakes re-verify JWT + role + org from the DB, so
  revocation is immediate.
- **AI as an enricher, not a gate** — investigation runs fire-and-forget when
  an alert is raised; a slow model never delays detection. Disabled entirely
  when `AI_API_KEY` is absent.

## Retention

| Data          | Default | Mechanism |
|---------------|---------|-----------|
| Metric        | 14 d    | TTL index (`expiresAt`) |
| ProcessEvent  | 30 d    | TTL index |
| AuditLog      | 180 d   | TTL index |
| DeviceNonce   | ~11 min | TTL index (replay window) |
| EnrollmentToken | 10 min | TTL index, single-use |
| Alert / DetectionRule | kept | operational history, no TTL |

## Process model

One Node process runs everything: HTTP + Socket.IO + job worker + offline
watcher + AI scheduling. Graceful shutdown stops claiming jobs first, then
closes the HTTP server and MongoDB connection. Horizontal scale-out is safe:
job claiming is atomic, offline checks dedupe alerts, and Socket.IO can be
moved behind a shared adapter later (not needed for MVP).
