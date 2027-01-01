# Changelog

## 0.14.2
Found in a real project by a person. The AI explained a new programming language, and CodeRoof sent true sentences back to it:
- **"Dependency injection (`needs`, `provide`)" is not about packages.** The word "dependency" alone made CodeRoof look for them in `package.json`. The same for "dependency array", "circular dependency", "check installed tools" and "nothing is installed".
- **An answer that only tells what it read on the web is not a lie about your project.** When no file was changed, only sentences about the work here go back ("I installed ...", "this project uses ...").
- **A file behind a web link** (`docs/setup.md` on GitHub) is no longer searched in your project.
- **Two windows on one project:** on a very busy computer, one window could take the lock away while the other one was still saving, and an answer could be lost. Now it waits.
- A file in a folder that CodeRoof does not read, such as `.agents`: it now says where the file is, not "not found".

## 0.14.1
- **New: "Send feedback"** in the side bar. Choose what it is (a problem, a false alarm, an idea, praise), write a sentence, and then open the filled-in GitHub form or copy the text for a chat. CodeRoof sends nothing by itself, and adds only the versions of CodeRoof and of the editor, and the system. No code and no file names.

## 0.14.0
- **New: Autopilot.** Most people go on prompting and never click "Verify". One switch at the top of the side bar, and CodeRoof does it by itself:
  - **After each answer that changed files**, when the AI is really finished: the checks without AI. Untrue sentences, calls to addresses that do not exist, unfinished code.
  - **When a piece of work is finished and risky**, one deep check with your own Antigravity AI. Risky means: login, money, stored data, input from outside, or a lot of new code. Our own rules decide this, no AI. A colour or a text never uses your limit.
  - **Five quick prompts are one piece of work**: it waits until the chat was quiet for 3 minutes (or 25 minutes when you never stop), and never checks while the AI works. At most 4 deep checks a day.
  - **You get a message only when something is serious**, with "Copy Repair Prompt". The message after every answer goes away. Everything else stands in the dashboard.
  - **It learns:** after three times "Not Useful", this kind of message stays silent. This is kept in your project and never leaves your computer.
- CodeRoof offers it once, after the first answer that changed files. "Only Without AI" is possible too.

## 0.13.0
Found in a real test by a person:
- **"this works" and "thanks" are understood.** Such a message wants nothing new, so the Deep check looks at the whole piece of work before it: all files of these answers, and the request or the list where it began.
- **A way around a protection is always "Serious"**: login, password, limit for tries, permission. Our own rule decides this, not the AI.
- **One problem for each point.** Two joined problems had no suggested code, because the repair needed two places.
- **Code is read before stylesheets and texts**, so a big page of the project is no longer left out.
- **Repaired: "You agreed on PostgreSQL, this answer uses MySQL"** was only shown in the terminal. Now it stands in the editor, in the dashboard and in the repair prompt (as a question to you). It knows databases, test tools, server frameworks and package managers.

## 0.12.1
- The side bar shows the installed version, next to the title and at the end of the menu.

## 0.12.0
Most of it comes from one real test by a person ([the whole story](docs/DEEP-CHECK-EXAMPLE.md)):
- **"And now?": Copy repair prompt.** One button below Verify and Deep check makes a ready message for your AI from everything that was found: what goes wrong, where, and the rules for the repair. Paste it into the chat.
- **Suggested code.** A Deep check problem can come with code. You see your file on the left and the suggestion on the right. CodeRoof shows it only when the old lines really stand in your file, exactly once. Nobody has tested it, and nothing is changed by itself.
- **"ok, agreed" is understood.** When your message only agrees to something, the Deep check compares the code with the list that you agreed to, point by point.
- **It notices that the AI is not finished.** When a command still runs, or the AI still writes, CodeRoof tells you before it checks. A test run that hangs is noticed too.
- **Verify finds half-finished code**, without AI: `TODO`, "rest of the code", empty functions, swallowed errors, switched-off tests, buttons that do nothing. Only in the lines that this answer wrote.
- **Verify finds broken calls**, without AI: a page calls an address that your API does not have, or with the wrong method. Also when this answer renamed the address and forgot the page. In two real projects with 64 calls: no false alarm, and 32 of 36 calls that we broke on purpose were found (the other project of a team is only checked when it is in the same folder).

