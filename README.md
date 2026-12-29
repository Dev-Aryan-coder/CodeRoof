<p align="center"><img src="media/icon.png" width="84" alt="CodeRoof"></p>
<h1 align="center">CodeRoof Verifier</h1>
<p align="center"><b>Your AI says it is done. CodeRoof checks.</b></p>

An AI coding assistant writes: *"Done! I added rate limiting, all tests pass, and I did not touch `app.js`."* Is that true? Most people never look.

CodeRoof splits the answer into claims and checks each one in your **real project**:

| | Meaning |
|---|---|
| ✅ **Supported** | True, with the file and line as proof |
| ❌ **Wrong** | Not true, with proof |
| ❓ **Cannot check** | We do not know, and we say so |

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
  X -->|no| U[Cannot check]
  X -->|yes| S[Second AI, asked neutrally]
  S -->|does not agree| U
  S -->|agrees| G
  G --> D[You decide]
  U --> D
```

- **Tools:** read lines, search code, find a file, look up a package, see what changed. All of them only read.
- **Memory:** decisions that you agreed with. It warns when an answer goes against one ("You agreed on PostgreSQL. This answer uses MySQL").
- **Human approval:** before anything is sent to an AI, and before your tests are started. The last decision is always yours.

## How our agent avoids hallucinating

An AI alone can never give a ✅ or ❌ here. First, our own code decides everything that needs no AI: files, packages, addresses, names, and what was really changed. Only the open claims go to an AI, and it must name an exact line. The program opens that file again and compares: the line must exist, must not be a comment, and must have been shown to the AI in this run. For "I added ..." the line must also be one that this answer wrote. Then a second AI gets a neutral question. It does not learn what the first one said, so it cannot simply nod. If one of these steps fails, the result is **"cannot check"**, never a guess. We think an honest "I don't know" is better than a confident mistake.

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

**3. Our own eval set:** 20 AI answers with 73 claims, 36 of them lies. The number that matters most is *wrong ✅*: saying "true" to a lie.

| Version | Right | Lies found | Wrong ✅ | Wrong ❌ |
|---|---|---|---|---|
| Without AI | 16 | 10 | **0** | 0 |
| With `gpt-oss-20b` | 37 | 21 | **0** | 0 |
| With `gpt-oss-120b`, first version of the prompt | 43 | 22 | **0** | 1 |
| **With `gpt-oss-120b`, today's version** | **47** | **26** | **0** | **0** |

Today's version, the other 26 claims: 9 got "cannot check", and 17 were not found as a claim. That second number is our weak spot (the first version missed only 3, but it needed twice as many AI requests: 114 instead of 55). 8 of the 20 answers were kept aside and not used for repairs: there it is 19 right, 0 wrong ✅ and 0 wrong ❌ out of 36. (Last row: 29 December, [all results](evals/results/after.json). Other rows: 26 December.)

**4. Mistakes that our evals showed, and the repair.** Same 20 answers, same conditions, before and after:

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

1. In Antigravity: `Ctrl+Shift+P` → **Install from VSIX** → `coderoof.vsix`
2. Open your project → `Ctrl+Shift+P` → **CodeRoof: Connect Project**
3. Ask the AI to change something
4. Open the CodeRoof **Dashboard** and click **Verify** on the answer

Optional, finds more: **CodeRoof: Set AI Key for the Verifier** (your own Groq or OpenRouter key).

**Code answers** in the dashboard also shows what the AI did: new files with their code, and changed files with the old lines in red and the new ones in green. Everything else (decisions, PDF reports, chat commands) is in [docs/EXTENSION.md](docs/EXTENSION.md).

## What leaves your computer

| | |
|---|---|
| Without a key | Nothing |
| With an AI key | The answer and small pieces of code (at most 40 lines each), after you said yes for this project. Known kinds of passwords and keys are masked. Every request is listed in `.coderoof/sent-log.jsonl` |
| Traces | Step names, times, counts and verdicts. **No text and no code**, except for our invented sample project |
| Never | `.env` and key files |

We attacked our own agent with 35 tricks, and 19 got through the first time. All are closed now: [threat model](docs/THREAT-MODEL.md).

## Stack

TypeScript, Node.js, esbuild · Groq (`gpt-oss-120b`, second reader `gpt-oss-20b`) or OpenRouter, or a local model · Future AGI: `@traceai/fi-core` and `agent-learning-kit` · Antigravity / VS Code extension API · Vitest, more than 450 tests, and a test in the real editor

## What existed before, and what is new

Everything in this repository was committed after the building phase had started.

| When | What |
|---|---|
| 21–24 Dec | The base: recording of AI answers, decisions, reports, local code checks |
| **26–27 Dec** | **The Verifier**: claims, tools, gate, second reader, evals, traces, attack tests, old and new code |
| **29 Dec** | **The practice environment** on the Agent Learning Kit, Future AGI evals |

We used AI coding assistants while building. The commits say where.

## Honest limits

- "Supported" does not mean "works well". It means: this claim is true for this code.
- It knows the most about JavaScript and TypeScript. In other languages it can check files, names and behaviour, but not packages.
- Changes made by a terminal command are not seen directly. CodeRoof then says "cannot check".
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
