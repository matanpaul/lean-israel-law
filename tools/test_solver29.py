"""Independent regression checks on the published Lean and Z3 certificates."""
from collections import Counter
from hashlib import sha256
from importlib.util import find_spec
import json
import re
import unittest
from zipfile import ZipFile

from validation import ROOT


class SolverCertificates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.archive = ZipFile(ROOT / "contributions/history/15013.zip")
        cls.addClassCleanup(cls.archive.close)
        cls.audit = json.loads(cls.archive.read("audit.json"))

    def test_all_drafts_have_examples_and_necessary_proofs(self):
        manifest = json.loads(self.archive.read("rules29.json"))
        self.assertEqual(manifest["digest"], self.audit["digest"])
        keys = []
        examples = 0
        for item in manifest["shards"]:
            blob = self.archive.read(item["file"])
            self.assertEqual(sha256(blob).hexdigest(), item["sha256"])
            part = re.findall(r"^namespace Draft\.(R\d+L\d+)$", blob.decode(), re.M)
            self.assertEqual((part[0], part[-1]), (item["first"], item["last"]))
            self.assertEqual(len(part), item["rules"])
            self.assertEqual(blob.count(b"theorem necessary "), len(part))
            self.assertEqual(blob.count(b"example : supports "), item["examples"])
            keys.extend(part)
            examples += item["examples"]
        self.assertEqual(keys, sorted(self.audit["rules"]))
        self.assertEqual((len(keys), examples), (15013, 101278))
        self.assertEqual((manifest["necessary"], manifest["examples"]), (len(keys), examples))

    def test_every_consequence_and_new_pair(self):
        source = self.archive.read("Consequences.lean")
        modes = self.audit["summary"]["effects"]
        self.assertEqual(source.count(b").triggered = true := by decide +kernel\n"), modes)
        self.assertEqual(source.count(b").triggered = false := by decide +kernel\n"), modes)
        names = set(re.findall(rb"^theorem (\w+)", source, re.M))
        wave = self.audit["wave"]
        self.assertEqual(wave["pairs"], list(range(1321, 1377)))
        rows = [self.audit["pairs"][i] for i in wave["pairs"]]
        self.assertEqual(Counter(p["verdict"] for p in rows), {"exclusive":26, "blocked":30})
        for p in rows:
            i = p["id"]
            self.assertTrue(p["atom"].startswith("update29."))
            self.assertIsNone(p["effective"])
            for theorem in (f"raw{i}", f"reachable{i}_0", f"reachable{i}_1"):
                self.assertIn(theorem.encode(), names)
            if p["verdict"] == "exclusive":
                self.assertIsNone(p["raw"])
            else:
                self.assertIsNotNone(p["raw"])
                for theorem in (f"effective{i}", f"control{i}", f"override{i}"):
                    self.assertIn(theorem.encode(), names)
        vectors = self.archive.read("Priorities29.lean")
        self.assertEqual(vectors.count(b"example : ["), self.audit["summary"]["vectors"])

    def test_clock_alignment_and_revision_outcomes(self):
        data = json.loads(self.archive.read("revisions29.json"))
        self.assertEqual(set(data["rules"]), set(self.audit["wave"]["revised"]))
        self.assertEqual(data["summary"], {"narrower":15, "equivalent":5})
        self.assertEqual(Counter(r["outcome"] for r in data["rules"].values()), data["summary"])
        source = self.archive.read("Revisions29.lean")
        clock = data["rules"]["R3079892L118"]
        self.assertEqual(clock["nameOnly"]["outcome"], "both")
        self.assertEqual(clock["outcome"], "equivalent")
        for theorem in ("laterDelivery", "missingDelivery"):
            self.assertIn(("theorem " + theorem + " ").encode(), source)
        for r in data["rules"].values():
            if "clock" in r:
                continue
            self.assertIsNone(r["models"]["01"])
            self.assertEqual(r["models"]["10"] is not None, r["outcome"] == "narrower")

    @unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
    def test_mismatched_delivery_limit_is_detected(self):
        from expansion29 import delta
        from interaction_screen import terms
        from solver29_revisions import CLOCK, PERSONAL, clock_alignment

        current = json.loads((ROOT / "contributions/drafts" / (CLOCK + ".json")).read_bytes())
        old = {**current, **delta()["revised"][CLOCK]}
        matches = [[k,k] for k in old["facts"].keys() & current["facts"].keys()]
        for threshold in (21, 22):
            rule = dict(current, when=current["when"].replace(f"{PERSONAL} >= 21", f"{PERSONAL} >= {threshold}"))
            versions = {"Prior":old, "Current":rule}
            formulas = {k:terms(k,d) for k,d in versions.items()}
            if threshold == 21:
                clock_alignment(versions, formulas, matches, [])
            else:
                with self.assertRaisesRegex(ValueError, "Change under aligned delivery clocks"):
                    clock_alignment(versions, formulas, matches, [])