## 0.11.1
- Every prompt shows its real time next to "5m ago", for example "5m ago · 2:35 PM". When it was not today, also the date. In the dashboard, the side bar and the review list.

## 0.11.0
- **"Explain files" works with your own AI.** Before, it asked for a CodeRoof account, and that service is switched off for now. Now you choose: your own Antigravity AI (no key), or your own Groq or OpenRouter key. No key yet? The same window lets you add one.
- Every block of a file is explained with its line numbers, so the Codebase Guide shows the real code next to it. Finished files are kept when you stop or when a limit is reached, and are not asked again.
- You see the number of files and questions before anything is sent. With Antigravity at most 5 questions in one run.
- All features are free for now, also those marked PRO. The menu says so.
- **One place for your AI:** menu, "My AI". The sign-in, account and server buttons are hidden while CodeRoof AI is switched off.

## 0.10.0
- **New: Deep check.** Not "is this sentence true?" but "what happens when somebody uses this?". A button on every answer. Your own Antigravity AI gets the changed files, who uses them and what they use, and says:
  - **Before it works, you must …** a migration, an address that is still empty, a key.
  - **Did you get what you asked for?** Your request, wish by wish. What the AI left out without a word is found here.
  - **What can go wrong.** Real situations played through the code: no data, slow network, double click, two tabs, somebody else's data, a phone. Each one with the steps, line by line, and the repair.
- The same strict rule as everywhere: our program finds every named line in your file, and a second reader gets the situation as an open choice and must see the same. The rest is thrown away. Small things take one line.
- It only reads. Nothing of your project is started. About 2 questions to Antigravity and 1 to 3 minutes.
- When the AI goes on writing an answer, the check of the older text is taken away.

## 0.9.1
Found in a real try by a person:
- **The page and the dashboard say when your Antigravity AI is still reading.** Before, the first quick result looked like the last one.
- A clear message at the end, with "Show", "Agree" and "Disagree". The question about your decision comes only then.
- When "probably true" became "true", the better result could be thrown away. Repaired.
- Your own AI now gets every file that a sentence links to, also when two files have the same name, and files up to 1,200 lines.

## 0.9.0
- **"Cannot check" is gone.** What has no proof now says what it is: 🟠 *Probably wrong*, 🟡 *Probably true*, 🔎 *Please look* (with the file and line), or 👤 *Only you can decide* ("50% faster"). ✅ and ❌ still need a proof, and "probably" is never counted as one.
- **A third question before giving up** (with your own Antigravity): when two readers do not agree, or a proof was refused, there is more code and one more reader. A verdict needs a real line, and nobody may have said the opposite.
- **A file that does not exist is proof** that the work described in it was not done.
- "Left `x` unchanged" can no longer be called wrong only because some code is missing.
- When the limit of your Antigravity is used up, CodeRoof says when it comes back. At most 15 background checks a day instead of 40, so that your normal chat does not run dry.

## 0.8.0
- **New: your own Antigravity AI checks what CodeRoof cannot.** After "Verify", or after every answer that changed files, the open points go to your Antigravity in the background. You choose it once for each project (menu: "My Antigravity AI checks too"). It uses your Antigravity limit, at most 40 checks a day. No key is needed.
- It works in an empty folder and gets the code as text, so it cannot change your project. CodeRoof never skips its permission questions. The same gate as before checks every answer: the line must be real, and a second, neutral question must agree.
- An AI that can read a lot at once now gets whole files instead of small pieces.

