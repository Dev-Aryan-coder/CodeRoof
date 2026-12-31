# CodeRoof: the extension in detail

Back to the [main page](../README.md). This page describes everything around the Verifier: recording, decisions, reports, chat commands and settings.

> Keep a timestamped **Agreed / Disagreed / Open** decision ledger of your AI chats directly inside Antigravity / VS Code — and export **agreed-only verbatim reports** (PDF, Word, Markdown) with **zero AI tokens**.

## Features

- **Zero-quota chat capture** via official Antigravity `Stop` hook → `.coderoof/inbox.jsonl` → `.coderoof/ledger.json` (never slows down or breaks chat).
- **Manual decision control** (0 tokens):
  - `Agree` (`Ctrl+Alt+A` / `Cmd+Alt+A`)
  - `Reject` (`Ctrl+Alt+R` / `Cmd+Alt+R`)
  - `Mark Open` (`Ctrl+Alt+O` / `Cmd+Alt+O`)
  - `Reject & Reply…`, `Review Queue`, `View Full Answer`, `Copy Answer`, `Add / Edit Note`, `Delete from CodeRoof`.
- **Automatic next-message labelling** with a privacy-first fallback chain (`coderoof.classifier.mode`):
  1. **`rules`** — deterministic keyword/signal rules (no network, instant).
  2. **`local`** — OpenAI-compatible local AI (LM Studio `http://localhost:1234/v1` or Ollama `http://localhost:11434/v1`). Nothing leaves your PC.
  3. **`cloud`** — optional **CodeRoof AI** via the Spring Boot backend (device-code sign-in, free daily allowance, no API key needed). Code blocks are stripped and secrets are redacted before anything is sent; a one-time consent dialog shows exactly what leaves the PC, and every request is logged to `.coderoof/sent-log.jsonl`.
  4. **`auto`** *(default)* — Rules → Local AI → CodeRoof AI (if signed in). Falls back quietly without failing.
  5. **`off`** — manual labels only.
- **Confidence gating & Review Queue** — auto-labels apply only when confidence meets `coderoof.classifier.confidenceThreshold` (default `0.8`); otherwise answers go to **Needs Review**. Your own decisions are never overwritten.
- **Daily limit & outages** — when the CodeRoof AI allowance is used up you get one warning with *Upgrade* / *Use Local AI…*; rules keep labelling, and answers they can't decide wait (they are retried every 10 minutes and right after the limit resets) instead of being dropped to Open.
- **Agreed-only verbatim exports** (zero AI tokens):
  - **PDF** (`pdfkit`)
  - **Word `.docx`** (`docx`)
  - **Markdown** (`.md`)
  - Saved to `coderoof-reports/CodeRoof-Report.*` (configurable via `coderoof.reports.outputDir`) and updated in place on each export (a dated copy is written if the old file is open in a viewer).
  - Appendix with titles of still-open / needs-review answers and a **Decision history** (titles of decisions replaced by newer ones) — their answer text never appears.
