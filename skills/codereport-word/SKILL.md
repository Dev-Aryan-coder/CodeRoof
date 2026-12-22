---
name: codereport-word
description: Saves the overall Code Report as Word — every code explanation, review and test check, word for word, with its status, 0 AI tokens. Use only when the user types /codereport-word.
metadata:
  publisher: coderoof
---

# CodeRoof: Code Report Word

Builds the overall Code Report as a Word file (.docx): every `/codeunderstand`, `/codereview`, `/codetest` and `/codereport` answer, grouped by file, copied word for word, each marked Agreed / Open / To decide. Answers the user disagreed with are left out (titles only). It is made locally from the ledger — no AI writes it.

## When to use

- Only when the user's message starts with `/codereport-word`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codereport docx`
2. Check the output starts with `Code Report saved:` and contains a path ending in `.docx`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed (it may already include a hint when there are no code answers yet).


## Answer format

The saved line exactly as printed. Nothing else.

## Rules

- Do not summarise, rewrite or open the report.
- Do not mark answers as agreed to fill an empty report.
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

User: `/codereport-word`

You: `Code Report saved: coderoof-reports/CodeRoof-Code-Report.docx (10 code answers, 3 agreed, 0 AI tokens)`
