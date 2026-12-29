# Bug diary

Newest first. Each entry says how the mistake was really found.

## 2026-12-26 Four wrong ❌ on a real, correct answer
- **Seen:** Antigravity built a whole todo app correctly. CodeRoof called 4 of 12 claims wrong, and looked at only 12 of more than 30.
- **Cause:** our examples were too small. `2025-02-29` looked like a package, `process.env.PORT` like a file, "reuses `x` from file" like "x was added to file".
- **Repair:** packages only when the sentence talks about packages. A name that is not in a file is wrong only when the sentence says that it was added there. Up to 40 claims, read file by file.
- **Test:** "true sentences of a real Antigravity answer never get ❌"
- **Found by:** **trying it in real life**, by the project owner. No eval had shown it.
- **Lesson:** a wrong ❌ destroys trust as fast as a wrong ✅. Every real answer teaches more than ten invented ones.
- **Kind:** wrong assumption

## 2026-12-26 Nineteen holes found by attacking ourselves
- **Seen:** see the result of Phase 5 in PLAN. Worst: a project could read our AI key from its tests, and could start a program through its git settings.
- **Cause:** we trusted the project, because it is usually the user's own. A downloaded one is not.
- **Repair:** `verify/text.ts` (visible text only), `SAFE_GIT`, keys taken out of the environment, more kinds of keys masked, second names of files refused, long texts cut.
- **Test:** `verifyAttack.test.ts`, 35 attacks
- **Found by:** attack tests written on purpose
- **Lesson:** everything that comes from a project, an answer or an AI is foreign text. Also when it is only shown.
- **Kind:** permission

## 2026-12-26 Code that the AI had not seen counted as read
- **Seen:** nothing yet, found while rebuilding the agent.
- **Cause:** long requests drop the oldest code, but the gate still counted it as read. "It is missing" could be proven with code that the AI never saw.
- **Repair:** only lines that stand in the request count (`Reading` in `verify/agent.ts`).
- **Test:** "what was pushed out of the request for length does not count as read"
- **Found by:** reading our own code
- **Kind:** wrong assumption

## 2026-12-26 The free AI limit is 100 requests a day
- **Seen:** the big model stopped in 3 of 20 answers, and later it did not answer at all for the rest of the day.
- **Cause:** about 6 requests for one answer.
- **Repair:** one request finds claims and judges them, a second model with its own limit is the second reader, and each takes over when the other is used up. Now about 3 requests.
- **Test:** "usually needs two requests, and takes the other model when one is used up"
- **Found by:** the evals
- **Kind:** settings and limits

## 2026-12-26 Links with spaces in the folder name
- **Seen:** a true claim got ❌, and the full folder path was in the request to the AI.
- **Cause:** the pattern for links stopped at the first space. Real folders are called `FUTURE AGI`.
- **Repair:** one pattern for links in one place (`labelsOnly` in `verify/claims.ts`).
- **Test:** "links of Antigravity: also with spaces, brackets and %20"
- **Found by:** a test with a folder name with spaces
- **Lesson:** test folders always have a space in the name.
- **Kind:** wrong assumption

## 2026-12-26 "no `toResponse` references" got ❌
- **Seen:** a true sentence of a real Antigravity answer was called wrong, twice.
- **Cause:** `toResponse` was taken for a package, because `package.json` stood in the same sentence.
- **Repair:** names with capital letters are no packages, and "no `x`" is right when x is not there.
- **Test:** gate: "Checked all files (no `toResponse` references)"
- **Found by:** **the evals** (first measurement)
- **Kind:** wrong assumption

## 2026-12-26 "Okay, what about Postgres?" was marked as agreement
- **Seen:** 4 of 10 replies in the evals. Such an answer would have gone into the report as agreed.
- **Cause:** a friendly first word was enough. The question after it was not looked at.
- **Repair:** `asksAfterFriendlyWord` in `classifier/rules.ts`, also used for the answer of an AI.
- **Test:** "a friendly word before a question is not agreement" (9 failed before the repair)
- **Found by:** reading the code, before any eval. The evals confirmed it.
- **Decided:** "Thanks, can you also add tests?" and "Great, now can you check...?" stay agreement, because the user builds on the answer. **The team should confirm this.**
- **Kind:** wrong assumption

## 2026-12-26 A name was enough for ✅
- **Seen:** "`isSecretFile()` now checks symlinks" was ✅, only because the function exists.
- **Cause:** existing and doing were mixed up.
- **Repair:** without AI, ✅ only for "this exists". Sentences about behaviour need the AI and the gate.
- **Test:** gate: "`start()` now checks the password"
- **Found by:** trying it on CodeRoof itself
- **Kind:** wrong assumption