- **Always-current `.coderoof/summary.md`** — counts + last 10 decisions, rewritten after every change.
- **CLI inside every connected project** — `node .coderoof/bin/coderoof.js summary | status | pdf | docx | md` (same `src/core/` code, no editor needed; installed on connect and refreshed on every start).
- **Chat slash commands** — type `/report`, `/report-pdf`, `/report-word` or `/connect-coderoof` in Antigravity chat. They are tiny Antigravity skills that just run the CLI (a few of your tokens to start, the work itself is 0 AI tokens) and are never recorded in the ledger.
- **Code commands (Phase 12)** — `/codeunderstand`, `/codereview`, `/codetest`, `/codereport`: CodeRoof checks the code locally first (0 AI: function length, nesting, repeated blocks, TODOs, hard-coded secrets, missing tests, unused exports), then Antigravity's AI answers in a fixed format. Every code answer goes into a separate, overall **Code Report** PDF / Word — all explanations, reviews and test checks, word for word, each marked *Agreed* / *Open* / *To decide* (answers you disagreed with are left out, titles only). Ask the same thing again and only the **newest** answer is printed; if a file was **edited after** its answer, the report warns that the answer may describe older code. The dashboard shows the same: older copies are dimmed and skipped in *To decide*, and changed files get a **⚠ File changed** note.
- **Decisions the AI remembers (Phase 6)** — every answer gets a topic (guessed for free, or from the AI, or set by you). Change your mind ("use Postgres instead of MySQL") and CodeRoof asks **"Does this replace an earlier decision?"** — *Yes* takes the old answer out of your report, *No, keep both* never asks again. Agreed decisions are written to `.agents/rules/coderoof-decisions.md`, a rule Antigravity's AI reads in **every new chat**, so it doesn't contradict what you already decided (turn off with `coderoof.decisionSync.enabled`).
- **Demo mode (Phase 11)** — **CodeRoof: Create Demo Project** copies a tiny todo API, connects it and opens it (optionally with demo answers). **Load Demo Data** fills any connected project with a realistic session that works with no Wi-Fi and no AI; **Remove Demo Data** takes only those answers out. The full judges script is in `DEMO.md`.
- **Deep check** — the button on every answer (`CodeRoof: Deep Check`). Your own Antigravity AI plays real situations through the code: what you must do before it works, whether you got all that you asked for, and what goes wrong for real people, with lines and repair. It reads only, and needs `agy`. About 2 questions.
- **My Antigravity AI checks too** — what CodeRoof cannot check goes to your own Antigravity in the background: after *Verify*, or after every answer that changed files. Chosen once for each project (menu or `CodeRoof: Let My Antigravity AI Check in the Background…`). It needs the `agy` command line program, signed in. It uses your Antigravity limit, at most 15 checks a day, usually about a minute for one answer.
- **Sidebar Menu** — the CodeRoof sidebar opens with a labelled **Menu**: project status, counts, **Decide now**, and named buttons for Dashboard, Review, Sync, Export Report, Export Code Report, recording, auto-labelling, account, recap and logs.
- **Dashboard (Phase 7)** — `CodeRoof: Open Dashboard` (Menu, or click the status bar). Built so a long chat is not manual work:
  - opens on **To decide** — only answers the auto-labeller wasn't sure about; "All caught up ✓" when there are none;
  - **Accept AI suggestions** decides all the "AI suggests: Agree / Disagree" answers in one click (each row also has its own chip);
  - compact **list** (or cards), **grouped by day and chat**, older days folded; tick answers or a whole chat → *Agree all / Disagree all / Open all*;
  - "hi / thanks" small talk is hidden (toggle to show); search, notes, Markdown answers;
  - left nav with names and counts; side panels for overview, auto-labelling, CodeRoof AI usage, privacy and chat commands;
  - follows your editor theme and fits any width (full window, split editor, narrow panel).
- **Recap popup** every 15 minutes (`coderoof.recap.intervalMinutes`, 0 = off), only when something changed: Review / Export PDF / Snooze.
- **Per-project recording toggle** (`CodeRoof: Pause / Resume Recording`).

## Commands

| Command | Shortcut | Description |
|---|---|---|
| `CodeRoof: Open Dashboard` | — | The full CodeRoof panel (also in the sidebar Menu and the status bar) |
| `CodeRoof: Show Recap Now` | — | Show the recap popup right away |
| `CodeRoof: Connect Project` | — | Installs `.coderoof/config.json`, hook binary, and merges `.agents/hooks.json` |
| `CodeRoof: Sync Chats Now` | — | Manually ingests new turns from transcripts |
| `CodeRoof: Agree` | `Ctrl+Alt+A` | Marks the last (or selected) AI answer `AGREED` |
| `CodeRoof: Reject` | `Ctrl+Alt+R` | Marks the last (or selected) AI answer `DISAGREED` |
| `CodeRoof: Mark Open` | `Ctrl+Alt+O` | Marks the last (or selected) AI answer `OPEN` |
| `CodeRoof: Reject & Reply…` | — | Rejects and saves a note and/or copies your reply for chat |
| `CodeRoof: Review Queue` | — | Step through `NEEDS_REVIEW` and `OPEN` answers |
| `CodeRoof: Choose Auto-Labelling…` | — | Switch between `auto`, `rules`, `local`, `cloud`, `off` |
| `CodeRoof: Test Auto-Labelling` | — | Verify the active classifier configuration |
| `CodeRoof: Export Report…` | — | Export agreed-only PDF, Word, or Markdown report (also the PDF button in the sidebar) |
| `CodeRoof: Export PDF / Word / Markdown Report` | — | Export one format directly |
| `CodeRoof: Export Code Report…` | — | Export the overall Code Report: every code explanation / review / test check with its status (PDF, Word, Markdown) |
| `CodeRoof: Sign In to CodeRoof…` | — | Device-code sign-in: opens the website, copies the code, waits for **Approve** |
| `CodeRoof: Sign Out of CodeRoof` | — | Removes the sign-in from this PC |
| `CodeRoof: Account & Usage…` | — | Plan, today's usage, dashboard, upgrade, consent on/off |
| `CodeRoof: Pause / Resume Recording` | — | Toggle recording for the current project |
| `CodeRoof: Send Feedback…` | — | Opens a filled-in GitHub form, or copies the text. Sends nothing by itself |
| `CodeRoof: Show Logs` | — | Open the `CodeRoof` output channel |

