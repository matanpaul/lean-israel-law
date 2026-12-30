"""Verify release continuity, the authored mappings and the online counts."""
from collections import Counter
from hashlib import sha256
import json
import unittest
from zipfile import ZipFile

from validation import ROOT


class CurrentPublication(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.book = ZipFile(ROOT / "site-src/consequences-evidence.zip")
        cls.addClassCleanup(cls.book.close)
        cls.data = json.loads(cls.book.read("audit.json"))

    def test_pinned_evidence(self):
        path = ROOT / "contributions/history/15013.zip"
        self.assertEqual(sha256(path.read_bytes()).hexdigest(),
                         "83b91d792a3036b68acdd4cde94fc5d2ff3c22f62394fe985719ff2b92c27b15")
        self.assertEqual(self.book.read("audit.json"), (ROOT / "site-src/consequences-data.json").read_bytes())
        a = self.data
        with ZipFile(path) as last:
            before = json.loads(last.read("audit.json"))
            self.assertEqual(before["digest"], a["wave"]["previousDigest"])
            self.assertEqual(before["revision"], a["wave"]["previous"])
            self.assertEqual(before["wave"], a["history"]["wave"])
            for n in last.namelist():
                if n.startswith("history/"):
                    self.assertEqual(self.book.read(n), last.read(n))
            for n in ("local.tsv", "shared.tsv", "links.json", "bindings.json",
                      "delta.json", "Revisions29.lean", "revisions29.json"):
                self.assertEqual(self.book.read("expansion29/" + n), last.read(n))
            for field in ("id", "atom", "keys", "verdict"):
                self.assertEqual([p[field] for p in a["pairs"][:1377]],
                                 [p[field] for p in before["pairs"]])
        for folder in ("consequences", "expansion30"):
            for f in (ROOT / "contributions" / folder).iterdir():
                if f.suffix in (".tsv", ".json", ".sha256"):
                    self.assertEqual(self.book.read(f.name), f.read_bytes())

    def test_scope_and_reach(self):
        a = self.data
        delta = json.loads(self.book.read("delta.json"))
        wave = a["wave"]
        self.assertEqual((a["revision"], a["digest"]), (delta["source"], delta["newDigest"]))
        self.assertEqual((wave["added"], wave["revised"]), (delta["added"], sorted(delta["revised"])))
        self.assertEqual((len(wave["added"]), len(wave["revised"])), (2041, 14))
        self.assertEqual(len(a["rules"]), 17054)
        self.assertEqual(sum(len(r["conclusions"]) for r in a["rules"].values()), 19791)
        self.assertTrue(all(r["conclusions"] for r in a["rules"].values()))
        changed = set(wave["added"] + wave["revised"])
        self.assertEqual(len(changed), 2055)
        self.assertEqual(changed, {k for k, r in a["rules"].items() if r.get("change30")})
        opposed = {k for p in a["pairs"] for k in p["keys"]}
        self.assertEqual(len(opposed), 1509)
        self.assertEqual({k for k,r in a["rules"].items() if r["priorityAssessment"] == "compared"}, opposed)
        self.assertEqual(len({frozenset(p["keys"]) for p in a["pairs"]}), 1420)
        self.assertEqual(Counter(p["verdict"] for p in a["pairs"]),
                         {"exclusive": 855, "blocked": 563, "separate": 2})
        self.assertEqual(wave["results"], {"blocked": 35, "exclusive": 8, "open": 0})
        self.assertEqual(wave["replayed"], [95, *range(184, 192)])
        for i in wave["pairs"]:
            self.assertTrue(changed.intersection(a["pairs"][i]["keys"]))
        self.assertEqual(a["pairs"][1419]["atom"], "update30.wiring_title")
        self.assertEqual({k for k,r in a["rules"].items() if "wordingReview" in r},
                         {"R3099013L1033", "R3088468L583", "R3038007L515"})
        self.assertEqual(a["triples"]["summary"]["connected"], 143435)
        trio = a["triples"]["conflicts"][9]
        self.assertEqual(trio["keys"], ["R3099011L429", "R3099011L803", "R3099011L837"])
        self.assertTrue(trio["scope"]["possible"])
