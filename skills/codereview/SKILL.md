---
name: codereview
description: Reviews the user's code for bugs, long or repeated code, deep nesting, leaked secrets and missing tests, backed by local code metrics. Use only when the user types /codereview, optionally with file paths.
metadata:
  publisher: coderoof
---

# CodeRoof: code review

A focused review of real files in this project. The local check (`codecheck`, 0 AI tokens) measures function length, nesting, duplicated blocks, TODOs, unused exports, possible secrets and missing tests; you turn those facts into a short, prioritised review with one concrete improvement.

## When to use

- Only when the user's message starts with `/codereview`, optionally followed by file or folder paths.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Take the file or folder paths the user typed after `/codereview` (there may be none).
2. Run: `node .coderoof/bin/coderoof.js codecheck <those paths>` — with no paths it picks the files changed in git, or else the files saved in the last 24 hours.
3. Check the output starts with `# CodeRoof code check`. If its title says `— no files`, reply: "I couldn't find files to check. Type `/codereview` followed by a file or folder path, e.g. `/codereview src/app.js`." and stop.
4. Treat every number in the table (lines, longest function, nesting, duplicates, TODOs, secrets, test file) as **fact**. Do not recount them.
5. Read the files listed in the table (only those). **Do not edit, create, rename or delete any file.**
6. Start from the check's **Findings** list (worst first), then add real bugs you see while reading (wrong conditions, unhandled errors, unsafe input). Every problem must point at a file and line.

## Answer format

```
**Files:** <paths from the check, comma-separated>

## Summary
2–3 sentences: what the code does and its overall quality.

## Problems
1. **<file>:<line> — short title**
   - **What is wrong:** in plain words. Quote the codecheck number when there is one (e.g. "`handleLogin` is 84 lines; the limit is 50").
   - **Why it matters:** what could really happen to a user or to the next developer.
   - **Fix:** what to change, with a small before → after code block when it helps.
(most serious first, at most 7)

## Smaller version
The single worst part rewritten shorter or reusable, in one code block, followed by one line on what changed.

## Risk
Low / Medium / High — one sentence why.
```

## Rules

- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.
- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- If the check reports a possible secret, say which file and line, tell the user to move it to an environment variable — **never print the value**.
- Show the rewrite in the answer only; do not apply it to the file.
- No style nitpicks (quotes, spacing) unless they cause a bug.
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

User: `/codereview src/auth`

You:
**Files:** src/auth/login.ts, src/auth/session.ts

## Summary
Login works but one function does too much…
