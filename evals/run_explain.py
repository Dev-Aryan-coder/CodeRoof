"""Future AGI compares two versions of /codeunderstand on the 12 functions of demo/todo-api.

    uv run --no-project --python 3.12 --with agent-learning-kit==0.3.9 evals/run_explain.py depth|truth [--save NAME] [--keep NAME] [--pairs FILE]

depth   five statements about each text ("it explains every line", "it gives a reason" ...). Are they supported by the text?
truth   the text in short pieces. Is each piece supported by the code?

Both use the hosted eval "groundedness". It reads only about the first 600 characters of an "output" (tried on 29 Dec),
so long explanations cannot be judged in one go: it then says "the text is cut off". That is why everything here is short.
The judge does not learn which version wrote a text. Only the sample project is sent, never its src/config.js. Needs FI_API_KEY and FI_SECRET_KEY.
"""
import json, os, re, sys, time, warnings
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
here, args = Path(__file__).parent, sys.argv[1:]
opt = lambda name, default=None: args[args.index(name) + 1] if name in args else default
if not (os.environ.get("FI_API_KEY") and os.environ.get("FI_SECRET_KEY")):
    print("NOT RUN: FI_API_KEY and FI_SECRET_KEY not set. No score was made up."); sys.exit(3)
from fi.alk.evals import evaluate  # noqa: E402

DEPTH = {
    "purpose": "The text says in simple words what this code does.",
    "every line": "The text explains each line of the code separately, one after the other.",
    "reason": "The text gives a reason why the code is written this way, and what would go wrong otherwise.",
    "idea": "The text explains the meaning of a programming idea with a comparison from everyday life.",
    "example": "The text follows an example with real values from the input to the result.",
}
app = here.parent / "demo" / "todo-api"
numbered = lambda f: f"### {f}\n" + "\n".join(f"L{i}: {l}" for i, l in enumerate((app / f).read_text(encoding="utf-8").splitlines(), 1))


def around(rid):
    """The function with its line numbers, then the rest of the file. The judge sees only about the first 600 characters of a context as well.
    On the first try it got the file from line 1 and said "L20 does not exist" (24 of 36 old, 30 of 40 new pieces passed)."""
    f, span = rid.split(":"); a, b = map(int, span.split("-")); lines = numbered(f).split("\n")
    return "\n".join([lines[0], *lines[a:b + 1], "Other lines of the file:", *lines[1:a], *lines[b + 1:]])


def pieces(text):
    """Paragraphs and list points, joined to at most 450 characters. A paragraph that explains a general idea says nothing about this code."""
    out = []
    for p in [x.strip() for x in re.split(r"\n\s*\n|\n(?=[-|\d])", text) if x.strip()]:
        if p.startswith("#") or p.startswith("**New idea") or len(p) < 25: continue
        if out and len(out[-1]) + len(p) < 450: out[-1] += "\n" + p
        else: out.append(p[:580])
    return out


mode, rows, jobs = args[0], json.loads((here / opt("--pairs", "explain-pairs.json")).read_text(encoding="utf-8"))["rows"], []
for r in rows:
    f = r["id"].split(":")[0]
    for side in ("old", "new"):
        if mode == "depth": jobs += [(r["id"], side, k, s, f"Code:\n{r['code']}\n\nThe text:\n{r[side]}") for k, s in DEPTH.items()]
        else: jobs += [(r["id"], side, f"piece {i + 1}", p, around(r["id"])) for i, p in enumerate(pieces(r[side]))]


def parts(text, size=700):
    """The context is cut off too. So a text that got a "no" is shown again in parts: one part with the reason, the idea or the example is enough."""
    out = [""]
    for p in text.split("\n\n"):
        if out[-1] and len(out[-1]) + len(p) > size: out.append("")
        out[-1] += p + "\n\n"
    return out


def one(job):
    rid, side, what, says, context = job
    for attempt in range(8):
        try:
            x = evaluate("groundedness", output=says, context=context, input="Is this statement right?" if mode == "depth" else f"Explain this code of {rid.split(':')[0]}.", model="turing_flash")
            if x.score is not None: return {"id": rid, "version": side, "what": what, "says": says, "score": x.score, "passed": bool(x.passed), "reason": str(getattr(x, "reason", "") or "")[:500]}
            error = str(getattr(x, "error", "no score"))
        except Exception as e:
            error = f"{type(e).__name__}: {e}"
        if "429" in error: time.sleep(15 + 5 * attempt)  # their limit is 100 requests a minute
        elif attempt > 1: break
    return {"id": rid, "version": side, "what": what, "says": says, "score": None, "passed": None, "reason": error[:200]}


with ThreadPoolExecutor(3) as pool:
    # --keep NAME: answers from an earlier, unfinished run are used again (Future AGI allows 300 evals an hour)
    old = {(x["id"], x["version"], x["what"], x["says"]): x for x in json.loads((here / "results" / f"{opt('--keep')}.json").read_text(encoding="utf-8"))["rows"] if x["score"] is not None} if opt("--keep") else {}
    out = list(pool.map(lambda j: old.get(j[:4]) or one(j), jobs))
    if mode == "depth":
        texts = {(r["id"], s): r[s] for r in rows for s in ("old", "new")}
        again = [x for x in out if x["passed"] is False and x["what"] in ("reason", "idea", "example")]
        more = list(pool.map(one, [(x["id"], x["version"], x["what"], x["says"], "The text:\n" + p) for x in again for p in parts(texts[x["id"], x["version"]])]))
        for x in again:
            hit = next((m for m in more if m["passed"] and (m["id"], m["version"], m["what"]) == (x["id"], x["version"], x["what"])), None)
            if hit: x.update(score=hit["score"], passed=True, reason=hit["reason"], in_part=True)
for what in ([*DEPTH, None] if mode == "depth" else [None]):
    line = []
    for side in ("old", "new"):
        got = [x for x in out if x["version"] == side and what in (None, x["what"])]; ok = [x for x in got if x["score"] is not None]
        line.append(f"{side} {sum(x['passed'] for x in ok)} of {len(ok)}" + (f" ({len(got) - len(ok)} without an answer)" if len(ok) < len(got) else ""))
    print(f"{what or 'all':12} {'   '.join(line)}")
for x in out:
    if x["version"] == "new" and x["passed"] is False: print(f"\n- {x['id']} {x['what']}: {x['says'][:300] if mode == 'truth' else ''}\n  {x['reason']}")
if opt("--save"): (here / "results" / f"{opt('--save')}.json").write_text(json.dumps({"judge": "Future AGI groundedness, turing_flash", "mode": mode, "rows": out}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
