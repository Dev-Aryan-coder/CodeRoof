---
name: report
description: Shows the summary of this project's recorded AI answers — agreed, disagreed, open and needs-review counts with titles. Use only when the user types /report.
metadata:
  publisher: coderoof
---

# CodeRoof: summary in chat

Prints the summary CodeRoof keeps of this project: which AI answers the user agreed with, disagreed with, left open, or still needs to decide. The numbers come from the ledger, not from your memory of this chat.

## When to use

- Only when the user's message starts with `/report`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.
- For a file the user can share, the user wants `/report-pdf` or `/report-word` instead.

## Steps

1. Run: `node .coderoof/bin/coderoof.js summary`
2. Check the output is not empty and does not say "not connected". Otherwise follow **If something goes wrong**.
3. Reply with the output exactly as printed (it is already Markdown).
4. If it lists answers that need review, end with: "Open the CodeRoof dashboard → **To decide** to settle them in one click."


## Answer format

The command output unchanged, plus at most the one closing line from step 4.

## Rules

- Never add, remove, reorder or reword answers in the summary — the user relies on it being exact.
- Do not label any answer yourself; only the user decides.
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

User: `/report`

You: the summary as printed, then "Open the CodeRoof dashboard → **To decide** to settle them in one click." when it lists answers to review.