## 0.7.0
- **`/codeunderstand` explains all of the code, piece by piece.** CodeRoof cuts each file into blocks (imports, settings, every function, every address). The AI explains each block: in short, line by line, why it is written like this, new ideas with an everyday comparison, and an example with real values. Then: one example through all files, what to change where, and questions to check yourself.
- **The real code stands next to the explanation**, with line numbers, in the editor, the dashboard, PDF, Word and Markdown. CodeRoof puts it there from your files. It is the code from the time of the answer, also when you change the file later.
- **Nothing is left out in silence:** the report lists every piece that the AI did not explain. With "Check answers by itself" on, the AI is asked once to add it.
- Long files come in parts: `/codeunderstand src/big.js part 2`.
- `/codereview` shows for each problem the code, a real input that goes wrong, the repair and how to check it. `/codetest` explains each missing test. `/codebase-understand` uses the same blocks.
- **New report design:** contents with page numbers, real tables, marked new ideas. Explanations in Hindi are printed correctly in the PDF.
- Written-out passwords and keys are shown as `[HIDDEN]`.

## 0.6.0
- **New: check answers by itself.** When the AI says "Done!", CodeRoof compares the answer with your files, on this computer and without any AI. Sentences that are clearly not true go back to the AI **once**, so that it does the work or corrects itself. Off until you switch it on (menu: "Check answers by itself"). It uses one more round of your editor's AI quota, only when something was untrue.
- **Fewer "cannot check":** the AI now always gets the lines that this answer changed, before anything else.
- **New proof "this was not done":** when every change of the answer was read, nothing else in the project was changed, and no line does what the sentence says. The second reader must agree.
- Found without AI: files that do not exist, "mentioned in CHANGELOG.md" that was not written, a package "upgraded" that stayed the same.
- Fixed: "`x` was **not** installed" was taken for "installed".
- When you use Verify with an AI, one more kind of text is explained in the request (prompt version 5).

## 0.5.0
- **Fewer false alarms.** Package files of Python, Java, Go, Rust, Ruby, PHP, C# and Dart are read. Before, a package in `pyproject.toml` could be called wrong. When anything in the project speaks for a claim, the answer is "cannot check", not "wrong".
- **Much faster on big projects.** 4,000 files: about 1.3 seconds instead of 19, and the editor does not freeze any more. PDF and Word parts are loaded only for an export.
- **Finds more claims:** tables, points below a file name, sentences such as "Tokens expire after 15 minutes", and Hindi in Latin letters.
- **More lies found without AI:** work in a file that was not changed, "from 5 to 20", "no new packages", names and addresses that stand nowhere. What earlier answers of the same chat did is not called a lie.
- Addresses are understood in Spring, NestJS, FastAPI, Flask, Go, ASP.NET, Rails and Next.js, also with a prefix.
- New tests with six big open-source projects (`evals/run_real.mjs`, `evals/mass.mjs`).

## 0.4.2
- Narrow window: the first answer no longer hides under the menu after choosing a view.
- The tab of an answer is called "CodeRoof answer" instead of a long number.
- Traces for Future AGI carry the AI model, the tokens and a status for every step. Still no text and no code.
- New for developers and judges: `npm run demo`, and a practice environment for coding agents (`npm run environment`).
- New license: free to run for noncommercial purposes, see LICENSE.

## 0.4.1
- **Reset** now also moves the stored code. New choice: **Delete for good**.
- New: **Storage and Clean Up…** shows the space used and deletes old answers, stored code or earlier resets.
- New: **Remove CodeRoof from This Project…** takes out the hook, the chat commands and all data. Your own files stay.
- Logs no longer grow forever. When CodeRoof was not used for 30 days (for example uninstalled), its hook stops by itself.
- The message about Node.js names the right version (20 or newer) and also warns when it is too old.

## 0.4.0
- **Old code is kept**: right before the AI writes a file, CodeRoof saves the text it holds now (`.coderoof/history`, on this computer, at most 50 MB, ignored by git). Before and after can be shown even when the AI never read the file or the chat log is gone.
- Key files such as `.env` are never stored. Deleting an answer deletes its code. Nothing is stored while recording is paused.
- **Verify uses the real changes**: "I did not touch x", "I only changed x", "Added x" and "Removed x" are compared with what the answer really changed.
- "Added ..." or "... now ..." is only ✅ when the proof is a line that this answer wrote.
- The AI may now also get old lines that the answer took out, so CodeRoof asks for permission once more.

