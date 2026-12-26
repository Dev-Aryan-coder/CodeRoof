# CodeRoof — Master Specification & Architecture Guide

> **Last Updated:** 2026-12-21  
> **Primary Target (v1):** Antigravity IDE (extensible later to VS Code, Cursor, Windsurf, JetBrains, etc. via OpenVSX + MCP + thin editor adapters)  
> **v1 Persona:** Developers building projects with AI (vibe coders). Study/Research mode is v2.  
> **Core Differentiator:** Not just another raw chat archiver — CodeRoof maintains a timestamped **`AGREED` / `DISAGREED` / `OPEN` decision ledger** (plus `NEEDS_REVIEW` and `SUPERSEDED`), builds **agreed-only verbatim `.pdf` and `.docx` reports** with **zero AI tokens**, and (Pro) syncs current agreed decisions back into the IDE via **`decisions.md`**.

---

## 1. Project Locations & Paths

| Component | Local Path | GitHub Repository | Status |
|---|---|---|---|
| **Workspace Root** | `c:\Users\Aryan\Desktop\Nexolve` | — | Active |
| **Spring Boot Backend (Spring Tool Suite / Eclipse)** | `C:\Users\Aryan\Documents\workspace-spring-tools-for-eclipse-5.1.1.RELEASE\CodeRoof` | https://github.com/Dev-Aryan-coder/CodeRoof_web_backend.git | **Scaffolded & Ready** |
| **OpenVSX Extension (TypeScript)** | `c:\Users\Aryan\Desktop\Nexolve\coderoof-extension` | https://github.com/Dev-Aryan-coder/CodeRoof.git | **Folders Created** |
| **Antigravity Active Hooks & Skills** | `c:\Users\Aryan\Desktop\Nexolve\.agents\` (`hooks.json`, `skills/`) | — *(dev/runtime copy read by Antigravity IDE; packaged copies live in `coderoof-extension/hooks/` & `skills/`)* | **Planned next** |
| **React Frontend (Vite + Tailwind + shadcn/ui + Aceternity UI)** | `c:\Users\Aryan\Desktop\Nexolve\coderoof-frontend` | https://github.com/Dev-Aryan-coder/CodeRoof_web_front.git | **Folders Created** |
| **Master Spec (this file)** | `c:\Users\Aryan\Desktop\Nexolve\CODEROOF.md` | — | Active |

### Backend Folder Structure (Spring Tool Suite)
```text
C:\Users\Aryan\Documents\workspace-spring-tools-for-eclipse-5.1.1.RELEASE\CodeRoof\
├── pom.xml                                                 # Spring Boot 4.2.1, Java 21, OpenPDF 2.0.3, POI 6.0.1
├── .env.example                                            # Template for GROQ_API_KEY, MySQL creds, PORT
├── .gitignore                                              # Ignores .env, .env.*, /data/
├── mvnw / mvnw.cmd                                         # Maven Wrapper
└── src/
    ├── main/
    │   ├── java/com/example/CodeRoof/
    │   │   ├── CodeRoofApplication.java                    # @SpringBootApplication + @EnableAsync
    │   │   ├── config/
    │   │   │   └── CorsConfig.java                         # Allows local React frontend (localhost:5173)
    │   │   ├── controller/
    │   │   │   └── TurnController.java                     # REST API endpoints
    │   │   ├── dto/
    │   │   │   ├── request/                                # Folder created
    │   │   │   ├── response/                               # Folder created
    │   │   │   ├── SaveTurnRequest.java                    # POST /api/turns request body
    │   │   │   ├── UpdateStatusRequest.java                # PATCH /api/turns/{id}/status body
    │   │   │   └── SummaryResponse.java                    # GET /api/summary response
    │   │   ├── exception/                                  # Folder created (global handlers)
    │   │   ├── model/
    │   │   │   ├── Turn.java                               # JPA Entity -> MySQL `turns` table
    │   │   │   └── TurnStatus.java                         # Enum: AGREED, DISAGREED, OPEN (+ NEEDS_REVIEW, SUPERSEDED planned §12)
    │   │   ├── repository/
    │   │   │   └── TurnRepository.java                     # Spring Data JPA queries & counts
    │   │   └── service/
    │   │       ├── GroqClassifierService.java              # Keyword rules first; Groq only if opted in (Ollama planned §12.6)
    │   │       ├── PdfReportService.java                   # OpenPDF 2.0.3 agreed-only PDF builder
    │   │       ├── WordReportService.java                  # Apache POI 6.0.1 agreed-only DOCX builder
    │   │       └── TurnService.java                        # Fast save + @Async classification logic
    │   └── resources/
    │       ├── application.properties                      # Default MySQL + Groq + CORS config
    │       ├── application-local.properties                # H2 file DB profile for instant zero-setup demo
    │       └── schema.sql                                  # MySQL DDL for `coderoof.turns`
    └── test/java/com/example/CodeRoof/
        └── CodeRoofReportTest.java                         # Verifies PDF/DOCX contain ONLY AGREED items
```

### Extension Folder Structure (OpenVSX `.vsix`)
```text
c:\Users\Aryan\Desktop\Nexolve\coderoof-extension\
├── media/
├── src/
│   ├── config/
│   ├── services/
│   ├── ui/
│   ├── commands/
│   └── types/
├── hooks/                                                  # Antigravity hooks.json + hook.js
├── skills/
│   ├── connect_coderoof/
│   ├── report/
│   └── report_pdf/
└── test/
```

### Frontend Folder Structure (React + Vite + Tailwind + shadcn/ui + Aceternity UI)
> **Convention:** Every `.jsx` file has its own paired `.css` file alongside it.

```text
c:\Users\Aryan\Desktop\Nexolve\coderoof-frontend\
├── public/
└── src/
    ├── styles/                                             # globals.css (Tailwind + shadcn vars)
    ├── lib/                                                # utils.js (cn helper)
    ├── services/                                           # api.js
    ├── hooks/                                              # useTurns.js, useSummary.js
    ├── constants/                                          # plans.js (mock plans)
    ├── pages/
    │   ├── Dashboard/
    │   ├── Reports/
    │   ├── Plans/
    │   └── Settings/                                       # Custom Instructions + Privacy opt-out
    └── components/
        ├── layout/
        │   ├── Navbar/
        │   └── Sidebar/
        ├── features/
        │   ├── TurnList/
        │   ├── TurnCard/
        │   ├── AddTurnModal/
        │   ├── ReportButtons/
        │   ├── QuotaCard/
        │   ├── PrivacyNotice/
        │   └── StatusFilter/
        ├── ui/                                             # shadcn/ui (paired .jsx + .css)
        └── aceternity/                                     # Aceternity UI (paired .jsx + .css)