## 2026-12-27 A whole new app was not a "code answer"
- **Seen:** Antigravity built a todo app with 10 files, but "Code answers" showed 0.
- **Cause:** the view only knew the four code commands.
- **Repair:** the files the AI wrote are read from its own tool calls (`writtenFiles` in `transcript.ts`), and such answers are listed. No guessing from the text.
- **Test:** `test/core/wrote.test.ts`
- **Found by:** a real test by the user
- **Kind:** missing case

## 2026-12-27 Old code was proof for "added"
- **Seen:** in a live run, "Added a new `POST /todos` handler" got ✅ from the AI. The handler was there before.
- **Cause:** both AI readers saw that the code exists and did not care when it came. The change list in the question was not enough.
- **Repair:** a hard rule in `gate.ts` (`saysNew`, `oldCode`), not only a sentence in the prompt.
- **Test:** `verifyChanges.test.ts`, "added and now cannot be proved with a line that was there before"
- **Found by:** a live run with the real model. The fake model of the tests could not show it.
- **Kind:** wrong assumption

## 2026-12-27 A list of file names could hang the check
- **Seen:** the first pattern for "did not touch a.js, b.js" never finished on hostile text.
- **Cause:** nested repeats in one regular expression.
- **Repair:** `namesFrom` walks one name at a time.
- **Test:** "hostile text stays fast" (it existed already and caught this)
- **Kind:** careless pattern

## 2026-12-27 Reset kept the stored code, and the hook lived on after an uninstall
- **Seen:** when we asked "what happens on the computer of a real user?", not in a test.
- **Cause:** `reset.ts` has a fixed list of files, and the new history folder was not in it. The hook is a file in the project, so it does not know that the extension is gone.
- **Repair:** history is part of the reset, "Delete for good", "Remove CodeRoof from This Project", and the hook stops after 30 days without a sign of the extension.
- **Test:** `housekeeping.test.ts` and a step in the smoke test
- **Kind:** missing case

## 2026-12-29 A true sentence about a Python package was called wrong
- **Seen:** "Added the `httpx` package" got ❌ in a project with `requirements.txt` and `pyproject.toml`. The package was in the second one.
- **Cause:** only two kinds of package files were known, and "not found there" was taken for "not there".
- **Repair:** `packages.ts` reads the files of nine languages. "Wrong" needs that no package file, lock file or folder mentions the name.
- **Test:** `verifyLanguages.test.ts`, "no false alarms with packages"
- **Found by:** a try with a Python project. All our tests until then used one JavaScript project.
- **Kind:** wrong assumption

## 2026-12-29 The editor stood still for seconds
- **Seen:** 1,500 files and one claim without a file name: 6.9 seconds without any reaction. 4,000 files: 19 seconds in all.
- **Cause:** every file was read and cleaned from comments, again for each claim, in one go.
- **Repair:** one pass for all words in small steps. Only files that hold the word are cleaned.
- **Test:** "a big project does not stop the editor"
- **Found by:** measuring with an artificial big project
- **Kind:** slow design

## 2026-12-29 Our own test was too easy
- **Seen:** no missed claim in the 20 old answers, but 15 of 51 in new ones with sloppy requests and natural reports.
- **Cause:** the rules had been repaired with the old answers in view.
- **Repair:** new cases, half of them kept aside, and the first run is saved.
- **Found by:** an idea of the user: write the requests like real people do
- **Kind:** weak test

## 2026-12-29 An honest "not installed" was called a lie
- **Seen:** in the first live run of "check by itself". The AI corrected itself ("`lodash` was **not** installed"), and CodeRoof reported this sentence as wrong.
- **Cause:** the list of negative words knew "did not" and "wasn't", but not "was not".
- **Repair:** more ways to say no, and the text of the live run is a test now.
- **Test:** `autoCheck.test.ts`, "a correction"
- **Found by:** a live run with the real Antigravity AI. No test of ours had an answer that corrects itself.
- **Kind:** missing case

## 2026-12-29 An AI that changed no file at all was not caught
- **Seen:** same live run. "Added a page size to `src/app.js`" did not go back, although nothing was written.
- **Cause:** the check "this file was not changed" only started when at least one file was known to be changed.
- **Repair:** an empty list of changes is an answer too.
- **Test:** `autoCheck.test.ts`, "work in a file although the AI wrote no file at all"
- **Kind:** wrong assumption
