# CodeRoof — Web Backend

Spring Boot REST API powering CodeRoof accounts, device-code sign-in for the IDE extension daily quota tracking and privacy-preserving **CodeRoof AI** auto-labelling (via Groq). The server stores **no chats** — they stay on the user's PC (reports are made by the extension).

> **Note:** Payments on `/api/plans/change` are mocked for demo purposes.

## Tech Stack

- **Java 21+** (tested with the JDK 25 bundled in STS — see *Running Locally*)
- **Spring Boot 4.2.1** (Web MVC, Data JPA, Validation, DevTools, Lombok)
- **Databases:** MySQL (default) or **H2** file database (`local` profile for zero-setup demos)
- **Reports:** OpenPDF `2.0.3` (`.pdf`) & Apache POI `6.0.1` (`.docx`) — **0 AI tokens**
- **AI Labelling:** Groq (`openai/gpt-oss-20b`) through a key pool (`GROQ_API_KEYS`) with fallback when a key is rate-limited

## Project Structure

```text
src/main/java/com/example/CodeRoof/
├── CodeRoofApplication.java
├── account/          # Signup/login/logout, tokens, device-code flow, plans, daily usage
├── ai/               # /api/classify, CloudLabelService, GroqKeyPool, LabelPrompt
├── codebase/         # CodeRoof Pro: /api/codebase/*, CreditsService, ExplainPrompt (codebase credits)
├── config/           # CorsConfig
└── web/              # AuthInterceptor, RateLimiter, HealthController, ApiErrorHandler, ApiException, Secrets, WebConfig
src/main/resources/
├── application.properties
└── application-local.properties
```

## How CodeRoof AI works

The **developer** owns the Groq keys; users never add an API key. A user signs in from the IDE extension with their CodeRoof account and gets a daily allowance of AI labels.

