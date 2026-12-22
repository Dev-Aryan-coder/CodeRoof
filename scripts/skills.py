# Generates skills/<name>/SKILL.md for every CodeRoof chat command.
# Run: python scripts/skills.py   (the .md files are what ships; this script only keeps them consistent)
import os

ROOT = os.path.join(os.path.dirname(__file__), '..', 'skills')
CLI = 'node .coderoof/bin/coderoof.js'

NOT_CONNECTED = 'CodeRoof is not connected in this project yet. Open the Command Palette (Ctrl+Shift+P) and run **CodeRoof: Connect Project**, then try again.'

COMMON_RULES = """- Run the command from the **workspace root** (the folder that contains `.coderoof/`). Use the terminal tool; do not ask the user to run it.
- The command needs no network and uses **0 AI tokens**. Do not try to reproduce its work yourself if it fails.
- Never open, print or quote `.env` files, keys, tokens or passwords — even if a file the command lists contains them."""

TROUBLE = f"""## If something goes wrong

| What you see | What to do |
|---|---|
| `.coderoof/bin/coderoof.js` does not exist, or the output says "CodeRoof is not connected" | Reply only: "{NOT_CONNECTED}" |
| `node` is not recognised | Reply only: "CodeRoof needs Node.js on this PC. Install it from nodejs.org, restart the editor and try again." |
| Any other error | Show the first 5 lines of the error in a code block and say: "Run **CodeRoof: Show Logs** from the Command Palette for details." Do not retry more than once. |"""


def skill(name, desc, title, purpose, when, steps, output, rules, example, code=False):
    body = f"""---
name: {name}
description: {desc}
metadata:
  publisher: coderoof
---

# CodeRoof: {title}

{purpose}

## When to use

{when}

## Steps

{steps}

## Answer format

{output}

## Rules

{rules}
{COMMON_RULES}

{TROUBLE}

## Example

{example}
"""
    d = os.path.join(ROOT, name)
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, 'SKILL.md'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(body)
    assert len(desc) < 300, (name, len(desc))


ONLY_WHEN = lambda cmd, extra='': f"- Only when the user's message starts with `/{cmd}`{extra}.\n- Not for general questions about reports, agreements or code — answer those normally without this skill."

# ---------------------------------------------------------------- ledger / report commands
skill(
    'connect-coderoof',
    'Checks that CodeRoof is recording this project\'s AI answers (recording on/off, answer counts, last capture). Use only when the user types /connect-coderoof.',
    'check connection',
    'CodeRoof records every AI answer in this project into `.coderoof/ledger.json` so the user can mark answers agreed / disagreed and export a report. This skill confirms that recording works and shows its current state.',
    ONLY_WHEN('connect-coderoof'),
    f"""1. Run: `{CLI} status`
2. Check the output starts with `CodeRoof status —`. If it does not, follow **If something goes wrong**.
3. Reply with the output exactly as printed, inside a code block.
4. Add one line after it, picked from the output:
   - `Recording:   PAUSED` → "Recording is paused — run **CodeRoof: Resume Recording** to continue."
   - `Answers:     0` → "Connected. Ask me something and the answer will be recorded after my reply."
   - otherwise → "CodeRoof is connected and recording."
""",
    'A code block with the status output, then the one line from step 4. Nothing else.',
    '- Do not explain what CodeRoof is unless the user asks.\n- Do not change any setting yourself.',
    """User: `/connect-coderoof`

```
CodeRoof status — my-app
  Recording:   ON
  Answers:     12 (5 agreed, 1 disagreed, 4 open, 2 need review)
  ...
```
CodeRoof is connected and recording.""",
)

