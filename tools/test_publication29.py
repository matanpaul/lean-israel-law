"""Public-data checks independent of a local solver or a git checkout."""
from collections import Counter
from hashlib import sha256
import json
import unittest
from zipfile import ZipFile

from validation import ROOT


class ConsequencesPublication(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.site = ROOT / "site-src"
        cls.book = ZipFile(ROOT / "contributions/history/15013.zip")
        cls.addClassCleanup(cls.book.close)
        cls.data = json.loads(cls.book.read("audit.json"))

    def test_evidence_and_history(self):
        history = ROOT / "contributions/history/10639.zip"
        self.assertEqual(sha256(history.read_bytes()).hexdigest(),
                         "0aad10894b12844cea6a9f430bc5dabbf2b15adc29e02b72941ac30e41d01cac")
        self.assertEqual(sha256((ROOT/"contributions/history/15013.zip").read_bytes()).hexdigest(),
                         "83b91d792a3036b68acdd4cde94fc5d2ff3c22f62394fe985719ff2b92c27b15")
        with ZipFile(history) as z:
            previous = json.loads(z.read("audit.json"))
            self.assertEqual(previous["revision"], self.data["wave"]["previous"])
            self.assertEqual(previous["digest"], self.data["wave"]["previousDigest"])
            self.assertEqual(previous["wave"], self.data["history"]["wave"])
            for path in self.book.namelist():
                if path.startswith("history/"):
                    self.assertEqual(self.book.read(path), z.read(path.split("/", 1)[1]))
            for field in ("id", "keys", "atom", "verdict"):
                self.assertEqual([p[field] for p in self.data["pairs"][:1321]],
                                 [p[field] for p in previous["pairs"]])
        for folder in ("consequences", "expansion29"):
            for p in (ROOT / "contributions" / folder).iterdir():
                if p.suffix in {".json", ".tsv", ".sha256"}:
                    self.assertEqual(self.book.read(p.name), p.read_bytes())

    def test_cohort_and_reach(self):
        a = self.data
        old = json.loads(self.book.read("delta.json"))
        self.assertEqual(a["revision"], old["source"])
        self.assertEqual(a["digest"], old["newDigest"])
        self.assertEqual(set(old["added"]), set(a["wave"]["added"]))
        self.assertEqual(set(old["revised"]), set(a["wave"]["revised"]))
        self.assertEqual((len(old["added"]),len(old["revised"])), (4374,20))
        self.assertFalse(set(old["added"]).intersection(old["revised"]))
        self.assertEqual(len(a["rules"]), 15013)
        self.assertEqual(sum(len(d["conclusions"]) for d in a["rules"].values()), 17664)
        self.assertTrue(all(d["conclusions"] for d in a["rules"].values()))
        changed = set(old["added"]).union(old["revised"])
        ids = set(a["wave"]["pairs"])
        opposed = {k for p in a["pairs"] for k in p["keys"]}
        self.assertEqual(len(opposed),1452)
        self.assertEqual(len(a["rules"].keys()-opposed),13561)
        self.assertEqual({k for k,v in a["rules"].items() if v.get("change29")}, changed)
        self.assertEqual({k for k in changed if a["rules"][k]["priorityAssessment29"] == "compared"},
                         opposed.intersection(changed))
        for i in ids:
            self.assertTrue(changed.intersection(a["pairs"][i]["keys"]))
        self.assertEqual(Counter(p["verdict"] for p in a["pairs"]),
                         {"exclusive":847,"blocked":528,"separate":2})
        self.assertEqual(a["summary"]["results"]["open"],0)
        self.assertEqual(len(a["pairs"]),len(a["links"]))
        self.assertEqual(len({frozenset(p["keys"]) for p in a["pairs"]}),1377)

    def test_scoped_controls(self):
        a = self.data
        p = a["pairs"][1326]
        self.assertEqual(p["atom"], "update29.credit_sanction_undertaking")
        self.assertEqual(p["verdict"], "blocked")
        self.assertIn("daysToFile == 30", str(a["bindings"][p["atom"]]))
        self.assertIn("daysToFile == 31", str(a["bindings"][p["atom"]]))
        self.assertEqual(a["triples"]["summary"]["connected"],131633)
        for c in a["triples"]["conflicts"][6:]:
            self.assertEqual(len(c["scope"]["keys"]),2)
            self.assertFalse(c["scope"]["possible"])
            self.assertIn("R3088227L1708", c["scope"]["keys"])
        self.assertEqual(a["rules"]["R3038007L515"]["wordingReview"]["definition"], "3038007.txt#L49")
        self.assertIn("מועצת הרשות", a["rules"]["R3038007L515"]["quote"])
        self.assertIn("local authority council", a["rules"]["R3038007L515"]["effect"])
