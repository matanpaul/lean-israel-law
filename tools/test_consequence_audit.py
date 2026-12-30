"""Regression checks for the published snapshot and optional solver."""
import json
from hashlib import sha256
from collections import Counter
from importlib.util import find_spec
import unittest
from zipfile import ZipFile

from validation import ROOT

if find_spec("z3"):
    from consequence_audit import Effect, stronger, test_group as check_group


class PublishedAudit(unittest.TestCase):
    def test_full_screen_and_replays(self):
        with ZipFile(ROOT/"site-src/consequences-evidence.zip") as z:
            report = json.loads(z.read("audit.json"))
            screen = json.loads(z.read("screen.json"))
            self.assertEqual(report["screen"], screen)
            self.assertEqual(report["revision"], screen["revision"])
            self.assertEqual(z.read("README.md"), (ROOT/"contributions/expansion30/README.md").read_bytes())
            self.assertEqual(screen["total_pairs"], 17054*17053//2)
            self.assertEqual(screen["total_pairs"], screen["independent_by_name"] + screen["shared_pairs"])
            self.assertEqual(screen["shared_pairs"], sum(screen["patterns"].values()))
            self.assertEqual(screen["direct_pairs"], z.read("pairs.csv").count(b"\n")-1)
            self.assertEqual(screen["shared_pairs"], screen["factored_pairs"] + screen["direct_pairs"])
            factors = json.loads(z.read("factors.json"))
            self.assertEqual(factors["shared"], ["otherArrangement", "Bool"])
            for yes,no in factors["witnesses"].values():
                self.assertIs(yes["otherArrangement"], False)
                self.assertIs(no["otherArrangement"], False)
            stats = json.loads(z.read("discovery.json"))["summary"]
            self.assertEqual(report["discovery"], stats)
            self.assertEqual(stats["unknown"], 0)
            self.assertEqual(stats["mutations"], {"covered":8089, "equivalent":90})
            self.assertEqual(stats["examples"], 113917)
            self.assertEqual(sum(z.read(f"Rules{i:02}.lean").count(b"theorem necessary ")
                                 for i in range(1,44)), 17054)

    def test_report_matches_standalone_evidence(self):
        # Test the published 10,639-rule cohort against its immutable archive.
        site = ROOT / "contributions/history"
        with ZipFile(site / "10639.zip") as z:
            report = z.read("audit.json")
            self.assertEqual(sha256(report).hexdigest(),
                             "e6b5bea066185e06bba6aaa0e51fb51221123b5719dbb2b1afad7c4eb5d4b6a1")
            proofs = z.read("Consequences.lean").decode()
            scenarios = z.read("Scenarios.lean").decode()
            for name in ("panicThreshold", "paymentBoundary", "drainageExclusion",
                         "specialToiletGuards", "voteOverlap", "feeOverlap"):
                self.assertIn("theorem " + name + " ", scenarios)
            models = [q.get("model") for q in json.loads(z.read("cases.json"))["symbolic"]]
            self.assertIn({"headcount": 100}, models)
            self.assertIn({"paymentDay": 31}, models)
            for path in (ROOT / "contributions/consequences").iterdir():
                if path.suffix in {".tsv", ".json", ".sha256"}:
                    self.assertEqual(path.read_bytes(), z.read(path.name))
        data = json.loads(report)
        self.assertEqual(len(data["rules"]), data["summary"]["drafts"])
        self.assertTrue(all(r["conclusions"] for r in data["rules"].values()))
        update = data["update"]
        added = set(update["rules"])
        self.assertEqual(len(added), 190)
        expanded = data["expansion"]
        self.assertEqual(len(added) + update["previous"]["drafts"], expanded["previous"])
        self.assertEqual(expanded["previous"] + len(expanded["rules"]), len(data["rules"]))
        self.assertEqual(len(set(expanded["rules"])), 8491)
        self.assertEqual(len(data["rules"]), 10639)
        self.assertEqual(data["summary"]["vectors"], 5336 + 4*len(data["overlaps"]["pairs"]))
        latest = set(expanded["batch"]["added"])
        repairs = set(expanded["batch"]["repairs"])
        self.assertEqual((len(latest), len(repairs)), (1628, 100))
        self.assertTrue(latest.isdisjoint(repairs))
        self.assertLessEqual(latest | repairs, set(expanded["rules"]))
        self.assertEqual(expanded["pairs"], list(range(89,167)))
        self.assertEqual(Counter(p["verdict"] for p in data["pairs"][:89]),
                         dict(exclusive=44,blocked=43,separate=2))
        self.assertEqual(Counter(p["verdict"] for p in data["pairs"][89:167]),
                         dict(exclusive=51,blocked=27))
        self.assertEqual(Counter(p["verdict"] for p in data["pairs"][:167] if latest.intersection(p["keys"])),
                         dict(exclusive=15,blocked=20))
        self.assertEqual(Counter(p["verdict"] for p in data["pairs"][:167] if repairs.intersection(p["keys"])),
                         dict(exclusive=3,blocked=2))
        # A historical draft also participates in one new issue.
        projected = [atom for k in added for mode,atom in data["rules"][k]["conclusions"]]
        self.assertEqual(sum(not a.startswith(("xplan.","xlaw.","ydeep.","zwave.","zfocus.","zsame.", "zcross.", "zlegal.","zzalpha.","zzbeta.","zzgamma.","zzdelta.","zzza.","zzzb.","zzzc.")) for a in projected), 215)
        self.assertEqual(data["extension"]["pairs"], list(range(167,606)))
        self.assertEqual(data["extension"]["additional"], 417)
        before = {k for p in data["pairs"][:606] for k in p["keys"]}
        self.assertEqual(len(before),665)
        extra = data["pairs"][606:869]
        self.assertEqual(data["followup"]["additional"],243)
        self.assertEqual(data["followup"]["remaining"],6707)
        self.assertEqual(Counter(p["verdict"] for p in extra),dict(exclusive=208,blocked=55))
        self.assertTrue(all(p["atom"].startswith("ydeep.") for p in extra))
        self.assertEqual(data["followup"]["pairs"],list(range(606,869)))
        self.assertIn("theorem transition_gap ", proofs)
        for k in ("R3099039L1083","R3102746L2463"):
            self.assertIn("theorem overrun_"+k+" ",proofs)
        wave = data["wave"]
        self.assertEqual((len(wave["added"]),len(wave["revised"])),(3024,193))
        touched = set(wave["added"]+wave["revised"])
        self.assertEqual(len(touched),3217)
        self.assertEqual(wave["pairs"],list(range(869,1156)))
        self.assertEqual((wave["mappedAdded"],wave["mappedRevised"],wave["additional"]),(248,15,268))
        self.assertEqual(wave["results"],dict(open=0,blocked=224,exclusive=63))
        self.assertEqual(data["pairs"][1113]["keys"],["R2932474L24","R2932474L52"])
        self.assertEqual(data["pairs"][1113]["verdict"],"blocked")
        self.assertEqual(len(wave["replayed"]),21)
        self.assertEqual(wave["replayed"],[p["id"] for p in data["pairs"][:869] if touched.intersection(p["keys"])])
        self.assertTrue(all(p["atom"].startswith("zwave.") and touched.intersection(p["keys"])
                            for p in data["pairs"][869:1156]))
        active = {k for p in data["pairs"] for k in p["keys"]}
        for k in touched:
            self.assertEqual(data["rules"][k]["priorityAssessment"],
                             "compared" if k in active else "no_opposing_mapping")
        with ZipFile(site/"10639.zip") as z:
            self.assertEqual(z.read("Revisions.lean").count(b"theorem pair"),193*4)
            revisions = json.loads(z.read("revisions.json"))
            self.assertEqual(set(revisions["rules"]),set(wave["revised"]))
            self.assertEqual(revisions["summary"],dict(equivalent=90,narrower=94,both=9))
            self.assertEqual(revisions["summary"],wave["differences"])
            for k,record in revisions["rules"].items():
                lost, gained = (record["models"][t] is not None for t in ("10","01"))
                self.assertEqual((lost,gained),{"narrower":(True,False),"both":(True,True),
                                  "equivalent":(False,False)}[data["rules"][k]["revisionTest"]["outcome"]])
        self.assertEqual({k for k,r in data["rules"].items() if r.get("followup")},
                         data["rules"].keys()-before-set(data["wave"]["added"]))
        self.assertEqual(data["summary"]["opposed_rules"],1366+data["overlaps"]["additional"])
        self.assertEqual(Counter(p["verdict"] for p in data["pairs"][167:606]),
                         dict(exclusive=368,blocked=71))
        self.assertEqual(sum(not atom.startswith(("zjoin.","xplan.","xlaw.","ydeep.","zwave.","zfocus.","zsame.", "zcross.", "zlegal.","zzalpha.","zzbeta.","zzgamma.","zzdelta.","zzza.","zzzb.","zzzc.")) for atom in projected), update["effects"])
        changed = {tuple(p["keys"]): p["verdict"] for p in data["pairs"][:89]
                   if not added.isdisjoint(p["keys"])}
        self.assertEqual(changed, {
            ("R3098661L7956", "R3098661L7980"): "blocked",
            ("R3099041L793", "R3099041L846"): "blocked",
            ("R3098661L3296", "R3098661L3316"): "exclusive",
            ("R3098661L3296", "R3098661L3322"): "exclusive",
            ("R3098661L3296", "R3098661L3325"): "exclusive",
            ("R3098661L1041", "R3098661L3322"): "blocked",
        })
        self.assertEqual(update["pairs"], [p["id"] for p in data["pairs"] if tuple(p["keys"]) in changed])
        baseline, revised = proofs.split("end Original")
        first, revised = revised.split("end FirstReview")
        self.assertIn("theorem noticeAndKnowledge ", revised)
        self.assertIn("theorem grossAndPayable ", revised)
        self.assertEqual(data["summary"]["firstReview"], dict(open=2,exclusive=44,blocked=41,separate=2))
        self.assertEqual([p["id"] for p in data["pairs"] if p.get("firstWitness")], [14,76])
        expected = {4:"statutory",5:"statutory",6:"statutory",7:"statutory",13:"case",
                    14:"case",21:"guard",45:"statutory",61:"statutory",69:"guard",
                    70:"guard",76:"statutory",77:"statutory",81:"separate",82:"separate"}
        self.assertEqual({p["id"]: p["review"]["treatment"] for p in data["pairs"]
                          if "review" in p}, expected)
        self.assertEqual(data["summary"]["results"], dict(open=0,exclusive=821+data["overlaps"]["counts"].get("exclusive",0),
                         blocked=497+data["overlaps"]["counts"].get("priority",0),separate=2))
        self.assertEqual(data["summary"]["baseline"], dict(open=15,exclusive=41,blocked=33))
        for pair in data["pairs"]:
            i = pair["id"]
            self.assertEqual(pair["core"], sorted(pair["keys"]))
            self.assertIn(f'theorem raw{i} ', revised)
            self.assertEqual(f'theorem effective{i} ' in revised, bool(pair["raw"]))
            self.assertEqual(bool(pair["effective"]), pair["verdict"] == "open")
            self.assertEqual(bool(pair["raw"]), pair["verdict"] != "exclusive")
            if i >= 89 and pair["verdict"] == "blocked":
                self.assertIn(f"theorem override{i} ", revised)
                self.assertIn(f"theorem control{i} ", revised)
            if i in expected:
                self.assertTrue(pair["original"])
                self.assertIn(f"theorem effective{i} ", baseline)
                review = pair["review"]
                self.assertEqual(review["keys"], pair["keys"])
                if i in (14,76):
                    self.assertIn(f"theorem effective{i} ", first)
                    self.assertIn(f"theorem scope{i} ", revised)
                    self.assertTrue(review["history"])
                    self.assertEqual(len(review["scope"]), 4)
                    self.assertEqual(review["winner"], "R2935355L60" if i==14 else "R3098661L7980")
                self.assertGreaterEqual(len(review["sources"]), 2)
                if "winner" in review:
                    self.assertIn(f"theorem override{i} ", revised)
                    self.assertIn(f"theorem control{i} ", revised)
                    self.assertEqual(pair["verdict"], "blocked")
                elif expected[i] == "guard":
                    for side in (0,1):
                        self.assertIn(f"theorem reachable{i}_{side} ", revised)
                elif expected[i] == "separate":
                    self.assertIn(f"theorem joint{i} ", revised)
                    self.assertEqual(review["projection"]["atom"], "seller.voucher_channel_satisfied")


@unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
class ConsequenceChecks(unittest.TestCase):
    def setUp(self):
        self.group = [Effect(k,m,"actor.action") for k,m in
                      [("A","duty"),("B","forbid"),("C","permit")]]
        self.drafts = {e.key:dict(when="on",facts={"on":"Bool"}) for e in self.group}

    def check(self, edges, conditions=()):
        results = []
        check_group(self.group, self.drafts, edges, conditions, [], results)
        return results

    def test_only_undefeated_rules_override(self):
        edges = [dict(winner="B",loser="A",basis="express"),
                 dict(winner="C",loser="B",basis="express")]
        self.assertEqual([p["verdict"] for p in self.check(edges)], ["blocked","blocked"])
        # A and C are compatible. C's intervention can restore A against a fourth rule.
        self.group.append(Effect("D","exempt","actor.action"))
        self.drafts["D"] = self.drafts["A"]
        pair = next(p for p in self.check(edges, ["B_on", "C_on"]) if p["keys"] == ["A","D"])
        self.assertEqual(pair["verdict"], "open")

    def test_candidate_is_inactive_and_false_trigger_is_silent(self):
        edge = dict(winner="B",loser="A",basis="candidate")
        self.assertEqual(self.check([edge])[0]["verdict"], "open")
        self.assertEqual(self.check([edge], ["not (A_on and B_on)"])[0]["verdict"], "exclusive")
        with self.assertRaisesRegex(ValueError,"individually"):
            self.check([], ["not A_on"])

    def test_inferred_edges_are_checked_for_cycles(self):
        for basis in ("case", "statutory"):
            edge = dict(winner="B",loser="A",basis=basis)
            self.assertEqual(self.check([edge])[0]["verdict"], "blocked")
            with self.assertRaisesRegex(ValueError,"cycle"):
                stronger(self.group,[edge,dict(winner="A",loser="B",basis="express")])

    def test_cycle_rejected(self):
        with self.assertRaisesRegex(ValueError,"cycle"):
            stronger(self.group,[dict(winner=a,loser=b,basis="express") for a,b in ["AB","BA"]])
