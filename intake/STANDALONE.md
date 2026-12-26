# Standalone contribution and review API

Run one service with a persistent SQLite file. After installation, contributors
and reviewers can work entirely over HTTP. No Git client, GitHub credentials,
bot, branch, issue, PR, CI runner or external storage service is needed.
This command serves JSON only. The existing `serve` command and hosted UI
continue to use their configured GitHub workflow.

## Start a private instance

Use Python 3.11+, the Lean version in `lean-toolchain` on PATH, and a trusted,
complete release directory. Include the original `contributions/drafts`,
`contributions/sources`, review cases, tools and site data. The smaller
Railway bundle for the GitHub worker omits most historical drafts and the
independent checker. Use a full source archive for this mode.

Run from the release root. Keep the database outside the release directory.
The following commands use a POSIX shell.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r intake/requirements.txt -r tools/requirements-discovery.txt
lean --version
mkdir -p "$HOME/.local/share/lean-intake"
export INTAKE_DB="$HOME/.local/share/lean-intake/standalone.sqlite"
python -m intake invite
python -m intake invite-reviewer --credit Reviewer
python -m intake standalone --port 8787
```

Each invitation prints an account number and a secret bearer key once.
Give the keys to separate people through a private channel. The reviewer
display name appears with comments. Use `python -m intake rotate NUMBER` or
`revoke NUMBER` to manage credentials on the host. Keep these admin actions
off the network. A reviewer cannot decide a submission from the same account.

The server listens on loopback by default. For public participation put it
behind a same-origin TLS proxy, set `INTAKE_PUBLIC=1`, and start with
`python -m intake standalone --https`. Use `--host` only on a trusted interface.
Public mode enables the [existing guest session API](README.md#http-contract),
including network limits. Guests can use `POST /session` with an empty JSON
object, matching HTTPS Origin and a persistent cookie jar. Reviews require
an invited reviewer. In private mode all routes except `/mode` require a key.

## Submit and decide

Set `base=http://127.0.0.1:8787` for local testing and provide the volunteer
key as `VOLUNTEER_KEY` in your client environment. The following examples use
curl and jq. Never put keys in a URL or a draft.

```sh
curl -fsS "$base/mode" | jq -e '.standalone == true'
volunteer() { curl -fsS -H "Authorization: Bearer $VOLUNTEER_KEY" "$@"; }
volunteer "$base/tasks?size=1" > offer.json
jq -r '.keys[]' offer.json
jq '{keys,publish:true}' offer.json | volunteer "$base/claim" --json @- > claim.json
id=$(jq -r .id claim.json)
volunteer "$base/submissions/$id" | jq '{state,expires}'
jq '[.sections[] | {key,value:.draft}] | from_entries' offer.json > drafts.json
```

Wait for `claimed`. Read the context with `GET /sources/KEY` and complete
the [drafts](../contributions/README.md#draft-format) in `drafts.json`.
The assignment size can be 1, 5 or 10. Keep its keys in source order.
`publish:true` consents to the reservation or to publication after approval.

```sh
jq --arg id "$id" '{id:$id,version:0,drafts:.,publish:true}' drafts.json |
  volunteer "$base/submit" --json @-
volunteer "$base/submissions/$id" | jq '{state,version,notice,problems,reviewChecks,feedback}'
```

Follow the [HTTP contract](README.md#http-contract) for polling, history,
feedback receipts and corrections. Poll a 202 response's Location until the
worker finishes. A 202 alone does not mean success. On `needs_changes` or
`changes_requested`, PATCH the same submission with `version`, `publish:true`
and `drafts` containing complete replacements for the affected keys.
The worker checks the entire revision with the restricted compiler, Lean
and the independent rule reviewer used by PR CI. Errors block review.
Warnings remain visible. Mechanical checks cannot verify legal interpretation.

On the reviewer's client set `base` and `REVIEWER_KEY`. Choose an ID from the
inbox, read that exact revision, compare it with the source and use its version.

```sh
reviewer() { curl -fsS -H "Authorization: Bearer $REVIEWER_KEY" "$@"; }
reviewer "$base/reviews"
reviewer "$base/reviews/$id" > review.json
jq '{title,version,sections,drafts,lean,reviewChecks,feedback}' review.json
# Example decision after inspection
jq '{version,action:"request_changes",comment:"Explain the deadline in limits."}' review.json |
  reviewer "$base/reviews/$id" --json @-
```

| Method and path | Result |
|---|---|
| `GET /reviews?after=ID` | Up to 50 pending submissions by ID. Omit the cursor for page one. |
| `GET /reviews/ID` | Current submission with the proposed drafts, generated Lean and review results. |
| `POST /reviews/ID` | Send the reviewed integer `version`, an `action` and a `comment` of up to 3,000 characters. Only `approve` may omit the comment. |
| `GET /submissions/ID/revisions/N` | Owner or reviewer can inspect a completed check and its decision, if any. |
| `GET /rules`, `/baseline`, `/sources` | Up to 100 keys each. Use `?after=LAST_KEY` for the next page until empty. |
| `GET /rules/KEY` | Approved JSON, exact checked Lean, toolchain, version, time and optional credit. |
| `GET /baseline/KEY` | A draft from the installed snapshot. Separate from standalone approvals. |
| `GET /sources/KEY` | Section packet and full pinned instrument text. |

`approve` publishes all keys together and sets `approved`. `reject` closes
the submission and releases its keys. `request_changes` keeps the reservation
and lets the contributor revise. Stale or competing decisions return 409.
Reload before acting again. Each corrected version needs fresh checks and
a new decision. Finding reports use the same review API with `resolved`,
`closed` and `feedback` respectively. They produce no Lean or site edits.

To replay one approved rule with the returned toolchain, set `key` to a key
from `/rules` and run the following commands.

```sh
volunteer "$base/rules/$key" > rule.json
jq -erj '.lean' rule.json > Check.lean
lean -DwarningAsError=true Check.lean
```

In public mode anyone can read the three catalogs. Pending drafts, rejected
versions and reviewer comments stay restricted. Apply the project's
[attribution and licensing terms](../NOTICE.md) when redistributing.

## Operate and switch over

* Use one process and a persistent local volume. Back up SQLite consistently
  along with the release and its pinned sources. Protect backups as private
  data. Restore them together. Never share this file across replicas.
* On startup, the service restores the recorded decision and timestamp if an
  older worker left a decided revision in `in_review`. A later revision stays
  open for its own review.
* Start with a dedicated database. A repository-bound database is refused.
  Before a production switch, stop new reservations on the previous system,
  reconcile pending work and capture a complete updated baseline. Two independent
  queues cannot detect each other's reservations. Open GitHub reviews and
  accounts are not imported automatically.
* Point contribution clients and rule consumers at this API. New approvals
  live in SQLite. They do not edit the release, rebuild the static site or
  update the existing local CLI's task list. Keep a single authoritative queue.
* Run `python -m unittest discover -s tools -p 'test_intake*.py'` with Lean
  on PATH to exercise the lifecycle using disposable databases.
