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
6. Start from the check's **Findings** list (worst first). Then look for real bugs: wrong conditions, missing checks of input, errors nobody handles, unsafe input (SQL, HTML, file paths), missing `await`, lost data. Follow the input from its start to its end.
7. For each bug, work out one real input by hand and see what the code gives. No input that goes wrong → it is not a bug, leave it out.

## Answer format

```
**Files:** <paths from the check, comma-separated>

## In short
2–3 sentences: what this code does, how good it is, and what to repair first.

| # | Problem | Where | How serious |
|---|---|---|---|
| 1 | … | `src/app.js:12` | High / Medium / Low |

## Problems

### 1. src/app.js:12 — short title in plain words

**What is wrong:** what the code does now, and what it should do.

**How it goes wrong:** a real input → what each step makes of it → the wrong result the user sees.

**Why it matters:** what this means for a user, or for the next developer.

**How to repair it:** the changed lines in a code block, then what is different and why this is enough.

**How to check:** what to do or type after the repair, and what must come out.

(most serious first, at most 7)

## What is good
1–3 things that are done well here, each with the reason. It helps to know what to keep.

## What I did not check
Things that this review cannot know, for example how other systems behave. One line each.

## Risk
Low / Medium / High — one sentence why.
```

## Rules

- **Every problem has its own `###` heading with `path:line` in it**, exactly like `### 1. src/app.js:12 — title`. Use the first line of the problem, or a range like `src/app.js:12-18`. CodeRoof puts the real code under this heading, so do not copy the old code. Show only the repaired code.
- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.
- **Write for a beginner.** Short sentences of about 15 words, everyday words. Explain a technical word the first time you use it, with an everyday comparison when it helps. No "simply", "just" or "obviously".
- **Write in the language of the user.** Asked in Hindi or Hinglish → explain in it. Keep `**Files:**` and the `path:line` in the headings as they are.
- Write paths plainly (`src/app.js`), never as `file:///` links.
- Quote the number of the check when there is one ("`handleLogin` is 84 lines, the limit is 50"), and say why that is a problem here.
- Not sure? Say "probably" and what would prove it. Never present a guess as a fact. No problems found? Say so. Do not invent any.
- If the check reports a possible secret, say which file and line, and tell the user to move it to an environment variable — **never print the value**.
- Show repairs in the answer only; do not apply them to the files.
- No points about style (quotes, spaces) unless they cause a bug.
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
