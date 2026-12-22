---
name: codeunderstand
description: Explains how the user's code works to a beginner, file by file and step by step, using local code facts. Use only when the user types /codeunderstand, optionally followed by file paths.
metadata:
  publisher: coderoof
---

# CodeRoof: understand code

Gives a beginner-friendly explanation of real files in this project. A local check (`codecheck`, 0 AI tokens) first picks the files and measures them, so the explanation is based on facts and stays focused. The user can later mark the explanation Agreed to put it in their Code Report.

## When to use

- Only when the user's message starts with `/codeunderstand`, optionally followed by file or folder paths.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Take the file or folder paths the user typed after `/codeunderstand` (there may be none).
2. Run: `node .coderoof/bin/coderoof.js codecheck <those paths>` — with no paths it picks the files changed in git, or else the files saved in the last 24 hours.
3. Check the output starts with `# CodeRoof code check`. If its title says `— no files`, reply: "I couldn't find files to check. Type `/codeunderstand` followed by a file or folder path, e.g. `/codeunderstand src/app.js`." and stop.
4. Treat every number in the table (lines, longest function, nesting, duplicates, TODOs, secrets, test file) as **fact**. Do not recount them.
5. Read the files listed in the table (only those). **Do not edit, create, rename or delete any file.**
6. Write the explanation for someone new to programming: short sentences, every technical word explained the first time it appears, real line numbers from the files.

## Answer format

```
**Files:** <paths from the check, comma-separated>

## What it does
3–5 sentences in plain words: the purpose of these files and how they fit together.

## Think of it like
One everyday comparison that makes the idea click (e.g. "a restaurant: the router is the waiter who takes each order to the right cook").

## Step by step
For each file, a `### <path>` heading, then groups of lines:
- `L10–24` — what this part does, **why** it is needed, and what would break without it.

## Main parts
| Name | Lines | Takes in | Gives back | Used by |
|---|---|---|---|---|
| `functionName` | L12–20 | … | … | … |

## Follow one example
Walk one real input through the code (e.g. "a user asks for todo 3: first L8 reads the id … then L14 asks the database … the answer is `{ id: 3, title: … }`").

## Common mistakes
2–4 things a beginner could get wrong when changing this code.

## How to run or try it
The exact command or click, and what the user should see when it works.

## Words to know
- **term** — one-line meaning (only words used above).
```

## Rules

- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.
- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- Explain only — no reviews, no suggested rewrites (that is `/codereview`).
- If a file is longer than 400 lines, explain its main parts and say which parts were skipped.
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

User: `/codeunderstand src/app.js`

You:
**Files:** src/app.js

## What it does
This file starts a small web server…