### In Antigravity chat

| Type in chat | What happens |
|---|---|
| `/report` | Prints the summary (agreed / disagreed / open + latest decisions) |
| `/report-pdf` | Saves the agreed-only PDF and prints its path |
| `/report-word` | Saves the agreed-only Word file and prints its path |
| `/connect-coderoof` | Shows whether this project is recording (or how to connect it) |
| `/codeunderstand [files]` | Explains every piece of the code for a beginner: line by line, why it is written like this, new ideas, an example. Long code: add `part 2` |
| `/codereview [files]` | For each problem: the code, a real input that goes wrong, the repair, and how to check it |
| `/codetest [files]` | Ready to test? Each missing test with the code it checks, ready to paste and explained |
| `/codereport` | Files touched + your agreed code answers, with a short overview |
| `/codereport-pdf` / `/codereport-word` | Saves the overall **Code Report** (every code answer, word for word, with its status) |

No files named → the code commands use the files changed in git (or saved in the last 24 h). They never read `.env`, keys or certificates, and never edit your files. Code answers are recorded like any answer — ✓ Agree puts them in the Code Report.

## Key Settings

| Setting | Default | Description |
|---|---|---|
| `coderoof.classifier.mode` | `"auto"` | `auto` \| `rules` \| `local` \| `cloud` \| `off` |
| `coderoof.classifier.confidenceThreshold` | `0.8` | Minimum confidence (`0.5`–`1`) for auto-labelling |
| `coderoof.local.baseUrl` | `http://localhost:1234/v1` | LM Studio / Ollama OpenAI-compatible endpoint |
| `coderoof.local.model` | `""` | Optional model name override |
| `coderoof.cloud.serverUrl` | `http://localhost:8080` | CodeRoof Spring Boot backend URL |
| `coderoof.cloud.websiteUrl` | `http://localhost:5173` | CodeRoof React web frontend URL |
| `coderoof.notifyOnCapture` | `true` | Show Agree / Reject / View popup on each saved answer |
| `coderoof.askForNote` | `false` | Prompt for a reply/note after Reject via shortcut/sidebar |
| `coderoof.replyAction` | `"both"` | `both` \| `note` \| `chat` |
| `coderoof.recap.intervalMinutes` | `15` | Recap popup interval in minutes (`0` = off) |
| `coderoof.reports.outputDir` | `"coderoof-reports"` | Output directory for exported reports |

## Project Structure

```text
coderoof-extension/
├── skills/                    # Chat commands copied into .agents/skills/ (SKILL.md each)
├── esbuild.mjs                # Bundles extension.js, cli.js, and hook.js
├── media/                     # Icons, sidebar SVG, dashboard/ (webview CSS + JS)
├── src/
│   ├── core/                  # Pure TypeScript (no vscode import)
│   │   ├── classifier/        # rules.ts, llm.ts, chain.ts, types.ts
│   │   ├── cloud/             # Backend API client for sign-in & CodeRoof AI
│   │   ├── codecheck/         # 0-AI code facts for /codereview, /codeunderstand, /codetest, /codereport
│   │   ├── reports/           # pdf.ts, docx.ts, markdown.ts, model.ts, export.ts
│   │   ├── config.ts          # .coderoof/config.json helpers
│   │   ├── ingest.ts          # Inbox → ledger pairing, dedupe, filtering
│   │   ├── install.ts         # Hook, CLI & chat-command (skills) setup
│   │   ├── ledgerOps.ts       # Status updates, notes, delete
│   │   ├── sanitizer.ts       # Strips code blocks & redacts secrets
│   │   ├── store.ts           # Atomic ledger.json persistence
│   │   ├── summary.ts         # .coderoof/summary.md
│   │   └── transcript.ts      # Antigravity transcript_full.jsonl parser
│   ├── cli/coderoof.ts        # CLI entrypoint
│   ├── hook/                  # Fast append-only Stop hook
│   └── extension/             # VS Code activation, commands, watcher, tree/status UI
└── test/                      # Vitest unit tests + real Antigravity fixtures
```

## Files CodeRoof creates in your project

