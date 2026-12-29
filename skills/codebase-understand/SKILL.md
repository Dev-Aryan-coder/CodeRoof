---
name: codebase-understand
description: CodeRoof Pro — explains a whole codebase file by file for a beginner — a local project map plus a deep, simple explanation of every file, in batches, skipping files already explained. Use only when the user types /codebase-understand or /codebase-helper.
metadata:
  publisher: coderoof
---

# CodeRoof: understand the whole codebase (Pro)

**CodeRoof Pro (preview).** Whole-codebase commands are part of the paid plan; during the preview they run for everyone. Mention "CodeRoof Pro" once in your answer.

A local scan builds the project map (folders, entry points, who uses whom) and picks the next files that have no up-to-date explanation: up to 8 files or about 350 lines. You get their code cut into blocks and explain every block for a beginner. CodeRoof stores each summary with the file's hash, so a file is never summarised twice unless it changes. The summaries go into the Codebase Guide (`/codebase-report-pdf`).

## When to use

- Only when the user's message starts with `/codebase-understand` or `/codebase-helper`.
- For one or a few files the user wants `/codeunderstand` instead.

## Steps

1. Run: `node .coderoof/bin/coderoof.js codebase understand` — it scans the whole project locally (0 AI tokens; `.gitignore`, `node_modules`, `dist`, binaries, files over 200 KB and secret files are skipped) and reuses its cache, so unchanged files are not read again.
2. Check the output starts with `# CodeRoof Pro — codebase understand`. Otherwise follow **If something goes wrong**.
3. Treat every number, path and line in the output as **fact**. Do not recount or re-scan.
4. If **This batch** says `nothing to analyse`, reply with the **Summaries** line and that sentence only, and stop.
5. Explain **only** the files of **This batch**. Their code stands under **The code of this batch, in blocks**, with the real line numbers. Where it says `read these lines in the file`, open the file. **Do not edit, create, rename or delete any file.** Never open `.env` files or keys.
6. Write the answer in the format below. Use the map from the output for the **How it fits together** part (do not copy the whole map).

## Answer format

```
**Files:** <the batch's paths, comma-separated>

## How it fits together
3–5 plain sentences: what the project does, where it starts, and how the main parts talk to each other.

### <exact path from the batch table>
**In one sentence:** what this file is for, in everyday words.

**Think of it like:** one real-life comparison (e.g. "the reception desk that sends every visitor to the right room").

**Connected to:** which project files use it and which it uses, plus databases, files or outside services.

#### L12–20 · addTodo(title)

**In short:** one or two sentences, without technical words.

**How it works**
- `L12` — what this line does, with its real names and values.
- `L13–15` — …

**Why it is written like this:** which problem it solves, and what would go wrong without it.

**New idea — <name>:** (only the first time) what it is, an everyday comparison, why it is needed here.

**Example:** a real input → what each step makes of it → the result.

(one `####` heading for every block of the output, in the same order)

**Good to know:** 1–3 things a beginner could trip over when changing this file (facts only — no fixes).

### <next path>
…
```

## Rules

- One `### <path>` section per file in the batch, with the path written **exactly** as in the table — CodeRoof reads these headings to store the explanations.
- **Every block of the output gets its own `#### L…` heading** with the same line numbers. CodeRoof puts the real code under it in the Codebase Guide, so do not copy the code. Inside a file's section use no other headings: a heading with one, two or three `#` ends the section.
- **Say what each line does and why it is there.** Do not only repeat the code in words. If the code does not tell the reason, say "probably, because …".
- **Length follows the block.** Imports, constants and export lines: `In short` and one or two points. A function with real logic gets all parts.
- **Write for a beginner:** short sentences, everyday words, real names and values from THIS project. Explain a technical word where it first appears.
- **Write in the language of the user.** Asked in Hindi or Hinglish → explain in it. Headings with paths and line numbers stay as they are.
- End with: "Run `/codebase-understand` again for the next batch" when the output says more files are left.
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

User: `/codebase-understand`

You:
**Files:** src/app.js, src/db.js

## How it fits together
This is a small to-do API. `src/app.js` starts the server…

### src/app.js
Starts the web server and defines the `/todos` routes…