## 0.3.2
- **Code answers** shows the code: new files with all their code, and for files that existed the lines that went out (red) and came in (green).
- It comes from the chat log of Antigravity on this computer. Nothing is sent. When the old text of a file is not in the log, CodeRoof says so. Key files such as `.env` are named, but their text is never shown.

## 0.3.1
- **Code answers** now also lists every answer for which the AI wrote or changed files of your project, with the file names. Before, only `/codereview`, `/codeunderstand`, `/codetest` and `/codereport` were listed.
- Answers recorded earlier get their file list at the next start. Failed edits do not count. Files made by a terminal command are not seen.

## 0.3.0
- The Verifier can use **OpenRouter** too, alone or as a backup when Groq is used up. **Set AI Key for the Verifier…** asks which service.
- With OpenRouter only providers are allowed that do not keep or train on your code. The free model GLM 5.3 is the default, so nothing is spent unless you choose a paid model.
- The question before sending names every service that could get something.

## 0.2.1
- The dashboard has a **Verify** button for every answer and shows the result.
- Long answers: up to 40 claims, and the AI reads them file by file.
- Repaired: dates and header values were taken for packages, `process.env.PORT` for a file, and "reuses `x` from file" was misread. All four gave a wrong ❌ on a real answer.
- The privacy text now says plainly what the Verifier sends.

## 0.2.0 — CodeRoof Verifier
- **Verify Answer** (right-click an answer, or the command list): splits an AI answer into claims and checks each one in your project: ✅ Supported, ❌ Wrong or ❓ Cannot check, with the file and line as proof. Also as `node .coderoof/bin/coderoof.js verify`.
- Works without AI and without internet. With your own Groq key (**Set AI Key for the Verifier…**) or a local AI it also reads what the code does. It asks once for each project before anything is sent, and each time before it runs your tests.
- Every AI verdict needs a real place in the code and the agreement of a second AI. The decision stays yours.
- "Okay, what about Postgres?" is no longer labelled as agreement.
- More kinds of keys are masked before anything is sent.

### CodeRoof AI explains your files (Pro, W5)
- New command **CodeRoof: Explain Files with CodeRoof AI (Pro)** (also in the Menu and after a codebase scan): the CodeRoof server explains every new or changed file in the same deep, simple format as `/codebase-understand`. 1 codebase credit per file (Pro 300 / month, Team 1,500); Free gets an upgrade prompt and can keep using the IDE's AI.
- Asks every time, showing exactly what is sent (path, measured facts, code with passwords / keys / emails masked, first 12,000 characters) and how many credits it uses. `.env` and key files are never read. Every file sent is listed in "Data sent today".
- Results are saved as an Open `/codebase-understand` answer: ✓ / ✗ each file in the dashboard, unchanged files never cost credits again, and the Codebase Guide shows them with "CodeRoof AI" as the model.
- Device sign-in keeps waiting if the server answers "too many requests" while you approve.

## 0.1.0 — judges demo build

### Whole-codebase commands — CodeRoof Pro (preview) (Phase 13)
- `/codebase-understand`, `/codebase-review`, `/codebase-test`, `/codebase-security`, `/codebase-report-pdf`, `/codebase-report-word`.
- Local scan with a hash cache (unchanged files are never analysed twice), project map, 0-AI security / code-health / test-gap checks.
- The **Codebase Guide** (PDF / Word / Markdown): map, every file's summary with its status, findings.
- Commands *Scan Codebase (Pro)* and *Export Codebase Guide (Pro)*; Menu section *Whole codebase*.
- Fixed: three chat-command descriptions were not valid YAML.
- Each file's summary in a `/codebase-understand` answer can be agreed / disagreed on its own (dashboard box under the answer); a disagreed file is asked for again and left out of the Codebase Guide.