skill(
    'report',
    'Shows the summary of this project\'s recorded AI answers — agreed, disagreed, open and needs-review counts with titles. Use only when the user types /report.',
    'summary in chat',
    'Prints the summary CodeRoof keeps of this project: which AI answers the user agreed with, disagreed with, left open, or still needs to decide. The numbers come from the ledger, not from your memory of this chat.',
    ONLY_WHEN('report') + '\n- For a file the user can share, the user wants `/report-pdf` or `/report-word` instead.',
    f"""1. Run: `{CLI} summary`
2. Check the output is not empty and does not say "not connected". Otherwise follow **If something goes wrong**.
3. Reply with the output exactly as printed (it is already Markdown).
4. If it lists answers that need review, end with: "Open the CodeRoof dashboard → **To decide** to settle them in one click."
""",
    'The command output unchanged, plus at most the one closing line from step 4.',
    '- Never add, remove, reorder or reword answers in the summary — the user relies on it being exact.\n- Do not label any answer yourself; only the user decides.',
    """User: `/report`

You: the summary as printed, then "Open the CodeRoof dashboard → **To decide** to settle them in one click." when it lists answers to review.""",
)

for name, fmt, label, ext in [('report-pdf', 'pdf', 'PDF', '.pdf'), ('report-word', 'docx', 'Word', '.docx')]:
    skill(
        name,
        f'Saves the {label} report of this project\'s agreed AI answers, word for word, with 0 AI tokens, and returns the file path. Use only when the user types /{name}.',
        f'{label} report',
        f'Builds the project report as a {label} file ({ext}). It contains **only the answers the user agreed with**, copied word for word, plus a short appendix of open questions. The file is made locally from the ledger — no AI writes or rewrites it.',
        ONLY_WHEN(name),
        f"""1. Run: `{CLI} {fmt}`
2. Check the output starts with `Report saved:` and contains a path ending in `{ext}`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed.
4. If it says `(0 agreed answers`, add: "The report is empty because no answer is marked Agreed yet. Mark answers in the CodeRoof dashboard, then run `/{name}` again."
""",
        'The saved line exactly as printed (it holds the path), plus the line from step 4 when it applies.',
        '- Do not summarise, rewrite or open the report.\n- Do not mark answers as agreed to fill an empty report.',
        f"""User: `/{name}`

You: `Report saved: coderoof-reports/CodeRoof-Report{ext} (5 agreed answers, 0 AI tokens)`""",
    )

# ---------------------------------------------------------------- code commands
CODE_PREP = lambda cmd: f"""1. Take the file or folder paths the user typed after `/{cmd}` (there may be none).
2. Run: `{CLI} codecheck <those paths>` — with no paths it picks the files changed in git, or else the files saved in the last 24 hours.
3. Check the output starts with `# CodeRoof code check`. If its title says `— no files`, reply: "I couldn't find files to check. Type `/{cmd}` followed by a file or folder path, e.g. `/{cmd} src/app.js`." and stop.
4. Treat every number in the table (lines, longest function, nesting, duplicates, TODOs, secrets, test file) as **fact**. Do not recount them.
5. Read the files listed in the table (only those). **Do not edit, create, rename or delete any file.**"""

DEPTH = '''- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.'''

FILES_LINE = '- The first line **must** be `**Files:** ` followed by the comma-separated paths from the check table — CodeRoof uses it to file this answer under those files in the Code Report.'

skill(
    'codeunderstand',
    'Explains how the user\'s code works to a beginner, file by file and step by step, using local code facts. Use only when the user types /codeunderstand, optionally followed by file paths.',
    'understand code',
    'Gives a beginner-friendly explanation of real files in this project. A local check (`codecheck`, 0 AI tokens) first picks the files and measures them, so the explanation is based on facts and stays focused. The user can later mark the explanation Agreed to put it in their Code Report.',
    ONLY_WHEN('codeunderstand', ', optionally followed by file or folder paths'),
    CODE_PREP('codeunderstand') + """
6. Write the explanation for someone new to programming: short sentences, every technical word explained the first time it appears, real line numbers from the files.""",
    """```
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
```""",
    FILES_LINE + '\n' + DEPTH + '\n- Explain only — no reviews, no suggested rewrites (that is `/codereview`).\n- If a file is longer than 400 lines, explain its main parts and say which parts were skipped.',
    """User: `/codeunderstand src/app.js`

You:
**Files:** src/app.js

## What it does
This file starts a small web server…""",
    code=True,
)