```text
.agents/hooks.json            # Antigravity Stop hook (merged — your other hooks are kept)
.agents/skills/               # the 10 chat commands (your own skills are never overwritten)
.coderoof/
├── config.json               # recording on/off
├── inbox.jsonl               # one line per finished AI answer (written by the hook)
├── ledger.json               # every prompt + answer + status (the source of truth)
├── summary.md                # counts + last 10 decisions
├── sent-log.jsonl            # exactly what was sent to CodeRoof AI (empty if never used)
└── bin/
    ├── hook.js               # the Stop hook Antigravity runs
    ├── coderoof.js           # the CLI
    └── data/                 # font metrics the CLI's PDF builder needs
coderoof-reports/             # exported PDF / Word / Markdown
```

Add `.coderoof/` to `.gitignore` (Connect Project offers to do it).

## Install (without publishing)

```powershell
npx @vscode/vsce package --no-dependencies --allow-missing-repository --skip-license -o coderoof.vsix
```

Then in Antigravity / VS Code: **Extensions → ⋯ → Install from VSIX…** → pick `coderoof.vsix` → reload. Open your project and run **CodeRoof: Connect Project**.

## Local AI with Ollama (optional)

1. Install Ollama from https://ollama.com/download/windows.
2. Download a small model (fits 8 GB RAM):

   ```powershell
   ollama pull qwen2.5:1.5b
   ```

3. **CodeRoof: Choose Auto-Labelling…** → **Local AI — Ollama** (`http://localhost:11434/v1`). The test that runs afterwards shows the label and the time taken.

## CodeRoof AI (cloud) — needs the backend + website running

1. Start the Spring Boot backend and the React website (see their READMEs).
2. **CodeRoof: Sign In to CodeRoof…** → approve the code in the browser → allow the consent dialog.
3. **CodeRoof: Choose Auto-Labelling…** → **CodeRoof AI (cloud)** (or keep **Auto**).

## Development

```bash
npm install
npm run typecheck
npm test
npm run build
```

For production bundling:

```bash
npm run vscode:prepublish
```

Press **F5** in VS Code / Antigravity to launch an Extension Development Host with the extension loaded.

Run `npm run build` before `npm test`: the hook and CLI tests run the built files.

## Related Repositories

- **Web Frontend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_front.git
- **Web Backend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_backend.git

## Whole codebase — CodeRoof Pro (preview)

| Chat command | What you get |
|---|---|
| `/codebase-understand` | Project map + an explanation of every file, block by block, up to 8 files or about 350 lines per run; files already summarised are skipped |
| `/codebase-review` | Every file measured locally, worst first; the AI reviews the top 5 |
| `/codebase-test` | Files, functions and API endpoints no test touches + a test plan |
| `/codebase-security` | Local checks for hard-coded secrets, SQL/shell injection, eval, open CORS, XSS, TLS off, weak hashes (add `audit` for `npm audit`) |
| `/codebase-report-pdf` · `/codebase-report-word` | The **Codebase Guide**: map, file summaries with their status, findings — 0 AI tokens |

In the dashboard, a `/codebase-understand` answer lists every file it summarised with its own ✓ / ✗ — disagree with one file and only that file is asked for again.

Or use **CodeRoof: Scan Codebase (Pro)** and **Export Codebase Guide (Pro)** from the sidebar Menu. Secret files are never read and secret values are never shown.

## Code-as-Evidence

If an AI answer's code ends up in one of your files, CodeRoof marks the answer **Agreed — by your code**, without you clicking anything. If you take that code out again within 30 minutes, it asks you "Disagreed?" instead. It runs on your PC only, never overrides your own decisions, and can be turned off with `coderoof.evidence.enabled`.

## Safety

- Every save keeps the previous ledger as `.coderoof/ledger.json.bak`; a damaged ledger is restored from it automatically.
- Two Antigravity windows on the same project can't overwrite each other's decisions.
- **CodeRoof: Reset Project Data…** starts the project from zero. "Reset" moves the old files (also the stored code) to `.coderoof/reset-<date>/`; "Delete for good" deletes them.
- **CodeRoof: Storage and Clean Up…** shows how much space CodeRoof uses in this project and deletes what you choose. Stored code is limited to 50 MB, logs to about 2 MB.
- **Before you uninstall:** run **CodeRoof: Remove CodeRoof from This Project…** in each project. An editor cannot do this for you. If you forget it, our hook stops by itself after 30 days, and you can delete the folder `.coderoof` by hand.
- **Needs:** Antigravity (or another editor based on VS Code 1.100+) and Node.js 20 or newer.
- With default settings CodeRoof makes no network calls; CodeRoof AI is used only after you sign in and allow it.

## License

See [LICENSE](../LICENSE).
