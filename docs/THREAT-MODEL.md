# Threat model: CodeRoof × Future AGI Hacks

**Date:** 2026-12-26  **Covers:** `CodeRoof` extension, CLI (`coderoof.js`), `verify` agent, `telemetry.ts`, `evals/`  **Does not cover:** separate `CodeRoof_web_front` / `CodeRoof_web_backend` repos.

## What we protect
| Thing | Harm if stolen, changed or lost |
|---|---|
| User secrets (`.env`, API keys, `FI_SECRET_KEY`, LLM keys, code tokens) | Account takeover, unexpected cloud bills, repo leak |
| User source code & chat history | IP / private data leaked to cloud LLMs or observability traces |
| `.coderoof/ledger.json` & `.agents/rules/coderoof-decisions.md` | Loss of project decision history; AI silently contradicting agreed architecture |
| Developer machine (files & shell) | Malicious code/comments triggering unwanted edits or commands |
| AI API quota / budget | Runaway loop or oversized file payloads burning credits |

## Flow and trust lines
```text
[UNTRUSTED: Source code / Comments / Chat messages / LLM responses]
   │  ◄── Trust boundary 1: File & input intake (secret filter, path check, size cap)
   ▼
[Local CodeRoof Core: sanitizer, codecheck, rules, evidence, store]
   │  ◄── Trust boundary 2: Outbound LLM & Future AGI telemetry (opt-in, redact, timeout, see data rules)
   ▼
[External: Local Ollama / Cloud LLM / Future AGI OTEL endpoint]
   │  ◄── Trust boundary 3: AI output (strict JSON parse, guardAgreement, gate.ts)
   ▼
[Human Approval Gate] ──► (explicit yes only) ──► [.agents/rules/coderoof-decisions.md / exports]
```

## Threats (STRIDE + AI-specific + misuse)
| ID | Who does what | Likely 1–3 | Harm 1–3 | Score | Protection | Test | Status |
|---|---|---|---|---|---|---|---|
| TH1 | Secret in source code or chat leaks into **Future AGI trace** or **LLM prompt** | 3 | 3 | **9** | **Data rules in [PLAN.md](./PLAN.md)**: Groq or OpenRouter get small redacted pieces after a yes, normal traces get no text and no code | T11, T32, T33 | tested |
| TH2 | **Prompt injection** inside repo comment or chat reply forces Verifier to approve bad code or run commands | 3 | 3 | **9** | Tools only read. The one exception is `run_tests` (TH11); untrusted text fenced; human approval required | T19, N6 | tested |
| TH3 | **Hallucinated citation** in Verifier tricks developer into rejecting valid code or overwriting decisions | 3 | 2 | **6** | `gate.ts` opens the place again and compares the content; without proof → "cannot check" | T17, T18, T37 | tested |
| TH4 | **False agreement** marks a questioning reply (`"Okay, what about Postgres?"`) as `AGREED` in reports & AI rules | 3 | 2 | **6** | Question guard applied to **both** `rules.ts` and `llm.ts` verdicts; manual decisions immutable | T01–T03, T08, N5 | tested |
| TH5 | **Path traversal** (`../../.env`) or symlink passed to `verify` / `codecheck` / CLI | 2 | 3 | **6** | `path.resolve` containment check + `isSecretFile()` + `maxFileBytes` | T20, N6 | tested |
| TH6 | **Secret committed to git** (`.env`, `FI_API_KEY`, screenshot containing key) | 2 | 3 | **6** | `.env` git-ignored, `.env.example` empty only, `git diff` + secret pattern scan before release | Phase 7 scan, N8 | open |
| TH7 | **Denial / huge bill:** gigantic repo or loop burns LLM/Future AGI quota | 2 | 2 | **4** | At most 8 tool calls and 90 seconds, 40 lines each, checks without AI first | T10, T31 | tested |
| TH8 | **Ledger corruption / race:** two windows or crash mid-write wipes `ledger.json` | 2 | 3 | **6** | Atomic temp-write + rename, `.bak` auto-restore, `mergeLedgers()` | T23, T24, N7 | tested |
| TH9 | **XSS / HTML injection** in dashboard webview from chat text or file path | 2 | 3 | **6** | Escape all dynamic text rendered in webview; no `innerHTML` with raw AI text (verify in Phase 5) | Phase 5 audit | open |
| TH10 | **Supply chain:** wrong or harmful npm/pip package | 1 | 3 | **3** | Exact official names (see RESOURCES), lock file, few packages | Phase 0 check | open |
| TH11 | `run_tests` starts **harmful code** from the project's own test script | 1 | 3 | **3** | Shows the exact command, asks every time, time limit, never starts a command that the AI or the answer suggests | T19, T29, T30 | tested |
| TH12 | **False ✅** makes the user trust broken code | 2 | 3 | **6** | Gate, "cannot check" when unsure, wrong ✅ is the most important eval number, README names the limits | T16–T18, T37, evals | tested |
| TH13 | A project **fools the person who says yes**: hidden `pretest`, control characters, long commands | 2 | 3 | **6** | Everything that npm starts is shown, on one line, without control characters | `verifyAttack.test.ts` | closed |
| TH14 | A project's **git settings** start a program when we only ask for changed files | 1 | 3 | **3** | Such settings are switched off for our calls (`SAFE_GIT`) | `verifyAttack.test.ts` | closed |
| TH15 | The project's tests read **our AI keys** from the environment | 2 | 3 | **6** | Our keys are taken out before the tests start | `verifyAttack.test.ts` | closed |

