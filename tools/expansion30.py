"""Reconstruct the 15,013-rule baseline and validate the 17,054-rule extension."""
from collections import Counter
import json
import re

from consequence_audit import BITS, Effect, stronger
import expansion29
from expansion29 import digest, rows
from rule_drafts import expression
from validation import ROOT, require

FOLDER = ROOT / "contributions/expansion30"
SOURCE = "84ce3976b20d3885237b3f8143be9657e8e8ede7"
PREVIOUS = expansion29.SOURCE
DIGEST = "20f6a08324b57869888184e57c0affdad6b471982ef5a5a2a386f5377bfd16a8"
PREFIX = "update30."


def delta():
    return json.loads((FOLDER / "delta.json").read_bytes())


def restore(drafts):
    """Verify both snapshots including the original examples and input types."""
    change = delta()
    require(change["source"] == SOURCE and change["previous"] == PREVIOUS
            and digest(drafts) == change["newDigest"] == DIGEST,
            "Expected the reviewed 17,054-rule snapshot")
    added, revised = set(change["added"]), change["revised"]
    require(len(added) == len(change["added"]) == 2041 and len(revised) == 14
            and added.isdisjoint(revised) and added.union(revised) <= drafts.keys(), "Invalid change list")
    old = {k:{**d, **revised.get(k,{})} for k,d in drafts.items() if k not in added}
    require(all(old[k] != drafts[k] for k in revised), "Empty revision")
    require(len(old) == 15013 and digest(old) == change["previousDigest"]
            == expansion29.DIGEST, "Cannot restore the earlier snapshot")
    return old


def local(key, effect):
    """A rule-local projection has no shared issue and conveys no priority."""
    mode, atom, reason = expansion29.local(key, effect)
    if key in OVERRIDES:
        mode, reason = OVERRIDES[key]
    return mode, atom, reason


# Review the main assertion of the complete effect. A limitation on one
# source of authority is not a general prohibition, and a cap grants no power.
REVIEWED = [
    ("holds", "The proposition states an upper bound without granting permission.",
     "R3017649L1210 R3099011L748"),
    ("forbid", "The modeled ground bars this action, including passive and initial negations.",
     """R2992745L416 R3001764L25 R3017649L709 R3079189L732 R3085521L1216
        R3085738L521 R3085744L973 R3088554L141 R3088554L1521 R3088554L1890
        R3088554L2245 R3088554L2561 R3088554L2581 R3099011L1097 R3099011L1112
        R3099011L760 R3099013L1871 R3099013L1873 R3099017L990 R3099028L1955
        R3103626L371 R3104289L73 R3104289L857"""),
    ("deny", "The stated ground confers no entitlement or eligibility.",
     """R3017649L496 R3085521L247 R3099011L168 R3099011L314 R3099013L501
        R3099017L1089 R3099036L150 R3104289L235"""),
    ("excludes", "This provision, authority, tally or admission rule excludes the case.",
     """R2934547L76 R2971126L820 R2972154L321 R2992745L607 R3037791L67
        R3079007L903 R3088554L756 R3088554L1471 R3088554L2977 R3098761L1187
        R3098761L1211 R3098761L232 R3099013L1598"""),
    ("exempt", "The specific payment, election or approval requirement is waived.",
     """R3085521L1587 R3099011L1265 R3099011L1278 R3099011L2037
        R3099013L1225 R3099028L1056"""),
    ("permit", "The provision authorizes the stated action within the draft's limits.",
     """R3022348L159 R3024580L232 R3024580L433 R3024580L546 R3059001L149
        R3085521L2065 R3085782L638 R3088554L1279 R3088554L919 R3104289L142 R3104289L65"""),
    ("duty", "The effect requires reporting, filing, publication or another procedure.",
     """R2907268L97 R2966973L115 R2977131L642 R2977131L972 R2991092L640
        R2991092L1732 R2991092L2175 R2996768L112 R2996768L245 R2997772L476
        R2997772L714 R3017649L1045 R3024580L282 R3079189L82 R3079189L94
        R3085521L931 R3098761L1389 R3098761L1403 R3099011L1130 R3099011L2666
        R3099011L421 R3099013L1188 R3099013L1736"""),
    ("duty", "Prior approval or a permit is required under the stated conditions.",
     """R2935256L56 R2971126L874 R3017649L732 R3017649L815 R3038007L223
        R3038007L564 R3099028L1488 R3104289L540"""),
    ("duty", "The specified payment is owed.", "R3099028L1344 R3104289L1146"),
]
OVERRIDES = {k:(mode, reason) for mode,reason,keys in REVIEWED for k in keys.split()}