```

---

## 2. The Problem CodeRoof Solves

Users across IDEs use built-in AI chat for everything: coding, project architecture, debugging, testing, statistics, mathematics, science, and research. As conversations grow very long:

1. **Lost Decisions & Context-Window Amnesia**
   - Agreements, disagreements, corrections, feature requirements, methodologies, tech-stack choices, and algorithms get buried deep in chat history.
   - Because of context-window limits, the AI cannot reliably recall every earlier point, so previously discussed features get forgotten or skipped during implementation.
2. **Code Without Understanding & Excessive Boilerplate**
   - Beginners copy-paste AI-generated code for problem statements without understanding how it works.
   - During larger project builds, AI generates many files and heavy boilerplate instead of small, precise, reusable code. Users lose track of what was built, whether it is actually correct, whether it fakes/mocks behavior, and whether testing (unit, API, security, manual) was properly done.
3. **Study & Research Friction (Maths, Statistics, Science, Research)**
   - Students and researchers agree with some explanations, disagree with others, and get corrected by the AI over long sessions.
   - When they later forget a formula or explanation, they must scroll back through huge chats.
   - Asking AI to regenerate a summary PDF later often produces a *different* explanation that is harder to understand or accidentally drops exact formulas.
4. **Why Existing Tools Aren't Enough**
   - Existing tools (like `agent-session-router` or browser Markdown/PDF exporters) mostly **archive raw chat logs**.
   - **Memory tools** (like Memorix / Continuity) are designed primarily *for the AI* to read back, not for the *human* to review, understand, verify, and print agreed-only decisions verbatim.

---

## 3. Core Product Principles & Design Invariants

1. **Decision Ledger (`AGREED` / `DISAGREED` / `OPEN` + `NEEDS_REVIEW` / `SUPERSEDED`)**
   - Every captured exchange is stored with a timestamp, prompt, answer, status, classification source (`rules`, `ollama`, `groq`, `fallback`, `manual`, or `pending`), confidence, and topic.
   - **Key rule:** You cannot tell if an AI answer was agreed to from that turn alone. When the user's **next message** arrives, CodeRoof classifies the user's reaction against the **previous AI answer**.
   - **Silence ≠ agreement:** auto-labels apply only when `confidence ≥ 0.8`; otherwise the turn becomes `NEEDS_REVIEW`. A topic change leaves the turn `OPEN`, never `AGREED` (§12.1).
   - **Stale decisions:** a newer `AGREED` turn on the same `topic` marks the older one `SUPERSEDED`; reports show only the latest agreed answer per topic (§12.2).
   - **Manual override:** `/agree`, `/reject`, `/open` commands, an extension keybinding, and **✓ / ✗ / ○** dashboard buttons — the user always has final control.
2. **Verbatim Agreed Explanations (Never Rewritten by AI)**
   - Every explanation, code walkthrough, or solution marked `AGREED` is saved **word-for-word**.
   - When generating or updating `.pdf` or `.docx` reports, CodeRoof inserts those exact `AGREED` answers verbatim — so the AI never generates a confusing new explanation that contradicts what the user already understood.
3. **Zero AI Tokens for PDF & Word Export**
   - PDF (`.pdf`) is built using **OpenPDF (`2.0.3`)**.
   - Word (`.docx`) is built using **Apache POI (`poi-ooxml` `6.0.1`)**.
   - Updating a report is simple and free: add newly agreed turns to the database and rebuild the document.
   - *MVP note:* Code blocks render in monospace font (`Courier` / `Courier New`). Formulas print as plain text in MVP (do not promise LaTeX rendering in v1).
4. **Zero User Quota Burn for Background Tracking**
   - CodeRoof does **not** ask Antigravity's AI "did the user agree?" after every message (that would destroy the user's quota).
   - Instead, the Spring Boot backend classifies turns asynchronously with a **local-first chain**: deterministic rules → optional local **Ollama** model → **Groq** (`GROQ_MODEL`, default `llama-3.1-8b-instant`) **only if the user opts in** (§12.6).
   - CodeRoof never sells features that just spend the user's own quota. Paid value comes from Decision Sync, history and search (§12.5).
5. **Hooks First, Skills for Commands (No Unofficial SDK Hacks)**
   - **Primary capture path:** Official Antigravity **`hooks.json`** running `node ./coderoof/hook.js` (`PreInvocation` / `Stop`). Receives `lastUserInput` and `transcriptPath` directly from Antigravity with **0 user quota spent**. The hook returns fast (under 10s timeout) and writes any errors to `.coderoof/hook.log`.
   - **No unofficial SDKs:** We avoid fragile third-party scraping/SDK hacks that can break on Antigravity updates.
   - **Skills:** Used **only** for explicit `/` commands (`/connect_coderoof`, `/report`, `/report_pdf`), with short descriptions to keep the shared skill-description token budget small.
6. **Renamed Concept: "Custom Instructions" (Never "Prompt Injection")**
   - Users can configure custom instructions / templates so CodeRoof guides how responses are structured. Always label this **Custom Instructions** in UI, code, and docs.
7. **Privacy: Local by Default & Per-Project Opt-Out**
   - By default **nothing leaves the user's machine**: the backend runs on localhost (H2 profile) and classification uses rules or a local Ollama model.
   - **Groq is opt-in.** When enabled, CodeRoof sends only the user's reply + the first ~500 chars of the AI answer, with **code blocks replaced by placeholders** (`[code block: 42 lines, java]`) and **secrets redacted** (API keys, `.env` values, tokens).
   - A **"Data sent today"** dashboard panel shows exactly what was shared.
   - A **per-project `"recording": false` switch** (`.coderoof/config.json`) is checked by the hook immediately before sending any data.

---

## 4. Target User Modes (Long-Term Vision)

> Modes are a prompt template + report layout chosen in `.coderoof/config.json` (`"mode": "dev" | "study"`). **v1 ships Developer Mode only**; the ledger and reports are shared by all modes (§12.3).

### Mode 1: Developer Mode (v1)
- **Beginners:** Tracks problem statements (PRs), AI-generated code, and plain-English explanations. When the user agrees they understand an explanation, it is stored verbatim for revision and PDF/Word export.
- **Project Discussions:** Records agreed vs. disagreed decisions (tech stack, problem statement, methodology, algorithms, features, implementation plans) so nothing gets lost as chats grow.
- **Code Quality & Boilerplate:** Flags overly verbose boilerplate vs. small, precise, reusable code.
- **Hallucination / Fake-Code Checks (v2):** Combines deterministic checks (`TODO`, placeholders, empty stubs, mock data, real test runs) with AI review rather than relying solely on AI opinion.
- **Testing Tracker (v2):** Tracks what testing has been completed vs. pending (unit, API hitting, security, manual).

### Mode 2: Study & Research Mode (v2)
- **Maths, Statistics & Science:** Preserves problem statements, exact formulas (plain text in MVP, LaTeX rendering in v2), simple step-by-step explanations, and what the user agreed/disagreed with.
- **Research:** Logs hypotheses, agreed/rejected points, and places where the AI corrected the user's idea — eliminating endless scrolling through long research threads.

---

## 5. Complete Command Roadmap

### Free / Core Commands
| Command | Purpose | MVP Status |
|---|---|---|
| `/connect-coderoof` | Checks this project is connected and shows the recording status. | ✅ Skill (Phase 8) |
| `/report` | Prints a concise summary grouped by **Agreed / Disagreed (Corrected) / Open**. | ✅ Skill (Phase 8) |
| `/report-pdf` | Creates/updates the agreed-only `.pdf` report locally (0 AI tokens). | ✅ Skill (Phase 8) |
| `/report-word` | Creates/updates the agreed-only `.docx` report locally (0 AI tokens). | ✅ Skill (Phase 8) |
| `/agree` `[note]` | Manually marks the last AI answer `AGREED` (source = `manual`). | Not a chat command — `Ctrl+Alt+A`, popup, sidebar (0 tokens) |
| `/reject` `[note]` | Manually marks the last AI answer `DISAGREED` / corrected. | Not a chat command — `Ctrl+Alt+R`, Reject & Reply, sidebar (0 tokens) |
| `/open` `[note]` | Manually marks the last AI answer `OPEN`. | Not a chat command — `Ctrl+Alt+O`, sidebar (0 tokens) |
| `/codereview` | Reviews generated/modified code for reusability, precision, and low boilerplate. | ✅ Skill (Phase 12) |
| `/codereport` | Code-focused summary of files written, modified, and decisions agreed upon. | ✅ Skill (Phase 12) |
| `/codereport-pdf` / `/codereport-word` | All code answers (with status) → overall Code Report file (0 AI tokens). | ✅ Skill (Phase 12) |
| `/codeunderstand` | Simple explanation of generated code; every explanation goes verbatim into the Code Report with its status. (`/codehelper` alias dropped.) | ✅ Skill (Phase 12) |
| `/codetest` | Code quality / test readiness check, missing tests, smallest test cases. | ✅ Skill (Phase 12) |

### Pro Tier Features (see §12.5)
| Feature | Purpose |
|---|---|
| **Decision Sync** | Keeps `.agents/decisions.md` (or the IDE's rules file) updated with only current `AGREED` decisions so the IDE's AI stops forgetting agreed features. |
| Unlimited projects | Free tier is limited to 1 project. |
| Cross-session & cross-IDE history | One ledger across chats and IDE adapters. |
| Search | "What did we decide about auth?" over the ledger. |
| Topic history | Full `SUPERSEDED` chain per topic. |

### Codebase Commands — paid tier (Phase 13)
| Command | Purpose |
|---|---|
| `/codebase_review` | File-by-file review across large codebases. |
| `/codebase_understand` / `/codebase_helper` | Simple, vibe-coder-friendly summary for every file. |
| `/codebase_reportpdf` / `/codebase_reportword` | Codebase summaries + agreed decisions to `.pdf` / `.docx`. |
| `/codebase_test` | Untested paths and test gaps across the repository. |
| `/codebase_security` | Static security checks + AI review (**requires explicit opt-in before any code leaves the machine**). |

---

## 6. Final Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Java 21, Spring Boot `4.2.1`, Spring Web MVC, Spring Data JPA, Validation, Lombok |
| **Database** | MySQL (`coderoof.turns`) — plus H2 file DB profile (`local`) for instant zero-setup demos |
| **Classification AI** | Local-first chain: deterministic rules → optional **Ollama** (`llama3.2:3b` / `qwen2.5:3b`) → **CodeRoof AI** (developer's Groq keys on the server, `openai/gpt-oss-20b` via `GROQ_MODEL`, keys in git-ignored `.env`; users sign in, no API key); returns `{status, confidence, reason, topic}` |
| **IDE Capture** | Adapter interface → `POST /api/turns`. Adapter #1: Antigravity hooks; fallback transcript-file reader; Claude Code / Cursor adapters later (§12.4) |
| **PDF Export** | **OpenPDF `2.0.3`** (0 AI tokens, monospace `Courier` for code) |
| **Word Export** | **Apache POI `poi-ooxml` `6.0.1`** (0 AI tokens, monospace `Courier New` for code) |
| **Frontend Website** | ReactJS (Vite) — Notes list with status colors, **✓ / ✗ / ○** override buttons, PDF & Word download buttons, mock Plans & Quota card (no real payments), Privacy notice |
| **OpenVSX Extension** | TypeScript + VS Code Extension API (`@types/vscode`) + `esbuild`/`tsc` + `@vscode/vsce` + `ovsx` CLI (status-bar counter + 15-minute recap popup) |
| **Antigravity Capture** | Native **`hooks.json`** → `node ./coderoof/hook.js` (`PreInvocation` / `Stop`) |
| **Antigravity Commands** | Native Skills (`SKILL.md`) with short descriptions |

---

## 7. Backend REST API Reference

Base URL (local): `http://localhost:8080`

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Health check (`{"status":"ok","service":"coderoof-backend"}`) |
| `POST` | `/api/turns` | Saves a new turn (`sessionId`, `timestamp`, `prompt`, `answer`, optional `status`, optional `classifyPrevious`). Triggers `@Async` classification (rules → Ollama → opt-in Groq) on the **previous** `OPEN` turn using the new `prompt`. |
| `GET` | `/api/turns` | Lists turns chronologically. Optional query params: `?sessionId=...&status=AGREED\|DISAGREED\|OPEN`. |
| `PATCH` | `/api/turns/{id}/status` | Manually overrides a turn's status (`AGREED`, `DISAGREED`, `OPEN`), setting `classificationSource = "manual"`. |
| `DELETE` | `/api/turns/{id}` | Deletes a turn by ID. |
| `GET` | `/api/summary` | Returns counts (`total`, `agreed`, `disagreed`, `open`), mock plan/quota info (`userQuotaSpentByCodeRoof: 0`), and `latestRecap`. |
| `GET` | `/api/reports/pdf` | Generates & downloads `coderoof-agreed-report.pdf` (**ONLY `AGREED` answers verbatim, 0 AI tokens**). Optional `?sessionId=...`. |
| `GET` | `/api/reports/docx` | Generates & downloads `coderoof-agreed-report.docx` (**ONLY `AGREED` answers verbatim, 0 AI tokens**). Optional `?sessionId=...`. |

---

## 8. Database Schema (`coderoof.turns`)

```sql
CREATE DATABASE IF NOT EXISTS coderoof;
USE coderoof;

CREATE TABLE IF NOT EXISTS turns (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    session_id VARCHAR(120) NOT NULL DEFAULT 'default',
    turn_timestamp TIMESTAMP NOT NULL,
    prompt TEXT NOT NULL,
    answer TEXT NOT NULL,
    status VARCHAR(20) NOT NULL,                  -- AGREED | DISAGREED | OPEN (+ NEEDS_REVIEW | SUPERSEDED after migration)
    classification_source VARCHAR(20) NOT NULL,   -- rules | ollama | groq | fallback | manual | pending
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_turns_session_status (session_id, status),
    INDEX idx_turns_timestamp (turn_timestamp)
);

-- Planned migration (see §12.1 and §12.2)
ALTER TABLE turns
    ADD COLUMN confidence DECIMAL(3,2) NULL,          -- classifier confidence 0.00–1.00
    ADD COLUMN reason VARCHAR(255) NULL,              -- short classifier explanation
    ADD COLUMN topic VARCHAR(80) NULL,                -- e.g. database, auth-method, formula:std-dev
    ADD COLUMN superseded_by_id BIGINT NULL,          -- points to the newer AGREED turn on same topic
    ADD INDEX idx_turns_topic (session_id, topic);
-- status gains: NEEDS_REVIEW | SUPERSEDED
```

---

## 9. How to Run the Backend (Spring Tool Suite)

1. Open `C:\Users\Aryan\Documents\workspace-spring-tools-for-eclipse-5.1.1.RELEASE\CodeRoof` in Spring Tool Suite.
2. Right-click **`CodeRoof`** → **Maven → Update Project…** (downloads `openpdf:2.0.3` and `poi-ooxml:6.0.1`).
3. Copy `.env.example` → `.env` (gitignored). `GROQ_API_KEY` is **optional and opt-in** — without it CodeRoof classifies locally (rules / Ollama) and nothing leaves the machine.
4. Run **`CodeRoofReportTest`** as a JUnit Test to verify:
   - PDF contains **only** `AGREED` answers.
   - DOCX contains **only** `AGREED` answers.
   - Fallback classifier correctly sorts agree / disagree / open messages.
5. Run **`CodeRoofApplication`**:
   - **With MySQL:** ensure MySQL is running and set `MYSQL_PASSWORD` if required.
   - **Without MySQL (instant local demo):** run with argument `--spring.profiles.active=local` (uses H2 file DB in `./data/coderoof`).

---

## 10. Resolved Critique Checklist (From Review)

- [x] **Quota contradiction fixed:** Backend classifier (rules → Ollama → opt-in Groq) sorts turns (0 user Antigravity quota).
- [x] **PDF/Word zero-AI fixed:** OpenPDF (`2.0.3`) + Apache POI (`6.0.1`) build reports from saved text with 0 AI tokens.
- [x] **No unofficial SDKs:** Official `hooks.json` is the primary capture path; skills are only for `/` commands.
- [x] **Next-message classification:** Classifies the *previous* AI answer when the user's *next* message arrives, plus **✓ / ✗ / ○** manual backup buttons.
- [x] **Silent-safe fast hook:** Hook logs errors to `.coderoof/hook.log`, sends payload fast, and lets backend run `@Async` classification.
- [x] **Renamed "prompt injection":** Now called **Custom Instructions**.
- [x] **Clear differentiator:** Agreed/Disagreed/Open decision ledger + verbatim agreed-only reports (not raw chat archiving).
- [x] **Privacy & opt-out:** Local by default, Groq opt-in with code stripped + secrets redacted, per-project `"recording": false`.
- [x] **No real payments in MVP:** Mock Plans & Quota card only.

---

## 11. Today's Remaining MVP Checklist & Demo Flow

### Remaining To Build
- [x] **Hook test (20 min):** Create `.agents/hooks.json` + `coderoof/hook.js` (Windows-friendly Node script) to inspect exact `transcript.jsonl` layout on this machine, then wire it to `POST /api/turns`. *(Done in Phase 0 — wired to the local `.coderoof/inbox.jsonl` instead: chats never leave the PC.)*
- [x] **Skills:** `/connect_coderoof`, `/report`, `/report_pdf` (short descriptions). *(Now 16 detailed skills, hyphen names, e.g. `/connect-coderoof`, `/report-pdf`.)*
- [x] **OpenVSX Extension (TypeScript):** Status-bar counter (`CodeRoof: X agreed | Y open | Z review`) + 15-minute recap popup showing **"N answers need your review"**. *(Done in Phases 3 + 7; installed from the `.vsix`, OpenVSX publishing not done yet.)*
- [ ] **React Frontend (Vite):** Notes list with status colors, **✓ / ✗ / ○** buttons, PDF & Word download buttons, mock Plans & Quota card, Privacy Notice. *(Website exists with accounts, dashboard and mock Plans & Quota; deciding answers moved into the extension. The rest is tracked in the Web Track below, W1 + W3.)*

