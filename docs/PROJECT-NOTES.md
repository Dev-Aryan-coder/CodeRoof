# Project notes — CodeRoof (Future AGI Hacks)

## Goal
**CodeRoof Verifier:** an agent that checks whether the claims in an AI answer are true in the real project, and shows proof. For **Future AGI Hacks**, submit by **7 Jan 2027, 11:59 PM IST** (aim: 6 Jan). **Registration closes 31 Dec.** Details: [PLAN.md](./PLAN.md).

## Decisions
- 2026-12-26: Use **existing `CodeRoof` repo** (own work, commits 21–24 Dec 2026) instead of starting from scratch.
- 2026-12-26: **Corrected plan.** The agent is `coderoof verify` (checks claims). It replaces the earlier idea `coderoof guard`, which mainly searched for conflicts with old decisions. Offline mode, tracing and evals stay.
- 2026-12-26: Treat Future AGI as **required**. The event page says so, the PDF calls it a bonus. Question to the organisers is open (G2).
- 2026-12-26: **LLM provider = Groq (`GROQ_API_KEY`)** — OpenAI-compatible API; verify exact base URL & current fast model IDs via `kit-docs`.
- 2026-12-26: Imported PDF p.4–7 resources into [RESOURCES.md](./RESOURCES.md) (using `@traceai/fi-core` + `ai-evaluation` + Groq; skipping Omega rewrite).
- 2026-12-26: Use only the helpers that a phase needs, at most three at once. Measure before repairing. Prove tests by breaking the code on purpose.
- 2026-12-26: What may leave the computer is decided in one place: "Data rules" in PLAN.

## How to run and test
*(All run on 26 Dec.)*
- `npm install`
- `npm run typecheck`
- `npm run build`
- `npm test`
- `npm run smoke`
- In a connected project: `node .coderoof/bin/coderoof.js verify [answer id] [--trace] [--json]`
- Demo: folder `Nexolve/verify-demo`
- With AI: `node --env-file=.env ...` before the command. Evals with AI: `node --env-file=.env evals/run_evals.mjs --ai --show`
- Evals: `node evals/run_evals.mjs --show` (never shows details of the 8 cases kept aside)
- Future AGI score: `uv run --no-project --python 3.12 --with agent-learning-kit==0.3.9 evals/run_evals.py`

## Status
- **Done:** Phases 1, 2, 3 and 5. Phase 4: all repairs.
- **Open:** one measurement with the big model, when its daily limit is free again: `node --env-file=.env evals/run_evals.mjs --ai --save after --show`
- Saved in git on the branch `verifier` (only on this computer). Not on GitHub yet.
- **Waiting:** access to Future AGI. Registration (G1), questions to the organisers (G2).
- **Phase 6 has started.** The project owner tried a real task and found 4 mistakes, repaired in 0.2.1. Pages and projects for testers: `Nexolve/user-tests`.
- The real answer (34 claims) still has to be checked once with the big model. With the small one: 8 supported, 0 wrong, the rest open.
- **Next:** 3 to 5 other people.

## Traps
- The work happens in `Nexolve/coderoof-extension`. No website and no server are needed for the Verifier.
- The free local `faithfulness` score cannot tell true from false (0.4 for both). Use the hosted eval or a judge model.
- Run `npm run build` before the tests. The command tests use `dist/`.
- Set the keys `FI_API_KEY` and `FI_SECRET_KEY` in the terminal, then `coderoof verify` sends a trace by itself.
- `src/core/classifier/llm.ts` uses raw `fetch()`, NOT `openai` SDK — `@traceai/openai` alone won't trace it.
- Python here is 3.14, outside the range of the eval package. Use `uv run --python 3.12`. Never install `ai-evaluation` and `agent-learning-kit` in one environment.
- **Groq deprecated old Llama models!** Use **`openai/gpt-oss-20b`** (fast classifier) and **`openai/gpt-oss-120b`** (Verifier) at `https://api.groq.com/openai/v1` (limits: look into your own account). Do NOT use `llama-3.1-8b-instant` or `llama-3.3-70b-versatile`.
- `@traceai/fi-core` supports `FITracer` + `piiRedaction`/`hideInputs`/`hideOutputs`; may need `external` in `esbuild.mjs` CJS bundle.
- `rules.ts` marks "Okay, what about...?" and "Sure, why...?" as AGREED (confirmed by running it). Repair in Phase 4. It was found by reading code, not by an eval, so do not tell it differently.
- Keys live in `.env` (ignored by git). Never paste a key into a chat: one was, and had to be replaced.
- **OpenRouter** works as a second service (`OPENROUTER_API_KEY`, `CODEROOF_AI_PROVIDER=openrouter` puts it first). Default `z-ai/glm-5.3:free`: free, and one of the few free models with a provider that keeps nothing. Not tried with a real key yet, and not measured by the evals.
- Free Groq plan: 100 requests a day for each model, about 3 for one answer. **On the day of the demo and the video, do not run evals before.** Have `--no-llm` ready.
- 6 hardcoded `localhost` defaults live in `accountService.ts`, `classifierCommands.ts`, `classifierService.ts` — do not depend on dead cloud servers during live demo.

## What the user prefers
- Follow everything inside `.agents/` and `skills/` carefully before thinking and solving.
- Wants thorough testing, user testing, edge cases, and test cases so the project is 100% working.
