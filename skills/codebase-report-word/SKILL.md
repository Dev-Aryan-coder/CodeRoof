---
name: codebase-report-word
description: CodeRoof Pro — saves the Codebase Guide as Word — project map, every file summary with its status, and security / code-health / test findings, 0 AI tokens. Use only when the user types /codebase-report-word.
metadata:
  publisher: coderoof
---

# CodeRoof: Codebase Guide Word (Pro)

**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.

Builds the Codebase Guide (.docx) locally: the project map, the per-file summaries from `/codebase-understand` (summaries the user disagreed with are left out; files changed since their summary are marked) and the findings of the local security, code-health and test checks. No AI writes it.

## When to use

- Only when the user's message starts with `/codebase-report-word`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codebase report docx`
2. Check the output starts with `Codebase Guide saved:` and contains a path ending in `.docx`. Otherwise follow **If something goes wrong**.
3. Reply with the output line exactly as printed.


## Answer format

The saved line exactly as printed. Nothing else.

## Rules

- Do not summarise, rewrite or open the guide.
- Do not write file summaries here — that is `/codebase-understand`.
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

User: `/codebase-report-word`

You: `Codebase Guide saved: coderoof-reports/CodeRoof-Codebase-Guide.docx (12 of 12 files summarised, 0 agreed, 2 high-severity finding(s), 0 AI tokens) — CodeRoof Pro (preview)`
