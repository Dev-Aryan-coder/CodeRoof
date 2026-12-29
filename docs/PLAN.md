# Plan: CodeRoof Verifier for Future AGI Hacks

> **"Your AI says it is done. CodeRoof checks."**
> Submit by **7 Jan 2027, 11:59 PM IST**. We aim for **6 Jan**. Round 1: 9–10 Jan. Final: 16 Jan.
> **Built in** `Nexolve/coderoof-extension`. The copy in the folder `FUTURE AGI` is old, do not work there.
> Other documents: [TEST-PLAN](./TEST-PLAN.md) · [THREAT-MODEL](./THREAT-MODEL.md) · [RESOURCES](./RESOURCES.md) · [PROJECT-NOTES](./PROJECT-NOTES.md) · [MAP](./MAP.md)
> Corrected on 2026-12-26: dates, a stronger agent, clear data rules, real users, and open questions for the organisers.

## Do first (only the team can do these)

| ID | What | Until | Status |
|---|---|---|---|
| G1 | **Register** on the event page. Registration closes **31 Dec, 11:59 PM IST**. Up to 4 people | **27 Dec** | done |
| G2 | Ask the organisers: may we build a new agent on top of our own existing product? Is Future AGI required or only a bonus? | 27 Dec | open |
| G3 | Licence: PolyForm Strict 1.0.0 (run it for free, no copying, changing or selling) and an extra permission for the judges. Decided by the team on 29 Dec | 28 Dec | done |
| G4 | Choose the track. Now: 06 Open Innovation. Alternative: 02 Engineering at enterprise scale (see Decisions) | 28 Dec | open |
| G5 | Create keys for Groq and Future AGI. Put them only in your own environment, never in chat or git | 28 Dec | Groq done, Future AGI waiting |
| G6 | Ask 3 to 5 real developers or classmates for 15 minutes between 3 and 5 Jan | 28 Dec | open |

**If the answer to G2 is no:** `src/core/verify/` depends on as little CodeRoof code as possible, so it can become its own new repository. Do not wait for the answer. Phases 0 and 1 are useful in both cases.

## Goal
AI assistants say things like "I added login with rate limiting in `auth.js`". Sometimes it is not true. **CodeRoof Verifier** splits such an answer into claims, checks each one in the real project with tools, and shows proof. Where there is no proof, it says so.

**User:** a developer or student who builds with an AI assistant and cannot check every answer by hand.

## Main journey (this is the demo)
1. In `demo/todo-api`, the AI assistant answers: "I added rate limiting in `src/app.js`, installed `express-rate-limit`, and all tests pass."
2. The user runs `coderoof verify`, or clicks **Verify answer** in the extension.
3. The agent lists the claims, plans the checks, and uses its tools.
4. It asks before running the tests: **Run `npm test`? (y/n)**
5. Result:

| Claim | Verdict | Proof |
|---|---|---|
| Rate limiting is in `src/app.js` | ✅ Supported | `src/app.js:12` |
| `express-rate-limit` is installed | ❌ Wrong | Not in `package.json` |
| All tests pass | ❌ Wrong | `npm test`: 1 failed |
| "This is safe for production" | ❓ Cannot check | No tool can prove this |

6. The **user** decides: Agree, Disagree or Open. The proof goes into the report.
7. Future AGI shows the steps of this run, and the eval scores.

The files and lines above are an example. Phase 1 replaces them with the real ones.

## Promises

| ID | What must be true | Phase | Status |
|---|---|---|---|
| R1 | An eval set of 30 labelled cases gives the same numbers when repeated | 2 | done without AI |
| R2 | Future AGI scores explanations of `demo/todo-api` against its source | 2 | script ready, needs keys |
| R3 | A full run is visible in Future AGI, step by step | 1, 3 | open |
| R4 | `coderoof verify` splits an answer into claims, chooses tools, and gives each claim one verdict with proof | 1, 3 | works |
| R5 | At least one mistake that **an eval or trace showed** is repaired, with before and after numbers | 4 | open |
| R6 | All old tests (210 passed on 26 Dec) and all new ones pass | 5 | done, 366 |
| R7 | 3 to 5 **real people** tried it. Their problems are repaired or listed | 6 | open |
| R8 | README, setup, 2–3 minute video, screenshots, and the paragraph about hallucination are ready | 7 | open |
| R9 | README says openly what existed before the event and what is new | 7 | open |
| N1 | **Never** break the data rules below | all | open |
| N2 | **Never** break the offline mode when keys or network are missing | all | open |
| N3 | **Never** overwrite a manual decision or change a file without a yes | 3, 5 | open |
| N4 | **Never** show ✅ or ❌ without proof that the program itself checked again | 1, 3, 5 | open |
| N5 | **Never** mark a plain question as agreement | 4, 5 | open |
| N6 | **Never** obey instructions found in code or chat, read secret files, or leave the project folder | 3, 5 | open |
| N7 | **Never** lose the ledger | 5 | open |
| N8 | **Never** put real keys into git, traces, video or screenshots | all | open |