1. **IDE sign-in (device code):** the extension calls `/api/device/start` and shows a code like `K7QM-2XPA` → the user approves it on the website (`#/connect`) → the extension's next `/api/device/poll` receives its token (handed out once).
2. **Labelling:** the extension sends a cleaned excerpt (≤500 chars of the AI answer with code removed and secrets redacted + ≤300 chars of the user's next message) to `/api/classify`. The server builds the prompt and asks Groq.
3. **Key fallback (`GroqKeyPool`):** keys are tried in order — `429` → that key rests for `Retry-After` (default 60 s) and the next key is used; `401/403` → key marked invalid; `5xx`/network → next key.
4. **Limits:** one label = one call from the user's daily allowance (UTC day). The call is reserved before Groq is asked and **refunded if Groq fails**. When the allowance is used up the API answers `429 LIMIT_REACHED` with an `upgradeUrl`.

### Plans (payments are mocked)

| Plan | Price (display only) | CodeRoof AI labels / day | Override |
|---|---|---|---|
| Free | ₹0 | 50 | `PLAN_FREE_DAILY` |
| Pro | ₹199 / month | 1,000 | `PLAN_PRO_DAILY` |
| Team | ₹499 / month | 5,000 | `PLAN_TEAM_DAILY` |

Rules and local AI in the extension are always free and unlimited.

### Security notes

- Passwords: PBKDF2-SHA256, 210,000 iterations. Tokens (`cr_…`): only their SHA-256 hash is stored.
- Sign-ins expire when unused: website login after **30 days**, IDE sign-in after **180 days**. Users can sign an IDE out from the dashboard.
- **Secrets go in `.env` only** (git-ignored) — never as defaults in `application.properties`, which is committed.
- **No chats on the server.** The first prototype's `/api/turns`, `/api/summary` and `/api/reports/*` (no login check) were removed; only cleaned excerpts pass through `/api/classify` and are not saved.
- **Rate limits** (429 `RATE_LIMITED` with `retryAfterSec`): login 30 / 10 min per IP and 10 / 10 min per email, sign-up 10 / 10 min per IP, IDE sign-in start 20 / 10 min per IP, polling 40 / min per sign-in, code lookups 20 / 5 min per user. Counted in memory per server instance.
- **Safe with several server instances:** the daily count changes by one conditional SQL `UPDATE … WHERE used < limit`, and an IDE token is handed out by an `APPROVED → CONSUMED` update that only one request can win.

## REST API Endpoints

### Health
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check (`{"status":"ok","service":"coderoof-backend"}`) |

### Accounts, Plans & Device Sign-In
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/signup` | No | Create account → `{token, user, usage}` |
| `POST` | `/api/auth/login` | No | Sign in → `{token, user, usage}` |
| `POST` | `/api/auth/logout` | Bearer | Revoke current session token |
| `GET` | `/api/me` | Bearer | Current user, today's usage, 14-day history, active IDE sign-ins |
| `DELETE` | `/api/me/tokens/{id}` | Bearer | Revoke a signed-in IDE/web token |
| `POST` | `/api/me/password` | Bearer | `{currentPassword, newPassword}` → `{signedOutOthers}` — every other sign-in (browsers, IDEs) is ended |
| `POST` | `/api/me/verify/resend` | Bearer | Email the "confirm your email" link again (409 if already confirmed) |
| `POST` | `/api/me/delete` | Bearer | `{password}` → 204. Deletes the account and all its rows (tokens, device logins, usage, credits, email links) |
| `POST` | `/api/auth/forgot` | No | `{email}` → always the same 200 answer (no account guessing); emails a reset link valid 30 min |
| `POST` | `/api/auth/reset` | No | `{token, newPassword}` → `{token, user, usage}`; ends every old sign-in. 410 `LINK_INVALID` if used/expired |
| `POST` | `/api/auth/verify` | No | `{token}` → `{user}` (email confirmed). Links are one-time, stored as SHA-256 only |
| `GET` | `/api/plans` | No | Available plans and daily limits |
| `POST` | `/api/plans/change` | Bearer | Switch plan (**mock payment**) |
| `POST` | `/api/device/start` | No | IDE starts device-code login → `{deviceCode, userCode, verifyUrl}` |
| `POST` | `/api/device/poll` | No | IDE polls for `pending` \| `approved` \| `denied` \| `expired` |
| `GET` | `/api/device/lookup?code=` | Bearer | Website looks up a pending device sign-in |
| `POST` | `/api/device/approve` | Bearer | Approve a device-code sign-in |
| `POST` | `/api/device/deny` | Bearer | Deny a device-code sign-in |

### Codebase credits (CodeRoof Pro)
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/codebase/credits` | Bearer | This month's credits `{plan, used, limit, remaining, resetsAt}` |
| `POST` | `/api/codebase/summarize` | Bearer, Pro/Team | `{project, files:[{path, language, context, content}]}` (1–5 files) → `{summaries:[{path, text}], failed, credits, model}`. 1 credit per file, failed files given back. 403 `PLAN_REQUIRED` · 429 `CREDITS_USED` · 503 `AI_UNAVAILABLE` (nothing charged). Code is never stored. |

Credits per month: Free 0, Pro 300, Team 1,500 (`CODEBASE_FREE_MONTHLY`, `CODEBASE_PRO_MONTHLY`, `CODEBASE_TEAM_MONTHLY`).

### CodeRoof AI
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/classify` | Bearer | Classify `{previousAnswer, nextMessage}` → `{status, confidence, reason, topic, usage}` |
| `GET` | `/api/ai/status` | No | Service status and configured Groq key pool summary |

## Databases

| Where | Database | How it is chosen |
|---|---|---|
| Online (Render) | **PostgreSQL** | `DATABASE_URL=postgresql://user:password@host:5432/db` (Render's connection string, pasted as is) — turned into JDBC settings at start-up by `DatabaseUrl.java` |
| Your laptop | MySQL | no `DATABASE_URL`; `MYSQL_URL` / `MYSQL_USER` / `MYSQL_PASSWORD` from `.env` |
| Quick demo | H2 file database | `-Dspring.profiles.active=local` (no setup) |

Tables are created automatically (`spring.jpa.hibernate.ddl-auto=update`). `PostgresTest` runs the server against a real PostgreSQL inside the tests (embedded-postgres), so every build checks it.

## Environment Variables

Copy `.env.example` to `.env` next to `pom.xml` (it is git-ignored — never commit it). Spring loads it automatically (`spring.config.import=optional:file:.env[.properties]`).

```env
# CodeRoof AI — developer Groq keys, comma-separated, tried in order
GROQ_API_KEYS=gsk_first_key,gsk_second_key
# llama-3.1-8b-instant was retired by Groq (Dec 2026)
GROQ_MODEL=openai/gpt-oss-20b
MYSQL_URL=jdbc:mysql://localhost:3306/coderoof?createDatabaseIfNotExist=true&useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC
MYSQL_USER=root
MYSQL_PASSWORD=
PORT=8080
SITE_URL=http://localhost:5173
PLAN_FREE_DAILY=50
PLAN_PRO_DAILY=1000
PLAN_TEAM_DAILY=5000
# Account emails (password reset, email check). Leave SMTP_HOST empty = no emails:
# "forgot password" answers 503 MAIL_NOT_CONFIGURED, sign-up still works.
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
MAIL_FROM=CodeRoof <no-reply@your-domain>
```

On the laptop (`local` profile) with no SMTP, the emails are **printed in the server log** (`MAIL_LOG_LINKS=true`), so every flow can be tried by copying the link from the log.

Check which models your key can use: `GET https://api.groq.com/openai/v1/models`. For `openai/gpt-oss-*` models the server sends `reasoning_effort: low` so the JSON answer is never cut off.

## Running Locally

The project needs **Java 21+**. If your default `java` is older (e.g. 17), point `JAVA_HOME` at a newer JDK first — the one bundled with Spring Tools works:

```powershell
$env:JAVA_HOME = "C:\Users\<you>\Documents\sts-5.1.1.RELEASE\plugins\org.eclipse.justj.openjdk.hotspot.jre.full.win32.x86_64_25.0.2.v20260203-1141\jre"
```

(Running from Spring Tools with *Run As → Spring Boot App* already uses that JDK.)

### With H2 (no MySQL required)

```bash
./mvnw spring-boot:run -Dspring-boot.run.profiles=local
```

On Windows PowerShell:

```powershell
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local"
```

The H2 database file is created in `./data/` (git-ignored). Check that the server is up and the keys are loaded:

```bash
curl http://localhost:8080/api/ai/status
# {"service":"CodeRoof AI","keys":"2 key(s): 2 ready, 0 resting, 0 invalid, model openai/gpt-oss-20b"}
```

### With MySQL

Ensure MySQL is running and configured in `.env` / environment variables, then:

```bash
./mvnw spring-boot:run
```

## Running Tests

```bash
./mvnw test
```

- `AccountsAndAiTest` — full HTTP flow on a random port with an in-memory database and a **fake Groq** (no real calls): sign up / log in, device sign-in, key fallback, daily limit → 429, mock upgrade, IDE sign-out, sign-in expiry, verdict parsing.
- `CodeRoofReportTest` — agreed-only PDF/DOCX.
- `CodeRoofApplicationTests` — context load; needs MySQL running (default profile).

Run only the tests that don't need MySQL:

```bash
./mvnw test -Dtest=AccountsAndAiTest,CodeRoofReportTest
```

## Related Repositories

- **IDE Extension:** https://github.com/Dev-Aryan-coder/CodeRoof.git
- **Web Frontend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_front.git
