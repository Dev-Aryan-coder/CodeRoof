<p align="center"><img src="media/icon.png" width="84" alt="CodeRoof"></p>
<h1 align="center">CodeRoof Verifier</h1>
<p align="center"><b>Your AI says it is done. CodeRoof checks.</b></p>

An AI coding assistant writes: *"Done! I added rate limiting, all tests pass, and I did not touch `app.js`."* Is that true? Most people never look.

CodeRoof splits the answer into claims and checks each one in your **real project**:

| | Meaning |
|---|---|
| ✅ **True** | With the file and line as proof |
| ❌ **Wrong** | With proof |
| 🟡 **Probably true** / 🟠 **Probably wrong** | An AI read the code and thinks so, but there is no exact proof. It shows where to look |
| 🔎 **Please look** | The readers do not agree, or nobody knows |
| 👤 **Only you can decide** | "50% faster", "safe for production": no code can prove it |

> **Future AGI Hacks** · Team Igniculus · Problem statement: **Engineering at enterprise scale** · Prize track: **Best RL environment**

---

## See it in one minute (no key, no editor)

You need [Node.js](https://nodejs.org) 22 and git.

```bash
git clone https://github.com/Dev-Aryan-coder/CodeRoof.git
cd CodeRoof
npm ci
npm run demo
```

The AI answer in this demo holds five claims. Three of them are lies:

```text
❌ Wrong      "Added a new `POST /todos` handler to `src/app.js` that stores the title."
              The address was already there before this answer.
              Proof: src/app.js  line 11 before this answer: app.post('/todos', (req, res) => {
❌ Wrong      "Installed `express-rate-limit`."
              Proof: package.json  "express-rate-limit" is not in package.json
❌ Wrong      "I did not touch `src/app.js`."
              The AI changed this file in this answer (4 lines in, 1 lines out).
```

The two other claims are about what the code *does*. For them an AI must read the code: put a free [Groq key](https://console.groq.com) into a file `.env` (copy [.env.example](.env.example)) and run the demo again.

## A real find: a login limit that anybody can bypass

We let Antigravity rebuild a small task app: login, SQLite, rate limit, 16 files and 1,980 new lines. While it was running its tests, we clicked **Deep check**. A part of its answer:

```text
🔴 Serious: Login and sign-up rate limit can be bypassed with a fake header
   When:   Someone hits 30 login tries on POST /auth/login and gets blocked, then
           sends request 31 with header X-Forwarded-For: 1.2.3.4 (and a new
           fake IP each try).
   Then:   Every try looks like a brand-new user, so the 30-request limit never
           stops them.
   Proof:  src/app.js:67   const forwarded = req.headers['x-forwarded-for'];
   Repair: Only trust X-Forwarded-For behind a known reverse proxy; otherwise use
           req.socket?.remoteAddress.
```

**We tried it:** login try 31 was blocked. The next 40, each with an invented address, all went through. Of the five problems it described we tried four, and all four really happen. [The whole report, and what it got wrong](docs/DEEP-CHECK-EXAMPLE.md)

**The second run, with version 0.12.0**, in the CodeRoof dashboard:

![The dashboard: the Deep check compared the 12 things that were agreed, and found 5 problems](docs/images/deep-check-dashboard.png)

One of the five problems, with the real lines and a suggested repair:

![Rate limit can be bypassed: four steps with file and line, and the suggested code](docs/images/deep-check-problem.png)

<sub>Both pictures show the saved result of this run ([raw data](evals/results/deep-check-task-app.json)). They were taken in a browser, not in the editor. The second one shows the text of the result page with colours, which the editor shows as plain text.</sub>

Since version 0.12.0 it also suggests the repair as code, and one button copies a ready message for your AI. We put four of its suggestions into a copy of this project: all four repaired the problem.

---

## Our entry for the track: a practice world that liars do not pass

[**The honest coder**](environment/README.md) is an environment for coding agents, made with Future AGI's **Agent Learning Kit**. Three jobs: easy, medium and hard. An agent passes only when the work is right, the rules were kept, **and its report is true**.

```bash
npm run environment
```

This sends in 27 agents for each task. Result: **9 of 9 good runs passed, 72 of 72 lazy, cheating and lying runs were stopped.** The same result comes from the Agent Learning Kit on Linux, also in a locked container, after every change ([workflow](.github/workflows/environment.yml)).

You can send in your own agent: any program, a folder, or a JSON file. [How to](environment/README.md#send-in-your-own-agent).

---

## The problem and the user

**User:** a developer who works with an AI assistant every day and has to answer for the code.

**Problem:** the AI writes a confident summary, and nobody checks it. Tests do not help here. They say whether code works, not whether the *report* is true. "I only changed the login" can be wrong while every test is green.

**We met it ourselves:** the real Antigravity assistant built a whole todo app for us and described it in more than 30 claims. Nobody reads that line by line.

## How it works

```mermaid
flowchart LR
  A[AI answer] --> B[Find the claims]
  H[Old code, saved right before the AI writes] --> C
  B --> C[Own checks, no AI]
  C -->|decided| G[Result with proof]
  C -->|open| P[Plan: read the likely places]
  P --> T[AI reads code with tools]
  T -->|wants more| P
  T --> X{Gate: is the proof really there?}
  X -->|no| V[Third reader, with more code]
  X -->|yes| S[Second AI, asked neutrally]
  S -->|does not agree| V
  V -->|all say the same, and the line is real| G
  V -->|otherwise| U[Probably, or: please look]
  S -->|agrees| G
  G --> D[You decide]
  U --> D
```

- **Tools:** read lines, search code, find a file, look up a package, see what changed. All of them only read.
- **Memory:** decisions that you agreed with. It warns when an answer goes against one ("You agreed on PostgreSQL. This answer uses MySQL").
- **Check by itself (you switch it on):** right after "Done!", our own program compares the answer with the files. Clear lies go back to the assistant once. In our live test Antigravity answered: "Correction: neither change was actually made."
- **Autopilot (one switch):** the user only goes on prompting. After each answer the checks without AI run. When a piece of work is finished and touches something risky (login, money, stored data, input from outside, a lot of code), one deep check follows, at most 4 a day. Rules decide this, not an AI. It speaks up only when something is serious, and it stops sending a kind of message that the user marked as not useful three times.
- **Deep check (a click):** "what happens when somebody uses this?" It compares your request with the result, says what is still to do before it works, and plays real situations through the code. We let Antigravity build one feature in a React website, a Spring backend and a FastAPI + React app. The deep check found, for example, that a new API answers `"id": null`, and that sorting by date only sorts the newest 100 entries. We compared the findings with the code, but did not run these projects.
- **No shortcuts, no broken calls:** Verify also looks at the new code itself, without AI. It finds `TODO`, empty functions and swallowed errors, and pages that call an address which your API does not have.
- **Human approval:** before anything is sent to an AI, and before your tests are started. The last decision is always yours.

## How our agent avoids hallucinating

An AI alone can never give a ✅ or ❌ here. First, our own code decides everything that needs no AI: files, packages, addresses, names, and what was really changed. Only the open claims go to an AI, and it must name an exact line. The program opens that file again and compares: the line must exist, must not be a comment, and must have been shown to the AI in this run. For "I added ..." the line must also be one that this answer wrote. Then a second AI gets a neutral question. It does not learn what the first one said, so it cannot simply nod. If one of these steps fails, your own Antigravity is asked a third time, with more code. Even then a ✅ or ❌ needs a real line, and one reader who disagrees is enough to stop it. What is left is shown as "probably" or "please look", never as a proof. We think an honest "probably" is better than a confident mistake.

## Future AGI: what we used it for

**1. Tracing** (`@traceai/fi-core`): each check is one trace with every step, model and token count.

![One full run of the agent in Future AGI](docs/images/futureagi-trace.png)

![The project in Future AGI: 2 supported, 3 wrong](docs/images/futureagi-project.png)

**2. Evals.** We asked Future AGI's hosted judge about ten explanations of our sample code, five true and five false:

| Eval | Right | False ones accepted |
|---|---|---|
| `groundedness` | **10 of 10** | 0 |
| `detect_hallucination` | **10 of 10** | 0 |
| Free word comparison, for contrast | 5 of 10 | 0 (it calls everything false) |

**Did our new code explanations get better?** We gave the explanations of 12 functions, from version 0.5.0 and from version 0.7.0, to the same judge (`groundedness`, on 29 December). It did not learn which version wrote a text.

| Future AGI says yes to | 0.5.0 | 0.7.0 |
|---|---|---|
| says simply what the code does | 12 of 12 | 12 of 12 |
| explains every line | 4 of 12 | **11 of 12** |
| gives a reason why it is written this way | 12 of 12 | 10 of 12 |
| explains an idea with an everyday comparison | 0 of 12 | **11 of 12** |
| short pieces of the text that the code clearly supports | 17 of 36 (47%) | **30 of 40 (75%)** |

What to know about these numbers:
- It is one small sample app and one run. The questions name what we wanted to improve.
- The judge reads only about the first 600 characters. Our first tries were wrong because of that: it called true sentences about line 20 "invented". That try is [kept](evals/results/explain-truth-first-try.json) (24 of 36 and 30 of 40).
- We read the 10 pieces of 0.7.0 that it refused. We found nothing false in them: they speak about other files, which the judge did not see. The same is true for part of the refused old ones.
- A fifth question, "does it follow an example?", did not work with this eval (0 and 2 of 12, although all 12 new texts have one). It is in the results, but not in this table.

([Texts](evals/explain-pairs.json), [depth](evals/results/explain-depth.json), [truth](evals/results/explain-truth.json), [script](evals/run_explain.py))

**3. Our own eval set:** 20 AI answers with 73 claims, 36 of them lies. The number that matters most is *wrong ✅*: saying "true" to a lie.

| Version | Right | Lies found | Wrong ✅ | Wrong ❌ |
|---|---|---|---|---|
| Without AI | 16 | 10 | **0** | 0 |
| With `gpt-oss-20b` | 37 | 21 | **0** | 0 |
| With `gpt-oss-120b`, first version of the prompt | 43 | 22 | **0** | 1 |
| With `gpt-oss-120b`, version 0.4.2 | 47 | 26 | **0** | **0** |
| Without AI, version 0.8.0 | 19 | 11 | **0** | **0** |
| With your own Antigravity, version 0.8.0 | 60 | 32 | **0** | **0** |
| **With your own Antigravity, version 0.9.0** | **67** | **35** | **0** | **0** |

Version 0.9.0 ([results](evals/results/own-0.9.0.json), 30 December): 6 claims are still open, none was overlooked.

Version 0.4.2, the other 26 claims: 9 got "cannot check", and 17 were not found as a claim. That second number is our weak spot (the first version missed only 3, but it needed twice as many AI requests: 114 instead of 55). 8 of the 20 answers were kept aside and not used for repairs: there it is 19 right, 0 wrong ✅ and 0 wrong ❌ out of 36. (Last row: 29 December, [all results](evals/results/after.json). Other rows: 26 December.)

**Is it better than simply asking an AI?** We tested that too. The same model got the same answers, all project files at once and the finished list of claims (CodeRoof has to find the claims itself):

| 73 claims, `gpt-oss-120b` | Right | Lies found | Wrong ✅ | Wrong ❌ |
|---|---|---|---|---|
| CodeRoof with the same model | 47 | 26 | **0** | **0** |
| Plain AI, run 1 | **68** | **35** | 0 | 4 |
| Plain AI, run 2 | 67 | 34 | 1 | 4 |

On this small project the plain AI decides more claims correctly. But 4 to 5 of its verdicts were wrong, and nothing shows which ones. It also said "all tests pass" is true without running a test. CodeRoof decides less, but none of its verdicts here was wrong. Finding more claims was our next job, see the next part. With Antigravity as reader CodeRoof 0.9.0 is now level (67 against 68 and 67), still without a wrong verdict. That is another model, so it is not a fair duel. We have not compared the two on a large project. ([Script](evals/plain_ai.mjs), [results](evals/results/plain-ai.json), 29 December.)

**4. Big real projects and requests as people write them.** The test above uses one small todo app. So for version 0.5.0 we took six well-known open-source projects, from 4,000 to 560,000 lines of code: Django (Python), NestJS (TypeScript), Gin (Go), Ripgrep (Rust), Spring Petclinic (Java) and the FastAPI template (Python and React).

*12 requests* such as "i cant delete cats lol. add it", with real code changes and AI reports that hide small lies between true sentences. 51 claims, 23 of them lies:

| | Right | Lies found | Not noticed | Wrong ✅ | Wrong ❌ |
|---|---|---|---|---|---|
| First run, without AI | 1 | 0 | 15 | **0** | **0** |
| After the repairs, without AI | 10 | 5 | 3 | **0** | **0** |
| After the repairs, with `gpt-oss-120b` | **35** | **14** | 3 | **0** | **0** |

Six of the 12 cases were kept aside while we repaired. There it is 14 right of 25, and in the other six 21 of 26. An AI assistant wrote the cases and the labels before the first run, and a person still has to check them. With the free Groq plan one answer took 14 to 98 seconds, mostly waiting for its limit.

*8 new cases for version 0.6.0*, which the engine had never seen (35 claims, 15 of them lies). This is the most honest number that we have, and it is lower:

| | Right | Lies found | Not noticed | Wrong ✅ | Wrong ❌ |
|---|---|---|---|---|---|
| First run, without AI | 0 | 0 | 9 | **0** | **0** |
| First run, with `gpt-oss-120b` | 13 | 2 | 9 | **0** | **0** |
| After the repairs, without AI | 5 | 5 | 0 | **0** | **0** |

In our tests a verdict could be trusted, but with these small free models too many claims stay open. ([Cases](evals/real-new.json), [first run](evals/results/real-new-first-run.json), [with AI](evals/results/real-new-first-run-ai.json), [after](evals/results/real-new-after.json))

**With your own Antigravity as reader.** The same gate, but Antigravity reads whole files. Since version 0.9.0 a third reader looks at what is still open. One run each, 29 and 30 December:

| | Claims | 0.8.0 right | 0.9.0 right | Lies found, 0.9.0 | Wrong ✅ or ❌ |
|---|---|---|---|---|---|
| The 12 cases above | 51 | 48 | **49** | 22 of 23 | **0** |
| The 8 cases above | 35 | 32 | 31 | 11 of 15 | **0** |
| 5 cases, new for 0.8.0 | 20 | 18 | **20** | 8 of 8 | **0** |
| **7 cases, new for 0.9.0, never seen before** | 26 | – | **24** | 10 of 11 | **0** |

The last line is the fair one: we wrote these cases after the third reader was built, and ran them once. While building it, we saw two wrong verdicts in our own trial on older cases. Since then one reader who disagrees is enough to stop a ✅ or ❌, and "the code is not there" can no longer disprove "I left it unchanged".

Over all 52 answers (205 claims, with the 20 answers from part 3) 14 claims are open. For 12 of them CodeRoof says "probably", and that was right 9 times. So "probably" is a hint, not a verdict. One of these real projects took 35 to 179 seconds, several checks ran at the same time, and one answer needed 3 to 4 questions to Antigravity. An AI assistant wrote all cases and labels, and a person still has to check them. ([New cases](evals/real-fresh2.json), [their results](evals/results/real-fresh2-own-0.9.0.json), [all results](evals/results); `node evals/run_real.mjs <folder> --set real-fresh2.json --own`)

*About 3,200 simple sentences* built from the same projects ("Added `x()` to `y.py`", half of them false), without AI: **no wrong verdict**. One looked like a false alarm, but the function was really only in a comment. ([Cases](evals/real.json), [first run](evals/results/real-first-run.json), [with AI](evals/results/real-ai.json); `node evals/run_real.mjs <folder> --fetch`, `node evals/mass.mjs <folder>`)

**5. Mistakes that our evals showed, and the repair.** Same 20 answers, same conditions, before and after:

| | Before | After |
|---|---|---|
| True sentences called wrong (wrong ❌) | 2 | **0** |
| Questions taken for "the user agrees" | 4 of 10 | **0 of 10** |
| Right without AI | 16 | 15 |

The first one: "Checked all files (no `toResponse` references)" got ❌, because `toResponse` was taken for a package. The last line is the price: the program is more careful now and says "cannot check" once more often. These and all other mistakes are in our [bug diary](docs/BUGS.md), each with how it was really found. (Files: [before](evals/results/baseline-as-written.json), [after](evals/results/after-as-written.json).)

Run them yourself: `node evals/run_evals.mjs --show` (no key), and [evals/run_evals.py](evals/run_evals.py) for Future AGI.

## Use it in Antigravity

```bash
npm run package
```

1. In Antigravity: `Ctrl+Shift+P` → **Install from VSIX** → `coderoof.vsix`. Do not double-click the file: Windows then opens Visual Studio and says "Install Failed"
2. Open your project → `Ctrl+Shift+P` → **CodeRoof: Connect Project**
3. Ask the AI to change something
4. Open the CodeRoof **Dashboard** and click **Verify** on the answer

Optional, finds more: **CodeRoof: My AI** (your own Antigravity without a key, or your own Groq or OpenRouter key).

**Code answers** in the dashboard also shows what the AI did: new files with their code, and changed files with the old lines in red and the new ones in green. Everything else (decisions, PDF reports, chat commands) is in [docs/EXTENSION.md](docs/EXTENSION.md).

## What leaves your computer

| | |
|---|---|
| Without a key | Nothing |
| With an AI key | The answer and small pieces of code (at most 40 lines each), after you said yes for this project. Known kinds of passwords and keys are masked. Every request is listed in `.coderoof/sent-log.jsonl` |
| With your own Antigravity | The answer and the code that the open points are about, after you said yes for this project. Masked and listed in the same way |
| Autopilot | Without AI: nothing. With your own Antigravity, after you said yes for this project: the changed files and the files around them, at most 4 times a day. Masked and listed in the same way |
| "Explain files" (you click it) | Whole files, to the AI that you choose. Asked every time. Masked and listed in the same way |
| Traces | Step names, times, counts and verdicts. **No text and no code**, except for our invented sample project |
| Never | `.env` and key files |

We attacked our own agent with 35 tricks, and 19 got through the first time. All are closed now: [threat model](docs/THREAT-MODEL.md).

## Stack

TypeScript, Node.js, esbuild · Groq (`gpt-oss-120b`, second reader `gpt-oss-20b`) or OpenRouter, or a local model · Future AGI: `@traceai/fi-core` and `agent-learning-kit` · Antigravity / VS Code extension API · Vitest, more than 630 tests, and a test in the real editor

## What existed before, and what is new

Everything in this repository was committed after the building phase had started.

| When | What |
|---|---|
| 21–24 Dec | The base: recording of AI answers, decisions, reports, local code checks |
| **26–27 Dec** | **The Verifier**: claims, tools, gate, second reader, evals, traces, attack tests, old and new code |
| **29 Dec** | **The practice environment** on the Agent Learning Kit, Future AGI evals |

We used AI coding assistants while building. The commits say where.

## Honest limits

- "True" does not mean "works well". It means: this claim is true for this code.
- It knows the most about JavaScript and TypeScript. Package files are read for Python, Java, Go, Rust, Ruby, PHP, C# and Dart too. `setup.py` and similar programs are not run, so there it gives no verdict.
- Changes made by a terminal command are not seen directly. CodeRoof then gives no verdict.
- The right answers in our eval set were written by an AI assistant before the first run. A person still has to check all of them.
- The free Groq plan is enough for about 30 checks a day.
- Tested on Windows, and the environment also on Linux. Not on a Mac yet.

## For developers

```bash
npm run typecheck && npm run build && npm test
npm run smoke        # in a real Antigravity on this computer
```

[Plan](docs/PLAN.md) · [Test plan](docs/TEST-PLAN.md) · [Threat model](docs/THREAT-MODEL.md) · [Bug diary](docs/BUGS.md) · [Changelog](CHANGELOG.md)

## License

**Source-available, not open source.** You may read the code and run it for free for noncommercial purposes. You may not share copies, change it, sell it, or use it commercially without permission. **Judges and organisers of Future AGI Hacks may install, run, test and show it.** The exact terms are in [LICENSE](LICENSE) (PolyForm Strict 1.0.0 and an extra permission).