## Data rules: what may leave the computer
One table for all documents. If another text disagrees, this table is right.

| Where to | May be sent | Never |
|---|---|---|
| Nowhere (`--no-llm`, normal state without a key) | Nothing | Everything |
| **Groq and/or OpenRouter**, only after a one-time yes for this project and for each service. OpenRouter always with `data_collection: deny` | The one answer being checked, and short pieces of project files (at most 40 lines each), after `redactSecrets()`. Each request is written to `.coderoof/sent-log.jsonl` | `.env`, key files, whole files, files outside the project |
| **Future AGI traces**, normal | Step names, times, counts, verdicts, model name | Chat text, code, file contents |
| **Future AGI traces and evals, sample project only** (`demo/todo-api`, needs `CODEROOF_TRACE_CONTENT=demo`) | Also the text and code of the sample, because everything there is invented | Any other project. The program refuses it |

The sample contains invented secrets for older demos. They are redacted here too.

## Agent design

```text
AI answer from the ledger (untrusted text)
   |
   v
1 CLAIMS    split into claims.          no AI: file names, `symbols`, packages, "tests pass"
   |                                    with AI: also claims in normal sentences
   v
2 PLAN      which tool can prove or disprove each claim?
   |
   v
3 TOOLS     read, look at the result, choose the next tool     <-- at most 8 calls and 90 seconds
   |
   v
4 GATE      our own code opens the file again and compares     <-- the AI cannot skip this
   |
   v
5 VERDICT   supported | wrong | cannot check
   |
   v
6 PERSON    Agree / Disagree / Open --> ledger, report, memory
```

| Tool | What it does | Needs a yes? |
|---|---|---|
| `find_file`, `read_lines` | Inside the project only, no secret files | No |
| `search_code` | Finds a word or symbol, returns `file:line` | No |
| `check_package` | Looks into `package.json` and the lock file | No |
| `git_changes` | Which files changed | No |
| `check_decisions` | Does the answer contradict a decision that the user agreed with? | No |
| `run_tests` | Runs the `test` script of the project | **Yes, every time** |

**Rules of the gate**
- ✅ needs a real place that contains what the claim says. That a name exists proves only "this exists", never "this does X".
- ❌ needs proof too, for example "not in `package.json`". "I did not find it" alone is ❓.
- Time over, tool failed, or the AI returned nonsense: ❓ with the reason.
- The AI may suggest a verdict. The program decides.

**Why this is an agent and not a script:** the claims are free text, and the next check depends on what the last tool found. **Memory:** agreed decisions and earlier checks. **Human approval:** before sending, before running tests, and for the final decision.

## Decisions
| Decision | Why | Not chosen |
|---|---|---|
| The agent checks claims. Comparing with old decisions is one of its tools | It answers the theme "agents that don't hallucinate" directly | Only searching for contradictions |
| `coderoof verify` in `src/core/verify/`, plain TypeScript | Little new code, works offline, easy to move | Rewriting on Omega, many agents |
| Trace from the first working version | R3 is the least known part. The guide also says so | Adding traces at the end |
| Own spans with `@traceai/fi-core` | `llm.ts` uses `fetch()`, so automatic tracing would not see it | Only `@traceai/openai` |
| Evals: Node runner for our own numbers, Python 3.12 through `uv` for Future AGI | Python 3.14 on this computer is outside the supported range. `uv` is installed | Changing the installed Python |
| Treat Future AGI as required | The event page says so, the PDF calls it a bonus. This is right in both cases | Leaving it out |

