"""Four outcomes and exact trigger differences against the 15,013-rule snapshot."""
from collections import Counter

import z3

from corpus_interactions import probe
from discovery_solver import translate
from interaction_screen import terms
from rule_drafts import compile_rule, expression
from validation import require


# A materiality input is a new independent Boolean. Neither value was tested
# by the prior draft. Numeric bounds are evaluated over the original Naturals.
GUARDS = {
    "R2934082L260": "parents >= 1 and objected <= parents",
    "R2953051L105": "councilMembers >= 1 and demandingMembers <= councilMembers",
    "R2977131L613": "isMaterial and groupRevenue <= totalRevenue",
    "R2977131L621": "isMaterial and customerRevenue <= totalRevenue",
    "R2977131L1052": "isMaterial",
    "R2977131L1088": "isMaterial",
    "R2977131L1102": "isMaterial",
    "R2977131L1145": "isMaterial",
    "R2992506L110": "ministryEmployees <= boardMembers",
    "R2992506L119": "stateEmployees <= councilMembers",
    "R2992506L217": "totalStudents >= 1 and studentsWithNotice <= totalStudents",
    "R2992506L65": "totalStudents >= 1 and requestingStudents <= totalStudents",
    "R3081404L483": "memberRepresentatives <= councilMembers",
    "R3085744L759": "heldValue <= registeredValue",
}


def factor(key, versions, formulas, lines):
    """Independently verify the full change, including combinations absent from examples."""
    old = versions["Prior"]["facts"]
    new = versions["Current"]["facts"]
    extra = {"isMaterial": "Bool"} if "isMaterial" in GUARDS[key] else {}
    require(new == old | extra and old.keys().isdisjoint(extra),
            f"Review changed input mapping for {key}")
    prior, domain_p, p = formulas["Prior"]
    current, domain_q, q = formulas["Current"]
    s = z3.Solver()
    s.set(timeout=5000)
    s.add(*domain_p, *domain_q, *(prior[k] == current[k] for k in old))
    condition = translate(GUARDS[key], new, current)
    require(s.check(q != z3.And(p, condition)) == z3.unsat, f"Unexpected revision for {key}")
    names = {k: f"f{i}" for i, k in enumerate(new)}
    params = " ".join(f"({names[k]} : {t})" for k, t in new.items())
    left = " ".join(names[k] for k in old)
    right = " ".join(names.values())
    prop, _ = expression(GUARDS[key], new)
    lines.append(f"theorem exactGuard {params} : Draft.Current.supports {right} = true ↔ "
                 f"Draft.Prior.supports {left} = true ∧ {prop} := by\n"
                 "  simp only [Draft.Current.supports, Draft.Prior.supports, decide_eq_true_eq]\n"
                 "  grind")


def council_examples(versions, formulas, lines):
    """Examples in the report. Specify arguments by name in each version."""
    cases = ((0, 0, True, False), (1, 3, True, True), (4, 3, True, False), (1, 6, False, False))
    for i, (demand, total, prior, current) in enumerate(cases):
        inputs = dict(demandMade=True, councilMembers=total, demandingMembers=demand,
                      meetingHeld=False, otherArrangement=False)
        tests = []
        for label, expected in [("Prior", prior), ("Current", current)]:
            names = versions[label]["facts"]
            variables, domain, trigger = formulas[label]
            require(inputs.keys() == names.keys(), "Changed council facts")
            s = z3.Solver()
            s.add(*domain, *(variables[k] == inputs[k] for k in names))
            require(s.check() == z3.sat and s.check(trigger != expected) == z3.unsat,
                    f"Unexpected council example {i} in {label}")
            args = " ".join(str(inputs[k]).lower() for k in names)
            tests.append(f"Draft.{label}.supports {args} = {str(expected).lower()}")
        lines.append(f"theorem council{i} : {' ∧ '.join(tests)} := by decide +kernel")


def compare(drafts, packets, previous, revised):
    require(set(revised) == GUARDS.keys(), "Expected the 14 reviewed revisions")
    lines = ["import Std", "namespace Revision30"]
    rows = {}
    for i, key in enumerate(sorted(revised)):
        left, right = previous[key], drafts[key]
        versions = {"Prior": left, "Current": right}
        lines.append(f"namespace {key}")
        formulas = {}
        for label, record in versions.items():
            source = compile_rule(key, packets[key], record)
            lines.append(source.replace("Draft." + key, "Draft." + label))
            formulas[label] = terms(label, record)
        factor(key, versions, formulas, lines)
        if key == "R2953051L105":
            council_examples(versions, formulas, lines)
        matches = [[n, n] for n in sorted(left["facts"])]
        models = probe(tuple(versions), versions, formulas, matches, i, lines)
        require({k for k, v in models.items() if v is not None} == {"00", "10", "11"},
                f"Expected a strictly narrower trigger for {key}")
        rows[key] = dict(proof=i, outcome="narrower", guard=GUARDS[key], links=matches, models=models,
                         removed=[], added=sorted(right["facts"].keys() - left["facts"].keys()))
        lines.append(f"end {key}")
    lines.append("end Revision30")
    return dict(summary=Counter(r["outcome"] for r in rows.values()), rules=rows), lines
