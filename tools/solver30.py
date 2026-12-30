"""Replay the current consequences, priority, change and example certificates.

Run in the discovery environment from the repository root. The two stages
can run in parallel. With no arguments, regenerate and verify everything.
"""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

import z3

import consequence_audit as audit
from interaction_screen import read_all
from solver29 import historical, lean, starts, vectors
from rule_drafts import compile_rule
from validation import ROOT, require

DEST = ROOT / "build/solver30"
SHARD = 400


def digest(data):
    return sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def emit(name, data):
    (DEST / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                             encoding="utf-8")


def examples(drafts, packets, workers):
    keys = sorted(drafts)
    shards = []
    records = []
    for start in range(0, len(keys), SHARD):
        part = keys[start:start + SHARD]
        path = DEST / f"Rules{len(shards) + 1:02}.lean"
        proof = "\n".join(compile_rule(k, packets[k], drafts[k]) for k in part)
        path.write_text("import Std\n" + proof, encoding="utf-8")
        shards.append(path)
        records.append(dict(file=path.name, first=part[0], last=part[-1], rules=len(part),
                            examples=sum(len(drafts[k]["examples"]) for k in part),
                            sha256=sha256(path.read_bytes()).hexdigest()))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(lean, shards))
    emit("rules30.json", dict(digest=digest(drafts), necessary=len(keys),
                              examples=sum(row["examples"] for row in records), shards=records))


def comparisons(drafts, groups, links, bindings, lines):
    import expansion30 as wave
    import expansion29
    recent = (expansion29.PREFIX, wave.PREFIX)
    stages = audit.PROJECTIONS + recent
    edges = defaultdict(list)
    for e in links:
        edges[e["atom"]].append(e)
    local = {atom:g for atom,g in groups.items() if not atom.startswith(stages)}
    pairs, prior = historical(local, drafts, links, bindings, lines)
    for stage in stages:
        if stage == wave.PREFIX:
            require(len(pairs) == 1377, "Historical comparison count changed")
        for atom in sorted(a for a in groups if a.startswith(stage)):
            group = sorted(groups[atom])
            edge, = edges[atom]
            require(len(group) == 2, "Expected two-party comparison")
            # A suggested direction is inert. Check both sides' reachability under the joins.
            check = {"winner": edge["winner"]} if edge["basis"] == "express" else {"treatment": "guard"}
            if stage in recent:
                check["treatment"] = "guard"
            controls = {tuple(e.key for e in group): check}
            count = len(pairs)
            audit.test_group(group, drafts, [edge], bindings[atom]["conditions"], lines, pairs, controls)
            require(len(pairs) == count + 1, f"Non-opposing projection {atom}")
            if edge["basis"] == "express":
                # Some enacted carve-outs are already disjoint at trigger level. Distinguish
                # these from priorities which actually suppress a simultaneous conflict.
                require(pairs[-1]["verdict"] in ("exclusive", "blocked"), f"Ineffective priority {atom}")
    require(set(edges) == set(bindings) == {p["atom"] for p in pairs}, "Unscoped issue")
    assessments = {(e["atom"], frozenset((e["winner"], e["loser"]))) for e in links}
    opposed = {frozenset(p["keys"]) for p in pairs}
    require(len(opposed) == len(pairs) == len(links) and
            assessments == {(p["atom"], frozenset(p["keys"])) for p in pairs},
            "Every opposing pair needs a unique assessment")
    return pairs, prior, edges


def partition(source, keys):
    """Replay the consolidated certificate in smaller units with identical definitions.

    Keep every cross-rule theorem, supporting definition and guard in one file.
    The other files contain only independent draft definitions and trigger tests.
    """
    body, marker, tail = source.partition("namespace Original")
    prefix, *parts = re.split(r"(?m)(?=^namespace Draft[.]R)", body)
    index = {part.splitlines()[0].split(".")[1]: part for part in parts}
    shared = set(re.findall(r"R[0-9]+L[0-9]+", tail))
    require(marker and len(parts) == len(index) and index.keys() == set(keys)
            and shared <= index.keys() and prefix + "".join(index.values()) + marker + tail == source,
            "Incomplete Lean certificate partition")
    yield "Shared.lean", prefix + "".join(index[k] for k in index if k in shared) + marker + tail
    local = [index[k] for k in index if k not in shared]
    for i in range(0, len(local), SHARD):
        yield f"Local{i//SHARD:02}.lean", prefix + "".join(local[i:i+SHARD]) + "end Consequences\n"