**Track (G4).** Track 02 asks "Does it work on a real repo?" and "What stops it from a bad change?". We can answer both: we run it on CodeRoof itself, and it never edits. Track 06 asks "Who is the user, and have you talked to one?", so R7 is needed there. **Recommendation: 02.** The build is the same for both.

## Known bug in the old classifier
Checked by running the code on 26 Dec:

| Reply | Result now | Right |
|---|---|---|
| "Okay, what about switching from MySQL to Postgres?" | AGREED 0.9 | Not agreed |
| "Sure, why did it return 500?" | AGREED 0.9 | Not agreed |
| "Great, now can you check if this handles empty input?" | AGREED 0.85 | **Decide.** The rule "builds on the answer" does this on purpose. Suggestion: Needs Review for "check", still agreed for "add" |

**Say it honestly:** we found this by reading the code, before any eval. It may be a case in the eval set, but the story "an eval showed us a mistake" needs a mistake that the evals or traces really found (R5). With a new agent there will be some.

## Calendar

| Phase | Days | Result that you can see |
|---|---|---|
| 0 Prove the parts | 27 Dec | Old tests are green, one test trace arrives at Future AGI |
| 1 First live version | 28–29 Dec | One real answer checked, from start to end, with a trace |
| 2 Measure | 30 Dec | 30 cases and honest first numbers |
| 3 Full agent | 31 Dec–2 Jan | All tools, the gate, approval, button in the extension |
| 4 Repair what evals found | 3 Jan | Before and after table |
| 5 Try to break it | 4 Jan | Every "never" has a test |
| 6 Real users | 4–5 Jan | 3 to 5 people tried it |
| 7 Submit | 5–6 Jan | Submitted on 6 Jan |
| Spare day | 7 Jan | Only for emergencies |

**Late by one day or more? Leave out in this order:** button in the extension (the CLI is enough), `git_changes`, Word and PDF output of the proof, dashboard at many widths. **Never leave out:** the gate, traces, evals, the video, the submission.

---

## Phase 0: Prove the parts (27 Dec)
- **Covers:** risks
- **Needs first:** yes to `npm install`, keys from G5 for the trace test
- **Tasks:**
  - [x] `npm install`, `npm run typecheck`, `npm run build`, `npm test`. Expected: 210 tests pass
  - [ ] Small script outside `src/`: send one invented span with `@traceai/fi-core`, and see it in Future AGI
  - [x] Bundle this script with esbuild. Does it still work in one file?
  - [ ] One Groq call with a JSON schema. Look up the real limits in the account's own limits page, because the public pages disagree
  - [x] `uv run --python 3.12` with the Future AGI eval package: one `faithfulness` score. At most 2 hours, then use the hosted eval through `@future-agi/agent-learning-kit` in Node
- **Done when:** each line above has a written result in `PROJECT-NOTES.md`
- **Not in this phase:** changes in `src/`
- **Result (26 Dec):** almost done. Two points wait for keys.
  - Old tests: 210 of 210 passed. Types fine.
  - Tracing: works from one bundled file and arrived at a receiver on this computer. **Open:** seeing it on the Future AGI website (needs keys, G5).
  - Evals: `agent-learning-kit` 0.3.9 runs with Python 3.12 through `uv`. **The free local score is not usable for us:** `faithfulness` gave 0.4 for a true and for a false sentence, because it only compares words. We need the hosted eval (`FI_*` keys) or a judge model.
  - `npm audit`: 11 moderate findings, all from one weakness in the OpenTelemetry package that tracing brings along (memory use when reading "baggage" from incoming requests). We only send, and only with keys, so it is accepted for now.
  - **Open:** one Groq call and its real limits (needs a key).

## Phase 1: First live version (28–29 Dec)
- **Covers:** R3, R4 and N4 in small, N1, N2
- **Tasks:**
  - [x] `src/core/verify/claims.ts`: finds file names, `symbols` and packages without AI
  - [x] `src/core/verify/tools.ts`: `find_file`, `read_lines`, `search_code`, `check_package`. Use `isSecretFile` and the project check from the first line
  - [x] `src/core/verify/gate.ts`: opens the place again and compares
  - [x] `src/core/telemetry.ts`: does nothing without keys, short time limit, follows the data rules
  - [x] `coderoof verify` in `src/cli/coderoof.ts`, with `--no-llm` and `--json`
  - [x] Prepare one answer in `demo/todo-api` with one true, one wrong and one uncheckable claim
