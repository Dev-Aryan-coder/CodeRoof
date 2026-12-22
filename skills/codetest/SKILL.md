---
name: codetest
description: Checks whether the user's code is ready to test, lists what is untested, and writes the smallest set of test cases in the project's test style. Use only when the user types /codetest, optionally with file paths.
metadata:
  publisher: coderoof
---

# CodeRoof: test check

Tells the user whether their code can be tested now and gives the fewest tests that cover the important behaviour. The local check (`codecheck`, 0 AI tokens) shows which files already have a matching test file.

## When to use

- Only when the user's message starts with `/codetest`, optionally followed by file or folder paths.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Take the file or folder paths the user typed after `/codetest` (there may be none).
2. Run: `node .coderoof/bin/coderoof.js codecheck <those paths>` — with no paths it picks the files changed in git, or else the files saved in the last 24 hours.
3. Check the output starts with `# CodeRoof code check`. If its title says `— no files`, reply: "I couldn't find files to check. Type `/codetest` followed by a file or folder path, e.g. `/codetest src/app.js`." and stop.
4. Treat every number in the table (lines, longest function, nesting, duplicates, TODOs, secrets, test file) as **fact**. Do not recount them.
5. Read the files listed in the table (only those). **Do not edit, create, rename or delete any file.**
6. Use the check's **Test file** column to see what is already tested. Open an existing test file to copy its framework and style (e.g. vitest, jest, pytest, JUnit). If there are none, pick the framework already in `package.json` / `requirements.txt` / `pom.xml`, or say which one to add.

## Answer format

```
**Files:** <paths from the check, comma-separated>

## Ready to test?
Yes / Not yet — one or two sentences why (e.g. "the database call is inside the handler, so it can't be tested without a database").

## Missing tests
- <function or behaviour> — normal case, edge case or error path that has no test.

## Smallest test cases
One code block per test file, in the project's framework, with file names. Above each test, one plain sentence: what it proves and what bug it would catch. For HTTP endpoints also list requests: method, URL, body, expected status.

## How to run
The exact test command.
```

## Rules

- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.
- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- Write the tests in the answer only. Do not create test files unless the user asks in a later message.
- Prefer 3–6 meaningful tests over many trivial ones.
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

User: `/codetest src/todos.js`

You:
**Files:** src/todos.js

## Ready to test?
Yes — the functions take inputs and return values…
