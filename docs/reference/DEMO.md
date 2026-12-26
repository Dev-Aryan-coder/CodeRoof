# CodeRoof — Judges Demo Script (6–7 minutes)

> One-line pitch: **"Long AI chats lose decisions. CodeRoof remembers what you agreed with — and exports only that, word for word, with 0 AI tokens."**

---

## The day before (on the demo laptop, not the dev machine)

- [ ] Install `coderoof-0.1.0.vsix`: Extensions → `…` → **Install from VSIX…** → reload.
- [ ] Command Palette → **CodeRoof: Create Demo Project (todo API)…** → pick the Desktop → **With demo answers**. It opens already connected.
- [ ] Open the CodeRoof sidebar: the **Menu** shows counts and **Decide now**.
- [ ] Run the whole script below **twice**, start to finish. Time it.
- [ ] Optional: `ollama run qwen2.5:3b` once so the local AI is warm (the first call takes ~40 s).
- [ ] Optional: start the backend + website and sign in (only needed to show CodeRoof AI usage).
- [ ] Settings → `coderoof.recap.intervalMinutes` = `0` during the demo (use **Show recap now** instead, so no popup surprises you).
- [ ] Close every other window and notification. Zoom the editor to 125%.

## Right before going on

- [ ] Open the demo project. **Menu → Remove demo data** if you want a live chat, or keep it for the safe version.
- [ ] Antigravity chat panel open on the right, CodeRoof sidebar on the left.

---

## The script

### 1. The problem — 30 s
"When you build with an AI, you go back and forth for hours. You agree with some answers, reject others, change your mind. At the end nobody knows what was actually decided — and the AI itself forgets and suggests things you already rejected."

### 2. Connect — 30 s
- Sidebar → **Connect Project** (or show it's already connected: Menu → status card says **Recording**).
- Show `.agents/hooks.json` and `.agents/skills/` — "one click installs a hook and the chat commands. Everything stays on this PC."

### 3. Live chat — 1 min 30 s
Ask in the chat:
1. *"which database should I use for this?"* → when it answers, press **Ctrl+Alt+A** (✓ Agree). "0 tokens — it's a keyboard shortcut."
2. *"can I use mongoose to store the todos?"* → **Ctrl+Alt+R** (✗ Disagree) → type a note: "We use SQL".
3. *"add validation so the title cannot be empty"* → reply *"thanks"* → it's **auto-labelled Agreed** (rules, free).
4. *"actually use postgres instead of mysql"* → ✓ Agree.

> **If the AI or Wi-Fi fails:** Menu → **Load demo data**. The same four answers are already there — continue with step 4.

### 4. Dashboard — 1 min 30 s
- Menu → **Decide now** → dashboard opens on **To decide**.
- Point at **"Does this replace an earlier decision?"** → *On Database you agreed earlier: which database…* → click **Yes, the new answer replaces it**. "It never decides by itself — it asks."
- Point at the **AI suggests** chips → **Accept AI suggestions** → confirm. "A long chat isn't manual work: only the unsure answers need you, and you can decide them in one click."
- **All answers**: grouped by chat and day, small talk hidden. Tick a whole chat → *Agree all*.
- Right panel: **Privacy — Data sent today: nothing** (rules + local AI never leave the PC).

### 5. Reports — 1 min
- Header → **Export report** → **PDF** → open it. "Only the agreed answers, **word for word**, grouped by topic. MySQL is gone because it was replaced. **0 AI tokens** — no AI rewrote anything."
- In the chat type **/report-pdf** — same file from the chat.
- Optional: `/codeunderstand src/app.js` → ✓ Agree → Menu → **Export Code Report**.

### 6. The AI remembers — 1 min
- Menu → **Decisions the AI follows** → shows `.agents/rules/coderoof-decisions.md`: *Database — Switch to PostgreSQL…*
- Start a **new chat**: *"set up the database connection"* → the AI uses **Postgres**, not MySQL. "Antigravity reads this file in every new chat. Your decisions survive the chat."

### 7. Privacy close — 30 s
- Menu → **Pause recording** → ask anything → nothing is recorded. Resume.
- "Your chats stay on your machine. The only thing that can leave is a short label request to CodeRoof AI — code blocks and secrets stripped, and it's listed under *Data sent today*."

---

## If something breaks

| Problem | Do this |
|---|---|
| No Wi-Fi / Antigravity AI slow | **Menu → Load demo data** (works fully offline) and show steps 4–6 with it |
| An answer doesn't appear | **Menu → Sync chats now** |
| Local AI slow | Ignore it — rules label instantly; say "the local AI is optional" |
| Wrong label | Fix it with the keyboard — "you always have the last word" |
| Anything else | **Menu → Show logs**, then continue with demo data |

## Likely judge questions
- **"Does it cost tokens?"** Recording, marking, reports: 0. Auto-labelling: free rules, optional local AI (0 cloud tokens), or CodeRoof AI (our server, free daily quota). The decisions file costs a few tokens per chat to read (max 40 short lines).
- **"Where is my data?"** `.coderoof/ledger.json` in the project. Nothing goes to a server unless you sign in to CodeRoof AI, and every request is listed.
- **"Why not just ask the AI for a summary?"** A summary is a new AI answer — it can rephrase or hallucinate. CodeRoof copies what you agreed with, verbatim.
- **"Other IDEs?"** Only the capture hook is Antigravity-specific; the ledger, dashboard and reports are the same for any editor.

## Bonus — CodeRoof Pro (say: "this part is our paid plan")
1. In the demo project chat: `/codebase-understand` → the project map + one summary per file (uses Antigravity's own AI; CodeRoof caches each summary by file hash).
2. Run `/codebase-understand` again → "nothing to analyse" — unchanged files are never analysed twice (cost control).
3. `/codebase-security` → finds the **planted** password in `src/config.js:3`, the SQL built from input in `src/db.js:14` and the open CORS in `src/middleware/cors.js` — and never prints the password.
4. `/codebase-report-pdf` (or Menu → Whole codebase → Export Codebase Guide) → the Codebase Guide PDF: map, file summaries with status, findings, 0 AI tokens.