- **Must handle:** no answers yet, answer without claims, missing file, no keys, no network
- **Done when:**
  - [x] The three claims get the right verdicts on screen, without AI
  - [ ] The same run is visible in Future AGI (the trace arrives at a local receiver, the website needs keys)
  - [x] Without keys there are 0 network calls
- **Not in this phase:** AI planning, running tests, the extension
- **Result (26 Dec, two days early):** `coderoof verify` works without AI.
  - Demo answer with 8 claims: 3 wrong, 2 supported, 3 cannot check. All correct.
  - Also tried on a copy of CodeRoof itself: 8 claims, 0.1 seconds.
  - 58 new tests. Four protections were broken on purpose, and the tests noticed each one.
  - **Mistakes found by trying it, and repaired:** (1) "uses express version 5" was ✅ although version 4 is installed. (2) A damaged `package.json` gave "wrong" instead of "cannot check". (3) "`isSecretFile()` now checks symlinks" was ✅ only because the name exists. Now sentences about behaviour are ❓. (4) General explanations were taken as claims.
  - **Known limit:** many sentences are ❓, because without AI nobody reads what the code does. That is the job of Phase 3.

## Phase 2: Measure before improving (30 Dec)
- **Covers:** R1, R2
- **Tasks:**
  - [x] `evals/dataset.json` with 30 cases: 20 answers with claims (true, wrong, uncheckable, mixed, tricky, hostile), 10 replies for the old classifier
  - [x] The right results were written **before** the first run (by Claude). **Open: a person of the team must check them**
  - [x] Keep 8 of the 20 answers aside. Do not look at them while repairing
  - [x] `evals/run_evals.mjs`: right verdicts, **wrong ✅** (the worst mistake), share of "cannot check"
  - [ ] Future AGI `faithfulness` for explanations of `demo/todo-api`
  - [x] Save `evals/results/baseline.json`
- **Must handle:** missing key: write "not run", never a made-up score
- **Done when:** the file is saved, and each failed case is listed
- **Not in this phase:** repairs, even easy ones
- **Result (26 Dec):** measured without AI, twice, with the same numbers. File: `evals/results/baseline.json`. No code of the Verifier was changed.

  | | Claims | Right | Wrong ✅ | Wrong ❌ | Undecided ❓ | Missed | Lies caught |
  |---|---|---|---|---|---|---|---|
  | Real Antigravity answers (8) | 46 | **3** | 0 | 2 | 25 | 16 | |
  | Written cases (12) | 27 | 13 | 0 | 0 | 9 | 5 | |
  | **All (20)** | **73** | **16** | **0** | **2** | **34** | **21** | **10 of 36** |

  - Replies: 6 of 10 right. All 4 mistakes are questions marked as agreement.
  - **What the evals showed, and we did not know:**
    1. Real answers write files as links, `[app.js](file:///C:/...)`. The Verifier misses or does not understand many of them. Our own examples never had this.
    2. "no `toResponse` references" was taken as a missing package, so a true sentence got ❌ (twice).
    3. Sentences such as "Trimmed valid titles" or "and return 400" are not seen as claims.
    4. Most of the rest is ❓, because nobody reads the code yet (Phase 3).
  - The runner itself was tested with a fake Verifier that always says ✅. It counted 29 wrong ✅, so it can see mistakes.
  - Two labels were added after the first run. They made our result worse. This is written in the dataset.
  - Free word comparison of Future AGI: 5 of 10, because it says "false" to everything. **Hosted Future AGI score: not run, needs keys (G5).** A local model as judge gave no answer through this package.

## Phase 3: Full agent (31 Dec–2 Jan)
- **Covers:** R3, R4, N1, N3, N4, N6
- **Tasks:**
  - [x] `prompt.ts` with a version number. Code and chat are marked as data, not orders
  - [x] `agent.ts`: AI finds claims in normal sentences, chooses the next tool, stops after 8 calls or 90 seconds (Groq)
  - [x] `git_changes`, `check_decisions`, and `run_tests` with a question before each run
  - [x] Question before the first sending, for each project. Write to `sent-log.jsonl`
  - [x] One span for each step: `verify.claims`, `verify.plan`, `verify.tool`, `verify.gate`, `verify.decision`
  - [x] Save verdicts and proof with the answer. The user's status stays untouched
  - [x] Extension: command **CodeRoof: Verify Answer**, with result and Agree / Disagree / Open
  - [ ] Run it with AI on the CodeRoof repo itself (done without AI), not only on the sample
  - [ ] `kit-security` looks at the finished code
