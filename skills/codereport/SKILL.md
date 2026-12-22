---
name: codereport
description: Lists the files the AI explained, reviewed or tested in this project and every code answer with its status, then adds a short overview. Use only when the user types /codereport.
metadata:
  publisher: coderoof
---

# CodeRoof: code report

Shows the facts behind the Code Report: which files were explained or reviewed with `/codeunderstand`, `/codereview` and `/codetest`, and the status of each answer (agreed, open, to decide; answers the user disagreed with are listed as left out). The facts come from the ledger (0 AI tokens); you only add a short overview.

## When to use

- Only when the user's message starts with `/codereport`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.
- For a file the user can share, the user wants `/codereport-pdf` or `/codereport-word`.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codereport`
2. Check the output starts with `# CodeRoof code report`. Otherwise follow **If something goes wrong**.
3. Reply with the output exactly as printed.
4. Read only the files it lists (at most 10) and add the **Overview** section below. **Do not edit any file.**
5. If it says `none yet` under **Code answers in the Code Report** and lists no files, skip the overview and say: "Run `/codeunderstand`, `/codereview` or `/codetest` on your files first."


## Answer format

The command output unchanged, then:

```
## Overview
3–5 plain sentences on what these files do together and how they connect.
```

## Rules

- Never change the facts in the output (files, counts, statuses).
- The overview describes the code; it does not review it.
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

User: `/codereport`

You: the facts as printed, then "## Overview" with 3–5 sentences.
