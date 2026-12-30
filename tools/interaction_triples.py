"""Find three-way trigger exclusions invisible to every two-rule check.

Try only connected triples in a single source, joining identical typed input
names. The generic otherArrangement flag does not establish a connection.
These are hypotheses for review, never grounds for overriding another rule.
"""
from collections import defaultdict
from itertools import combinations
import json
import subprocess

import z3
from discovery_solver import translate
from interaction_screen import read_all
from rule_drafts import compile_rule
from validation import ROOT, require


def candidates(drafts):
    postings = defaultdict(list)
    for key, d in drafts.items():
        for field in d["facts"].items():
            if field[0] != "otherArrangement":
                postings[key.split("L")[0], field].append(key)
    adjacent = defaultdict(set)
    for keys in postings.values():
        for a, b in combinations(keys, 2):
            adjacent[a].add(b)
            adjacent[b].add(a)
    return sorted({tuple(sorted((a,b,c))) for a, neighbors in adjacent.items()
                   for b,c in combinations(neighbors, 2)})


def search(drafts, triples):
    by_source = defaultdict(list)
    for keys in triples:
        by_source[keys[0].split("L")[0]].append(keys)
    count = 0
    conflicts = []
    for group in by_source.values():
        solver = z3.Solver()
        solver.set(timeout=5000)
        symbols, triggers = {}, {}
        for key in sorted({k for keys in group for k in keys}):
            d = drafts[key]
            vs = {}
            for name, kind in d["facts"].items():
                field = (name, kind) if name != "otherArrangement" else (key, name)
                if field not in symbols:
                    symbols[field] = (z3.Bool if kind == "Bool" else z3.Int)(f"f{len(symbols)}")
                    if kind == "Nat":
                        solver.add(symbols[field] >= 0)
                vs[name] = symbols[field]
            triggers[key] = (translate(d["when"], d["facts"], vs), vs)
        pairs = {}

        def test(keys):
            result = solver.check(*(triggers[k][0] for k in keys))
            require(result != z3.unknown, f"Triple screen failed at {keys}")
            return result == z3.sat

        for keys in group:
            for pair in combinations(keys, 2):
                if pair not in pairs:
                    pairs[pair] = test(pair)
                if not pairs[pair]:
                    break
            else:
                count += 1
                if not test(keys):
                    controls = []
                    for pair in combinations(keys, 2):
                        require(test(pair), "Pair lost its witness")
                        m = solver.model()
                        controls.append({k:{n:z3.is_true(m.eval(v,model_completion=True)) if z3.is_bool(v)
                                            else m.eval(v,model_completion=True).as_long()
                                            for n,v in triggers[k][1].items()} for k in pair})
                    conflicts.append(dict(keys=keys, controls=controls, proof=len(conflicts)))
    return count, conflicts