def local_rows(drafts, entries):
    change = delta()
    additions = set(change["added"])
    require(OVERRIDES.keys() <= additions, "Stale mode correction")
    # Existing shared issues remain attached to revised predicates independently.
    revised = [e for e in entries if e.key in change["revised"] and e.atom.startswith(e.key.lower() + ".")]
    require(len(revised) == len(change["revised"]) and
            {e.key for e in revised} == set(change["revised"]), "Missing revised consequence")
    added = [Effect(k, *local(k, drafts[k]["effect"])[:2]) for k in sorted(additions)]
    return sorted(added + revised)


def local_modes(drafts):
    modes = expansion29.local_modes(restore(drafts))
    change = delta()
    mapped = rows(FOLDER / "local.tsv")
    require([e.key for e in mapped] == sorted(set(change["added"]).union(change["revised"])),
            "Unexpected screening cohort")
    for e in mapped:
        if e.key in modes:
            require(modes[e.key] == (e.mode,), "Revision unexpectedly changed mode")
        require((e.mode, e.atom) == local(e.key, drafts[e.key]["effect"])[:2],
                f"Stale screening projection {e.key}")
        modes[e.key] = (e.mode,)
    require(modes.keys() == drafts.keys(), "Missing local consequence")
    return modes


def catalog(drafts):
    previous = restore(drafts)
    entries, atoms, links, joins = expansion29.catalog(previous)
    change = delta()
    additions = set(change["added"])
    changed = additions.union(change["revised"])
    mapped = local_rows(drafts, entries)
    require(rows(FOLDER / "local.tsv") == mapped, "Unexpected local mapping")
    added = [e for e in mapped if e.key in additions]
    for e in added:
        require(e.mode in BITS and e.atom not in atoms and
                re.fullmatch(r"[a-z][a-z0-9_]*[.][a-z][a-z0-9_]*", e.atom), f"Bad local issue {e}")
        atoms[e.atom].append(e)
    shared = rows(FOLDER / "shared.tsv")
    for e in shared:
        require(e.key in drafts and e.mode in BITS and re.fullmatch(r"update30\.[a-z][a-z0-9_]*", e.atom),
                f"Bad shared issue {e}")
        atoms[e.atom].append(e)
    newer = json.loads((FOLDER / "links.json").read_bytes())
    bindings = json.loads((FOLDER / "bindings.json").read_bytes())
    require(len(newer) == len(bindings) and {e["atom"] for e in newer} == set(bindings)
            == {e.atom for e in shared}, "Unpaired projection")
    seen = {frozenset([e["winner"],e["loser"]]) for e in links}
    for edge in newer:
        atom = edge["atom"]
        pair = frozenset((edge["winner"],edge["loser"]))
        group = atoms[atom]
        require(len(group) == len(pair) == 2 and {e.key for e in group} == pair
                and pair & changed and pair not in seen, f"Invalid or duplicate pair {atom}")
        seen.add(pair)
        require(not BITS[group[0].mode] & BITS[group[1].mode] and
                frozenset(e.mode for e in group) in ({"holds","excludes"}, {"right","deny"},
                   {"permit","forbid"}, {"duty","forbid"}, {"duty","exempt"}), f"Incompatible domains {atom}")
        require(edge["basis"] in ("express","candidate") and edge["reason"].strip()
                and bindings[atom]["reason"].strip(), f"Missing priority assessment for {atom}")
        facts = {k+"_"+n:t for k in pair for n,t in drafts[k]["facts"].items()}
        for clause in bindings[atom]["conditions"]:
            expression(clause, facts)
        stronger(group, [edge])
    require(joins.keys().isdisjoint(bindings), "Repeated binding")
    joins.update(bindings)
    return sorted(entries + added + shared), atoms, links + newer, joins


if __name__ == "__main__":
    from interaction_screen import read_all
    entries, atoms, links, joins = catalog(read_all()[0])
    print(len(entries), "consequences", len(atoms), "issues", Counter(e["basis"] for e in links))
