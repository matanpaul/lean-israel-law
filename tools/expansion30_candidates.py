"""Screen all provisional consequence modes and replay ranked trigger hypotheses.

Each rule nominates a same-source and cross-source neighbour. An opposing
mode adds a nomination where available. Every changed or previously unmatched
rule also nominates a distinct follow-up. None of these hypotheses creates a
shared legal issue or a priority edge.
"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
import subprocess

from expansion29 import catalog as prior_catalog
from corpus_interactions import bridges, mode_screen, probe, select
from expansion30 import delta, local_modes, restore
from interaction_screen import read_all, terms
from rule_drafts import compile_rule
from validation import ROOT, require


def replay(path):
    subprocess.run(["lean", "-DwarningAsError=true", str(path)], cwd=ROOT, check=True, timeout=900)
    print("Lean passed", path.name, flush=True)


def run(dest, workers=3):
    dest.mkdir(exist_ok=True, parents=True)
    drafts, packets = read_all()
    original = restore(drafts)
    _, _, earlier, _ = prior_catalog(original)
    matched = {edge[field] for edge in earlier for field in ("winner", "loser")}
    change = delta()
    followup = (drafts.keys() - matched).union(change["revised"])
    modes = local_modes(drafts)
    header = [(ROOT / "tools/Consequences.lean").read_text(), "namespace Candidates"]
    polarities, totals = mode_screen(modes, header)
    print("Mode screen", totals, flush=True)
    expressions = {k:terms(k, d) for k,d in drafts.items()}
    definitions = {}
    for k, d in drafts.items():
        lines = compile_rule(k, packets[k], d).splitlines()[:2]
        definitions[k] = "\n".join(lines + ["end Draft." + k])
    footer = ["end Candidates", "end Consequences"]
    proofs, records, paths = [], [], []
    nominees = list(select(drafts, modes, polarities, followup_keys=followup))
    print("Nominations", len(nominees), flush=True)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for start in range(0, len(nominees), 1200):
            group = nominees[start:start+1200]
            keys = sorted({k for a,b,*_ in group for k in (a,b)})
            chunk = []
            for i,(a,b,selected,signals) in enumerate(group, start):
                links = bridges(drafts[a],drafts[b])
                models = probe((a,b),drafts,expressions,links,i,chunk)
                records.append(dict(keys=[a,b], proof=i, links=links, selected=selected, signals=signals,
                                    opposing=polarities[modes[a],modes[b]], models=models))
            path = dest / f"Candidates{start}.lean"
            path.write_text("\n".join(header + [definitions[k] for k in keys] + chunk + footer) + "\n")
            paths.append(pool.submit(replay, path))
            proofs.extend(chunk)
            print("Z3", len(records), flush=True)
        for task in paths:
            task.result()
    require({s[0] for r in records for s in r["selected"]} == drafts.keys(), "Untested draft")
    require(len({tuple(r["keys"]) for r in records}) == len(records), "Duplicate candidate")
    extra = [r for r in records if r["selected"][0][1] in ("followup", "control")]
    require({s[0] for r in extra for s in r["selected"]} == followup, "Missing follow-up")
    summary = dict(drafts=len(drafts), pairs=len(records), mode_pairs=totals,
                   selected=Counter(s[1] for r in records for s in r["selected"]),
                   linked=sum(bool(r["links"]) for r in records),
                   linked_rules=len({k for r in records if r["links"] for k in r["keys"]}),
                   alias=sum(any(n!=m for n,m in r["links"]) for r in records),
                   excluded=sum(r["models"]["11"] is None for r in records),
                   opposed_joint=sum(bool(r["opposing"]) and r["models"]["11"] is not None for r in records),
                   followup=dict(pairs=len(extra), linked=sum(bool(r["links"]) for r in extra),
                                 excluded=sum(r["models"]["11"] is None for r in extra)))
    (dest/"Candidates.lean").write_text("\n".join(header + list(definitions.values()) + proofs + footer) + "\n")
    (dest/"candidates.json").write_text(json.dumps(dict(summary=summary,pairs=records),
                                                   ensure_ascii=False,separators=(",",":"))+"\n")
    print(summary, flush=True)


if __name__ == "__main__":
    run(ROOT / "build/expansion30")
