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
