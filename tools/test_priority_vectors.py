"""Exhaust the priority engine before imposing legal constraints on the triggers."""
from collections import defaultdict
from importlib.util import find_spec
from itertools import product
import json
import unittest
import subprocess

from validation import ROOT

if find_spec("z3"):
    import z3
    from consequence_audit import Effect, active, live, stronger


def subsets(keys):
    for bits in product((False, True), repeat=len(keys)):
        yield {k for k, bit in zip(keys, bits) if bit}


def approved_edges():
    """Read directions directly from authored inputs, independently of the publisher."""
    folder = ROOT / "contributions/consequences"
    edges = {(row["winner"], row["loser"])
             for path in [*folder.glob("*-links.json"), *folder.parent.glob("expansion*/links.json")]
             for row in json.loads(path.read_text(encoding="utf-8"))
             if row["basis"] == "express"}
    for filename in ("review.json", "scope.json"):
        for row in json.loads((folder / filename).read_text(encoding="utf-8")):
            if "winner" in row:
                loser, = set(row["keys"]) - {row["winner"]}
                edges.add((row["winner"], loser))
    return edges


def expected(fired, edges):
    # Enumerate candidate survivor sets directly, without recursion or graph traversal.
    # Exactly the triggered rules defeated by a surviving winner must drop out.
    result, = (s for s in subsets(fired)
               if s == fired - {loser for winner, loser in edges if winner in s})
    return result


def actual(group, links, fired):
    above = stronger(group, links)
    raw = {e.key: z3.BoolVal(e.key in fired) for e in group}
    return {k for k in raw if bool(z3.simplify(live(k, raw, above)))}


@unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
class PriorityVectors(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        data = json.loads((ROOT / "site-src/consequences-data.json").read_text(encoding="utf-8"))
        cls.groups = defaultdict(list)
        cls.added = (len(data["history"]["investigations"]["wave"]["pairs"])
                     + len(data["followup"]["pairs"]) + len(data["history"]["wave"]["pairs"])
                     + len(data["investigation"]["pairs"]) + len(data["unmatched"]["pairs"])
                     + len(data["overlaps"]["pairs"]) + len(data["wave"]["pairs"]))
        cls.links = defaultdict(list)
        for key, rule in data["rules"].items():
            for mode, atom in rule["conclusions"]:
                cls.groups[atom].append(Effect(key, mode, atom))
        for link in data["links"]:
            cls.links[link["atom"]].append(link)
        cls.edges = approved_edges()

    def test_all_trigger_vectors(self):
        self.assertEqual(len(self.links), 570 + self.added)
        lean = [(ROOT / "tools/Consequences.lean").read_text(encoding="utf-8")]
        count = 0
        for atom, links in self.links.items():
            group = self.groups[atom]
            for fired in subsets([e.key for e in group]):
                with self.subTest(atom=atom, fired=sorted(fired)):
                    target = expected(fired, self.edges)
                    self.assertEqual(actual(group, links, fired), target)
                    above = stronger(group, links)
                    names = {k: str(k in fired).lower() for k in above}
                    observed = ", ".join(active(k,names,above) for k in above)
                    wanted = ", ".join(str(k in target).lower() for k in above)
                    lean.append(f"example : [{observed}] = [{wanted}] := by decide +kernel")
                count += 1
        self.assertEqual(count, 2480 + 4*self.added)
        lean.append("end Consequences")
        subprocess.run(["lean", "-DwarningAsError=true", "--stdin"], cwd=ROOT,
                       input="\n".join(lean), text=True, check=True, timeout=120)

    def test_detects_missing_and_reversed_priorities(self):
        for atom, winner, loser in [
            ("buyer.rely_on_defect", "R2935355L60", "R2970213L51"),
            ("permit_applicant.pay_permit_fee", "R3098661L7980", "R3098661L7956"),
        ]:
            with self.subTest(atom=atom):
                group, links = self.groups[atom], self.links[atom]
                fired = {winner, loser}
                wanted = expected(fired, self.edges)
                self.assertEqual(wanted, {winner})
                edge = next(e for e in links if (e["winner"], e["loser"]) == (winner, loser))
                removed = [e for e in links if e != edge]
                reversed_links = removed + [dict(edge, winner=loser, loser=winner)]
                self.assertEqual(actual(group, links, fired), wanted)
                self.assertEqual(actual(group, removed, fired), fired)
                self.assertEqual(actual(group, reversed_links, fired), {loser})
