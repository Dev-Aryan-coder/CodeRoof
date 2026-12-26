# Future AGI Hacks — Imported Resources & Stack Reference

> Imported from [participant-guide.pdf](../../participant-guide.pdf) (pages 4–7) and `https://spaces.geekroom.co.in/hackathons/future-agi-hacks`.
> Track: **06 Open Innovation for now, 02 recommended (G4 in [PLAN.md](./PLAN.md))** · Selected LLM provider: **Groq (`GROQ_API_KEY`)**.

## 1. What We Are ACTUALLY Using (from PDF p.4 & p.7)

| Resource | Where | Used in CodeRoof? | How |
|---|---|---|---|
| **Future AGI Docs** | `https://docs.futureagi.com` | Yes | Official reference for tracing & evals |
| **traceAI (OpenTelemetry tracing)** | `https://github.com/future-agi/traceAI` | **Yes (Phase 0, 1 and 3)** | `@traceai/fi-core` in `src/core/telemetry.ts` (explicit spans because `llm.ts` uses raw `fetch()`) |
| **ai-evaluation (evals)** | `https://github.com/future-agi/ai-evaluation` | **Yes (Phase 0, 2 and 4)** | `evals/run_evals.py` (`evaluate("faithfulness", output=..., context=...)`) |
| **Groq API (LLM provider)** | `GROQ_API_KEY` (PDF p.5) | **Yes (Phase 0 and 3)** | OpenAI-compatible provider for `classifier/llm.ts` and `coderoof verify` |
| **Future AGI Platform (self-host)** | `https://github.com/future-agi/future-agi` | Optional backup | Only if hosted cloud keys aren't available |

## 2. Optional Resources from PDF p.7 (NOT needed for our core build)

| Resource | Where | Status for CodeRoof |
|---|---|---|
| **Omega repo** | `https://github.com/future-agi/omega` | Not used — keeping CodeRoof's thin offline-safe core (`docs/PLAN.md` Decision) |
| **Omega docs home** | `docs/public-docs/index.md` | Reference only |
| **Omega quickstart & install** | `get-started/quickstart.md` · `installation.md` | Reference only (requires Node 22.18+, pnpm 10.12.1, Docker for Studio) |
| **All 73 cookbooks** | `examples/cookbook/README.md` | Reference ideas only |
| **Report an Omega bug** | `https://github.com/future-agi/omega/issues` | Only if using Omega |

### Omega Starters by Track (PDF p.7 — reference)
| Track | Starters |
|---|---|
| 01 · Business | `cookbook/63` · `cookbook/12` · `cookbook/42` |
| 02 · Engineering | `durable-runs` · `omega-agents/coding-task` · `cookbook/54` |
| 03 · Hiring | `cookbook/12` · `cookbook/26` |
| 04 · Support | `self-improvement.ts` · `guard-a-support-agent` |
| 05 · Research | `crew.ts` · `omega-agents/research-report` |

*(No fixed starter listed for Track 06 · Open Innovation — build what fits your problem.)*

## 3. Exact Tracing & Eval Snippets (from PDF p.4)

### Tracing (TypeScript — matches CodeRoof)
```ts
// npm install @traceai/fi-core
// Env: FI_API_KEY, FI_SECRET_KEY (and GROQ_API_KEY for Groq)
import { register, ProjectType } from "@traceai/fi-core";

const provider = register({
  projectName: "coderoof-agent",
  projectType: ProjectType.OBSERVE,
});
// Emit explicit OpenTelemetry spans in src/core/telemetry.ts (because llm.ts uses raw fetch()).
```

### Evals (Python)
```bash
pip install ai-evaluation
```
```python
from fi.evals import evaluate

result = evaluate(
    "faithfulness",
    output=agent_answer,
    context=source_text,
)
print(result.score, result.passed)
```

