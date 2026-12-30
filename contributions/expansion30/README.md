# Consequences and priorities for 17,054 drafts

The [bilingual report](https://matanpaul.github.io/lean-israel-law/consequences.html#audit-latest)
covers [17,054 drafts](https://github.com/matanpaul/lean-israel-law/tree/84ce3976b20d3885237b3f8143be9657e8e8ede7/contributions/drafts).
Compared with the [15,013-rule snapshot](https://github.com/matanpaul/lean-israel-law/tree/8610d0bdc53615bde149b5681db23e6c3c4a7f5d/contributions/drafts),
2,041 drafts were added and 14 revised. The pinned texts and provisional interpretations
still need human review. A failed trigger leaves other grounds open.

## What changed

All 14 revised triggers are strictly narrower. Six add materiality, ten require a part
to fit within its total, and two do both. Four of the ten also require a positive total.
In Revisions30.lean each exactGuard theorem proves that the new trigger equals
the old trigger conjoined with the listed guard. Z3 found an old-only witness for each
and Lean checked all four possible trigger combinations. In R2953051L105 the old
one-third test accepted four demands from a council of three. The revised condition
rejects that input while retaining one demand out of three. See council0 through council3.

We rechecked 1,377 earlier comparisons, including nine involving a revised rule.
Their verdicts remained stable. The 43 additional comparisons cover 59 rules,
including 41 additions and one revision. In eight cases existing guards exclude
a joint trigger. In 35, a priority resolves an overlap. Those 35 decisions involve
13 distinct prevailing rules. For example, one municipal schedule exclusion appears
in 15 active priorities. See the paired rows in shared.tsv, the exact conditions
in bindings.json and the direction and reason in links.json.

For wiring_title, fix a lawful installation on another person's land, one person served
and distinct parties. Under the modeled facts the installer retains title in the ordinary
case. For wiring serving that person's premises on an advanced network, §14ז
overrides §24 for the wiring. See override1419 and control1419 in Consequences.lean.

A new three-rule result illustrates the importance of input identity. The Municipalities
Ordinance drafts for §§130, 153 and 162 use overlapping names for membership counts.
Sharing those counts makes each pair possible but the triple impossible. The §153
committee has its own composition provision. Section 162 tests a different committee.
With 21 council members, 12 agricultural committee members and two council members
on another committee of six, all three conditions can hold. See excluded9, control9_0
through control9_2 and scope9 in Triples.lean. This required no priority.

## Coverage and limits

* Lean checked 113,917 examples and 17,054 necessary conditions. Z3 found both a
  triggering and a non-triggering assignment for every draft. The numerical boundary
  scan covered 8,089 mutations and identified 90 equivalent ones with no unknowns.
* The 19,791 projections include local outcomes. Of 1,420 opposing comparisons,
  855 have mutually exclusive triggers, 563 need priority and two involve separate
  decisions. None remain unresolved under the supplied bindings. We checked 5,736
  Boolean assignments across 1,384 opposing issues, including hypothetical ones.
* Of 17,054 rules, 1,509 have a modeled opponent. For the other 15,545 the report
  makes no priority inference. Local classifications use bilingual cues plus 96
  explicit corrections in tools/expansion30.py. A holds label asserts the complete
  proposition and can include a negative statement. A candidate direction cannot
  suppress another rule.
* The structural and consequence-mode screens account for all 145,410,931 unordered
  pairs using independence, shared patterns and signature counts. This does not
  entail a separate legal interpretation or solver call for every pair. Z3 and Lean
  tested 55,549 ranked pairs in all four trigger states. Candidate inputs can belong
  to different acts or people. A shared word or simultaneous activation cannot by
  itself establish a conflict. Ranking may omit relevant comparisons.
* Among 143,435 connected same-source triples, 128,015 allowed each pair to fire.
  Ten excluded all three together. Each received a second test of its fact mappings.

## Source qualifications

The snapshot preserves draft wording. In R3099013L1033 the English effect reverses
the suspension and cancellation wording on line 1034. The salary comparison covers
only a proposed attachment. In R3088468L583 the limits describe an operating permit,
while line 447 concerns a building permit before an emission permit application.
The comparison omits late filings. The earlier council identification issue in
R3038007L515 also remains flagged. These are textual review notes. No version of
the law or enforcement practice is certified by the proofs.

## Reproduce the run

From the repository root with the pinned Lean toolchain and Python 3.12, run

```sh
python3 -m venv build/discovery-env
. build/discovery-env/bin/activate
python -m pip install -r tools/requirements-discovery.txt
python tools/package30.py
python tools/make-site.py --ui-only
```

The download includes audit.json, the current certificates and the local and shared
tables. The 15,013-rule release is pinned in contributions/history/15013.zip.
The expansion29/ directory inside the download retains its revision proofs and inputs.
The history/ files concern earlier, 10,639-rule investigations. Their conclusions
were not extended to new drafts. The current comparisons use the new predicates.

Rules are checked in 43 shards. Candidates.lean combines the checked batches.
Consequences.lean combines the declarations checked in 39 local partitions and one
shared partition. Use solver30.partition and partition.json to recover and check their
hashes. To verify the distributed files independently, extract the archive and run

```sh
for proof in *.lean
do
  lean -DwarningAsError=true "$proof" || exit 1
done
```
