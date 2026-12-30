"""Check the separation of ranked hypotheses, source references and decision edges."""
from importlib.util import find_spec
import json
import unittest
from zipfile import ZipFile

from validation import ROOT

if find_spec("z3"):
    from corpus_interactions import bridges, mode_screen
    from interaction_triples import candidates, search


class CrossRuleEvidence(unittest.TestCase):
    def test_every_rule_and_each_trigger_combination(self):
        with ZipFile(ROOT/"site-src/consequences-evidence.zip") as archive:
            audit = json.loads(archive.read("audit.json"))
            screen = json.loads(archive.read("candidates.json"))
            refs = json.loads(archive.read("references.json"))
            triples = json.loads(archive.read("triples.json"))
            self.assertEqual(audit["candidates"],screen["summary"])
            self.assertEqual(audit["references"],refs["summary"])
            self.assertEqual(audit["triples"],triples)
            self.assertEqual(audit["digest"],refs["digest"])
            self.assertEqual(set(audit["rules"]),set(refs["coverage"]))
            self.assertEqual(len(screen["pairs"]),55549)
            boundary = next(i for i,r in enumerate(screen["pairs"])
                            if r["selected"][0][1] in ("followup", "control"))
            prior = {tuple(p["keys"]) for p in screen["pairs"][:boundary]}
            extra = screen["pairs"][boundary:]
            self.assertEqual(len(prior | {tuple(p["keys"]) for p in extra}),55549)
            earlier = {k for p in audit["pairs"][:1377] for k in p["keys"]}
            subjects = [k for p in extra for k,label,_ in p["selected"] if label=="followup"]
            self.assertEqual(len(subjects),15603)
            self.assertEqual(set(subjects),{k for k,r in audit["rules"].items() if k not in earlier or r.get("change30") == "revised"})
            self.assertEqual(sum(bool(p["links"]) for p in extra),1959)
            self.assertEqual(sum(p["models"]["11"] is None for p in extra),310)
            self.assertEqual(sum(audit["candidates"]["mode_pairs"].values()),145410931)
            self.assertEqual(archive.read("Candidates.lean").count(b"theorem pair"),4*len(screen["pairs"]))
            self.assertIn(b"duringDay_both",archive.read("References.lean"))
            self.assertIn(b"scope5",archive.read("Triples.lean"))
            for scenario in (b"ordinaryEquipment_left", b"compliantEquipment_left"):
                self.assertIn(scenario,archive.read("References.lean"))
            self.assertEqual(len(audit["bridges"]),84)
            self.assertEqual(triples["summary"]["minimal"],10)
            self.assertEqual([r["scope"]["possible"] for r in triples["conflicts"]],
                             [False,True,False,False,True,True,False,False,False,True])
            for key,rule in audit["rules"].items():
                kinds = {c["kind"] for c in rule["comparisons"]}
                self.assertIn("cross",kinds)
                self.assertTrue(kinds & {"same","adjacent"})
                for c in rule["comparisons"]:
                    match = screen["pairs"][c["proof"]]
                    self.assertEqual(set(match["keys"]),{key,c["peer"]})
                    self.assertNotEqual(key,c["peer"])
                    self.assertEqual(set(match["models"]),{"11","10","01","00"})
                    self.assertEqual(set(c["possible"]),{k for k,v in match["models"].items() if v})
                    if not match["links"]:
                        self.assertEqual(len(c["possible"]),4)


@unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
class HypothesisChecks(unittest.TestCase):
    def test_alias_ambiguity_units_and_exceptions(self):
        a = dict(facts={"otherArrangement":"Bool","isCar":"Bool","massKg":"Nat","depthCm":"Nat"})
        b = dict(facts={"otherArrangement":"Bool","car":"Bool","massKilograms":"Nat","depthMm":"Nat"})
        self.assertEqual(bridges(a,b), [["isCar","car"],["massKg","massKilograms"]])
        b["facts"]["isCar"]="Bool"
        self.assertIn(["isCar","isCar"],bridges(a,b))
        self.assertNotIn(["isCar","car"],bridges(a,b))

    def test_multiple_modes_count_one_pair(self):
        table, totals = mode_screen({"a":("permit","duty"),"b":("forbid",),"c":("right",)},[])
        self.assertEqual(totals,{"opposed":1,"different_domains":2})

    def test_pairwise_possible_yet_jointly_impossible(self):
        drafts = {"R1L1":dict(facts={"a":"Bool"},when="a"),
                  "R1L2":dict(facts={"b":"Bool"},when="b"),
                  "R1L3":dict(facts={"a":"Bool","b":"Bool"},when="not (a and b)"),
                  "R2L4":dict(facts={"a":"Bool","b":"Bool"},when="a and b")}
        triples = candidates(drafts)
        self.assertEqual(triples,[("R1L1","R1L2","R1L3")])
        count, findings = search(drafts,triples)
        self.assertEqual((count,len(findings)),(1,1))
        self.assertEqual(len(findings[0]["controls"]),3)
