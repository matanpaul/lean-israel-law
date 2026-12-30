# Discover missing examples with Z3 and check them in Lean

For the [17,054-rule consequences and priority report](https://matanpaul.github.io/lean-israel-law/consequences.html#audit-latest),
see the [current replay instructions](expansion30/README.md). The report includes
the boundary checks described below, the four-state candidate search, and separate
proofs for decisions that share a scope.

Run this optional local audit to find inputs on which a small edit to a rule
changes its result while all supplied examples still pass. No draft is edited.
The contribution workflow and ordinary Lean build work without Z3.

From the repository root, use Python 3.10+ and the pinned Lean toolchain.

```sh
python3 -m venv build/discovery-env
build/discovery-env/bin/python -m pip install -r tools/requirements-discovery.txt
build/discovery-env/bin/python tools/discover.py
build/discovery-env/bin/python -m unittest discover -s tools -p 'test_discover*.py'
```

Open `build/discovery/index.html` locally. Search by draft key, Hebrew title,
English description or input name. Expand a row to see the Hebrew excerpt,
assumptions, changed comparison and the two outcomes. The first run found
that the [majority draft](drafts/R2934042L109.json) needed a test for both
assigned people acting. That input now appears in its examples.

The output directory is ignored by Git. Use `--output PATH` for another
destination. The report embeds contributor text as data and works offline.
Its source links open the pinned Wikisource revisions.

## What the scan checks

1. Load every JSON rule from `contributions/drafts` using the existing source
   inventory, draft compiler and typed expression validator. Translate the same
   restricted syntax into Z3 using Booleans and nonnegative, unbounded integers.
   Check each supplied example and look for a case satisfying `when` but
   violating `requires`. Also check the reverse implication and whether the
   requirement always holds.
2. Vary one fact at a time, keeping all others equal. If it can never change
   support, ask Lean to prove independence for arbitrary replacements. An
   explicit “even if” in the source can make independence intentional.
3. Flip one strict or inclusive comparison in `when` at a time. An existing
   example may catch the change. Otherwise Z3 searches for a distinguishing
   input. An unsatisfiable difference means the two conditions are equivalent
   over the declared types. A possible difference is checked against the
   original requirement and replayed in Lean.
4. For each draft, ask how many additional examples distinguish all the
   behavior-changing variants that pass the examples and preserve the
   requirement. Try increasing numbers of symbolic inputs. Every variant must
   disagree with the original on at least one input. Prefer small values and
   consistent Gregorian leap-year flags when combining examples. These
   preferences never restrict satisfiability. Z3 establishes the minimum over
   the encoded domain. Lean independently checks the individual outcomes.
5. Query the [shared sick pay, hiring and leave scenarios](../tools/RuleInteractions.lean)
   using their explicit fact mappings. A simultaneous match can be expected.
   A core names jointly impossible assumptions under the scenario and need
   not be the smallest such set. No other provisions are joined by name.

The scan covers the contribution language. Standalone Lean calculators,
citation indexes, unmodeled legislation and legal correctness are outside its
scope. Prose assumptions can rule out synthetic inputs. Compare each proposed
test with the source before adopting it. A false result only means this
specific condition does not support the effect.

## Evidence

| File in the output directory | Contents |
| --- | --- |
| `discovery.json` | Draft digest, versions, source keys, predicates, outcomes and all query classifications |
| `examples.json` | Deduplicated candidate examples grouped by key, with the original model's predictions |
| `Discovery.lean` | Existing proofs and examples, hypothetical variants and both outcomes per case |
| `Inactive.lean` | Proofs that individual inputs cannot change the result |
| `Requirements.lean` | Reverse implications for equivalent requirements and proofs of any tautologies |
| `Interactions.lean` | Shared fixtures, discovered examples and the hotel exclusion check |

The case number in the report indexes `Discovery.CaseN`. A rejected variant
means its generated proof failed. The passing replay file explicitly omits that
failed proof and still checks the original proof, all examples and both
witness outputs. A proof failure alone does not establish a false implication.
Use the separate Z3 status for that query. Any other Lean error stops the run.
Use `python3 tools/contribute.py check` to replay every original draft in Lean.

The scanner reports unresolved checks separately and exits nonzero on unknown
results or invalid original implications. Increase `--timeout-ms` from the
default 5000 per solver query if necessary. An incomplete run cannot certify
full coverage. The tool leaves the previous report in place if replay fails.

## First run

At [f7812433](https://github.com/matanpaul/lean-israel-law/tree/f7812433992fced5ce0debca292f898db37707b8),
Z3 4.15.4 checked 1,958 drafts, 12,419 examples and 8,353 inputs. Of 1,099
single-comparison changes, the examples caught 987, 21 were equivalent and
91 changed support. Lean 4.37 rejected 11 modified proofs and accepted 80
across 54 drafts. A set of 67 additional examples distinguished all 80.
All 67 are now regression examples in the drafts. They preserve the existing
model outputs and make no new claim about legal correctness. The limit rose
from 20 to 22 examples so [R2966242L280](drafts/R2966242L280.json) could keep
all 20 existing examples alongside its two additions.

The two independent inputs were `offeredAlternativeWork` in `R3008074L80`
and `incorporated` in `R3037789L203`. One draft, `R2973093L22`, used an
equivalent reformulation as its necessary condition. These results describe
the models at that revision and do not imply errors in the legislation.

## Published regression check

The [bilingual report](https://matanpaul.github.io/lean-israel-law/discovery.html)
compares the baseline with a second scan of the same 1,958 drafts after adding
the 67 examples. The [evidence archive](../site-src/discovery-evidence.zip)
includes both full scan results and standalone Lean files. The site shows a
fixed snapshot so later contributions do not silently change the comparison.

The examples now catch 1,067 changes. Another 21 are equivalent and all 11
remaining changes fail the required proof. No change in this particular set
escaped both checks. The examples include artificial inputs such as a zero
day or inconsistent deadline flags to test the predicates outside their
usual assumptions. They should not be used as real case histories.