skill(
    'codereview',
    'Reviews the user\'s code for bugs, long or repeated code, deep nesting, leaked secrets and missing tests, backed by local code metrics. Use only when the user types /codereview, optionally with file paths.',
    'code review',
    'A focused review of real files in this project. The local check (`codecheck`, 0 AI tokens) measures function length, nesting, duplicated blocks, TODOs, unused exports, possible secrets and missing tests; you turn those facts into a short, prioritised review with one concrete improvement.',
    ONLY_WHEN('codereview', ', optionally followed by file or folder paths'),
    CODE_PREP('codereview') + """
6. Start from the check's **Findings** list (worst first), then add real bugs you see while reading (wrong conditions, unhandled errors, unsafe input). Every problem must point at a file and line.""",
    """```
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
```""",
    FILES_LINE + '\n' + DEPTH + '\n- If the check reports a possible secret, say which file and line, tell the user to move it to an environment variable — **never print the value**.\n- Show the rewrite in the answer only; do not apply it to the file.\n- No style nitpicks (quotes, spacing) unless they cause a bug.',
    """User: `/codereview src/auth`

You:
**Files:** src/auth/login.ts, src/auth/session.ts

## Summary
Login works but one function does too much…""",
    code=True,
)

skill(
    'codetest',
    'Checks whether the user\'s code is ready to test, lists what is untested, and writes the smallest set of test cases in the project\'s test style. Use only when the user types /codetest, optionally with file paths.',
    'test check',
    'Tells the user whether their code can be tested now and gives the fewest tests that cover the important behaviour. The local check (`codecheck`, 0 AI tokens) shows which files already have a matching test file.',
    ONLY_WHEN('codetest', ', optionally followed by file or folder paths'),
    CODE_PREP('codetest') + """
6. Use the check's **Test file** column to see what is already tested. Open an existing test file to copy its framework and style (e.g. vitest, jest, pytest, JUnit). If there are none, pick the framework already in `package.json` / `requirements.txt` / `pom.xml`, or say which one to add.""",
    """```
**Files:** <paths from the check, comma-separated>

## Ready to test?
Yes / Not yet — one or two sentences why (e.g. "the database call is inside the handler, so it can't be tested without a database").

## Missing tests
- <function or behaviour> — normal case, edge case or error path that has no test.

## Smallest test cases
One code block per test file, in the project's framework, with file names. Above each test, one plain sentence: what it proves and what bug it would catch. For HTTP endpoints also list requests: method, URL, body, expected status.

## How to run
The exact test command.
```""",
    FILES_LINE + '\n' + DEPTH + '\n- Write the tests in the answer only. Do not create test files unless the user asks in a later message.\n- Prefer 3–6 meaningful tests over many trivial ones.',
    """User: `/codetest src/todos.js`

You:
**Files:** src/todos.js

## Ready to test?
Yes — the functions take inputs and return values…""",
    code=True,
)

