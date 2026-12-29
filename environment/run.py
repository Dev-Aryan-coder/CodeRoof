"""Runs the environment with Future AGI's Agent Learning Kit (Linux or Mac; the kit's bench does not start on Windows).

    pip install agent-learning-kit==0.3.9        and Node.js 22 or newer
    python environment/run.py                    all test agents: good ones must pass, all others must fail
    python environment/run.py --submission F     F = {"easy-search": {"src/search.js": "...", "REPORT.md": "..."}, ...}
    ... --docker                                 the kit runs everything in a locked container without internet

On Windows use the same environment without the kit:  node environment/run.mjs
"""
import json, sys
from pathlib import Path

from fi.alk import bench

here, args = Path(__file__).parent, sys.argv[1:]
sandbox = "docker" if "--docker" in args else "subprocess"
suite = bench.load_coding_suite(str(here / "suite.json"))
tasks = [t["id"] for t in suite["tasks"]]


def grade(submission):
    result = bench.run_bench(suite, control_mode="artifact_in", submission=submission, sandbox=sandbox)
    return result["per_task"], result["aggregate"]


def key(row):
    return row.get("task_id") or row.get("id")


if "--submission" in args:
    rows, total = grade(json.loads(Path(args[args.index("--submission") + 1]).read_text(encoding="utf-8")))
    for r in rows:
        print(f"{r['verdict'].upper():5} {key(r):20} {r['result']['explanation']}")
    print(f"pass rate {total['pass_rate']}, scored {total['scored']} of {total['count']}")
    sys.exit(0 if total["passed"] == total["count"] else 1)

agents, wrong, count = json.loads((here / "agents.json").read_text(encoding="utf-8")), 0, 0
for name in agents[tasks[0]]:
    rows, _ = grade({t: agents[t][name]["files"] for t in tasks})
    must = "pass" if agents[tasks[0]][name].get("pass") else "fail"
    for r in rows:
        count += 1
        if r["verdict"] != must:  # "void" (nothing ran) is wrong too
            wrong += 1
            print(f"WRONG VERDICT {r['verdict']} for \"{name}\" in {key(r)}: {r['result']['explanation']} {r.get('error') or ''}")
    print(f"{must.upper()}  {name:45} {', '.join(r['verdict'] for r in rows)}")
print(f"\n{count - wrong} of {count} verdicts are right (Agent Learning Kit, {sandbox})")
sys.exit(1 if wrong else 0)
