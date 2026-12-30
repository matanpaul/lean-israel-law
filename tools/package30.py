"""Build the 17,054-rule release. Never infer that a screening hit is a legal priority."""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import shutil
import subprocess
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from expansion30 import DIGEST, FOLDER, PREVIOUS, SOURCE, catalog, digest
from interaction_screen import read_all
from validation import ROOT, require

BUILD = ROOT / "build"
MAIN = BUILD / "solver30"
SCREEN = BUILD / "collision"
DISCOVERY = BUILD / "current/discovery"
HISTORY = ROOT / "contributions/history/15013.zip"
HISTORY_HASH = "83b91d792a3036b68acdd4cde94fc5d2ff3c22f62394fe985719ff2b92c27b15"


def read(path):
    return json.loads(path.read_bytes())


def run(command):
    subprocess.run([sys.executable, "-u", str(ROOT/"tools"/command[0]), *command[1:]],
                   cwd=ROOT, check=True)


def regenerate():
    # Separate Z3 contexts and only two concurrent jobs. Some launch multiple Lean processes.
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(run, [
            ("interaction_screen.py", "--revision", SOURCE), ("expansion30_candidates.py",),
            ("solver30.py",), ("reference_screen.py",), ("interaction_triples.py",),
            ("discover.py", "--output", str(DISCOVERY)), ("interaction_cases.py",)
        ]))