skill(
    'codereport',
    'Lists the files the AI explained, reviewed or tested in this project and every code answer with its status, then adds a short overview. Use only when the user types /codereport.',
    'code report',
    'Shows the facts behind the Code Report: which files were explained or reviewed with `/codeunderstand`, `/codereview` and `/codetest`, and the status of each answer (agreed, open, to decide; answers the user disagreed with are listed as left out). The facts come from the ledger (0 AI tokens); you only add a short overview.',
    ONLY_WHEN('codereport') + '\n- For a file the user can share, the user wants `/codereport-pdf` or `/codereport-word`.',
    f"""1. Run: `{CLI} codereport`
2. Check the output starts with `# CodeRoof code report`. Otherwise follow **If something goes wrong**.
3. Reply with the output exactly as printed.
4. Read only the files it lists (at most 10) and add the **Overview** section below. **Do not edit any file.**
5. If it says `none yet` under **Code answers in the Code Report** and lists no files, skip the overview and say: "Run `/codeunderstand`, `/codereview` or `/codetest` on your files first."
""",
    """The command output unchanged, then:

```
## Overview
3–5 plain sentences on what these files do together and how they connect.
```""",
    '- Never change the facts in the output (files, counts, statuses).\n- The overview describes the code; it does not review it.',
    """User: `/codereport`

You: the facts as printed, then "## Overview" with 3–5 sentences.""",
    code=True,
)

for name, fmt, label, ext in [('codereport-pdf', 'pdf', 'PDF', '.pdf'), ('codereport-word', 'docx', 'Word', '.docx')]:
    skill(
        name,
        f'Saves the overall Code Report as {label} — every code explanation, review and test check, word for word, with its status, 0 AI tokens. Use only when the user types /{name}.',
        f'Code Report {label}',
        f'Builds the overall Code Report as a {label} file ({ext}): every `/codeunderstand`, `/codereview`, `/codetest` and `/codereport` answer, grouped by file, copied word for word, each marked Agreed / Open / To decide. Answers the user disagreed with are left out (titles only). It is made locally from the ledger — no AI writes it.',
        ONLY_WHEN(name),
        f"""1. Run: `{CLI} codereport {fmt}`
2. Check the output starts with `Code Report saved:` and contains a path ending in `{ext}`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed (it may already include a hint when there are no code answers yet).
""",
        'The saved line exactly as printed. Nothing else.',
        '- Do not summarise, rewrite or open the report.\n- Do not mark answers as agreed to fill an empty report.',
        f"""User: `/{name}`

You: `Code Report saved: coderoof-reports/CodeRoof-Code-Report{ext} (10 code answers, 3 agreed, 0 AI tokens)`""",
        code=True,
    )

# ---------------------------------------------------------------- codebase commands (Phase 13, CodeRoof Pro)
PRO_NOTE = '**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.'
CB_PREP = lambda sub, check: f"""1. Run: `{CLI} codebase {sub}` — it scans the whole project locally (0 AI tokens; `.gitignore`, `node_modules`, `dist`, binaries, files over 200 KB and secret files are skipped) and reuses its cache, so unchanged files are not read again.
2. Check the output starts with `{check}`. Otherwise follow **If something goes wrong**.
3. Treat every number, path and line in the output as **fact**. Do not recount or re-scan."""

