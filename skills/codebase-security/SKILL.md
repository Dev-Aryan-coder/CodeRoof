---
name: codebase-security
description: CodeRoof Pro — security check of the whole codebase — local checks for hard-coded secrets, SQL and shell injection, eval, open CORS, XSS, TLS off, weak hashes; you review only flagged files. Use only when the user types /codebase-security.
metadata:
  publisher: coderoof
---

# CodeRoof: security check (Pro)

**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.

Local checks run first on every file (0 AI tokens, secret values are never shown). You then look only at the flagged files to confirm real risks and give fixes. `npm audit` (dependency vulnerabilities) runs only when the user types `/codebase-security audit`, because it contacts the npm registry.

## When to use

- Only when the user's message starts with `/codebase-security`.

## Steps

1. If the user typed `audit` after the command, run `node .coderoof/bin/coderoof.js codebase security audit`; otherwise run `node .coderoof/bin/coderoof.js codebase security`.
2. Check the output starts with `# CodeRoof Pro — codebase security`. Otherwise follow **If something goes wrong**.
3. Treat every finding as **fact**. Read only the files under **Flagged files** (at most 10). **Do not edit any file.** Never open `.env` files or keys.

## Answer format

```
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
```

## Rules

- **Deep but simple.** Write for someone new to programming: short sentences, everyday words, and explain every technical word the first time you use it. Use real names, line numbers and an example from THIS project. A complete, clear explanation is better than a short one — never answer with a single vague sentence.
- **Never print a secret value**, not even partly — say the file and line, and tell the user to rotate the key and move it to an environment variable.
- Do not run any other security tool or command.
- Suggest fixes in the answer only.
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

User: `/codebase-security`

You:
## Risk
High — `src/db.js:12` builds SQL from the request…