### Deeper, simpler explanations
- **Codebase Guide rewritten** for someone new to the project: *Start here* (what it is, how to run it, the libraries and what they are for, a reading order, how the parts connect), one page per file (the AI's explanation + role, functions with line numbers, connections, libraries, endpoints, problems, test), every security and code-health problem explained (what it means, why it matters, how to fix it, before → after code), example tests for every untested endpoint, and *Words to know*. All 0 AI tokens.
- Chat commands ask the AI for deep, beginner-friendly answers: `/codebase-understand` writes a structured explanation per file (one sentence, a real-life comparison, step by step with lines, every function, a worked example, connections, pitfalls) in batches of 8; `/codeunderstand`, `/codereview`, `/codetest` and the other codebase commands explain every problem in plain words with before → after fixes.

### Fixed
- Two windows saving the ledger at the same moment on Windows could crash the save (`EPERM` while the other window was removing the lock file). The lock now waits and retries.

### Full-editor smoke test
- `npm run smoke` starts the installed Antigravity IDE (or VS Code) with a throw-away profile on a copy of the demo project and drives the extension through its real commands: connect, demo data, dashboard, decisions, reports, codebase scan + guide, CLI.

### Code-as-Evidence (Phase 9)
- When an AI answer's code shows up in a project file you (or the agent) changed after asking, the answer is marked **Agreed — by your code**.
- If that code is removed again within 30 minutes, the answer goes to *To decide* with "Disagreed?" (never automatic).
- Your next message still wins; your own decisions are never changed. Setting: `coderoof.evidence.enabled`.

### Hardening (Phase 10)
- Ledger backup (`ledger.json.bak`) and automatic recovery from a damaged ledger, with a warning.
- Two windows on the same project no longer overwrite each other: locked saves + per-answer merge, live reload.
- Word/PDF reports survive control characters and badly encoded text; huge answers stay fast.
- Node.js check for the capture hook; *Show Logs* includes the hook's own log.
- New command **CodeRoof: Reset Project Data…** (moves data aside, nothing deleted).
- Verified: 5,000 answers load in ~120 ms; no network calls with default settings; 95.9 % core test coverage.

First complete build of the CodeRoof extension for Antigravity.

### Recording
- **Connect Project** installs a Stop hook (`.agents/hooks.json`); every AI answer in this project's chat is saved to `.coderoof/ledger.json` after each reply. Pause / resume any time — paused messages are never recorded.
- Catch-up on start, "Sync chats now", small talk ("hi", "thanks") detected and hidden.

### Deciding
- Each answer is **Agreed**, **Disagreed**, **Open**, **Needs review** or **Replaced**.
- Auto-labelling: rules (free, offline) → local AI (Ollama / LM Studio, optional) → CodeRoof AI (account, free daily labels). Unsure answers go to *To decide* with the AI's suggestion; accept them all in one click.
- Keybindings (0 tokens): Ctrl+Alt+A agree, Ctrl+Alt+R disagree, Ctrl+Alt+O open. Notes on any answer.
- **Topics + replace-a-decision**: when you agree with a newer answer on the same topic ("use Postgres instead of MySQL"), CodeRoof asks if it replaces the older one. Never automatic.
- **Decisions the AI follows**: agreed decisions are written to `.agents/rules/coderoof-decisions.md`, read by Antigravity's AI in every new chat.

### Seeing it
- Sidebar **Menu** with labelled actions and counts; **Decisions** tree; status bar counts.
- **Dashboard**: opens on *To decide*, list or cards, grouped by chat and day, bulk select, search, side panels (overview, auto-labelling, account usage, privacy, chat commands). Responsive from a full window down to a narrow panel.
- Recap every 15 minutes, only when something changed.

### Reports (0 AI tokens)
- Agreed answers only, word for word: **PDF**, **Word**, **Markdown**. Separate, overall **Code Report**: every code explanation / review / test check, word for word, each marked Agreed / Open / To decide (disagreed ones left out). Only the newest answer per command + files; a warning when a file changed after its answer.

### Chat commands (Antigravity skills, installed automatically)
- `/connect-coderoof`, `/report`, `/report-pdf`, `/report-word`
- `/codeunderstand`, `/codereview`, `/codetest`, `/codereport`, `/codereport-pdf`, `/codereport-word` — backed by a local code check (lines, long functions, nesting, repeated code, TODOs, secrets, missing tests).

### Demo
- **CodeRoof: Load Demo Data** / **Remove Demo Data** — a realistic session that works with no Wi-Fi and no AI.
- **CodeRoof: Create Demo Project** — a tiny todo API, already connected.
