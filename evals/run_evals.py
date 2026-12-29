"""Scores explanations of demo/todo-api with Future AGI ("groundedness" and "detect_hallucination").

    uv run --no-project --python 3.12 --with agent-learning-kit==0.3.9 evals/run_evals.py [--judge NAME] [--metric NAME] [--save NAME]

--judge future       Future AGI's own model. Needs FI_API_KEY and FI_SECRET_KEY. This is the default.
--judge groq/...     any other model as judge, through the same package (needs that provider's key, not tried yet)
--judge ollama/...   a model on this computer. Gave no answer when we tried it on 26 Dec, although Ollama itself worked
--judge words        the free word comparison. Only here to show that it cannot tell true from false

Only files of the sample project are sent. src/config.js is never used. Without a key nothing is invented: it says "not run".
"""
import json, os, re, sys, warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
here, args = Path(__file__).parent, sys.argv[1:]
opt = lambda name, default=None: args[args.index(name) + 1] if name in args else default
judge, save = opt("--judge", "future"), opt("--save")
# "faithfulness" is only in the local package. The Future AGI cloud does not know it (tried on 29 Dec).
metric = opt("--metric", "groundedness" if judge == "future" else "faithfulness")
KEYS = {"future": ["FI_API_KEY", "FI_SECRET_KEY"], "groq": ["GROQ_API_KEY"], "openai": ["OPENAI_API_KEY"], "gemini": ["GEMINI_API_KEY"]}
missing = [k for k in KEYS.get(judge.split("/")[0], []) if not os.environ.get(k)]
if missing:
    print(f"NOT RUN: {' and '.join(missing)} not set. No score was made up.")
    sys.exit(3)

# Future AGI has its own checks. Any other model gets this prompt.
PROMPT = """You check whether a statement about source code is true.

SOURCE CODE:
{context}

STATEMENT:
{output}

Read the code. Score 1.0 if the code shows that the whole statement is true. Score 0.0 if any part is false or not shown by the code."""

from fi.alk.evals import evaluate  # noqa: E402  (slow import, only when it is needed)

how = {"future": {"model": "turing_flash"}, "words": {"engine": "local"}}.get(judge, {"model": judge, "engine": "llm", "prompt": PROMPT})
rows = []
for p in json.loads((here / "explanations.json").read_text(encoding="utf-8"))["pairs"]:
    source = (here.parent / "demo" / "todo-api" / p["file"]).read_text(encoding="utf-8")
    # The sample's comments partly give the answer away ("SQL injection"), so the judge must read the code itself.
    source = re.sub(r"(?m)^\s*//.*\n?", "", source)
    try:
        r = evaluate(None if "prompt" in how else metric, output=p["says"], context=source, **({"input": f"What does {p['file']} do?"} if judge == "future" else {}), **how)
        score, ok = getattr(r, "score", None), getattr(r, "passed", None)
        error = getattr(r, "error", None)
        if score is None: ok = None
        rows.append({"id": p["id"], "true": p["true"], "score": score, "passed": ok, "right": None if ok is None else bool(ok) == p["true"], "reason": str(error or getattr(r, "reason", "") or "")[:300]})
    except Exception as e:  # one failed request must not hide the others
        rows.append({"id": p["id"], "true": p["true"], "score": None, "passed": None, "right": None, "reason": f"{type(e).__name__}: {str(e)[:200]}"})
    x = rows[-1]
    print(f"{x['id']}  really {'true ' if x['true'] else 'false'}  score {x['score']}  passed {x['passed']}  {'ok' if x['right'] else 'NO ANSWER' if x['right'] is None else 'MISTAKE'}")

done = [r for r in rows if r["right"] is not None]
print(f"\nJudge {judge}: {sum(r['right'] for r in done)} of {len(done)} right, {len(rows) - len(done)} without an answer")
print(f"False explanations that it accepted: {sum(1 for r in done if r['passed'] and not r['true'])}")
if not done: print("NOT USABLE: no score at all. First reason: " + rows[0]["reason"])
if save and done:
    (here / "results").mkdir(exist_ok=True)
    (here / "results" / f"{save}.json").write_text(json.dumps({"judge": judge, "metric": "own prompt" if "prompt" in how else metric, "rows": rows}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Saved: evals/results/{save}.json")
sys.exit(0 if done else 3)
