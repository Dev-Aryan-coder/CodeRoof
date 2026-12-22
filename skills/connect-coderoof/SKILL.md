---
name: connect-coderoof
description: Checks that CodeRoof is recording this project's AI answers (recording on/off, answer counts, last capture). Use only when the user types /connect-coderoof.
metadata:
  publisher: coderoof
---

# CodeRoof: check connection

CodeRoof records every AI answer in this project into `.coderoof/ledger.json` so the user can mark answers agreed / disagreed and export a report. This skill confirms that recording works and shows its current state.

## When to use

- Only when the user's message starts with `/connect-coderoof`.
- Not for general questions about reports, agreements or code — answer those normally without this skill.

## Steps

1. Run: `node .coderoof/bin/coderoof.js status`
2. Check the output starts with `CodeRoof status —`. If it does not, follow **If something goes wrong**.
3. Reply with the output exactly as printed, inside a code block.
4. Add one line after it, picked from the output:
   - `Recording:   PAUSED` → "Recording is paused — run **CodeRoof: Resume Recording** to continue."
   - `Answers:     0` → "Connected. Ask me something and the answer will be recorded after my reply."
   - otherwise → "CodeRoof is connected and recording."


## Answer format

A code block with the status output, then the one line from step 4. Nothing else.

## Rules

- Do not explain what CodeRoof is unless the user asks.
- Do not change any setting yourself.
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

User: `/connect-coderoof`

```
CodeRoof status — my-app
  Recording:   ON
  Answers:     12 (5 agreed, 1 disagreed, 4 open, 2 need review)
  ...
```
CodeRoof is connected and recording.