skill(
    'codebase-understand',
    'CodeRoof Pro — explains a whole codebase file by file for a beginner — a local project map plus a deep, simple explanation of every file, in batches, skipping files already explained. Use only when the user types /codebase-understand or /codebase-helper.',
    'understand the whole codebase (Pro)',
    PRO_NOTE + '\n\nA local scan builds the project map (folders, entry points, who uses whom) and picks the next batch of up to 8 files that have no up-to-date explanation. You read only those files and write a deep, beginner-friendly explanation of each. CodeRoof stores each summary with the file\'s hash, so a file is never summarised twice unless it changes. The summaries go into the Codebase Guide (`/codebase-report-pdf`).',
    "- Only when the user's message starts with `/codebase-understand` or `/codebase-helper`.\n- For one or a few files the user wants `/codeunderstand` instead.",
    CB_PREP('understand', '# CodeRoof Pro — codebase understand') + """
4. If **This batch** says `nothing to analyse`, reply with the **Summaries** line and that sentence only, and stop.
5. Read **only** the files in the **This batch** table. **Do not edit, create, rename or delete any file.** Never open `.env` files or keys.
6. Write the answer in the format below. Use the map from the output for the **How it fits together** part (do not copy the whole map).""",
    """```
**Files:** <the batch's paths, comma-separated>

## How it fits together
3–5 plain sentences: what the project does, where it starts, and how the main parts talk to each other.

### <exact path from the batch table>
**In one sentence:** what this file is for, in everyday words.

**Think of it like:** one real-life comparison (e.g. "the reception desk that sends every visitor to the right room").

**How it works, step by step:**
1. `L1–6` — what happens first and why.
2. `L8–15` — what happens next …
(follow the order the code runs in; 3–8 steps)

**Main parts:**
- `functionName(param)` (L12) — what it takes in, what it gives back, and who calls it.
(every function or route in the file; for a big file the 8 most important)

**Example:** one real input followed through the file (e.g. "when someone opens `/todos/3`, L8 reads `3`, L10 asks `db.js` … and the user gets `{ id: 3, title: 'Buy milk' }`").

**Connected to:** the project files it uses and that use it, plus databases, files or outside services it talks to.

**Good to know:** 1–3 things a beginner could trip over when changing this file (facts only — no fixes).

### <next path>
…
```""",
    "- One `### <path>` section per file in the batch, with the path written **exactly** as in the table — CodeRoof reads these headings to store the explanations.\n- Inside a file's section use only the **bold labels** shown — **never another `#` heading** (a new heading ends the file's section). No code blocks, no reviews, no fixes.\n- Every label for every file; about 150–300 words per file (more for big or central files).\n" + DEPTH + "\n- End with: \"Run `/codebase-understand` again for the next batch\" when the output says more files are left.",
    """User: `/codebase-understand`

You:
**Files:** src/app.js, src/db.js

## How it fits together
This is a small to-do API. `src/app.js` starts the server…

### src/app.js
Starts the web server and defines the `/todos` routes…""",
    code=True,
)

skill(
    'codebase-review',
    'CodeRoof Pro — reviews the whole codebase — local metrics rank every file (long functions, nesting, repeats, secrets, missing tests), then you review the worst files. Use only when the user types /codebase-review.',
    'review the whole codebase (Pro)',
    PRO_NOTE + '\n\nThe local check measures every file in the project and ranks them worst first (0 AI tokens). You review only the top 5 files it names, so the review stays short and cheap.',
    "- Only when the user's message starts with `/codebase-review`.\n- For specific files the user wants `/codereview` instead.",
    CB_PREP('review', '# CodeRoof Pro — codebase review') + """
4. Read only the files under **Worst 5 files — review these**. **Do not edit any file.**
5. For each, confirm or add real problems (bugs, unhandled errors, unsafe input) with file and line.""",
    """```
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
```""",
    DEPTH + "\n- Quote the check's numbers instead of guessing (e.g. \"`saveTodo` is 84 lines\").\n- Never print secret values — say the file and line only.\n- Suggest fixes in the answer only; do not apply them.",
    """User: `/codebase-review`

You:
**Files:** src/routes/todos.js, src/db.js
## Overall
Small and readable, but `src/db.js` builds SQL from input…""",
    code=True,
)

skill(
    'codebase-test',
    'CodeRoof Pro — finds test gaps across the whole codebase — files and exports without tests and HTTP endpoints no test calls — then suggests the most valuable tests. Use only when the user types /codebase-test.',
    'test gaps across the codebase (Pro)',
    PRO_NOTE + '\n\nThe local check lists every test file, every file and exported function that no test mentions, and every HTTP endpoint (Express, Spring, Flask/FastAPI, ASP.NET) that no test calls (0 AI tokens). You turn that into a short, prioritised test plan.',
    "- Only when the user's message starts with `/codebase-test`.\n- For tests of specific files the user wants `/codetest` instead.",
    CB_PREP('test', '# CodeRoof Pro — codebase test gaps') + """
4. Open one existing test file (if any) to copy the framework and style. **Do not create or edit files.**""",
    """```
## Test gaps
2 sentences: how well the project is tested and the riskiest gap.

## Suggested tests (most valuable first)
1. **<endpoint or file>** — what to test (normal case, edge case, error), in plain words, and what bug each test would catch.
(at most 10)

## First test to write
One code block in the project's framework, with the file name.

## How to run
The exact test command.
```""",
    DEPTH + "\n- Endpoints marked ✗ in the output come first.\n- Write tests in the answer only.",
    """User: `/codebase-test`

You:
## Test gaps
Only the GET route is tested; `POST /todos` has no test…""",
    code=True,
)