### Target Demo Flow
1. Connect chat with `/connect_coderoof`.
2. Chat about a project topic:
   - **Agree** with one AI answer.
   - **Reject / disagree** with another AI answer.
   - Leave one answer **open**.
3. Open the React dashboard and verify status colors (and manual override buttons).
4. Run `/report_pdf` (or click **Download PDF** / **Download Word**).
5. Open the generated document and confirm **only the `AGREED` answer** appears verbatim (0 AI tokens used).

---

## 12. Known Weak Areas & Solutions

> Product rating at review: ~8/10 as a hackathon/portfolio project, ~6/10 as a business. The fixes below target the gap.

### 12.1 Agreement inference is unreliable
**Problem:** Users rarely say "I agree" — they move on, change topic, or silently edit code. Silence ≠ agreement, so the ledger fills with false `AGREED`/`OPEN` labels.

**Solution — make the classifier honest + gather more evidence:**
- **Confidence score:** the classifier (Ollama or opt-in Groq) returns `{status, confidence, reason}`. Auto-apply `AGREED`/`DISAGREED` only when `confidence ≥ 0.8`; otherwise set status **`NEEDS_REVIEW`** (shown in its own dashboard list).
- **Strong-signal rules (deterministic, run before any model):**
  - Explicit yes / "works" / "perfect", or the next prompt *builds on* the answer ("now add login to that") → `AGREED`.
  - "no", "wrong", "instead", "actually", or a pasted error/stack trace → `DISAGREED`.
  - Complete topic change → stays `OPEN` (never auto-`AGREED`).
- **Code-as-evidence (extension):** if AI-generated code lands in workspace files and survives (file-save watcher) → strong `AGREED`; if reverted/rewritten → `DISAGREED`.
- **Cheap manual marking:** `/agree`, `/reject`, `/open` skills (optional note) + an extension keybinding. The 15-minute recap popup shows **"N answers need your review"** instead of a generic overview.
- **Measure accuracy:** track manual-override rate vs. auto-labels; use it to tune the classifier prompt.

### 12.2 Stale decisions
**Problem:** An answer agreed at minute 10 can be replaced at minute 40 ("actually let's use Postgres"). The agreed-only report then contains contradictions.

**Solution — topic linking + `SUPERSEDED` status:**
- During classification the model also extracts a short `topic` label (`database`, `auth-method`, `formula:std-dev`, …).
- When a new `AGREED` turn shares a topic with an older `AGREED` turn → mark the older one `SUPERSEDED` and set `superseded_by_id`.
- Reports show only the **latest agreed answer per topic**, with an optional "Decision History" appendix.
- Schema changes: see the planned migration in §8.

### 12.3 Scope too broad
**Problem:** Beginners, project discussion, maths/stats, research, codebase review, security and test gaps are each separate products — the pitch blurs.

**Solution — generic core, pluggable modes:**
- **v1 ships for one persona only: developers building projects with AI (vibe coders).** The ledger + reports are generic anyway.
- **Mode = prompt template + report layout**, selected in `.coderoof/config.json` (`"mode": "dev" | "study"`):
  - *Dev mode (v1):* topics such as tech-stack, feature, bug; code blocks.
  - *Study mode (v2):* topics such as problem, formula, step.
- `/codebase_*` and `/codetest` move to **v3 / maybe** — not built or pitched yet.

### 12.4 Platform risk
**Problem:** Antigravity-only is a small market, its hooks format may change, and IDE vendors are shipping native memory/plan features.

**Solution — thin adapters + differentiate on human-verified records:**
- **Capture adapter interface:** each IDE adapter only converts that IDE's transcript into the `POST /api/turns` payload. Antigravity hooks = adapter #1; Claude Code hooks / Cursor = #2, #3 — same backend.
- **Fallback adapter** that reads transcript files directly if hooks change.
- **Positioning:** IDE memory is *for the AI*; CodeRoof is a **human-readable, user-approved, cross-IDE** decision record. Writing `decisions.md` (§12.5) lets every IDE's AI benefit too.

### 12.5 Unclear monetization
**Problem:** Paid commands that burn the user's *own* quota give no reason to pay CodeRoof; beginners pay least.

**Solution — charge for what only CodeRoof provides:**

| Tier | Includes |
|---|---|
| **Free** | Ledger for 1 project, `/report`, PDF/Word export |
| **Pro** | **Decision Sync** (below), unlimited projects, cross-session & cross-IDE history, search ("what did we decide about auth?"), topic history |
| **Team (later)** | Shared decision ledger per repo — natural fit for PR reviews |

