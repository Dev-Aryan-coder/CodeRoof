# Putting CodeRoof online (W6)

Three pieces go online, one stays on the laptop:

| Piece | Where | Address you get |
|---|---|---|
| Database (PostgreSQL) | Render, free | internal only |
| Backend (Spring Boot) | Render, free, Docker | `https://<name>.onrender.com` |
| Website (React) | Vercel, free | `https://<name>.vercel.app` |
| Extension | your laptop (Antigravity) | — switch it to the live addresses with one command |

Order matters: **database → backend → website → back to the backend for 2 settings → extension.**
It takes about 20–30 minutes, most of it waiting for builds.

> Both GitHub repos are **public**. That is fine — no secret is in them (`.env` is git-ignored, checked).
> Never paste a Groq key, password or database URL into a file that gets committed. They go **only** in the Render / Vercel settings pages.

---

## 0. Before you start (on the laptop)

1. The latest code must be on GitHub (`main` branch of `CodeRoof_web_backend` and `CodeRoof_web_front`).
2. Have ready: your **new** Groq keys (rotate the old ones first at console.groq.com → API Keys), comma-separated.

---

## 1. Database — Render

1. Log in to Render (your friend's account).
2. **New → Postgres**.
   - Name: `coderoof-db` · Database: `coderoof` · User: `coderoof`
   - Region: **Singapore** (closest to India) — use the **same region** for the backend.
   - Plan: **Free** → **Create Database**.
3. Wait until it says *Available*. Open it → **Connections** → copy the **Internal Database URL**
   (starts with `postgresql://`). Keep it for step 2 — it contains the password, don't share it.

> Free Render databases are deleted after **30 days** (you get emails before). For the demo that's fine; upgrade or recreate afterwards.

## 2. Backend — Render

1. **New → Web Service → Public Git Repository**, paste
   `https://github.com/Dev-Aryan-coder/CodeRoof_web_backend` → Connect.
   *(If your friend's Render is connected to a GitHub account that can see the repo, pick it from the list instead — then pushes deploy automatically.)*
2. Settings:
   - Name: `coderoof-backend` (the address becomes `https://coderoof-backend.onrender.com`; if the name is taken, Render adds letters — use what it shows).
   - Region: **same as the database**.
   - Branch: `main` · Language / Runtime: **Docker** (it finds the `Dockerfile`).
   - Instance type: **Free**.
3. **Environment Variables** (Add):

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the Internal Database URL from step 1 |
   | `GROQ_API_KEYS` | your new Groq keys, comma-separated |
   | `GROQ_MODEL` | `openai/gpt-oss-20b` |
   | `SITE_URL` | `http://localhost:5173` for now — fixed in step 4 |
   | `CORS_ORIGINS` | `http://localhost:5173` for now — fixed in step 4 |
   | `SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` | *optional* — for "forgot password" and email-check emails (e.g. a free Brevo account: host `smtp-relay.brevo.com`). Without them sign-up still works, but "forgot password" says email isn't set up. |

4. **Advanced → Health Check Path:** `/api/health`.
5. **Create Web Service.** The first build takes ~5–8 minutes. Done when the log shows
   `Started CodeRoofApplication` and the page says *Live*.
6. Check: open `https://<backend>.onrender.com/api/health` → `{"status":"ok",...}`
   and `/api/ai/status` → `2 key(s): 2 ready…` (it shows counts only, never the keys).

## 3. Website — Vercel

1. Log in to Vercel (your friend's account) → **Add New… → Project**.
2. Import the repo: if the friend's GitHub can't see it, use **Import Third-Party Git Repository** /
   paste `https://github.com/Dev-Aryan-coder/CodeRoof_web_front`.
   *(Fallback if Vercel insists on a repo in the friend's GitHub: "Fork" it to that account first, then import the fork.)*
3. Framework: **Vite** (read from `vercel.json`). Root directory: `./`.
4. **Environment Variables:** `VITE_API_URL` = `https://<backend>.onrender.com` (no `/` at the end).
5. **Deploy.** Takes ~1 minute. Note the address, e.g. `https://coderoof-web.vercel.app`.

## 4. Connect backend ↔ website — Render again

1. Render → `coderoof-backend` → **Environment** → change:
   - `SITE_URL` = the Vercel address (no `/` at the end)
   - `CORS_ORIGINS` = the same Vercel address
2. **Save, rebuild and deploy** (or *Save and deploy*). ~3 minutes.
3. Check: open the Vercel site → **Sign up free** → you land on the dashboard. 

## 5. Extension — on the laptop

1. Antigravity → Ctrl+Shift+P → **CodeRoof: Choose CodeRoof Server (Laptop / Live)…** → *Live — enter the addresses*:
   website = the Vercel address, server = the Render address.
2. **CodeRoof: Sign In to CodeRoof…** → the live website opens → log in → **Approve**.
3. Switch back to the laptop server any time with the same command → *This laptop*.

---

## Demo-day checklist

- **Wake the server 2 minutes before** the demo: open the website (it pings the server) or
  `https://<backend>.onrender.com/api/health`. Free Render sleeps after 15 idle minutes; waking takes ~1 minute.
- Make a Pro account in advance (Plans → Upgrade → *Confirm (demo)*, no real payment) so *Explain Files with CodeRoof AI* works.
- Keep the laptop setup as a backup: `run-backend.cmd` + `npm --prefix coderoof-frontend run dev`, then
  *Choose CodeRoof Server → This laptop*.

## If something goes wrong

| What you see | Why | Fix |
|---|---|---|
| Website: "server is waking up" | Render was asleep | wait a minute, try again |
| Website login fails, browser console says *CORS* | `CORS_ORIGINS` doesn't match the Vercel address exactly | copy the address from the browser bar, no `/` at the end, redeploy backend |
| Render log: `Connection refused` / `UnknownHost` for the database | wrong `DATABASE_URL` or different region | use the **Internal** URL, same region |
| `/api/ai/status` says `0 key(s)` | `GROQ_API_KEYS` missing | add it, redeploy |
| Sign-in link in the IDE opens `localhost:5173` | `SITE_URL` not updated | step 4 |
| Vercel site calls `localhost:8080` | `VITE_API_URL` missing when it was built | add it, **Redeploy** on Vercel |