skill(
    'codebase-security',
    'CodeRoof Pro — security check of the whole codebase — local checks for hard-coded secrets, SQL and shell injection, eval, open CORS, XSS, TLS off, weak hashes; you review only flagged files. Use only when the user types /codebase-security.',
    'security check (Pro)',
    PRO_NOTE + '\n\nLocal checks run first on every file (0 AI tokens, secret values are never shown). You then look only at the flagged files to confirm real risks and give fixes. `npm audit` (dependency vulnerabilities) runs only when the user types `/codebase-security audit`, because it contacts the npm registry.',
    "- Only when the user's message starts with `/codebase-security`.",
    f"""1. If the user typed `audit` after the command, run `{CLI} codebase security audit`; otherwise run `{CLI} codebase security`.
2. Check the output starts with `# CodeRoof Pro — codebase security`. Otherwise follow **If something goes wrong**.
3. Treat every finding as **fact**. Read only the files under **Flagged files** (at most 10). **Do not edit any file.** Never open `.env` files or keys.""",
    """```
## Risk
High / Medium / Low — one sentence why.

## Confirmed problems (worst first)
1. **<severity> · <path>:<line> — short title**
   - **What it means:** the problem in plain words (explain terms like SQL injection or CORS).
   - **What an attacker could do:** a concrete example on THIS code (e.g. "typing `1 OR 1=1` as the id returns every todo").
   - **Fix:** the steps, with a before → after code block.

## False alarms
- <path>:<line> — why it is safe (only if any).

## Do now
The 3 most urgent fixes.
```""",
    DEPTH + "\n- **Never print a secret value**, not even partly — say the file and line, and tell the user to rotate the key and move it to an environment variable.\n- Do not run any other security tool or command.\n- Suggest fixes in the answer only.",
    """User: `/codebase-security`

You:
## Risk
High — `src/db.js:12` builds SQL from the request…""",
    code=True,
)

for name, fmt, label, ext in [('codebase-report-pdf', 'pdf', 'PDF', '.pdf'), ('codebase-report-word', 'docx', 'Word', '.docx')]:
    skill(
        name,
        f'CodeRoof Pro — saves the Codebase Guide as {label} — project map, every file summary with its status, and security / code-health / test findings, 0 AI tokens. Use only when the user types /{name}.',
        f'Codebase Guide {label} (Pro)',
        PRO_NOTE + f'\n\nBuilds the Codebase Guide ({ext}) locally: the project map, the per-file summaries from `/codebase-understand` (summaries the user disagreed with are left out; files changed since their summary are marked) and the findings of the local security, code-health and test checks. No AI writes it.',
        ONLY_WHEN(name),
        f"""1. Run: `{CLI} codebase report {fmt}`
2. Check the output starts with `Codebase Guide saved:` and contains a path ending in `{ext}`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed.
""",
        'The saved line exactly as printed. Nothing else.',
        '- Do not summarise, rewrite or open the guide.\n- Do not write file summaries here — that is `/codebase-understand`.',
        f"""User: `/{name}`

You: `Codebase Guide saved: coderoof-reports/CodeRoof-Codebase-Guide{ext} (12 of 12 files summarised, 0 agreed, 2 high-severity finding(s), 0 AI tokens) — CodeRoof Pro (preview)`""",
        code=True,
    )

print('skills written')