def review_plans():
    """Order by published proof ID. New hypotheses need their own reviewed scope."""
    return {
        ("R3024225L297", "R3024225L300", "R3024225L310"): (
            (0,1), {"underEnduringPower":"enduringPower"}, set(), False,
            "For a single appointment, assume the act is under that same enduring power. "
            "The approvals now exclude the first trigger without needing the third draft."),
        ("R3098661L1170", "R3098661L1685", "R3098661L498"): (
            (0,1,2), {}, {"widthCm","depthCm"}, True,
            "Measure a stair landing, a mall passage and an external yard independently. "
            "The three triggers can coexist once measurements belong to their own objects."),
        ("R3102746L1158", "R3102746L2061", "R3102746L317"): (
            (0,1,2), {}, set(), False,
            "One vehicle, one permitted gross mass and one private passenger classification. "
            "The paid carriage trigger rules out a private passenger car. The new-driver draft "
            "then requires a commercial van at most 3,500 kg, but C1 paragraph (1) needs more. "
            "The pair controls are formal assignments. Some may not describe a registrable vehicle."),
        ("R3102746L2042", "R3102746L4676", "R3102746L4685"): (
            (0,2), {"grossWeightKg":"grossKg","isMotorVehicle":"motorVehicle"}, set(), False,
            "Use the same vehicle and permitted gross mass for class B and wheel chocks. "
            "At most 3,500 kg and above 5,000 kg already contradict each other before the lamp test."),
        ("R3102746L3283", "R3102746L4676", "R3102746L4685"): (
            (0,1,2), {"grossWeightKg":"grossKg","isMotorVehicle":"motorVehicle"}, {"trailerMass"}, True,
            "Use a light agricultural trailer and a separate motor vehicle. Only the lamp and "
            "wheel-chock requirements share that motor vehicle's permitted gross mass. "
            "Their joint trigger can coexist with the trailer exemption."),
        ("R3088227L1712", "R3088227L1964", "R3088227L821"): (
            (0,1,2), {}, {"boardApproved","meetingApproved"}, True,
            "The board approves delegation (§121), and the general meeting approves a merger "
            "with a petitioner holding 25% of the voting rights (§321). Neither approval covers "
            "the material private offering (§274). Distinct approvals let all three triggers fire."),
        # The private-company rules can only meet the approval trigger when
        # the name-only screen allows a company to be both private and public.
        **{keys: (positions, {"privateCompany":"!publicCompany"}, set(), False,
                  "Companies Law §1 (revision 3088227, line 53) defines private as not public. "
                  "For one company at one time, the " + subject + " draft requires a private "
                  "non-bond company. The §273 compensation approval trigger requires public or "
                  "bond status. Those two already exclude one another without the external "
                  "director term. No competing legal outcomes or priority follow.")
           for keys, positions, subject in (
               (("R3088227L1024", "R3088227L1482", "R3088227L1708"), (0,2), "auditor"),
               (("R3088227L1482", "R3088227L1708", "R3088227L640"), (1,2), "single director"),
               (("R3088227L1482", "R3088227L1708", "R3088227L689"), (1,2), "meeting notice"),
           )},
        ("R3099011L429", "R3099011L803", "R3099011L837"): (
            (0,1,2), {}, {"members", "councilMembers"}, True,
            "In §130 the council has 21 members. The agricultural committee under §153 "
            "has 12 members and its own composition rule in §153(b). Section 162 concerns "
            "a different committee with no special composition. Two of its six members "
            "sit on the council, including the chair. With separate counts all three "
            "triggers can hold together. There is no need for a priority."),
    }


def sensitivity(drafts, conflicts, code):
    """Vary what is considered the same object. Never assert factual identity from a spelling."""
    plans = review_plans()
    for row in conflicts:
        positions, aliases, split, possible, reason = plans[row["keys"]]
        keys = [row["keys"][i] for i in positions]
        s = z3.Solver()
        s.set(timeout=5000)
        symbols, calls, inputs, params = {}, [], {}, []
        for k in keys:
            vs, args = {}, []
            d = drafts[k]
            for n,kind in d["facts"].items():
                label = aliases.get(n,n)
                complement = label.startswith("!")
                if complement:
                    require(kind == "Bool" and not possible, "Complement requires a Boolean exclusion")
                    label = label[1:]
                separate = (label in split or label=="otherArrangement" or
                            ("trailerMass" in split and k=="R3102746L3283" and n=="grossKg"))
                field = (k if separate else "",label,kind)
                if field not in symbols:
                    name = f"x{len(symbols)}"
                    symbols[field] = (z3.Bool if kind=="Bool" else z3.Int)(name)
                    if kind=="Nat":
                        s.add(symbols[field] >= 0)
                    params.append(f"({name} : {kind})")
                symbol = symbols[field]
                vs[n] = z3.Not(symbol) if complement else symbol
                args.append(f"(!{symbol})" if complement else str(symbol))
            inputs[k] = vs
            calls.append(f"Draft.{k}.supports {' '.join(args)} = true")
            s.add(translate(d["when"],d["facts"],vs))
        if aliases.get("privateCompany") == "!publicCompany":
            source = (ROOT / "contributions/sources/3088227.txt").read_text().splitlines()
            require('"חברה פרטית" – חברה שאינה חברה ציבורית' in source[52], "Check company definition")
        if keys[0] == "R3088227L1712":
            s.add(inputs[keys[1]]["petitionerPercent"] == 25,
                  z3.Not(inputs[keys[0]]["boardApproved"]),
                  z3.Not(inputs[keys[0]]["meetingApproved"]))
        if keys[0] == "R3099011L429":
            # Keep the council and both committees distinct. Default composition
            # cannot be assumed for the agricultural committee in §153(b).
            source = (ROOT / "contributions/sources/3099011.txt").read_text().splitlines()
            require("הרכב הועדה יהיה" in source[804] and "שלא נקבע לה הרכב מיוחד" in source[837],
                    "Recheck the scope of the two committees")
            a, b, c = (inputs[k] for k in keys)
            s.add(a["councilMembers"] == 21, b["members"] == 12, b["setByCouncil"],
                  z3.Not(b["setByMinister"]), c["members"] == 6, c["councilMembers"] == 2)
        # Use physical dimensions in the two positive scope controls.
        if keys[0] == "R3098661L1170":
            s.add(inputs[keys[0]]["depthCm"] == 110, inputs[keys[2]]["depthCm"] == 150,
                  inputs[keys[2]]["widthCm"] == 190)
        if keys[0] == "R3102746L3283":
            s.add(inputs[keys[0]]["grossKg"] == 1200, inputs[keys[0]]["widthCm"] == 180,
                  inputs[keys[0]]["lengthCm"] == 400, inputs[keys[0]]["heightCm"] == 220,
                  inputs[keys[1]]["grossKg"] == 5500)
        require(s.check() == (z3.sat if possible else z3.unsat), "Changed sensitivity result")
        name = "scope"+str(row["proof"])
        statement = " ∧ ".join(calls)
        if possible:
            m = s.model()
            values = {str(v):str(m.eval(v,model_completion=True)).lower() for v in symbols.values()}
            statement = " ".join(values.get(t,t) for t in statement.split())
            code.append(f"theorem {name} : {statement} := by decide +kernel")
        else:
            defs = " ".join(f"Draft.{k}.supports" for k in keys)
            code.append(f"theorem {name} {' '.join(params)} : ¬ ({statement}) := by\n  unfold {defs}\n  grind")
        row["scope"] = dict(keys=keys, reason=reason, possible=possible, proof=name,
                            variables={k:{n:str(v) for n,v in vs.items()} for k,vs in inputs.items()})
        if possible:
            row["scope"]["witness"] = values