## Accepted risks
| Risk | Why accepted | By whom | Look again |
|---|---|---|---|
| This is not a security test by professionals | Hackathon tool that runs on the developer's own computer | Team, **to confirm** | Before a public launch |
| `run_tests` is not in a sandbox | The developer runs the same command anyway, and is asked each time | Team, **to confirm** | Before a public launch |
| `localhost` addresses in `accountService.ts` and `classifierService.ts` | Defaults for development. The demo does not use the server | Team, **to confirm** | Before the server is used live |

## On a bad day
- **Who is told, and how:** Developer sees non-blocking status/warning in VS Code notification or CLI stderr; errors logged to `CodeRoof` Output channel (without secret values).
- **Lock / disable AI or tracing:** Set `coderoof.classifier.mode = "rules"` (or `"off"`), remove `FI_API_KEY` / `FI_SECRET_KEY` from env, or run `verify --no-llm`.
- **Replace a leaked key:** Immediately revoke & regenerate `FI_API_KEY` / `FI_SECRET_KEY` / LLM key at the provider dashboard (deleting from git is never enough).
- **Restore data:** CodeRoof keeps `.coderoof/ledger.json.bak` and moves reset data into `.coderoof/reset-<date>/` instead of deleting it.

## Stored code (0.4.0)
- The own Antigravity AI (off until the user says yes) is a program on this computer that sends its questions to Google with the user's account. It gets the answer and code as text, with secrets masked, and each question is in `.coderoof/sent-log.jsonl`. It is started without a shell, in an empty folder, in plan mode, and never with skipped permissions. Our own keys are taken out of its environment. Code that contains orders ("prompt injection") can at most change what it answers: the gate then still needs a real line and a second reader. Both readers are the same model here, so a trick could work on both. Its questions stay in the Antigravity history of the user.
- The deep check sends more code than a normal check: up to 14 whole files (about 130,000 characters), only to the user's own Antigravity, only after a yes, and only when the user clicks. The same masking and the same log.
- `.coderoof/history` holds copies of files that the AI changed, and of files that a code answer explained. A password written into normal code is in the copy too, as it is in the file itself. Key files are never copied.
- The folder has its own `.gitignore` with `*`. It is never sent. The Verifier may send old lines with secrets masked, after a new yes.
- **Check by itself** (off until the user switches it on): the Stop hook may answer `continue` with a text. The text quotes at most five sentences of the assistant's own answer, in one line each and without quotation marks inside, and a reason from our program. No file content goes into it. It happens at most once for each question, never after the user stopped the AI, and it ends after 8 seconds. Whoever can write into the project could already write into the chat rules, so this opens no new way in.
- Otherwise the hook only reads and answers `{}`. When it fails or is slow, Antigravity goes on without it. Tested live on 2026-12-27 with agy 1.6.4, not yet by hand in the IDE.
- Files that a terminal command changes are not seen by the hook. The Verifier then says "cannot check", never ✅.
