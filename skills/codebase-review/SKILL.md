---
name: codebase-review
description: CodeRoof Pro — reviews the whole codebase — local metrics rank every file (long functions, nesting, repeats, secrets, missing tests), then you review the worst files. Use only when the user types /codebase-review.
metadata:
  publisher: coderoof
---

# CodeRoof: review the whole codebase (Pro)

**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.

The local check measures every file in the project and ranks them worst first (0 AI tokens). You review only the top 5 files it names, so the review stays short and cheap.

## When to use

- Only when the user's message starts with `/codebase-review`.
- For specific files the user wants `/codereview` instead.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codebase review` — it scans the whole project locally (0 AI tokens; `.gitignore`, `node_modules`, `dist`, binaries, files over 200 KB and secret files are skipped) and reuses its cache, so unchanged files are not read again.
2. Check the output starts with `# CodeRoof Pro — codebase review`. Otherwise follow **If something goes wrong**.
3. Treat every number, path and line in the output as **fact**. Do not recount or re-scan.
4. Read only the files under **Worst 5 files — review these**. **Do not edit any file.**
5. For each, confirm or add real problems (bugs, unhandled errors, unsafe input) with file and line.

## Answer format

```
**Files:** <the reviewed paths, comma-separated>

## Overall
2–3 sentences: the codebase's health and the biggest risk.

## Worst files
### <path>
1. **<path>:<line> — short title**
   - **What is wrong:** plain words, with the check's number when there is one.
   - **Why it matters:** what could really happen.
   - **Fix:** what to change, with a small before → after code block when it helps.
(at most 4 per file)

## Fix first
The 3 changes with the best effect for the effort, in order.
```

## Rules

- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- Quote the check's numbers instead of guessing (e.g. "`saveTodo` is 84 lines").
- Never print secret values — say the file and line only.
- Suggest fixes in the answer only; do not apply them.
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

User: `/codebase-review`

You:
**Files:** src/routes/todos.js, src/db.js
## Overall
Small and readable, but `src/db.js` builds SQL from input…
