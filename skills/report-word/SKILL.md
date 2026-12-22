---
name: report-word
description: Saves the Word report of this project's agreed AI answers, word for word, with 0 AI tokens, and returns the file path. Use only when the user types /report-word.
metadata:
  publisher: coderoof
---

# CodeRoof: Word report

Builds the project report as a Word file (.docx). It contains **only the answers the user agreed with**, copied word for word, plus a short appendix of open questions. The file is made locally from the ledger — no AI writes or rewrites it.

## When to use

- Only when the user's message starts with `/report-word`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Run: `node .coderoof/bin/coderoof.js docx`
2. Check the output starts with `Report saved:` and contains a path ending in `.docx`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed.
4. If it says `(0 agreed answers`, add: "The report is empty because no answer is marked Agreed yet. Mark answers in the CodeRoof dashboard, then run `/report-word` again."


## Answer format

The saved line exactly as printed (it holds the path), plus the line from step 4 when it applies.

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

User: `/report-word`

You: `Report saved: coderoof-reports/CodeRoof-Report.docx (5 agreed answers, 0 AI tokens)`
