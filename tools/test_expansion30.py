"""Regression tests for the 17,054-rule local consequence table."""
from collections import Counter
from importlib.util import find_spec
import unittest
from unittest.mock import patch


@unittest.skipUnless(find_spec("z3"), "Optional discovery solver")
class Expansion30(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import expansion30 as wave
        cls.wave = wave
        cls.delta = wave.delta()
        cls.mapped = wave.rows(wave.FOLDER / "local.tsv")

    def test_revisions_keep_local_assignments_only(self):
        old = self.wave.expansion29
        historical = old.rows(old.FOLDER / "local.tsv") + old.rows(old.DIRECTORY / "expansion.tsv")
        prior = {e.key: e for e in historical}
        keys = [e.key for e in self.mapped]
        self.assertEqual(keys, sorted(set(self.delta["added"]) | set(self.delta["revised"])))
        self.assertEqual(len(keys), 2055)
        self.assertTrue(set(self.delta["added"]).isdisjoint(prior))
        self.assertEqual(len(self.delta["revised"]), 14)
        for row in self.mapped:
            self.assertTrue(row.atom.startswith(row.key.lower() + "."))
            if row.key in self.delta["revised"]:
                self.assertEqual(row, prior[row.key])
                self.assertNotIn("effect", self.delta["revised"][row.key])

    def test_reviewed_modalities(self):
        changes = self.wave.OVERRIDES
        reviewed = [key for _, _, keys in self.wave.REVIEWED for key in keys.split()]
        self.assertCountEqual(reviewed, list(changes))
        self.assertLessEqual(changes.keys(), set(self.delta["added"]))
        self.assertEqual(Counter(r.mode for r in self.mapped), {
            "holds": 981, "permit": 436, "duty": 333, "forbid": 198,
            "excludes": 50, "exempt": 23, "right": 20, "deny": 14})
        self.assertEqual({r.key: r.mode for r in self.mapped if r.key in changes},
                         {k: pair[0] for k, pair in changes.items()})

    def test_negative_permission_and_sanction_cap(self):
        for key, effect, mode in (
            ("R3017649L1210", "No more than one financial sanction may be imposed for this act.", "holds"),
            ("R3099028L1955", "After payment, no indictment may be filed.", "forbid"),
        ):
            self.assertEqual(self.wave.expansion29.local(key, effect)[0], "permit")
            self.assertEqual(self.wave.local(key, effect)[0], mode)

    def test_screening_rejects_changed_mode_even_for_complete_key_set(self):
        wave = self.wave
        key = "R3017649L1210"
        records = {key: {"effect": "No more than one financial sanction may be imposed for this act."}}
        stale = wave.Effect(key, "permit", wave.local(key, records[key]["effect"])[1])
        with patch.object(wave, "restore", return_value={}), \
             patch.object(wave.expansion29, "local_modes", return_value={}), \
             patch.object(wave, "delta", return_value={"added": [key], "revised": {}}), \
             patch.object(wave, "rows", return_value=[stale]):
            with self.assertRaisesRegex(ValueError, "Stale screening projection"):
                wave.local_modes(records)

    def test_snapshot_guard_precedes_projection(self):
        self.assertEqual(self.delta["previousDigest"], self.wave.expansion29.DIGEST)
        self.assertEqual(self.delta["newDigest"], self.wave.DIGEST)
        self.assertEqual(self.delta["previous"], self.wave.expansion29.SOURCE)
        with self.assertRaisesRegex(ValueError, "17,054-rule snapshot"):
            self.wave.restore({})