## 4. Required Bonus / Submission Proof (from PDF p.4, p.6 & website FAQ #8)
- [ ] **1 full step-by-step trace** of a run (Future AGI dashboard screenshot)
- [ ] **Evals on a small test set** with exact scores
- [ ] **1 real thing fixed** because a trace or eval showed it was wrong (must be found by an eval or trace. The `rules.ts` bug was found by reading, see PLAN)
- [ ] **1 paragraph:** how CodeRoof avoids hallucinating
- [ ] **Public GitHub repo** + clear README + reproducible setup steps
- [ ] **2–3 minute demo video**
- [ ] Submit at `https://spaces.geekroom.co.in/dashboard/future-agi-hacks` by **7 Jan 2027, 11:59 PM IST**

## 6. Verified Current Docs (2026-12-26 via `kit-docs`)

### Groq API (`https://api.groq.com/openai/v1`)
- **Auth:** `GROQ_API_KEY` (`Authorization: Bearer <GROQ_API_KEY>`).
- **Avoid deprecated models:** `llama-3.1-8b-instant` & `llama-3.3-70b-versatile` (shut down free/dev 2026-08-16); `meta-llama/llama-4-scout-17b-16e-instruct` & `qwen/qwen3-32b` (retired 2026-07-17).
- **Active models (verified):**
  - Fast JSON / classification: **`openai/gpt-oss-20b`** (~1,000 tok/s, 131K ctx)
  - Reasoning / Verifier: **`openai/gpt-oss-120b`** (~500 tok/s, 131K ctx) or `qwen/qwen3.8-27b`
- **Structured outputs:** `response_format: { "type": "json_schema", "json_schema": { ..., "strict": true } }` (supported on all three above).
- **Limits: not confirmed.** The public pages show different numbers. Read them in your own account: https://console.groq.com/settings/limits
- Sources: https://console.groq.com/docs/models · https://console.groq.com/docs/structured-outputs · https://console.groq.com/docs/rate-limits · https://console.groq.com/docs/deprecations

### `@traceai/fi-core` (TypeScript Tracing)
- **Verified imports:** `import { register, ProjectType, FITracer } from "@traceai/fi-core";`
- **Env vars:** `FI_API_KEY`, `FI_SECRET_KEY` (auto-read by `register()`).
- **Manual OTel spans:** supported via `provider.getTracer(...)` / `@opentelemetry/api` or `new FITracer({ tracer })` (`hideInputs`, `hideOutputs`, `piiRedaction`).
- **esbuild note:** externalize `@opentelemetry/api` & `@traceai/fi-core` in CJS bundles if singleton conflicts occur.
- Sources: https://www.npmjs.com/package/@traceai/fi-core · https://github.com/future-agi/traceAI/tree/main/typescript/packages/fi-core

### `ai-evaluation` vs. `agent-learning-kit` (Python Evals)
- Legacy **`ai-evaluation`** (`1.1.0`, deprecated): `from fi.evals import evaluate` (Python `3.10+`, checked on PyPI 26 Dec).
- Current **`agent-learning-kit`** (`0.3.9`, successor): `from fi.alk.evals import evaluate` (**Requires Python 3.10–3.13** — `3.14` is outside declared range).
- **Never install both** in the same venv (`fi/` namespace conflict).
- **Python here is 3.14.** Use `uv run --python 3.12`, without changing the installed Python.
- Node alternative: `@future-agi/agent-learning-kit` `0.4.1` is on npm (checked 26 Dec). Its hosted evals need `FI_*` keys.
- Verify exact `evaluate()` signature on the installed wheel before wiring `evals/run_evals.py`.
- Sources: https://pypi.org/project/ai-evaluation/ · https://pypi.org/project/agent-learning-kit/

## 5. Community & Support Links
- Future AGI GitHub: `https://github.com/future-agi`
- Future AGI Discord: `https://discord.com/invite/n2tCUKBkAw`
- Geek Room contact: `team@geekroom.co.in`
- Mentors available during **Round 1 (9–10 Jan 2027)**
