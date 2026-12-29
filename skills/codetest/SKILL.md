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
Yes / Not yet — one or two sentences why (e.g. "the database call is inside the handler, so it can't be tested without a database"). If "Not yet": the smallest change that makes it possible.

| What | Tested now? |
|---|---|
| `addTodo` puts a task in the list | yes, `test/todos.test.js` |
| `addTodo` with an empty title | no |

## Missing tests

### 1. src/app.js:11-15 — an empty title

**What this code should do:** in one or two plain sentences.

**What nobody checks:** the case, and the bug that could slip in without anybody seeing it.

**The test:** a code block in the project's framework, ready to paste, with the file name above it.

**Read the test:** one short sentence for each step: what it prepares, what it calls, what it expects and why exactly that value.

(3–6 tests, the most dangerous gap first)

## How to run
The exact command, what you see when all is good, and what you see when a test fails.

## Words to know
| Word | Meaning in one line |
|---|---|
```

## Rules

- **Every missing test has its own `###` heading with `path:line` in it**, like `### 1. src/app.js:11-15 — title`. The lines are those of the code under test. CodeRoof puts that code under the heading, so do not copy it.
- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.
- **Write for a beginner.** Short sentences of about 15 words, everyday words. Explain a technical word the first time you use it, with an everyday comparison when it helps. No "simply", "just" or "obviously".
- **Write in the language of the user.** Asked in Hindi or Hinglish → explain in it. Keep `**Files:**` and the `path:line` in the headings as they are.
- Write paths plainly (`src/app.js`), never as `file:///` links.
- Work out the expected value from the code by hand. If the code gives a wrong value today, say so: this test will fail, and that is right.
- For HTTP endpoints name the method, the address, the body and the expected status.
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