def replay(drafts, packets, conflicts, path):
    code = ["import Std", "namespace TripleScreen"]
    for k in sorted({k for r in conflicts for k in r["keys"]}):
        code.extend(compile_rule(k,packets[k],drafts[k]).splitlines()[:2])
        code.append(f"end Draft.{k}")
    for row in conflicts:
        i = row["proof"]
        keys = row["keys"]
        fields, calls = {}, []
        for key in keys:
            args = []
            for name, kind in drafts[key]["facts"].items():
                field = (name, kind) if name != "otherArrangement" else (key, name)
                symbol, _ = fields.setdefault(field, (f"x{len(fields)}",kind))
                args.append(symbol)
            calls.append(f"Draft.{key}.supports {' '.join(args)} = true")
        params = " ".join(f"({n} : {kind})" for n,kind in fields.values())
        defs = " ".join(f"Draft.{key}.supports" for key in keys)
        code.append(f"theorem excluded{i} {params} : ¬ ({' ∧ '.join(calls)}) := by\n  unfold {defs}\n  grind")
        for j, ((a,b), control) in enumerate(zip(combinations(keys,2),row["controls"],strict=True)):
            for n, _ in drafts[a]["facts"].items() & drafts[b]["facts"].items():
                if n != "otherArrangement":
                    require(control[a][n] == control[b][n], "Inconsistent witness")
            tests = []
            for k in (a,b):
                args = " ".join(str(control[k][n]).lower() for n in drafts[k]["facts"])
                tests.append(f"Draft.{k}.supports {args} = true")
            code.append(f"theorem control{i}_{j} : {' ∧ '.join(tests)} := by decide +kernel")
    sensitivity(drafts, conflicts, code)
    code.append("end TripleScreen")
    path.write_text("\n".join(code)+"\n",encoding="utf-8")
    subprocess.run(["lean","-DwarningAsError=true",str(path)],cwd=ROOT,check=True,timeout=600)


def run(dest):
    dest.mkdir(exist_ok=True,parents=True)
    drafts, packets = read_all()
    triples = candidates(drafts)
    count, conflicts = search(drafts,triples)
    reviewed = review_plans()
    found = {r["keys"]:r for r in conflicts}
    require(found.keys() == reviewed.keys() and len(found) == len(conflicts), "Review new triple hypotheses")
    conflicts = [dict(found[keys], proof=i) for i,keys in enumerate(reviewed)]
    summary = dict(connected=len(triples), pairwise=count, minimal=len(conflicts),
                   participating=len({k for t in triples for k in t}))
    print(summary,flush=True)
    replay(drafts,packets,conflicts,dest/"Triples.lean")
    (dest/"triples.json").write_text(json.dumps(dict(summary=summary, conflicts=conflicts))+"\n")


if __name__ == "__main__":
    run(ROOT/"build/triples")
