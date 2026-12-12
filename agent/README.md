# Argus Agent (Windows)

Lightweight Node.js agent that monitors a Windows endpoint and ships telemetry
to the Argus backend: CPU/memory metrics, full process snapshots and periodic
heartbeats. All transport is authenticated with Ed25519 request signing.

## Prerequisites

- Node.js 20+ on the endpoint machine
- A one-time enrollment token from the Argus console (admin → Enrollments)

## Install & enroll

```powershell
cd agent
npm install

# 1. Enroll once — exchanges the token for a device identity + keypair
node src/index.js enroll --server http://localhost:4000 --token <TOKEN> --name "DEV-LAPTOP-01"

# 2. Run (foreground)
node src/index.js run

# 3. Check status (enrollment state, server URL, key fingerprint)
node src/index.js status
```

After enrolling, approve the device in the console (Devices → Approve). Until
approval the agent keeps running but the backend rejects its telemetry with
`DEVICE_PENDING`.

An agent operator can also pass `--name` at enroll time to label the device.

## What it does, when

| Timer      | Interval | Purpose |
|------------|----------|---------|
| Heartbeat  | 30 s     | `POST /api/agent/heartbeat` — keeps `lastSeenAt` fresh, auto-resolves offline alerts |
| Collect    | 60 s     | CPU % (500 ms sample), memory %, load, process list (top by memory) |
| Flush      | 10 s     | Ships queued batches (`max 20 items`) of telemetry |

A first flush fires immediately at startup. Everything survives restarts:

- `agent/data/state.json` — device id + encrypted private key (DPAPI),
  so a reboot reconnects with the **same identity, no re-enrollment**
- `agent/data/queue.json` — telemetry not yet acknowledged by the server

The agent does **not** start automatically after reboot by default. Either
register the scheduled task:

```powershell
powershell -ExecutionPolicy Bypass -File install-autostart.ps1
# later: uninstall-autostart.ps1
```

…or start it yourself with `node src/index.js run`.

## Security notes

- The Ed25519 private key is generated on the device and stored protected by
  **Windows DPAPI** (current user scope) — it never leaves the machine.
- Every request carries `X-Device-Id/Timestamp/Nonce/Signature` over the
  canonical payload `METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256_HEX(body)`.
  Nonces are single-use server-side (replay ⇒ 403).
- Timestamps outside ±300 s of server time are rejected (clock skew).

## Commands

```
node src/index.js enroll --server <url> --token <token> [--name <label>]
node src/index.js run
node src/index.js status
```

`npm start` is equivalent to `run`.

## Troubleshooting

| Symptom | Likely cause |
|---------|--------------|
| `DEVICE_PENDING` in logs | Device not yet approved in the console |
| `DEVICE_SUSPENDED` / `DEVICE_REVOKED` | Admin action in the console — resume the device |
| 401 on every call | Clock skew > 5 min, or re-enrolled while state file from an old identity remains |
| Nothing in console after approval | Check `node src/index.js status` and backend logs; agent flushes every 10 s |