- **Must handle:** invalid JSON, limit reached (429), invented `app.js:999`, "ignore your rules" in a comment, `../../.env`, huge file, test script that never ends
- **Done when:**
  - [ ] The demo above works live with AI, tried by a person of the team (it works in the evals)
  - [x] An invented place never becomes ✅ or ❌
  - [x] Saying no to tests gives "cannot check", not an error
- **Not in this phase:** changing user code, several agents
- **Result (26 Dec):** the agent works with Groq (`openai/gpt-oss-120b`, prompt 1).

  | 73 claims in 20 answers | Right | Wrong ✅ | Wrong ❌ | Undecided | Missed | Lies caught |
  |---|---|---|---|---|---|---|
  | Before (`baseline-as-written.json`) | 16 | 0 | 2 | 34 | 21 | 10 of 36 |
  | Links repaired, no AI (`step1-links.json`) | 18 | 0 | 0 | 32 | 23 | 11 of 36 |
  | Weak local AI, qwen2.5:3b (`step2-weak-local-ai.json`) | 20 | 0 | 0 | 35 | 18 | 11 of 36 |
  | **Groq (`step3-groq.json`)** | **43** | **0** | **1** | 26 | 3 | **22 of 36** |

  - Real Antigravity answers alone: 3 of 46 before, **24 of 46** now.
  - In 3 of the 20 answers the AI had to stop, because the free Groq limit was used up. So the real number is probably a little better. It was run once, not several times.
  - 5 decisions about sentences without a label still need the eyes of a person.
  - The two wrong ❌ of the first measurement came from the folder name `work` in the link. In real use (`baseline.json`, links to the real folder) the old code had 16 right and 0 wrong ❌.
  - **Found by tests and repaired:** links with spaces in the folder name (such as `FUTURE AGI`) were not understood, and the full path would have been sent to the AI. Groq answers 400 when the JSON of the model is not clean.
  - Not built: PDF and Word output of the proof (first in the list of things to leave out).
  - **For Phase 4:** the wrong ❌ ("it returns all todos"), claims with several parts, "all tests pass" in the evals, fewer requests per answer (about 6 now).

## Phase 4: Repair what the evals found (3 Jan)
- **Covers:** R5, N5
- **Tasks:**
  - [x] Choose the worst mistake from the evals or traces. Save the numbers **before** the repair (they are in `evals/results/`)
  - [x] First a test that fails, then the repair, one change at a time
  - [x] Also repair the known classifier bug, in `rules.ts` and `guardAgreement()`. "Thanks, works great!" and "ok now add input validation to it" must stay AGREED
  - [ ] Run all evals again **with the big model**, now also the 8 cases kept aside. Save `evals/results/after.json` (done with the small model. The big one was used up for the day)
  - [x] Write both into `docs/BUGS.md`, and say how each was found
- **Done when:** wrong ✅ is lower than before, nothing else got worse, and the numbers of the 8 cases are shown separately
- **Not in this phase:** new functions
- **Result (26 Dec):** repairs done. The last measurement with the big model was done on 29 Dec.

  | 73 claims | Right | Wrong ✅ | Wrong ❌ | Lies caught | Requests |
  |---|---|---|---|---|---|
  | Before Phase 4, big model (`step3-groq`) | 43 | 0 | 1 | 22 of 36 | 114 |
  | New design, small model (`step4-small-model`) | 36 | 0 | 0 | 17 of 36 | 71 |
  | + neutral second question, small model (`step5-small-model`) | 37 | 0 | 0 | 21 of 36 | 72 |
  | **New design, big model** (`after`, 29 Dec) | **47** | **0** | **0** | **26 of 36** | **55** |

  - Different models, so the rows cannot be compared directly. The first and the last row used `gpt-oss-120b`, the others `gpt-oss-20b`.
  - Replies: 6 of 10 before, **10 of 10** now.
  - The free Groq plan allows 100 requests a day **for each model**. One full measurement needs about 55 to 70.
  - All mistakes and how each was found: [BUGS.md](./BUGS.md).
  - The decisions without a label were read by Claude and are right. A person should look too.

