# CodeRoof — IDE Extension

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
  3. **`cloud`** — optional **CodeRoof AI** via the Spring Boot backend (device-code sign-in). Code blocks are stripped and secrets are redacted before anything is sent.
  4. **`auto`** *(default)* — Rules → Local AI → CodeRoof AI (if signed in). Falls back quietly without failing.
  5. **`off`** — manual labels only.
- **Confidence gating & Review Queue** — auto-labels apply only when confidence meets `coderoof.classifier.confidenceThreshold` (default `0.8`); otherwise answers go to **Needs Review**.
- **Agreed-only verbatim exports** (zero AI tokens):
  - **PDF** (`pdfkit`)
  - **Word `.docx`** (`docx`)
  - **Markdown** (`.md`)
  - Saved to `coderoof-reports/` (configurable via `coderoof.reports.outputDir`) and updated in place on each export.
- **CLI companion** (`dist/cli.js`) sharing the same `src/core/` logic with no `vscode` dependency.
- **Per-project recording toggle** (`CodeRoof: Pause / Resume Recording`).

## Commands

| Command | Shortcut | Description |
|---|---|---|
| `CodeRoof: Connect Project` | — | Installs `.coderoof/config.json`, hook binary, and merges `.agents/hooks.json` |
| `CodeRoof: Sync Chats Now` | — | Manually ingests new turns from transcripts |
| `CodeRoof: Agree` | `Ctrl+Alt+A` | Marks the last (or selected) AI answer `AGREED` |
| `CodeRoof: Reject` | `Ctrl+Alt+R` | Marks the last (or selected) AI answer `DISAGREED` |
| `CodeRoof: Mark Open` | `Ctrl+Alt+O` | Marks the last (or selected) AI answer `OPEN` |
| `CodeRoof: Reject & Reply…` | — | Rejects and saves a note and/or copies your reply for chat |
| `CodeRoof: Review Queue` | — | Step through `NEEDS_REVIEW` and `OPEN` answers |
| `CodeRoof: Choose Auto-Labelling…` | — | Switch between `auto`, `rules`, `local`, `cloud`, `off` |
| `CodeRoof: Test Auto-Labelling` | — | Verify the active classifier configuration |
| `CodeRoof: Export Report…` | — | Export agreed-only PDF, Word, or Markdown report |
| `CodeRoof: Sign In / Sign Out / Account & Usage…` | — | Connect to the CodeRoof web backend for CodeRoof AI |
| `CodeRoof: Pause / Resume Recording` | — | Toggle recording for the current project |
| `CodeRoof: Show Logs` | — | Open the `CodeRoof` output channel |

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
| `coderoof.reports.outputDir` | `"coderoof-reports"` | Output directory for exported reports |

## Project Structure

```text
coderoof-extension/
├── esbuild.mjs                # Bundles extension.js, cli.js, and hook.js
├── media/                     # Icons & sidebar SVG
├── src/
│   ├── core/                  # Pure TypeScript (no vscode import)
│   │   ├── classifier/        # rules.ts, llm.ts, chain.ts, types.ts
│   │   ├── cloud/             # Backend API client for sign-in & CodeRoof AI
│   │   ├── reports/           # pdf.ts, docx.ts, markdown.ts, model.ts, export.ts
│   │   ├── config.ts          # .coderoof/config.json helpers
│   │   ├── ingest.ts          # Inbox → ledger pairing, dedupe, filtering
│   │   ├── install.ts         # Hook & workspace setup
│   │   ├── ledgerOps.ts       # Status updates, notes, delete
│   │   ├── sanitizer.ts       # Strips code blocks & redacts secrets
│   │   ├── store.ts           # Atomic ledger.json persistence
│   │   └── transcript.ts      # Antigravity transcript_full.jsonl parser
│   ├── cli/coderoof.ts        # CLI entrypoint
│   ├── hook/                  # Fast append-only Stop hook
│   └── extension/             # VS Code activation, commands, watcher, tree/status UI
└── test/                      # Vitest unit tests + real Antigravity fixtures
```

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

## Related Repositories

- **Web Frontend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_front.git
- **Web Backend:** https://github.com/Dev-Aryan-coder/CodeRoof_web_backend.git
