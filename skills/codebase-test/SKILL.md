---
name: codebase-test
description: CodeRoof Pro — finds test gaps across the whole codebase — files and exports without tests and HTTP endpoints no test calls — then suggests the most valuable tests. Use only when the user types /codebase-test.
metadata:
  publisher: coderoof
---

# CodeRoof: test gaps across the codebase (Pro)

**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.

The local check lists every test file, every file and exported function that no test mentions, and every HTTP endpoint (Express, Spring, Flask/FastAPI, ASP.NET) that no test calls (0 AI tokens). You turn that into a short, prioritised test plan.

## When to use

- Only when the user's message starts with `/codebase-test`.
- For tests of specific files the user wants `/codetest` instead.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codebase test` — it scans the whole project locally (0 AI tokens; `.gitignore`, `node_modules`, `dist`, binaries, files over 200 KB and secret files are skipped) and reuses its cache, so unchanged files are not read again.
2. Check the output starts with `# CodeRoof Pro — codebase test gaps`. Otherwise follow **If something goes wrong**.
3. Treat every number, path and line in the output as **fact**. Do not recount or re-scan.
4. Open one existing test file (if any) to copy the framework and style. **Do not create or edit files.**

## Answer format

```
## Test gaps
2 sentences: how well the project is tested and the riskiest gap.

## Suggested tests (most valuable first)
1. **<endpoint or file>** — what to test (normal case, edge case, error), in plain words, and what bug each test would catch.
(at most 10)

## First test to write
One code block in the project's framework, with the file name.

## How to run
The exact test command.
```

## Rules

- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- Endpoints marked ✗ in the output come first.
- Write tests in the answer only.
- Run the command from the **workspace root** (the folder that contains `.coderoof/`). Use the terminal tool; do not ask the user to run it.
- The command needs no network and uses **0 AI tokens**. Do not try to reproduce its work yourself if it fails.
- Never open, print or quote `.env` files, keys, tokens or passwords — even if a file the command lists contains them.

## If something goes wrong

| What you see | What to do |
|---|---|
| `.coderoof/bin/coderoof.js` does not exist, or the output says "CodeRoof is not connected" | Reply only: "CodeRoof is not connected in this project yet. Open the Command Palette (Ctrl+Shift+P) and run **CodeRoof: Connect Project**, then try again." |
| `node` is not recognised | Reply only: "CodeRoof needs Node.js on this PC. Install it from nodejs.org, restart the editor and try again." |
| Any other error | Show the first 5 lines of the error in a code block and say: "Run **CodeRoof: Show Logs** from the Command Palette for details." Do not retry more than once. |

## Example

User: `/codebase-test`

You:
## Test gaps
Only the GET route is tested; `POST /todos` has no test…