def run(drafts, packets, workers):
    import expansion30 as wave
    from solver30_revisions import compare

    delta = wave.delta()
    previous = wave.restore(drafts)
    changes = set(delta["added"]) | set(delta["revised"])
    revisions, revision_lines = compare(drafts, packets, previous, delta["revised"])
    print("Revisions", revisions["summary"], flush=True)
    entries, groups, links, bindings = wave.catalog(drafts)
    by_key = defaultdict(list)
    for e in entries:
        by_key[e.key].append(e)
    require(by_key.keys() == drafts.keys() and len({e.name for e in entries}) == len(entries),
            "Incomplete or ambiguous conclusions")

    records = {}
    lines = starts()
    for domain in audit.GROUPS:
        for a in sorted(domain):
            for b in sorted(domain):
                ok = str(bool(audit.BITS[a] & audit.BITS[b])).lower()
                lines.append(f"example : compatible .{a} .{b} = {ok} := by decide +kernel")
    for key, d in drafts.items():
        packet, effects = packets[key], by_key[key]
        lines.extend(audit.definition(key, d, packet, effects))
        record = dict(title=packet["title"], section=packet["label"], effect=d["effect"],
                      when=d["when"], source=d["source"], limits=d["limits"], quote=d["quote"],
                      conclusions=[[e.mode, e.atom] for e in effects])
        if any(e.atom.startswith(key.lower() + ".") for e in effects):
            mode, atom, basis = wave.local(key, d["effect"])
            require(audit.Effect(key, mode, atom) in effects, f"Stale local mapping for {key}")
            record["basis"] = basis
        records[key] = record
    print("All triggers reachable in both states", len(drafts), flush=True)
    pairs, prior, edges = comparisons(drafts, groups, links, bindings, lines)
    audit.transition_check(drafts, lines)
    audit.limit_checks(drafts, by_key, lines)
    lines.append(Path(__file__).with_name("ScopeChecks.lean.in").read_text(encoding="utf-8"))
    lines.append("end Consequences")
    total, vector_lines = vectors(groups, edges)
    earlier = {k for p in pairs[:1377] for k in p["keys"]}
    mapped = {k for p in pairs for k in p["keys"]}
    for key in changes:
        records[key]["change30"] = "revised" if key in delta["revised"] else "added"
        records[key]["priorityAssessment30"] = "compared" if key in mapped else "no_opposing_mapping"
        if key in revisions["rules"]:
            records[key]["revisionTest30"] = {k:v for k,v in revisions["rules"][key].items()
                                               if k != "models"}
    current = pairs[1377:]
    update = dict(previous=delta["previous"], previousDigest=delta["previousDigest"],
                  added=delta["added"], revised=sorted(delta["revised"]),
                  pairs=[p["id"] for p in current],
                  replayed=[p["id"] for p in pairs[:1377] if changes.intersection(p["keys"])],
                  previousCoverage=len(earlier), additional=len(mapped - earlier),
                  mappedAdded=len(mapped.intersection(delta["added"])),
                  mappedRevised=len(mapped.intersection(delta["revised"])),
                  differences=revisions["summary"],
                  results=Counter((p["verdict"] for p in current), open=0, blocked=0, exclusive=0))
    summary = dict(drafts=len(drafts), effects=len(entries), issues=len(groups),
                   revisions=len({k.split("L")[0] for k in drafts}), modes=Counter(e.mode for e in entries),
                   priorities=Counter(e["basis"] for e in links), comparisons=len(pairs),
                   shared_issues=sum(len(g)>1 for g in groups.values()), opposed_issues=len(bindings),
                   opposed_rules=len(mapped), vectors=total, necessary=len(drafts),
                   examples=sum(len(d["examples"]) for d in drafts.values()),
                   cross_revision=sum(p["keys"][0].split("L")[0] != p["keys"][1].split("L")[0]
                                      for p in pairs),
                   results=Counter((p["verdict"] for p in pairs), open=0), **prior)
    print(json.dumps(summary), flush=True)
    certificates = {"Consequences.lean": lines, "Priorities30.lean": vector_lines,
                    "Revisions30.lean": revision_lines}
    for name, code in certificates.items():
        (DEST / name).write_text("\n".join(code) + "\n", encoding="utf-8")
    full = DEST / "Consequences.lean"
    paths = []
    for name, code in partition(full.read_text(encoding="utf-8"), drafts):
        path = DEST / name
        path.write_text(code, encoding="utf-8")
        paths.append(path)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(lean, paths + [DEST / n for n in certificates if n != full.name]))
    emit("partition.json", {p.name:sha256(p.read_bytes()).hexdigest() for p in [full, *paths]})
    emit("revisions30.json", revisions)
    emit("audit.json", dict(revision=wave.SOURCE, digest=digest(drafts), summary=summary,
                            wave30=update, rules=records, pairs=pairs, links=links, bindings=bindings,
                            z3=z3.get_version_string(), lean=(ROOT / "lean-toolchain").read_text().strip()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", choices=("examples", "consequences"))
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args()
    DEST.mkdir(parents=True, exist_ok=True)
    drafts, packets = read_all()
    require(len(drafts) == 17054, "Expected the pinned 17,054-draft snapshot")
    print("Corpus", digest(drafts), "examples", sum(len(d["examples"]) for d in drafts.values()), flush=True)
    if args.only != "consequences":
        examples(drafts, packets, args.workers)
    if args.only != "examples":
        run(drafts, packets, args.workers)


if __name__ == "__main__":
    main()
