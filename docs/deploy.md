# Deploying Argus — free tier (Vercel + Render + Atlas)

```
Browser ──► Vercel (React SPA, free)
              │  rewrites /api/* and /socket.io/*
              ▼
           Render (Node backend, free) ──► MongoDB Atlas (M0, free)
Agent ──────► Render (direct, HTTPS)
```

All three tiers are free. The only costs to watch: Atlas M0 is free forever
within limits; Vercel/Render free plans have bandwidth/instance caps that an
MVP will not hit.

## 0. Prerequisites

- Repo pushed to GitHub: `Sky471012/Argus` (branch `main`)
- Your Atlas connection string, e.g.
  `mongodb+srv://USER:PASS@cluster0.xxxx.mongodb.net/argus`

## 1. MongoDB Atlas — allow the whole internet (required)

Render's outbound IPs change, so IP allowlisting per-provider is impractical
on free tiers.

1. Atlas → your cluster → **Network Access → Add IP Address**
2. `0.0.0.0/0` → **Allow Access** (label: `render-free`)
3. Optionally rename the database in the connection string from `testDB`
   to `argus` (MongoDB creates it on first write)

> Earlier local runs failed here with an SSL alert — that was this whitelist.

## 2. Vercel — frontend (do this first; you need its URL for Render)

1. [vercel.com](https://vercel.com) → **Add New → Project** → import `Sky471012/Argus`
2. Set **Root Directory** = `dashboard` (Settings → General)
   - Framework preset auto-detects **Vite**; build `npm run build`, output `dist`
3. **Deploy** (no env vars needed — the dashboard talks same-origin by default)
4. Note your URL, e.g. `https://argus.vercel.app`

The `vercel.json` in `dashboard/` rewrites `/api/*` and `/socket.io/*` to the
backend and serves `index.html` for SPA routes. **The destination is a
placeholder until step 4 below.**

## 3. Render — backend

Easiest path (blueprint):

1. [render.com](https://render.com) → **New → Blueprint**
2. Connect the GitHub repo — Render reads `render.yaml` at the repo root
3. It prompts for two values:
   - `MONGO_URI` → your Atlas connection string
   - `CORS_ORIGINS` → your Vercel URL, e.g. `https://argus.vercel.app`
4. **Apply** — build (`npm ci --omit=dev`) then `npm start` on port 10000's
   mapped URL, health check at `/api/health`
5. Note the URL, e.g. `https://argus-backend.onrender.com`

Manual alternative: **New → Web Service** → repo → Root Directory `backend`,
build `npm ci --omit=dev`, start `npm start`, health path `/api/health`,
instance **Free**, then add the env vars from `render.yaml` by hand
(`JWT_SECRET` = `openssl rand -hex 32`).

Backend env vars (all set by the blueprint):

| Key | Value |
|-----|-------|
| `NODE_ENV` | `production` |
| `MONGO_URI` | Atlas SRV string |
| `JWT_SECRET` | auto-generated (≥32 chars) |
| `JWT_EXPIRES_IN` | `never` (disable is still instant via role change) |
| `CORS_ORIGINS` | `https://<your-vercel>.vercel.app` |
| `TRUST_PROXY` | `true` (Render is a reverse proxy → real client IPs in audit) |
| `LOG_LEVEL` | `info` |
| `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` | optional, add any time |

## 4. Point the frontend at the backend

Edit `dashboard/vercel.json` — replace `YOUR-RENDER-URL` in both rewrite
destinations with your Render host:

```json
"destination": "https://argus-backend.onrender.com/api/:path*"
```

Commit + push → Vercel redeploys automatically.

## 5. Verify

```bash
curl https://<render>/api/health          # {"status":"ok","db":"connected"}
open https://<vercel>                     # register a new org → console
```

Then the full loop: create an enrollment token → on a Windows machine:

```powershell
node src/index.js enroll --server https://<render> --token <TOKEN>
node src/index.js run
```

Approve the device in the console → live metrics within a minute →
trigger an alert (or stop the agent for the offline rule).

## Free-tier behavior to expect

- **Render sleeps after ~15 min without requests.** First request after idle
  takes 30–60 s (cold start). A running agent's 30 s heartbeats keep the
  service awake; while everything is idle, expect the first click to be slow.
- **Vercel**: automatic HTTPS, deploys on git push from `main`.
- **Atlas M0**: 512 MB storage — plenty for MVP metrics; TTL indexes clean up.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| Backend health: SSL/`tlsv1 alert` from Atlas | Step 1 — IP whitelist `0.0.0.0/0` |
| CORS error in browser console | `CORS_ORIGINS` must equal the exact Vercel origin (https, no trailing slash) |
| Register/login works but live updates don't | WebSocket not reaching backend: confirm `/socket.io/*` rewrite in `vercel.json`; fallback — set Vercel env `VITE_API_URL=https://<render>` and redeploy (frontend connects directly; CORS already allows it) |
| `JWT_SECRET` startup error | Must be ≥32 chars in production; regenerate with `openssl rand -hex 32` |
| Agent `ECONNREFUSED`/timeout | Use `https://` Render URL, not localhost; check Render logs |
| Render 429s while testing | Free-tier rate limits + the app's own per-IP budgets; wait a minute |