def assemble(archive):
    report = read(MAIN/"audit.json")
    rules = report["rules"]
    previous = json.loads(archive.read("audit.json"))
    require(report["revision"] == SOURCE and previous["revision"] == PREVIOUS
            and previous["digest"] == report["wave30"]["previousDigest"], "Wrong release")
    drafts, _ = read_all()
    require(drafts.keys() == rules.keys() and digest(drafts) == report["digest"] == DIGEST,
            "Draft snapshot mismatch")
    entries, _, _, _ = catalog(drafts)
    require(Counter((e.key,e.mode,e.atom) for e in entries) ==
            Counter((k,m,a) for k,r in rules.items() for m,a in r["conclusions"]),
            "Rebuild consequence proofs after changing the catalog")
    authored = read(FOLDER/"links.json")
    require([edge for edge in report["links"] if edge["atom"].startswith("update30.")] == authored
            and {k:v for k,v in report["bindings"].items() if k.startswith("update30.")}
            == read(FOLDER/"bindings.json"), "Recheck the altered conditions or priority directions")
    require(len(authored) == len(report["wave30"]["pairs"]) > 0,
            "Check the current cohort and regenerate its evidence")
    screen = read(SCREEN/"screen.json")
    discovery = read(DISCOVERY/"discovery.json")
    refs = read(BUILD/"references/references.json")
    candidates = read(BUILD/"expansion30/candidates.json")
    triples = read(BUILD/"triples/triples.json")
    examples = read(MAIN/"rules30.json")
    require(screen["revision"] == SOURCE and refs["digest"] == examples["digest"] == DIGEST
            and screen["drafts"] == examples["necessary"] == len(rules) == 17054
            and refs["coverage"].keys() == rules.keys() == discovery["rules"].keys()
            and examples["examples"] == report["summary"]["examples"] == discovery["summary"]["examples"]
            and not discovery["summary"]["unknown"], "Inconsistent evidence")
    require(sum(candidates["summary"]["mode_pairs"].values()) == screen["total_pairs"]
            == len(rules)*(len(rules)-1)//2, "Incomplete structural or mode coverage")
    for shard in examples["shards"]:
        require(sha256((MAIN/shard["file"]).read_bytes()).hexdigest() == shard["sha256"],
                "Stale example certificate")
    # Preserve earlier evidence IDs and bookmarks. Never replace today's conclusions
    # or comparison witnesses with the ones from the old risk investigation.
    for old, current in zip(previous["pairs"], report["pairs"][:1377], strict=True):
        for field in ("id", "keys", "atom", "verdict"):
            require(old[field] == current[field], f"Old comparison changed at {old['id']}: {field}")
    for name in ("unmatched","extension","followup","expansion","update","investigation",
                 "overlaps","risks","gapReview"):
        report[name] = previous[name]
    report["history"] = dict(revision=PREVIOUS, drafts=len(previous["rules"]),
                             wave=previous["wave"], investigations=previous["history"],
                             evidence="expansion29/")
    report["wave"] = report.pop("wave30")
    for k, old in previous["rules"].items():
        for field in ("risks","opponents","followup","revisionTest29"):
            if field in old:
                rules[k][field] = old[field]
    opposed = {k for pair in report["pairs"] for k in pair["keys"]}
    for key, rule in rules.items():
        rule["priorityAssessment"] = "compared" if key in opposed else "no_opposing_mapping"
        if key == "R3038007L515":
            rule["wordingReview"] = dict(definition="3038007.txt#L49",
                issue="The English effect refers to a local authority council. Check the defined council in §29(b).")
        if key == "R3099013L1033":
            rule["wordingReview"] = dict(definition="3099013.txt#L1034",
                issue="The English effect reverses the suspension and cancellation conditions. Only the proposed attachment is tested.")
        if key == "R3088468L583":
            rule["wordingReview"] = dict(definition="3088468.txt#L447",
                issue="The limits describe an operating permit. The cited provision concerns a building permit and an emission permit application.")
        if "change30" in rule:
            require(rule["priorityAssessment30"] == rule["priorityAssessment"], "Changed assessment")
        require(rule["source"] == drafts[key]["source"] == discovery["rules"][key]["source"]
                and rule["when"] == discovery["rules"][key]["when"], "Different trigger or source")
        rule["references"] = {f:v for f,v in refs["coverage"][key].items()
                              if f in ("incoming","outgoing") and v}
    for i, pair in enumerate(candidates["pairs"]):
        require(pair["proof"] == i and set(pair["models"]) == {"11","10","01","00"}, "Missing state")
        for k, kind, score in pair["selected"]:
            peer, = set(pair["keys"]) - {k}
            rules[k].setdefault("comparisons", []).append(dict(
                peer=peer, proof=i, kind=kind, score=score, terms=pair["signals"], links=pair["links"],
                modes=pair["opposing"], possible=[s for s,m in pair["models"].items() if m is not None]))
    require(all(r.get("comparisons") for r in rules.values()), "Missing per-rule screen")
    report.update(screen=screen, discovery=discovery["summary"], candidates=candidates["summary"],
                  references=refs["summary"], bridges=[p for p in refs["pairs"] if p["bridge"]],
                  triples=triples)
    return report


def publish():
    require(sha256(HISTORY.read_bytes()).hexdigest() == HISTORY_HASH, "Unpinned earlier investigation")
    dest = ROOT/"site-src"
    files = [ROOT/"lean-toolchain", ROOT/"NOTICE.md", ROOT/"LICENSE", FOLDER/"README.md"]
    for folder, names in (
        (MAIN, "Consequences.lean Priorities30.lean Revisions30.lean revisions30.json rules30.json partition.json"),
        (SCREEN, "Pairs.lean Scenarios.lean cases.json screen.json pairs.csv restrictions.json factors.json"),
        (DISCOVERY, "discovery.json examples.json Discovery.lean Interactions.lean Inactive.lean Requirements.lean"),
        (BUILD/"references", "references.json References.lean"),
        (BUILD/"triples", "triples.json Triples.lean"),
        (BUILD/"expansion30", "candidates.json Candidates.lean"),
    ):
        files.extend(folder/name for name in names.split())
    files.extend(MAIN/s["file"] for s in read(MAIN/"rules30.json")["shards"])
    files.extend(sorted(p for p in FOLDER.iterdir() if p.suffix in {".tsv",".json"}))
    files.extend(sorted(p for p in (ROOT/"contributions/consequences").iterdir()
                        if p.suffix in {".tsv",".json",".sha256"}))
    output = MAIN/"consequences-evidence.zip"
    with ZipFile(HISTORY) as archive:
        report = assemble(archive)
        raw = (json.dumps(report, ensure_ascii=False, separators=(",",":"))+"\n").encode()
        with ZipFile(output, "w") as z:
            def add(name, content):
                require(name not in z.NameToInfo, f"Duplicate: {name}")
                z.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)
            add("audit.json", raw)
            for p in files:
                add(p.name, p.read_bytes())
            # Keep earlier investigation references valid and retain the last
            # release's revision proofs and authored inputs under their own path.
            for name in archive.namelist():
                if name.startswith("history/"):
                    add(name, archive.read(name))
                if name in {"README.md", "local.tsv", "shared.tsv", "bindings.json",
                            "delta.json", "links.json", "Revisions29.lean", "revisions29.json"}:
                    add("expansion29/"+name, archive.read(name))
    with ZipFile(output) as z:
        require(z.testzip() is None, "Archive error")
    shutil.copyfile(output, dest/output.name)
    (dest/"consequences-data.json").write_bytes(raw)
    print(report["summary"], report["wave"]["results"], len(raw), output.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package-only", action="store_true", help="Use the completed local runs")
    if not parser.parse_args().package_only:
        regenerate()
    publish()
