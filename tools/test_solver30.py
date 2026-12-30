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
        cls.archive = ZipFile(ROOT / "site-src/consequences-evidence.zip")
        cls.addClassCleanup(cls.archive.close)
        cls.audit = json.loads(cls.archive.read("audit.json"))

    def test_all_drafts_have_examples_and_necessary_proofs(self):
        manifest = json.loads(self.archive.read("rules30.json"))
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
        self.assertEqual((len(keys), examples), (17054, 113917))
        self.assertEqual((manifest["necessary"], manifest["examples"]), (len(keys), examples))

    def test_every_consequence_and_new_pair(self):
        source = self.archive.read("Consequences.lean")
        modes = self.audit["summary"]["effects"]
        self.assertEqual(source.count(b").triggered = true := by decide +kernel\n"), modes)
        self.assertEqual(source.count(b").triggered = false := by decide +kernel\n"), modes)
        names = set(re.findall(rb"^theorem (\w+)", source, re.M))
        wave = self.audit["wave"]
        self.assertEqual(wave["pairs"], list(range(1377, len(self.audit["pairs"]))))
        rows = [self.audit["pairs"][i] for i in wave["pairs"]]
        self.assertEqual(len(rows), 43)
        results = Counter(p["verdict"] for p in rows)
        self.assertEqual(results, Counter(wave["results"]))
        self.assertEqual(results, {"blocked": 35, "exclusive": 8})
        for p in rows:
            i = p["id"]
            self.assertTrue(p["atom"].startswith("update30."))
            self.assertEqual(p["effective"] is None, p["verdict"] != "open")
            for theorem in (f"raw{i}", f"reachable{i}_0", f"reachable{i}_1"):
                self.assertIn(theorem.encode(), names)
            if p["verdict"] == "exclusive":
                self.assertIsNone(p["raw"])
            elif p["verdict"] == "blocked":
                self.assertIsNotNone(p["raw"])
                for theorem in (f"effective{i}", f"control{i}", f"override{i}"):
                    self.assertIn(theorem.encode(), names)
        vectors = self.archive.read("Priorities30.lean")
        self.assertEqual(vectors.count(b"example : ["), self.audit["summary"]["vectors"])

    @unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
    def test_consolidated_source_matches_lean_inputs(self):
        from solver30 import partition

        hashes = json.loads(self.archive.read("partition.json"))
        source = self.archive.read("Consequences.lean")
        expected = {"Consequences.lean": sha256(source).hexdigest()}
        expected.update({name:sha256(part.encode()).hexdigest()
                         for name, part in partition(source.decode(), self.audit["rules"])})
        self.assertEqual(hashes, expected)

    def test_revisions_preserve_true_and_false_and_lose_a_case(self):
        data = json.loads(self.archive.read("revisions30.json"))
        self.assertEqual(set(data["rules"]), set(self.audit["wave"]["revised"]))
        self.assertEqual(data["summary"], {"narrower": 14})
        source = self.archive.read("Revisions30.lean").decode()
        self.assertEqual(source.count("theorem exactGuard "), 14)
        self.assertEqual(source.count("theorem pair"), 56)
        for i, outcome in enumerate(["10", "11", "10", "00"]):
            actual = re.search(rf"^theorem council{i} : (.+) := by decide [+]kernel$", source, re.M)
            self.assertIsNotNone(actual)
            self.assertEqual(re.findall(r"= (true|false)", actual[1]),
                             ["true" if c == "1" else "false" for c in outcome])
        for key, row in data["rules"].items():
            self.assertEqual(row["outcome"], "narrower")
            self.assertEqual(row["removed"], [])
            self.assertEqual(row["added"], ["isMaterial"] if key.startswith("R2977131L") else [])
            self.assertEqual(self.audit["rules"][key]["revisionTest30"],
                             {k:v for k,v in row.items() if k != "models"})
            self.assertEqual(set(row["models"]), {"00","01","10","11"})
            self.assertIsNone(row["models"]["01"])
            for outcome in ("00", "10", "11"):
                model = row["models"][outcome]
                for old, new in row["links"]:
                    self.assertEqual(model["Prior"][old], model["Current"][new])
                if key in ("R2977131L1052", "R2977131L1088", "R2977131L1102", "R2977131L1145"):
                    if outcome != "00":
                        self.assertEqual(model["Current"]["isMaterial"], outcome == "11")

    @unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
    def test_losing_materiality_or_part_whole_guard_is_detected(self):
        from expansion30 import delta
        from interaction_screen import terms
        from solver30_revisions import factor

        key = "R2977131L613"
        record = json.loads((ROOT / "contributions/drafts" / (key + ".json")).read_bytes())
        prior = {**record, **delta()["revised"][key]}
        for guard in ("isMaterial and ", "groupRevenue <= totalRevenue and "):
            altered = dict(record, when=record["when"].replace(guard, ""))
            versions = {"Prior": prior, "Current": altered}
            formulas = {k: terms(k, d) for k, d in versions.items()}
            with self.assertRaisesRegex(ValueError, "Unexpected revision"):
                factor(key, versions, formulas, [])