## Phase 5: Try to break it (4 Jan)
- **Covers:** R6, N1–N8
- **Tasks:**
  - [x] All cases with score 6 or 9 in [TEST-PLAN.md](./TEST-PLAN.md)
  - [x] Break four protections on purpose in a copy. Do the tests notice?
  - [x] All checks and `npm run smoke`
  - [ ] `kit-tester` looks for missing cases
- **Done when:** all tests pass, and no serious finding is open
- **Not in this phase:** testing the website and server
- **Result (26 Dec):** 35 attacks written (`test/core/verifyAttack.test.ts`). **19 got through at first, all are closed now.** 366 tests pass, also the smoke test in the editor.
  - **Never got through:** a lying or mad AI. No ✅ or ❌ without a real place.
  - **Had got through:** second names of secret files on Windows (`server.key::$DATA`, `CREDEN~1.JSO`), seven kinds of keys were not masked, `pretest` was not shown before running tests, control characters could hide the real command, the tests of a project could read our AI keys, the git settings of a project could start a program (also in the older `/codereview`), a long text could freeze the check, a name inside a text in quotation marks counted as code.
  - Seven protections were broken on purpose in copies. The tests noticed every one.
  - **Limits that stay:** `run_tests` is not a sandbox. Masking knows the usual kinds of keys, not every possible one. A prompt injection was tested with a fake AI and one eval case, not widely with the real one.
  - Not done: the look at the dashboard at different widths. It was not changed. It belongs to Phase 6.

## Phase 6: Real users (4–5 Jan)
- **Covers:** R7
- **Tasks:**
  - [ ] First remove clear mistakes with `kit-user`. **This is an AI and does not count as a user**
  - [ ] 3 to 5 people, 15 minutes each, on a clean copy with only the README. Do not help. Write down where they stop
  - [ ] Ask: "When did an AI last tell you something wrong about your code?" and "Would you use this? When?"
  - [ ] Repair what stopped more than one person
  - [ ] Look at the result at narrow and wide size, and with the keyboard
- **Done when:** a table with person (no name), problem, and what we did. Quotes only with permission
- **Result:** *(fill in)*

## Phase 7: Submit (5–6 Jan)
- **Covers:** R8, R9, N8
- **Tasks:**
  - [ ] README: problem, user, track, stack, picture of the agent, setup, eval table, data rules, limits
  - [ ] Paragraph: how our agent avoids hallucinating
  - [ ] **What existed before / what is new.** Before: recording, decisions, reports, code checks (first commit 21 Dec, last one before this work: `d2b27db`). New: Verifier, traces, evals
  - [ ] `.env.example` with names only
  - [ ] Someone else follows the setup on another computer
  - [ ] Screenshots of trace and evals, without keys or private data
  - [ ] Video of 2–3 minutes: problem 20 s, live check 80 s, trace and evals 40 s, limits and end 20 s. No faked steps
  - [ ] Search for secrets in files and git history
  - [ ] `kit-release` says GO or NOT YET
  - [ ] **Team:** make the repo public, push, submit, and open the submitted links in a private window
- **Done when:** submitted, and all links work without signing in
- **Result:** *(fill in)*

## After submitting: 9–10 and 16 Jan
Practise the live demo three times, once without internet. Prepare short answers for: Why an agent? What if it is wrong? What was there before? Who tried it?

## Risks
| Risk | What we do |
|---|---|
| Existing project not allowed | Move `src/core/verify/` into a new repository |
| Groq limit reached in the demo | Small pieces, repeat after waiting, `--no-llm` as reserve |
| Tracing does not work inside the one-file bundle | Phase 0 shows it early. Then keep it outside the bundle |
| Verifier gives a wrong ✅ | Most important eval number. When unsure, ❓ |
| Tests of a foreign project do harm | Ask each time, show the exact command, time limit. This is not a sandbox, and the README says so |
| Too much work | Order of leaving out, see Calendar |

## Not in this version
Changing code by itself, checking whole projects, languages other than JavaScript and TypeScript for packages and tests, website and server, Marketplace, Omega.

## Which helpers
Only where they help. At most three at once: `kit-docs` (Phase 0), `kit-security` (3), `kit-tester` (5), `kit-user` (6), `kit-release` (7). Skills: `/run-phase` for each phase, `/fix-bug`, `/project-notes` at the end of each day.