- **Decision Sync (killer feature):** CodeRoof keeps `.agents/decisions.md` (or the IDE's rules file) updated with only the *current* `AGREED` decisions, so the IDE's AI stops forgetting agreed features. This closes the loop on the original "AI forgets what we discussed" problem.
- **Dropped:** "paid commands that spend the user's own quota".

### 12.6 Privacy
**Problem:** Sending code to Groq deters professional developers, even with an opt-out.

**Solution — local by default:**
- **Local by default:** backend runs on localhost with the H2 profile (already exists).
- **Classifier chain:** rules/keyword → optional **local model via Ollama** (e.g. `llama3.2:3b`, `qwen2.5:3b`) → Groq **only when the user opts in**.
- **Minimize the Groq payload:** send the user's reply + first ~500 chars of the AI answer with code blocks replaced by placeholders (`[code block: 42 lines, java]`). Classification doesn't need the code.
- **Secret redaction:** regex-mask API keys, `.env` values and tokens before anything leaves the machine.
- **Transparency:** "Data sent today" panel in the dashboard.

### 12.7 Implementation Order
1. [ ] Confidence score + `NEEDS_REVIEW` + `/agree` `/reject` `/open` (fixes §12.1 — biggest win)
2. [ ] `topic` + `SUPERSEDED` (§12.2)
3. [ ] Decision Sync → write `.agents/decisions.md` (§12.5, also helps §12.4)
4. [ ] Code-stripped Groq payload + secret redaction + optional Ollama (§12.6)
5. [ ] Narrow README / pitch to the vibe-coder developer persona (§12.3)

---

## 13. Extension Build Plan (Extension-First, Standalone)

> **Goal:** a fully working CodeRoof extension that runs **locally** (installed from a `.vsix` file) with **no Spring Boot server, no Java, no account** — ready to **demo to judges**.  
> **Current target:** local testing + judges demo only. OpenVSX publishing and the live website connected to the extension come later (see "Later").  
> **Out of scope here:** pricing, tiers, payments, the React website.  
> **Architecture decision:** the extension owns capture, storage, classification, reports and UI. The Spring Boot backend + React site become an **optional sync layer later**, reusing the same `Turn` data format.  
> **Rule:** every phase ends with something you can run (F5) and a clear **Done when**. No phase starts until the previous one's Done-when passes.

### 13.0 Architecture

```text
Antigravity chat
   │  (official hooks: PreInvocation / Stop)
   ▼
.coderoof/bin/hook.js   ── append-only, no network, exits 0 in < 100 ms
   │
   ▼
.coderoof/inbox.jsonl   ── raw events (works even when the extension is closed)
   │  (FileSystemWatcher)
   ▼
Extension ─ Ingestor ──► Classifier chain ──► LedgerStore (.coderoof/ledger.json)
                │          rules → Ollama → Groq (opt-in)        │
                │                                               ├─► Status bar / Sidebar tree / Dashboard webview / Recap popup
                └─ filters CodeRoof commands, dedupes,          ├─► Reports: PDF · DOCX · Markdown (0 AI tokens)
                   pairs prompt ↔ answer                         └─► Decision Sync → .agents/decisions.md
```

**Why the hook only appends to a file:** it can never slow down or break the chat, needs no port, and no turn is lost if the extension is closed or crashes — the inbox is processed on next start.

**Why a `core/` with no `vscode` import:** the same code is bundled twice — into the extension and into a small CLI (`.coderoof/bin/coderoof.js`) that skills call (`/report_pdf`) and tests run directly.

### 13.1 Data Contract

```ts
type TurnStatus = 'AGREED' | 'DISAGREED' | 'OPEN' | 'NEEDS_REVIEW' | 'SUPERSEDED';
type Source     = 'rules' | 'ollama' | 'groq' | 'manual' | 'evidence' | 'pending';

interface Turn {
  id: string;                 // ulid
  sessionId: string;          // Antigravity conversation id (or hash of transcriptPath)
  seq: number;                // order inside the session
  timestamp: string;          // ISO
  prompt: string;             // user message (verbatim)
  answer: string;             // AI answer (verbatim — never rewritten)
  status: TurnStatus;
  source: Source;
  confidence: number | null;  // 0–1
  reason: string | null;      // short classifier explanation
  topic: string | null;       // e.g. "database", "auth-method"
  supersededById: string | null;
  supersedeSuggestion: string | null; // id of older turn this MAY replace (user confirms)
  note: string | null;        // user note from Agree/Reject/Open
  hash: string;               // sha1(sessionId + prompt + answer) for dedupe
}
```

Per-project files (all inside the user's workspace):

| File | Purpose |
|---|---|
| `.coderoof/config.json` | `recording`, `mode: "dev"`, classifier choice, decision-sync on/off |
| `.coderoof/inbox.jsonl` | raw hook events (append-only) |
| `.coderoof/pending.jsonl` | events that failed to ingest — retried on start |
| `.coderoof/ledger.json` | all turns (atomic write: tmp file + rename) |
| `.coderoof/summary.md` | always-current short summary (read by `/report` skill) |
| `.coderoof/sent-log.jsonl` | everything that left the machine (only if Groq is on) |
| `.coderoof/hook.log` | hook errors |
| `.agents/decisions.md` | current AGREED decisions, one per topic (Decision Sync) |
| `.agents/hooks.json` | installed by `CodeRoof: Connect` |

### 13.2 Extension Folder Structure

```text
coderoof-extension/
├── package.json                 # contributes: commands, keybindings, views, configuration
├── tsconfig.json
├── esbuild.mjs                  # 3 bundles: extension.js, cli.js, hook.js
├── .vscodeignore  .gitignore  LICENSE  README.md  CHANGELOG.md
├── media/                       # icon.png (128×128), sidebar icon, dashboard.css
├── hooks/hooks.json             # template copied into .agents/
├── skills/                      # connect_coderoof/, report/, report_pdf/, report_word/  (SKILL.md each)
├── src/
│   ├── core/                    # NO vscode import — shared by extension, CLI, tests
│   │   ├── types.ts
│   │   ├── config.ts            # read/write .coderoof/config.json
│   │   ├── store.ts             # LedgerStore (load, upsert, query, atomic save)
│   │   ├── ingest.ts            # inbox → turns: pair, dedupe, filter commands
│   │   ├── classifier/
│   │   │   ├── rules.ts
│   │   │   ├── ollama.ts
│   │   │   ├── groq.ts
│   │   │   └── chain.ts         # rules → ollama → groq + confidence gate
│   │   ├── sanitizer.ts         # strip code blocks, redact secrets, truncate
│   │   ├── topics.ts            # normalize topic labels, supersede suggestions
│   │   ├── reports/
│   │   │   ├── pdf.ts           # pdfkit
│   │   │   ├── docx.ts          # docx npm
│   │   │   └── markdown.ts      # summary.md + decisions.md
│   │   └── evidence.ts          # code-block ↔ file matching
│   ├── cli/coderoof.ts          # `coderoof report|pdf|docx|summary|status`
│   ├── hook/hook.ts             # tiny, dependency-free, append-only
│   └── extension/
│       ├── extension.ts         # activate / deactivate wiring
│       ├── services/            # inboxWatcher.ts, recapScheduler.ts, decisionSync.ts, evidenceWatcher.ts, secrets.ts
│       ├── ui/                  # statusBar.ts, ledgerTree.ts, dashboardPanel.ts, notifications.ts
│       ├── webview/             # dashboard.ts (vanilla TS) + dashboard.html template
│       └── commands/            # connect, markStatus, review, export, search, toggleRecording, syncDecisions
└── test/
    ├── core/                    # vitest unit tests
    └── integration/             # @vscode/test-electron smoke test
```

---

### Phase 0 — Hook Test & Data Contract (do this first, ~½ day)
**Why first:** everything depends on what Antigravity actually gives the hook. If the AI answer isn't available, the design changes.
- [x] Put a logger-only hook in `.agents/hooks.json` for `PreInvocation` and `Stop`; it dumps raw `stdin` JSON to `.coderoof/spike/*.json`.
- [x] Chat for a few turns (short answer, long answer with code, an error paste, a tool-using answer).
- [x] Record the answers to these questions in this file (§13.1 notes):
  - Does `Stop` (or the transcript) contain the **final AI answer text**? Where exactly?
  - Is there a stable **conversation/session id**? If not → use `sha1(transcriptPath)`.
  - `transcript.jsonl` line format: roles, tool calls, how to find "last user msg + last assistant msg".
  - Does the hook run with the workspace as `cwd`? Is `node` on PATH inside the hook (Windows)?
  - Workspace-level `.agents/hooks.json` vs user-level config — which one Antigravity reads.
- [x] Freeze the `Turn` interface (§13.1) based on findings.
- **Done when:** you have 3+ real captured payloads saved as test fixtures in `test/fixtures/` and a written answer to every question above.

#### ✅ Phase 0 Results (verified 2026-12-21, Antigravity IDE, Windows)
Fixtures saved in `coderoof-extension/test/fixtures/antigravity/` (`hook-PreInvocation.json`, `hook-PostInvocation.json`, `hook-Stop.json`, `transcript_full.jsonl`).

**1. `hooks.json` format (the nested `"hooks": [...]` form is REJECTED):**
```json
{
  "coderoof": {
    "enabled": true,
    "Stop": [ { "type": "command", "command": "node \"<abs path>/hook.js\"", "timeout": 10 } ]
  }
}
```
Bad format shows in `~/.gemini/antigravity/cli.log` as `command hook must specify 'command'`.

**2. Locations:** workspace `<project>/.agents/hooks.json` ✅ (re-read on **every message**, no reload needed). Global = `~/.gemini/config/hooks.json` (not used by CodeRoof).

**3. Hook stdin payload (all events):** `hookEventName`, `conversationId`, `rootConversationId`, `lastUserInput`, `transcriptPath`, `cwd`, `workspacePaths[]`, `modelName`, `artifactDirectoryPath`. `Pre/PostInvocation` add `invocationNum`, `initialNumSteps`. `Stop` adds `fullyIdle`, `terminationReason`, `error`, `executionNum`.
- **The AI answer is NOT in the payload** → read it from the transcript.
- Env var `ANTIGRAVITY_CONVERSATION_ID` is also set.

**4. Transcript** (`~/.gemini/antigravity/brain/<conversationId>/.system_generated/logs/transcript_full.jsonl`), one JSON per step:
- `{step_index, source, type, status, created_at, content, model?, input_tokens?, output_tokens?, cache_read_tokens?, tool_calls?}`
- User message: `source:"USER_EXPLICIT"`, `type:"USER_INPUT"`, text wrapped in `<USER_REQUEST>…</USER_REQUEST>` (+ `<ADDITIONAL_METADATA>`, `<USER_SETTINGS_CHANGE>` blocks to strip).
- AI answer: `source:"MODEL"`, `type:"PLANNER_RESPONSE"`. One user turn can have several (tool loop): ones with `tool_calls` and no `content` are tool steps; the **last `PLANNER_RESPONSE` with `content`** before the next `USER_INPUT` is the answer.
- Tool results: `type:"GENERIC"`.
- Contains the **whole conversation**, including messages sent before CodeRoof was enabled → catch-up is free.
- **Token counts per step** (`input_tokens`, `output_tokens`) → we can show real token usage per chat (original idea from CODEROOF.txt).

**5. Runtime:** hook `cwd` = the `.agents/` folder (use `payload.cwd` / `workspacePaths[0]` for the project root). `node` is on PATH. Logger ran in 16–29 ms.

**Design decisions from these results:**
- Use **only the `Stop` hook** (fires once per finished turn; `PreInvocation` fires per model call). Act when `fullyIdle: true`.
- Hook appends `{conversationId, transcriptPath, workspace, ts}` to `.coderoof/inbox.jsonl`; the extension reads the transcript from the last processed `step_index` → no answer text in the inbox, nothing duplicated.
- `Turn` gains `inputTokens` / `outputTokens` and `stepIndex` fields; `sessionId = conversationId`.

### Phase 1 — Scaffold & Tooling
- [x] `npm init`, TypeScript strict, esbuild with **3 entry points**: `extension.js` (external `vscode`), `cli.js`, `hook.js` (Node built-ins only).
- [x] `package.json`: `publisher`, `engines.vscode`, `activationEvents: ["workspaceContains:.coderoof/config.json", "onStartupFinished"]`, `main: dist/extension.js`. *(Final: `onStartupFinished` only — the extension also has to show "Connect" in projects that are not connected yet.)*
- [x] Scripts: `build`, `watch`, `test` (vitest), `test:int`, `package` (`vsce package`), `lint`. *(Final: `build`, `watch`, `typecheck` (strict tsc, used as the lint), `test`, `coverage`, `smoke` (full-editor test); packaging = the `vsce package` command in the README.)*
- [x] `.vscode/launch.json` for F5 debugging.
- [x] Empty `activate()` that logs to an **Output channel** `CodeRoof`.
- **Done when:** F5 opens an Extension Development Host, `CodeRoof` output channel shows "activated", `npm test` runs (0 tests OK).

### Phase 2 — Capture Pipeline (hook → inbox → ledger)
- [x] `src/hook/hook.ts`:
  - Reads stdin JSON, checks `.coderoof/config.json` → if `recording: false` exit 0 immediately.
  - Appends one line `{event, ts, sessionId, userInput?, answer?, transcriptPath?}` to `.coderoof/inbox.jsonl`.
  - Any error → one line in `.coderoof/hook.log`; **always exit 0**; no network; target < 100 ms.
- [x] `core/ingest.ts`:
  - Pairs `PreInvocation(userInput)` + `Stop(answer)` into one `Turn` (fallback: read transcript tail).
  - **Filters CodeRoof's own commands** (`/connect_coderoof`, `/report*`) so they never become turns or "next messages".
  - Dedupes by `hash`; keeps a read offset so the inbox is processed exactly once.
  - Bad lines → `pending.jsonl`, retried on next start.
- [x] `core/store.ts`: load/save `ledger.json` atomically, `upsert`, `latest(sessionId)`, `byStatus`, `search(q)`.
- [x] `extension/services/inboxWatcher.ts`: FileSystemWatcher on `inbox.jsonl` + full catch-up on activate.
- [x] `commands/connect.ts` → **`CodeRoof: Connect Project`**: creates `.coderoof/config.json`, copies `hook.js`/`cli.js` into `.coderoof/bin/`, merges (never overwrites) `.agents/hooks.json`, adds `.coderoof/` to `.gitignore` (asks first).
- [x] Unit tests using Phase 0 fixtures: pairing, dedupe, command filtering, `recording:false`.
- **Done when:** after Connect, chatting in Antigravity creates turns in `ledger.json` with status `OPEN`/`pending`; closing the extension, chatting, reopening → turns are caught up; chat speed is unchanged.

#### ✅ Phase 1 + 2 Status (2026-12-21) — DONE, verified live in Antigravity
Live test (F5 → Extension Development Host → `C:\Users\Aryan\Desktop\coderoof-demo`): Connect Project installed the hook; 2 chat messages were captured within ~1 s each, verbatim, with token counts; no `hook.log` errors. Root `.vscode/launch.json` in Nexolve launches the dev host on the demo project (Antigravity can't open the same folder in two windows).
Built as adjusted by Phase 0 results:
- **Scaffold:** `package.json` (engine `^1.100.0`; Antigravity = VS Code 1.107), `tsconfig.json` (strict), `esbuild.mjs` (bundles `dist/extension.js` + `dist/hook.js`; `cli.js` comes in Phase 5), `.vscode/launch.json`, vitest.
- **Hook** (`src/hook/hook.ts` + `hookCore.ts`): `Stop` event only; appends `{v, event, conversationId, transcriptPath, fullyIdle, ts}` to `.coderoof/inbox.jsonl`; honours `recording:false`; errors → `hook.log`; always exits 0.
- **Ingest** (`src/core/transcript.ts`, `ingest.ts`): reads the transcript from a per-conversation cursor; turn id = `conversationId:stepIndex` (no duplicates); last text `PLANNER_RESPONSE` = answer; refreshes the answer if the AI was still working but never touches status; filters CodeRoof commands; only reads files named `transcript_full.jsonl`; bad inbox lines → `pending.jsonl`; waits for partial lines.
- **Store** (`src/core/store.ts`): atomic `ledger.json`; corrupted file is kept as `ledger.json.corrupt-*` and a fresh ledger starts.
- **Connect** (`src/core/install.ts`): creates `.coderoof/config.json`, copies hook to `.coderoof/bin/hook.js`, merges `.agents/hooks.json` (keeps other hooks, removes old `coderoof-spike`, refuses to overwrite invalid JSON), offers `.gitignore` entry.
- **Extension:** commands `CodeRoof: Connect Project`, `CodeRoof: Sync Chats Now`, `CodeRoof: Show Logs`; `InboxWatcher` = file watcher + 5 s poll + catch-up on start.
- **Tests:** 27 passing (transcript parsing on the real fixture, ingest dedupe/catch-up/updates/filters/corruption, hook + connect, built `dist/hook.js` run end-to-end). Also verified against the live Antigravity transcript: 6/6 turns captured verbatim with token counts.
- Deferred: `search(q)` → Phase 7, `cli.js` → Phase 5.

### Phase 3 — Ledger & Manual Control (fully usable without any AI)
- [x] Commands + keybindings (zero tokens):
  - `CodeRoof: Agree with Last Answer` — `Ctrl+Alt+A`
  - `CodeRoof: Reject Last Answer` — `Ctrl+Alt+R`
  - `CodeRoof: Mark Last Answer Open` — `Ctrl+Alt+O`
  - each optionally asks for a short note (setting `coderoof.askForNote`).
- [x] `CodeRoof: Review Queue` — QuickPick over `NEEDS_REVIEW` turns (preview prompt/answer, pick ✓ / ✗ / ○).
- [x] `ui/statusBar.ts`: `CodeRoof: 5✓ 2✗ 3○ 4?` · `Paused` · `Not connected`; click → Review Queue.
- [x] `ui/ledgerTree.ts`: sidebar view grouped **Needs Review / Agreed / Disagreed / Open / Superseded**; context menu Agree / Reject / Open / Copy answer / Delete.
- [x] `CodeRoof: Pause / Resume Recording` (flips `recording` in config).
- **Done when:** you can run a whole session marking answers only with keybindings and see correct counts in the status bar and sidebar.

#### ✅ Phase 3 Status (2026-12-21) — DONE, verified live (sidebar, status bar, Agree/Reject shortcuts)
- **Commands (0 tokens):** `CodeRoof: Agree` (`Ctrl+Alt+A`), `Reject` (`Ctrl+Alt+R`), `Mark Open` (`Ctrl+Alt+O`) act on the latest answer, or on the clicked sidebar item; `Review Queue` (Needs Review first, then Open; decide several in a row); `View Full Answer`; `Copy Answer`; `Add / Edit Note`; `Delete from CodeRoof` (confirm dialog; never re-imported); `Pause / Resume Recording`.
- **Setting:** `coderoof.askForNote` (default off) asks for an optional note on Agree/Reject/Open.
- **Status bar:** `✓ ✗ ○ ?` counts → click opens Review Queue; `Paused` (warning colour) → click resumes; `Connect` when not connected.
- **Sidebar:** CodeRoof activity-bar icon → "Decisions" view grouped Needs Review / Open / Agreed / Disagreed (/ Superseded when used); inline ✓ ✗ ○ buttons; right-click menu; click opens a read-only Markdown view of the turn (answer verbatim, tokens, note); welcome view with **Connect Project** button.
- **Architecture:** one shared `LedgerService` per window (watcher, commands, sidebar, status bar all use it → no lost writes). Manual status sets `source: "manual"` and is never overwritten by ingest.
- **Tests:** 35 passing (+8: counts, manual status survives re-ingest, notes, review-queue order, deleted turns never re-imported).
- **Bug fixed (found in live test):** messages sent while paused were captured after Resume, because they stay in Antigravity's transcript. Fix: the ledger stores pause periods (`pauses: [{from, to}]`); ingest skips any message whose time falls inside one. 37 tests passing.
- **Capture notification (added on request):** every live capture shows `CodeRoof saved — You: "…" → AI: "…"` with **✓ Agree / ✗ Reject / View** buttons (works even while focus is in the chat box). Several at once → one summary (`Review` / `Show Decisions`). No popups for startup catch-up or manual sync. Setting `coderoof.notifyOnCapture` (default on).
- **Reply text box (added on request):** after **✗ Reject** in the popup, a text box opens (✓ Agree saves instantly, no box — changed after live feedback). Sidebar right-click **"Reject & Reply…"** (`coderoof.rejectAndReply`) always opens the same box — for when the popup was closed. The text is saved as a **note** on the answer **and sent to the Antigravity chat** as the user's next message (setting `coderoof.replyAction`: `both` (default) / `note` / `chat`). Esc skips the text; the decision still counts. **Sending:** Antigravity's internal `antigravity.sendPromptToAgentPanel` was tried first, but the live test showed it runs without error and the message never reaches the chat (no transcript contained it). Final approach: the reply is copied to the clipboard and the chat input is focused (`antigravity.toggleChatFocus`); the user presses **Ctrl+V, Enter**. Reliable, and no risk of double-sending if Antigravity changes. Shortcuts / sidebar / Review Queue show the same box only when `coderoof.askForNote` is on (keeps them one-keystroke).

### Phase 4 — Classifier Chain & Privacy Sanitizer
- [x] `classifier/rules.ts` (instant, 0 AI) — runs on the **previous** turn when the next user message arrives:
  - explicit yes / "works" / "perfect" / next prompt builds on the answer → `AGREED` (0.9)
  - "no" / "wrong" / "instead" / "actually" / pasted stack trace → `DISAGREED` (0.9)
  - otherwise → no decision (pass to model)
- [x] `classifier/ollama.ts`: `POST {baseUrl}/api/chat`, JSON-only prompt returning `{status, confidence, reason, topic}`; 5 s timeout; skip silently if Ollama isn't running. *(Built as `classifier/llm.ts`: one client for Ollama **and** LM Studio.)*
- [x] `classifier/groq.ts`: **off by default**; API key stored in VS Code **SecretStorage** (never in settings or files); only receives sanitized payload; each call appended to `sent-log.jsonl`. *(Built, then replaced in Phase 5b by **CodeRoof AI** — the developer's Groq keys on the server; users add no key.)*
- [x] `sanitizer.ts`: code blocks → `[code block: N lines, lang]`; regex-redact API keys, bearer tokens, `KEY=value` secrets, emails; truncate answer to ~500 chars.
- [x] `classifier/chain.ts`: rules → Ollama → Groq; apply result only if `confidence ≥ coderoof.confidenceThreshold` (default 0.8) else `NEEDS_REVIEW`; **manual status is never overwritten**.
- [x] Settings: `coderoof.classifier` (`rules` | `ollama` | `groq`), `coderoof.ollama.baseUrl`, `coderoof.ollama.model`, `coderoof.confidenceThreshold`; command `CodeRoof: Set Groq API Key`. *(Final names: `coderoof.classifier.mode`, `coderoof.classifier.confidenceThreshold`, `coderoof.local.baseUrl` / `.model`; the key command went away with CodeRoof AI.)*
- [x] Tests: sanitizer strips code & secrets; low confidence → `NEEDS_REVIEW`; manual never overwritten; Ollama down → no crash.
- **Done when:** with Ollama running, most turns get auto-labels; with nothing running, turns still flow (rules + review queue); `sent-log.jsonl` stays empty unless Groq is enabled.

#### ✅ Phase 4 Status (2026-12-21) — complete; local AI live-tested with Ollama `qwen2.5:1.5b`
> **Live test (Ollama 0.40.25, `qwen2.5:1.5b`, 8 GB RAM):** first call 29 s (model load), then ~2–3 s. The 1.5b model is **over-confident**: it said AGREED 95–100% to plain questions ("how do I connect mysql?", "what about emojis?") — a better prompt with examples did not fix it. **Safety net added** (`guardAgreement` in `chain.ts`, applies to every AI incl. CodeRoof AI): if the reply is a question and the rules saw no agreement, an AI's AGREED is capped at 50% → **Needs Review**. Result on the same messages: thanks → AGREED (rules), "breaks emojis" → Needs Review, both questions → Needs Review, "now make it…" → AGREED (rules), "use this in my login form" → AGREED (AI). Nothing wrong reaches the agreed-only report. Recommendation: `qwen2.5:3b` (≈1.9 GB) for better local accuracy on 8 GB PCs. Tests: 94.
> **Update (Phase 5b):** the user-key Groq option below was replaced by **CodeRoof AI** (developer's Groq keys on the server, user signs in). The key-pool logic moved to the server (`GroqKeyPool.java`). Answers that wait for the AI (limit / offline / busy) are now retried every 10 minutes and right after the daily limit resets.
**Design change from review:** a local AI must stay optional (old / low-RAM PCs). Three levels, picked with **`CodeRoof: Choose Auto-Labelling…`** (shows the PC's RAM and recommends Rules only under 8 GB):
1. **Rules only** — `src/core/classifier/rules.ts`. Instant, no AI. Pasted errors/stack traces, "no / wrong / instead / doesn't work / explain simpler" → DISAGREED (0.85–0.9); "thanks / works / got it", or building on it ("now add …") → AGREED (0.8–0.9). Disagreement wins over agreement words. Unclear (e.g. a new question) → no opinion.
2. **Local AI** — one OpenAI-compatible client (`src/core/classifier/llm.ts`) for **LM Studio (`http://localhost:1234/v1`) and Ollama (`http://localhost:11434/v1`)**; empty model setting = first chat model listed (embedding models skipped); tolerant JSON parsing (code fences, `<think>` blocks, `%` confidence).
3. **Groq** — same client; **off by default**; key in VS Code **SecretStorage** (`CodeRoof: Set Groq API Key…`); every call is logged to `.coderoof/sent-log.jsonl`.
- **Auto mode** (default): rules → local AI if reachable (checked, cached 60 s) → Groq if enabled + key → nothing. Never fails.
- **Sanitizer** (`src/core/sanitizer.ts`), applied to every model prompt: code blocks → `[code block: N lines, lang]`; secrets (OpenAI/Groq/Google/AWS/GitHub/Slack keys, JWTs, private keys, Bearer, `password=`/`token:`, `user:pass@` URLs, emails, long hex) masked; answer cut to 500 chars, reply to 300.
- **Outcome rules** (`chain.ts`): AGREED/DISAGREED only if confidence ≥ `coderoof.classifier.confidenceThreshold` (0.8); an AI model that is unsure → **NEEDS_REVIEW**; nobody had an opinion → stays **OPEN** (marked as tried, no endless retries). **Manual decisions are never overwritten.** Model topic label is stored in `topic` (used in Phase 6).
- **When it runs:** whenever the ledger changes (new capture / status change), every still-undecided answer that now has a follow-up message is judged; max 20 model calls per run. Auto-labels show in the log + a 5 s status-bar message.
- **Commands:** Choose Auto-Labelling…, Test Auto-Labelling (shows the active level, runs a sample through the local AI with timing), Set / Remove Groq API Key. Status-bar tooltip shows the active level. `Source` value `ollama` renamed to `local`.
- **Tests:** 70 passing (+33: rule phrases, sanitizer & secret redaction, prompt contains no code/secrets, model-reply parsing, fake-server client incl. server down, chain fallbacks, real-fixture rules run, Needs Review, manual never overwritten).
- **Not yet live-tested:** local AI (LM Studio is installed but has no model downloaded and the server is off; this PC has 8 GB RAM).
- **Groq key fallback (added on request):** several Groq keys, stored as one JSON array in SecretStorage (`coderoof.groqApiKeys`; old single key migrated automatically). `src/core/classifier/keyPool.ts`: keys tried in order; **429** → that key rests for `Retry-After` (default 60 s) and the next key is used; **401/403** → key skipped for the session; other errors (500, network) are not blamed on the key and don't burn other keys. If every key is resting, the answer stays pending and is retried on the next capture (never marked "no opinion" because of a rate limit). Commands: **Add Groq API Key…** (repeat for more; "Add Another Key" button), **Manage Groq API Keys…** (masked `gsk_…1234`, remove, move to first), **Remove All Groq API Keys**. Status tooltip / Test show e.g. `Groq (llama-3.1-8b-instant, cloud, 3 keys, 1 rate-limited)`; Test Auto-Labelling now also runs a sample through Groq and shows which key answered. 78 tests passing.

### Phase 5 — Reports (PDF · DOCX · Markdown, 0 AI tokens) + CLI
- [x] `reports/pdf.ts` (**pdfkit**; copy its font `data/` folder into `dist/` in the esbuild step):
  - Title, project, date range, counts.
  - **Only current `AGREED` turns, verbatim**, grouped by topic, in time order.
  - Code blocks in `Courier` on a light grey box; long lines wrap.
  - Optional appendix "Decision History" (superseded) and "Still Open / Needs Review" list (titles only).
- [x] `reports/docx.ts` (**docx** npm): same structure, `Courier New` for code.
- [x] `reports/markdown.ts`: `summary.md` (counts + last 10 decisions) refreshed after every change.
- [x] Commands: `CodeRoof: Export PDF`, `Export Word`, `Export Markdown` → save to `coderoof-reports/` (setting) and offer "Open".
- [x] `cli/coderoof.ts`: `coderoof summary | pdf | docx | status` using the same `core/` code.
- [x] Tests: report contains AGREED text verbatim and **no** DISAGREED / OPEN / NEEDS_REVIEW / SUPERSEDED text.
- **Done when:** exported PDF and DOCX open correctly in a viewer and pass the "agreed-only, verbatim" test; `node .coderoof/bin/coderoof.js pdf` produces the same PDF.

#### ✅ Phase 5 Status (2026-12-21) — code complete, real PDF verified; awaiting live F5 click-through
- **Libraries:** `pdfkit` 0.15.2, `docx` 9.18.0 (bundled by esbuild; pdfkit's font metrics copied to `dist/data/`). PDF uses system Arial/Consolas (Windows; macOS/Linux equivalents) for full Unicode, else the PDF standard fonts. Emoji are dropped in the PDF (no emoji font).
- **Content** (`src/core/reports/model.ts`): only `AGREED` answers, verbatim, grouped by topic (`General` until Phase 6 adds topics), in time order, with the user's note highlighted; summary counts; appendix "Not in this report yet" = titles of Open / Needs Review only. DISAGREED / OPEN / NEEDS_REVIEW / SUPERSEDED answer text never appears.
- **Styling** (`markdown.ts`): headings, paragraphs, bullet/numbered lists, quotes, rules, fenced code (grey box, monospace, language label, splits across pages), Markdown tables (monospace), **bold** / *italic* / `code` / links. Words stay verbatim — Markdown only controls the look.
- **Files** (`export.ts`): `coderoof-reports/CodeRoof-Report.pdf|docx|md` — the **same file is updated** on every export (the original "update the PDF as new things are agreed" idea); if the old file is locked open in a viewer, a dated copy is written instead. Setting `coderoof.reports.outputDir`.
- **Commands:** Export Report… (picker; also a PDF button at the top of the sidebar), Export PDF / Word / Markdown Report → "Open" (default viewer) / "Show in Folder".
- **CLI** (`dist/cli.js`): `node cli.js summary|pdf|docx|md [projectRoot]` — same core code; will be installed into projects for chat slash commands in Phase 8.
- **Verified on real data:** generated from `coderoof-demo` → 1-page PDF with the 2 agreed answers, note box, open titles in the appendix, page footer. Two bugs found and fixed from that PDF: bold text containing `code` showed backticks; the ✓ glyph is missing in Arial (removed).
- **Tests:** 88 passing (+10: agreed-only rule incl. superseded, verbatim, topic grouping, titles-only appendix, Markdown reader, bold+code bug, real PDF/DOCX bytes, empty report, same-file update).
- **Completed (2026-12-21):** CLI is installed into every connected project as **`.coderoof/bin/coderoof.js`** (+ `bin/data/` font metrics) on connect and on every start (hook copy refreshed too); it finds its own project, so `node .coderoof/bin/coderoof.js pdf` works from anywhere. New `status` command. **`.coderoof/summary.md`** (counts + last 10 decisions, no answer text) is rewritten after every ledger change and by `coderoof.js summary`. Reports now have a **Decision history** appendix (titles of replaced/SUPERSEDED decisions only) in PDF, Word and Markdown. Verified on `coderoof-demo`. Extension packaged: `coderoof-extension/coderoof-0.0.1.vsix` (864 KB).

### Phase 5b — Accounts & CodeRoof AI (server-side Groq, plans, website)
Decision: the **developer** owns the Groq keys (on the Spring Boot server). Users never add an API key — they sign in with a CodeRoof account, get a free daily allowance of CodeRoof AI labels, and pay (mock for the demo) for more. Rules and local AI stay free and unlimited.

#### ✅ Phase 5b Status (2026-12-21) — code complete & tested end-to-end locally; real Groq call needs keys in `.env`
- **Server** (`CodeRoof` Spring Boot, new packages `account/`, `ai/`, `web/`):
  - Accounts: `users`, `api_tokens` (only SHA-256 of tokens stored), `device_logins`, `usage_days`. Passwords: PBKDF2-SHA256, 210k iterations (JDK built-in, no extra library).
  - Auth: `POST /api/auth/signup|login|logout`, `Authorization: Bearer cr_…` checked by `AuthInterceptor`.
  - IDE sign-in = **device-code flow** (works in any VS Code fork, no browser→IDE redirect): `POST /api/device/start` → code `ABCD-1234` + `verifyUrl` → user approves on the website (`/api/device/lookup|approve|deny`) → extension's `POST /api/device/poll` receives its token **once**.
  - `POST /api/classify {previousAnswer, nextMessage}` → `{status, confidence, reason, topic, usage}`. Same prompt as the extension's local AI. Server caps text length (600/400 chars).
  - Groq key list: `GROQ_API_KEYS=k1,k2,…` in `.env` (`spring.config.import=optional:file:.env`). `GroqKeyPool`: 429 → key rests Retry-After (default 60 s) → next key; 401/403 → key marked invalid; 5xx/network → next key.
  - Plans (`Plan` enum, limits overridable in properties): Free 50/day, Pro 1,000/day (₹199 mock), Team 5,000/day (₹499 mock). Usage reserved before Groq is called and **refunded if Groq fails** (users never pay for our outage). Limit → `429 LIMIT_REACHED` + `upgradeUrl`. `POST /api/plans/change` = mock checkout. `GET /api/me` = user, today's usage, 14-day history, signed-in IDEs; `DELETE /api/me/tokens/{id}` signs an IDE out.
  - `application-local.properties`: `spring.sql.init.mode=never` (the MySQL-only `schema.sql` broke H2). Column `day` renamed `usage_date` (reserved word in H2).
  - Runs on Java 21+; tested with the JDK 25 bundled in STS (PC default is Java 17).
- **Extension:**
  - Removed the user Groq-key commands/settings (`setGroqKey`, `manageGroqKeys`, `clearGroqKey`, `groq.*`, `keyPool.ts`). Mode `groq` → `cloud` (old setting migrated by `normalizeMode`).
  - New `src/core/cloud/client.ts` (no vscode imports) and `src/extension/accountService.ts`: token in OS keychain (SecretStorage), account cached in globalState, tied to `coderoof.cloud.serverUrl`.
  - Commands: **Sign In to CodeRoof…** (opens website, copies the code, waits with a cancellable progress), **Sign Out of CodeRoof**, **Account & Usage…** (plan, today's usage, dashboard, upgrade, consent on/off, sign out). Picker option **CodeRoof AI (cloud)**.
  - One-time **consent** dialog listing exactly what is sent (500 chars of answer without code/secrets + 300 chars of the next message); logged to `.coderoof/sent-log.jsonl` as `coderoof-ai`.
  - **Limit reached** → one warning with *Upgrade* / *Use Local AI…*; rules keep labelling; answers rules can't decide stay pending until the reset (not dumped to Open). 401 → signed out + "Sign In" prompt. Server down / AI busy → retried later.
  - Settings: `coderoof.cloud.serverUrl` (default `http://localhost:8080`), `coderoof.cloud.websiteUrl` (default `http://localhost:5173`).
- **Website** (`coderoof-frontend`, React 18 + Vite 6, hash routes): Home, Sign up / Log in, Dashboard (today's quota bar, 14-day chart, signed-in IDEs with sign-out, privacy note), Plans (3 cards + **DEMO CHECKOUT — no real payment** modal), Connect (`#/connect?code=` approve/deny; asks to log in first and returns). API URL: `VITE_API_URL` (default `http://localhost:8080`). Light + dark theme.
- **Tests:** server 5 (full HTTP flow: signup/login/duplicate/wrong password, 401s, device flow incl. one-time token, Groq key fallback with a fake Groq, resting key skipped, free limit → 429 without calling Groq, mock upgrade, `/api/me`, IDE sign-out; key pool rest/recover; verdict parsing + length cap) + existing report test. Extension 87 (−8 key-pool tests, +7 cloud client: payload cleaning, ok/limit/401/503/network, mode migration).
- **Verified live:** server + website running; signed up in the browser → dashboard; the extension's real `CloudClient` started a sign-in → approved on the Connect page → token received → classify correctly answered "not set up (no GROQ_API_KEYS)" and was **not counted** (0/50); Plans demo checkout shown.
- **Completed (2026-12-21):** sign-ins expire when unused (website 30 days, IDE 180 days); extension retries waiting answers every 10 min and right after the daily limit resets. Tests: server 6, extension 92.
- **Left for the live website (later):** password reset / email verification, real payments, multi-instance-safe usage counting, protecting the older `/api/turns` endpoints (unauthenticated, from the first web prototype).

### Phase 6 — Topics, Supersede Suggestions & Decision Sync ✅ (code done — check it in Antigravity with F5)
- [x] `core/topics.ts` (0 AI): topic = the user's (manual, never overwritten) › the AI labeller's › a **0-token guess** from the message (known subjects only: database, authentication, styling, testing, deployment, state-management, frontend/backend framework, payments, package-manager, validation, error-handling, caching, logging, api-design). Any label is normalised onto those subjects (`"Postgres vs MySQL"` → `database`, `db` → `database`) so AI and guessed topics match. Decision subjects win over grouping ones ("move the logs db to postgres" → database). Old ledgers get topics on load.
- [x] **Supersede suggestions — never automatic.** When an answer is AGREED on a *choice* topic (database, auth, framework… or any AI/user label) and an older AGREED answer has the same topic, the new one gets `supersedeSuggestion`. Grouping topics (api-design, logging, validation…) never suggest. Code commands and small talk never suggest. Answers:
  - **Yes, the new answer replaces it** → older answer `SUPERSEDED` + `supersededById` (out of the report and the decisions file, listed as replaced).
  - **No, keep both** → stored in `keptWith`, never asked again for that pair.
  - Setting a superseded answer back by hand clears the link.
  Shown in the dashboard's **To decide** view (box with both prompts + "See the old answer"), the **Review Queue** (asked first), the Menu's *Decide now* count and the recap ("1 may replace an older decision").
- [x] **Topic edit:** topic tag on every answer in the dashboard (click to change), right-click → **Set Topic…** in the sidebar, `CodeRoof: Set Topic…`. Empty = no topic (not guessed again).
- [x] **Decision Sync** (`extension/decisionSync.ts`, setting `coderoof.decisionSync.enabled`, default on): writes `.agents/rules/coderoof-decisions.md` — an Antigravity **always-on rule**, so the agent sees it in every new chat (plain `.agents/decisions.md` would not be loaded by itself). Content: current AGREED decisions only, grouped `## Topic`, one line each = first real sentence of the answer (skips "Sure! Here's…" and code) + the question + date + the user's note; instructions to follow them and to ask before going against one. Max 40 decisions (newest) to keep each chat's cost small. Debounced 2 s, written only when it changes, removed when nothing is agreed, never overwrites a file without CodeRoof's header. `CodeRoof: Open Decisions File`, Menu → *Decisions the AI follows*, dashboard Overview link.
- [x] Tests: `topics.test.ts` (guessing, normalising, suggestion rules, yes / keep both / undo, user topic wins, dashboard + recap, decisions file content / cap / write-remove-skip). **147 tests pass.**
- **Done when:** changing your mind on a topic produces a supersede suggestion; confirming it updates PDF, sidebar and the decisions file; Antigravity's agent follows the decisions in a new chat.

### Phase 7 — Dashboard Webview & 15-Minute Recap ✅ (code done — check it in Antigravity with F5)
- [x] `extension/dashboardPanel.ts` + `media/dashboard/{dashboard.css, dashboard.js}` (vanilla JS, no libraries, strict CSP with a nonce, theme-aware via VS Code CSS variables — looks right in dark and light themes):
  - Header: project, **Recording** pill (click = pause/resume), Sync, Code Report, **Export report**.
  - Search (`/` to focus) + filter chips with counts: All / Needs review / Open / Agreed / Disagreed / Replaced / Code.
  - Answer cards: status chip, prompt, time, "by rules / local AI / CodeRoof AI / you", confidence bar, the labeller's reason, model, code-command tag + files; answer rendered as Markdown (code blocks, lists, bold — escaped, links never navigate), clamped with **Show answer**; ✓ Agree / ✗ Disagree / ○ Open, inline **Note** editor, open in editor. 60 cards at a time (Show more); answers over 40 000 characters are cut in the panel only.
  - Side panels: **Overview** (agreed count, stacked status bar, legend, Review / Report / Code Report buttons, % decided) · **Auto-labelling** (mode + description, Change / Test) · **CodeRoof AI** (account, plan, labels used today bar) · **Privacy** ("Data sent today" from `sent-log.jsonl` with each request listed, pause/resume) · **Chat commands** (click = copy).
  - Webview → extension messages are whitelisted (status, note, view, copy, a fixed list of commands).
- [x] `extension/recapScheduler.ts` (setting `coderoof.recap.intervalMinutes`, default 15, 0 = off): only fires if something changed since the last recap (snapshot per project), never twice for the same change. Message e.g. "CodeRoof: 2 new answers · 1 agreed · 2 need your review" → **Review** (or **Open Dashboard**) / **Export PDF** / **Snooze 1h**. `CodeRoof: Show Recap Now` for the demo.
- [x] Entry points: **dashboard button** in the sidebar title, "Open Dashboard" in the connected welcome view, the **status bar** item now opens it, `CodeRoof: Open Dashboard`. Sidebar shows a one-line summary on top (✓ agreed · ✗ · ○ · ? to review · paused).
- [x] Tests: `dashboard.test.ts` (state order/counts/code count/answer cap, today's sent-log only, recap rules). 132 tests pass. Visual check: the real CSS/JS rendered in a browser with VS Code's dark theme colours and the demo project's ledger (`test/harness/dashboard.html`, dev-only); every button verified to send the right message.
- [x] **Less manual work for long chats** (added after first use):
  - Opens on **To decide** — only the answers the auto-labeller wasn't sure about. Empty → "All caught up ✓" (then *All answers*).
  - **Accept AI suggestions**: when a model leans Agree/Disagree but isn't sure, the answer stays *Needs review* with `suggestion` set; one button (with a confirm) or one chip per row accepts it. A manual decision clears the suggestion.
  - **Compact list mode** (default; Cards still available): one line per answer, click to expand.
  - **Grouped by day + chat** (chat named after its first real question); older days fold in the history views; search opens everything.
  - **Bulk select**: checkbox per answer and per chat group → *Agree all / Disagree all / Open all* in one save.
  - **Small talk hidden** ("hi", "thanks" with a short, code-free answer) — toggle to show; never listed in report appendices.
- [x] **Labelled navigation**: left nav in the dashboard (To decide · All · Agreed · Disagreed · Open · Replaced · Code answers · Export · Settings, with counts). The sidebar has a new **Menu** view (webview) with project status, counts, a **Decide now** button and named items for every action; the unclear icon-only buttons on the Decisions title bar were removed (still in "…" and the Command Palette).
- [x] **Responsive**: 3 columns (≥1180 px) → nav + answers with panels below → tab strip across the top (≤820 px) → two-line rows, stacked toolbar (≤560 px). No sideways scrolling at 400 px.
- [x] Tests: small-talk rules, chat names, suggestion set/clear/accept, appendix excludes small talk — **136 tests pass**.
- **Done when:** every action possible from the sidebar is also possible in the dashboard; recap appears only when there is something new.

### Phase 8 — Antigravity Skills (Slash Commands in Chat) ✅ (code done — live check in Antigravity chat pending)
> Skills are read by the AI agent, so they cost a **small** number of the user's tokens. Keep them tiny and let the CLI do the work. Marking answers stays on keybindings (0 tokens).
> **Names use hyphens** (Antigravity's rule: skill names are lowercase + hyphenated). Each `.agents/skills/<name>/SKILL.md` becomes `/<name>` in the chat box. The old underscore spellings are still filtered from the ledger.
- [x] `skills/connect-coderoof/SKILL.md` — runs `coderoof.js status` (connected → status; not connected → tells the user to run **CodeRoof: Connect Project**).
- [x] `skills/report/SKILL.md` — runs `node .coderoof/bin/coderoof.js summary` and prints its output as-is.
- [x] `skills/report-pdf/SKILL.md` / `report-word/SKILL.md` — run `coderoof.js pdf|docx`, print the file path.
- [x] `installSkills` copies `skills/` into `.agents/skills/` on connect **and on every start** (so updates reach the project). Merge: CodeRoof's own copies are marked `publisher: coderoof` and updated; a user's skill with the same name is never overwritten (logged in Show Logs).
- [x] Filter: `/connect-coderoof`, `/report`, `/report-pdf`, `/report-word` turns never become ledger entries (Antigravity stores slash commands as plain typed text — verified in real transcripts).
- [x] Tests: `skills.test.ts` (frontmatter, short descriptions, filtered, merge / no-overwrite / update) — 103 tests pass.
- [x] **Detailed skills** (Antigravity guide: description says *what + when*, body is a runbook): every SKILL.md has Purpose · When to use (and when not) · exact Steps with a check that each worked · fixed Answer format · Rules (no file edits for code commands, never print secrets) · *If something goes wrong* table (not connected / no Node / other error) · Example. Generated from `scripts/skills.py` so all 10 stay consistent; descriptions stay under 300 characters because they load in every chat.
- **Done when:** each `/command` works in Antigravity chat, prints the CLI output, and is filtered out of the ledger.

### Phase 9 — Code-as-Evidence ✅ (code done — check it in Antigravity with F5)
- [x] `core/evidence.ts`: meaningful code lines from an answer's fenced blocks (indentation/spacing ignored; braces, blank lines, `else {`, `...` placeholders skipped; `bash`/`powershell`/output blocks skipped — they are commands, not file content; `diff` blocks → only `+` lines). An answer needs ≥ 3 such lines.
- [x] **Found → Agreed:** when ≥ 60 % of those lines are in ONE project file that changed **after the question was asked**, the answer becomes ✓ Agreed, source `evidence` ("by your code"), reason *"Its code is in src/app.js (8 of 10 lines)"*. Only undecided answers (Open / To decide) from the last 24 h; never a decision the user made, never a code-command answer (`/codeunderstand` etc. quote the user's own files), never one whose next message leaned "disagree".
- [x] **The user's next message still wins:** if the code was found before the user replied, the classifier still reads the reply — a clear "that broke it" → Disagreed, "thanks" → stays Agreed, no clear reaction → the evidence stands.
- [x] **Removed → "Disagreed?":** if the code is taken out of that file again (or the file is deleted) within 30 minutes, the answer moves to *To decide* with *AI suggests: ✗ Disagree* and a notice with **Decide now** — never automatic.
- [x] `extension/evidenceWatcher.ts`: runs 1.5 s after a new answer is captured and after any file change in the project (user saves **and** the agent's own writes — a file watcher, not only `onDidSave`). No candidates → no file is read.
- [x] Limits: files ≤ 500 KB, at most 200 recently changed files per check; skips `node_modules`, `dist`, `build`, `.git`, dot-folders, lock files, `*.min.js` and secret files (`.env*`, keys). Setting **`coderoof.evidence.enabled`** (default on). 0 AI tokens, nothing leaves the PC.
- [x] Dashboard: ✓ *used in app.js* chip; green *"You used this answer: 4 of 4 of its code lines are in src/app.js"* box and amber *"Code removed"* box, both with **Open app.js** (opens only the recorded file). Answer viewer: *Decided by: your code — found in src/app.js*.
- [x] Tests: `test/core/evidence.test.ts` (14 tests, incl. end to end on real files).

### Phase 10 — Hardening & Tests ✅ (code done — do the 2-hour real session on the demo laptop)
- [x] Unit test coverage for all of `core/`: **95.9 % statements, 85.7 % branches** (`npm run coverage`, 172 tests).
- [x] Integration smoke test with `@vscode/test-electron` — `npm run smoke` (`test/smoke/`). Runs in the **installed Antigravity IDE** (no VS Code download; `CODEROOF_SMOKE_EDITOR=vscode` downloads VS Code 1.107 instead) with a throw-away profile on a fresh copy of `demo/todo-api`: extension activates · all 33 commands registered · Connect (config, hook, CLI, 16 skills) · Load Demo Data · Dashboard opens · Agree / Open via commands · PDF report · Code Report · Scan Codebase · Codebase Guide · `/codebase-security` CLI (no secret printed) · Pause/Resume · no error messages. Passed in Antigravity IDE 1.107.0 (13/13 steps, ~30 s). Retries once only if the editor closes before the tests start.
- [x] Edge cases (`test/core/hardening.test.ts`):
  - **Damaged `ledger.json`** → the previous good copy is kept as `ledger.json.bak` on every save; a damaged or missing ledger is restored from it (the damaged file is kept as `ledger.json.corrupt-<time>`), and the user gets a warning. A broken file never overwrites the backup. UTF-8 BOM accepted.
  - **Two windows on one project** → saves take a short lock file (`ledger.json.lock`, stale locks from crashes taken over after 10 s); if the other window saved meanwhile, both sets of changes are merged per answer (changed here wins, otherwise theirs; deletes stick; cursors/inbox offset take the max). Each window reloads the other's changes every 5 s. Tested with 3 processes × 40 saves at once → nothing lost.
  - **Huge answers** (360 KB) → classifier excerpt stays fast and ≤ 500 chars, dashboard gets a capped copy, reports stay word for word.
  - **Bad text** (control characters, broken surrogate halves from badly encoded transcripts) → removed/replaced before any report, so Word always opens the .docx.
  - **Windows paths with spaces/brackets** → the hook command is run through the shell from `My Project (v2)` in a test.
  - **No `node` on PATH** → checked on connect; the user is told live capture needs Node.js and that chats are still picked up from history on start and via *Sync chats*.
  - Windows `rename` retried on `EPERM/EBUSY` (antivirus / the other window reading the file); temp files are per-process.
- [x] Performance: 5,000 answers (13 MB ledger): **load 118 ms**, save 125 ms, topics 33 ms, dashboard 88 ms, report model 100 ms — JSON store kept, no `sql.js` needed.
- [x] Privacy check: a test blocks `fetch`/`http`/`https`/`net` and runs capture, rule labelling, all six report exports, code check, /codereport facts and the decisions file → **zero** connection attempts; a second test asserts every built-in address in `src/` and every URL setting default is `localhost`. CodeRoof AI is only called after sign-in + consent.
- [x] `CodeRoof: Show Logs` (now also prints the last 20 lines of `.coderoof/hook.log`) and `CodeRoof: Reset Project Data…` (modal confirm; moves ledger, backup, inbox, logs into `.coderoof/reset-<date>/` — nothing deleted, undo by moving back; settings and chat commands kept).
- **Done when:** all tests green on Windows ✅; a 2-hour real session shows no errors in `hook.log` or the output channel (to do on the demo laptop).

### Phase 11 — Local Packaging & Judges Demo ✅ (code done — rehearse on the demo laptop)
> **No OpenVSX publishing yet.** The extension is installed locally from a `.vsix` file.
- [x] `README.md` (both copies): what it does, setup, Menu, dashboard, decisions, demo mode, chat commands, privacy, settings. *(Screenshots/GIF: take them on the demo laptop — not automated.)*
- [x] `CHANGELOG.md` → `0.1.0`; 128×128 icon (`media/icon.png`, roof + terminal); `version 0.1.0`, `publisher`, `categories` (AI, Chat, Other), `keywords` in `package.json`.
- [x] Build: `npm run build` then `npx @vscode/vsce package … -o coderoof-0.1.0.vsix`.
- [x] **Demo project:** `demo/todo-api/` ships inside the extension (Express todo API + a README of things to ask). **CodeRoof: Create Demo Project (todo API)…** copies it to a folder you pick, **connects it**, optionally fills it with demo answers, and opens it — setup on demo day is one click. Also offered in the not-connected sidebar and the Menu.
- [x] **Backup seed data:** `core/demoData.ts` — 13 answers, timed relative to "now": agreed / disagreed with a note / open / small talk, the **MySQL → Postgres** change of mind (becomes a replace question), 3 answers *to decide* with AI suggestions, a `/codeunderstand` (agreed) and a `/codereview`. **Load Demo Data** / **Remove Demo Data** (ids `demo:*`, real answers never touched; loading twice gives one fresh set). Works with no Wi-Fi, no Ollama, no AI.
- [x] **Judges script:** `DEMO.md` — day-before checklist, 7 timed steps (problem → connect → live chat → dashboard → reports → the AI remembers → privacy), a fallback for each failure, likely judge questions.
- [x] Tests: `demoData.test.ts` (covers every feature the script shows, load/remove/reload, fresh timestamps). **150 tests pass.**
- [ ] Rehearse the whole script on the **demo laptop** at least twice (only you can do this).
- **Done when:** the `.vsix` installs on the demo laptop and the full judges script runs end to end, with the seed-data fallback ready.

### Phase 12 — Code Commands (`/codereview`, `/codereport`, `/codeunderstand`, `/codetest`) ✅ (code done — live check in Antigravity chat pending)
> From the original idea: help a vibe coder understand and check the code the AI wrote. **Who does the AI work:** the IDE's own AI (the user's Antigravity quota), driven by a CodeRoof skill — exactly like the original "use the user's AI for heavy tasks". CodeRoof adds **0-token local checks** first so the AI's review is grounded in facts, and **records the result in the ledger like any answer**, so agree / reject works the same way.
- [x] `core/codecheck/` (0 AI, no network, ~0.6 s for 15 files): per file — lines, functions (brace/indent counting for TS/JS/Java/Kotlin/C#/Go/C/Python), longest function, deepest nesting, repeated blocks (≥ 6 lines), `TODO`/`FIXME`, unused-looking exports (JS/TS; entry points like `activate` ignored), matching test file, hard-coded secrets (line only — the value is never printed; key *names* like `'app.authToken'` are not flagged). CLI: `coderoof.js codecheck [files|folders…]` → Markdown table + findings, worst first. Limits: function > 50 lines, nesting > 4, file > 400 lines.
- [x] Which files? Named paths/folders → those. Nothing named → files changed in git (modified + new); no git → files saved in the last 24 h; newest first, max 15. Never: `node_modules`, `dist`, `.git`, `.coderoof`, …, files > 500 KB, and **never secret files** (`.env*`, `*.pem`, `*.key`, `id_rsa`, …) even when named. Paths outside the project are refused.
- [x] Skills (tiny; the AI gets the facts from the CLI and a fixed answer format; all say "do not edit files"):
  - `/codereview` — *Files · Summary · Problems (backed by codecheck numbers) · Smaller version · Risk*.
  - `/codeunderstand` — beginner explanation: *Files · What it does · Step by step (line groups) · How to run · Words to know*. (The `/codehelper` alias was dropped — every extra skill costs description tokens in every chat.)
  - `/codetest` — *Files · Ready to test? · Missing tests · Smallest test cases* (+ HTTP request examples for endpoints).
  - `/codereport` — runs `coderoof.js codereport` (0 AI: files touched + agreed / waiting code answers), AI adds a short overview.
- [x] Ledger: these commands are **kept** and tagged `kind` + `files` (from the typed paths and the answer's `**Files:**` line). Sidebar shows them with a code icon in the status colour. `/codereport-pdf` / `-word` are filtered (nothing to record).
- [x] Reports: code answers go into a separate, **overall Code Report** (`CodeRoof-Code-Report.pdf|docx|md`, 0 AI tokens, verbatim) grouped by file. *Changed after first use:* it is no longer agreed-only — every code answer is included with a status badge (**Agreed** / **Open — not decided yet** / **To decide**), so 10 code questions = 10 answers in the PDF; only answers you **disagreed** with (titles in *Left out — you disagreed*) and replaced ones (*Decision history*) are left out. `/codereport` lists the same answers with ✓ ○ ?. **Newest only:** the same command on the same files asked again (e.g. `/codeunderstand src/app.js` three times) prints only the newest answer; older ones are titles under *Earlier answers*, and the count box ignores them. **Outdated check:** if a file the answer is about was edited more than 2 minutes after the answer (or deleted), the answer gets an amber *Check: src/app.js changed after this answer — it may describe older code* (also `⚠ file changed since` in `/codereport`). Demo files are back-dated so the demo shows no false warning. **Dashboard follows the same rules:** older copies of a re-asked code answer are dimmed with *"You asked this again later"* + **Show the newer answer**, and leave *To decide*, the Review Queue, the Menu's count and *Accept AI suggestions*; the newest code answer gets a **⚠ File changed** chip and an amber *Check* box, refreshed when you save, create or delete one of its files; the main report leaves them out and says how many are in the Code Report. Chat: `/codereport-pdf`, `/codereport-word`. Editor: **"…" → Export Code Report…**.
- [x] Tests: `codecheck.test.ts` (metrics on TS/Python/Java fixtures, strings/comments ignored, duplicates, secrets, file picking incl. git mode + secret refusal, kind tagging, Code Report vs main report) + CLI end-to-end (`codecheck`, `codereport pdf|md`). **127 tests pass.** Live run on CodeRoof's own source found real issues (a 94-line `activate`, a copy-pasted block — fixed).
- **Done when:** `/codeunderstand src/x.ts` in Antigravity chat gives a beginner explanation, ✓ Agree puts it word-for-word in the Code Report PDF, and `/codereview` on a long AI-made file names concrete problems backed by `codecheck` numbers.

### Phase 13 — Codebase Commands (`/codebase-*`, CodeRoof Pro) ✅ (code done, IDE engine — shown to judges as a paid feature; live check in Antigravity chat pending)
> For big projects, file by file. **Cost control is the whole design:** local scan first (0 AI), cache by file hash so unchanged files are never analysed twice. Built engine: **the IDE's own AI** (user quota, via skills, in batches of 15). The **CodeRoof AI server engine** (credits) is not built yet — it needs the backend (Web Track W5).
- [x] `core/codebase/scan.ts`: `git ls-files` (respects `.gitignore`) or a folder walk; skips `node_modules`/`dist`/dot-folders, binaries (NUL byte), files > 200 KB and **never reads** `.env*`, keys, certificates. Writes `.coderoof/codebase/index.json` (path, language, size, lines, sha1 hash, imports, resolved project imports, top-level exports, test flag, main flag). Second scan reuses entries whose size + mtime are unchanged; reports `changed` / `removed`. Async with progress + stop (resumable — finished files are cached).
- [x] `core/codebase/map.ts` (0 AI): folder tree, entry points (package.json main/scripts, `main()`/`__main__`, app/server/index files, import-graph roots), most-used files, biggest files, who-uses-whom → `.coderoof/codebase/codebase-map.md`. Imports resolved for JS/TS (relative, `.js`→`.ts`, `@/`), Python (relative + absolute modules), Java/Kotlin packages, C/C++ includes.
- [x] Per-file summary (IDE AI): `/codebase-understand` prints the map + the next batch of up to 15 files without an up-to-date summary (entry points and most-used first). The AI answers with one `### <path>` paragraph per file; CodeRoof reads them out of the recorded answer into `.coderoof/codebase/summaries.json` with the file's hash (a file edited after the answer keeps no hash → asked again). The answer can be ✓ / ✗ like any other, **and each file's summary can be ✓ / ✗ on its own** in the dashboard (a box under the answer; a file's own verdict wins over the answer's; click again to clear) — **disagreed → that file is asked for again and left out of the guide**. Stored as `fileVerdicts` on the turn.
- [x] Commands (skills, each says "CodeRoof Pro"): `/codebase-understand` (`/codebase-helper`), `/codebase-review` (codecheck over the whole repo, worst files first, AI reviews the top 5), `/codebase-test` (test files, files + exports no test mentions, Express/Spring/Flask/FastAPI/ASP.NET endpoints no test calls), `/codebase-security` (hard-coded secrets + cloud keys, SQL built from input, shell injection, `eval`, open CORS, XSS sinks, TLS checks off, MD5/SHA-1, `.env` committed to git; `npm audit` only with `/codebase-security audit` because it contacts the registry; AI looks at flagged files only), `/codebase-report-pdf` / `/codebase-report-word` (Codebase Guide, 0 AI). Underscore spellings from the plan also work.
- [x] **Codebase Guide** (PDF / Word / Markdown), rewritten to be deep and beginner-friendly: *Start here* (what the project is, how to run it, libraries explained, reading order, dependency trees from each entry point) → one page per program file (AI explanation with status + local facts: role, functions with lines, uses / used by, libraries, endpoints, problems, test) → every security / code-health problem explained (what it means, why it matters, how to fix, before → after code in the file's language; secret values never shown) → test gaps with an example test per untested endpoint (loads the right app file) → *Words to know*. `/codebase-understand` now asks for a structured explanation per file (one sentence, comparison, step by step, every function, worked example, connections, pitfalls) in batches of 8; all code skills carry a "deep but simple" rule. Sample: `coderoof-samples/CodeRoof-Codebase-Guide-demo.pdf`.
- [x] Editor: **CodeRoof: Scan Codebase (Pro)** (notification *x / N files*, cancellable, opens the map, offers to copy `/codebase-understand`) and **CodeRoof: Export Codebase Guide (Pro)…**; Menu section **Whole codebase PRO**; dashboard labels codebase answers "· PRO"; chat-command list shows them.
- [x] Server engine (CodeRoof AI): `POST /api/codebase/summarize`, codebase credits, `429 CREDITS_USED`, "N credits for N changed files" — built in W5. Plan gating is enforced for the CodeRoof AI engine (Free → `PLAN_REQUIRED` + Upgrade); the local scan, Guide and IDE-AI skills stay usable on Free.
- [x] Tests (`test/core/codebase.test.ts`, 14): scanner skips secrets/vendor/binaries/big files; hash cache skips unchanged files; batches of 15; disagreed/changed files asked again; security finds the planted secret, SQL injection and open CORS on the demo repo and never prints the value; safe code stays quiet; guide in 3 formats; codebase answers stay out of the Report and Code Report. The privacy test also runs the codebase commands with the network blocked.
- [x] Demo: `demo/todo-api` now has `server.js`, `config.js` (planted fake password), `db.js` (planted SQL injection), `routes/todos.js`, `middleware/cors.js` (open CORS), `utils/format.js`, `test/format.test.js`. (8 files, not ~100.)
- Also fixed: skill descriptions with a second `: ` (invalid YAML frontmatter) in `/report`, `/codereport-pdf`, `/codereport-word`; a test now guards it.

### Web Track — Spring Boot backend + React website
Runs alongside the extension phases. Status today: accounts, IDE sign-in, CodeRoof AI with key fallback, plans with mock payments, dashboard, plans and connect pages — **done (Phase 5b)**. Remaining:
- [x] **W1 — Clean-up & security (before anything goes online):** remove or protect the first-prototype endpoints (`/api/turns`, `/api/summary`, `/api/reports/*`, `TurnService`, old `GroqClassifierService`) — the extension keeps chats on the user's PC, so the server should not store chats at all. Rate-limit sign-up/login/device-poll. Make usage counting safe for several server instances (atomic `UPDATE … SET used = used + 1 WHERE used < limit`). Rotate the Groq keys.
  *(Done: old endpoints, services, `Turn` table code and the PDF/Word libraries removed — `/api/health` kept; in-memory rate limits on login (per IP + per email), sign-up, device start/poll/lookup; usage counted by one conditional `UPDATE`; device tokens handed out by an atomic status change; `server.forward-headers-strategy=native` for the real client IP behind Render. Backend tests cover all of it. **Rotating the Groq keys is yours to do** in the Groq console, then update `.env` / the host's env vars.)*
- [x] **W2 — Accounts:** change password, password reset by email, email verification (SMTP), delete account + all data (privacy). *(Done 2026-12-22: `AccountSettingsService` + `AccountSettingsController`; one-time hashed email links (`email_tokens`, reset 30 min / verify 48 h, newer link kills older); change password ends other sign-ins, reset ends all; delete removes users + tokens + device logins + usage + credits + links. Mail via any SMTP (`SMTP_*`), laptop prints emails to the log, no SMTP online → 503 `MAIL_NOT_CONFIGURED`. Website: Settings, Forgot, Reset, Verify pages, unconfirmed-email banner. Tests: `AccountSettingsTest` + Postgres. Real SMTP account still to add at deploy.)*
- [x] **W3 — Website content:** *(Done 2026-12-22: `#/download` (vsix + SHA-256 from `npm run copy-vsix`), `#/start`, `#/privacy`; usage split shown on the Dashboard since W5.)* getting-started page (install `.vsix`, connect, sign in), privacy page (exactly what is sent, `sent-log.jsonl`), usage split by feature (labels vs codebase credits), download page for the extension.
- [ ] **W4 — Real payments:** Razorpay (₹) in test mode first, webhook confirms payment → plan change, plan expiry / renewal, invoices; keep the mock checkout behind a `DEMO_PAYMENTS=true` flag for demos. *(Skipped for now (2026-12-22): too big before the demo — plans stay on the mock checkout.)*
- [x] **W5 — Codebase credits API** for Phase 13 (`/api/codebase/summarize`, credits table, plan gating). *(Done: `codebase_credits` table (user + month, atomic take / give-back), Free 0 · Pro 300 · Team 1,500 credits a month (`CODEBASE_*_MONTHLY`); `GET /api/codebase/credits`, `POST /api/codebase/summarize` (1–5 files, 403 `PLAN_REQUIRED`, 429 `CREDITS_USED`, failed files given back, 503 when nothing worked — nothing charged; code is never stored); `/api/me` and `/api/plans` show credits; website Dashboard card + Plans line. Extension: **CodeRoof: Explain Files with CodeRoof AI (Pro)** — Pro check, modal consent every run (what is sent, how many credits), secrets masked, 3 files per call, each call saved as an Open `/codebase-understand` answer so ✓/✗ per file, the hash cache and the Guide work unchanged; every file sent is listed in `sent-log.jsonl`.)*
- [x] **W6 — Deploy:** *(Live 2026-12-22: website https://coderoof.vercel.app, backend https://coderoof-backend.onrender.com, Render Postgres (free, expires after 30 days). No SMTP yet, so no emails online.)* backend + MySQL on a host (Render / Railway / a VPS), website on Vercel / Netlify, HTTPS, CORS for the real domain, secrets only in host env vars, logs/monitoring; extension settings `coderoof.cloud.serverUrl` / `websiteUrl` point to the live URLs.
  *(Prepared: the backend runs on **PostgreSQL** online — Render's `DATABASE_URL` is read as is (`DatabaseUrl.java`); local MySQL and the H2 `local` profile still work; `PostgresTest` checks accounts, limits, credits and IDE sign-in on a real PostgreSQL in every build.)*
- [ ] **W7 — Tests:** website smoke tests (sign up → dashboard → connect → plans) with Vitest + Testing Library or Playwright; backend tests already cover the API flow.
- **Done when:** a new user can find the website, install the extension, sign in, use CodeRoof AI, pay (test mode) for Pro, and nothing secret or chat-related is stored on the server.

### Later (after the judges demo)
- **Publish to OpenVSX:** namespace on open-vsx.org matching `publisher`, publisher agreement, `npx ovsx publish coderoof-<ver>.vsix -p <TOKEN>` (token from env, never committed).
- **Live website connected to the extension:** deploy the Spring Boot backend + React site on the internet; extension gets an optional **"Connect to CodeRoof account"** sync (same `Turn` JSON) for the web dashboard and cross-device history. Local-only stays the default.
- More IDE adapters (Claude Code hooks, Cursor) — only `hook.ts` + `ingest.ts` mapping change.
- Study mode (`"mode": "study"`): formula/step topics, LaTeX in reports.
