# Volunteer workspace

[Open the volunteer workspace](https://volunteer-production-9d45eae4.up.railway.app/?lang=en).
Anyone can take a section, submit a draft and follow the review in Hebrew or
English. The service runs Lean and handles GitHub. You can use your own
assistant. The service does not call a model.

To run the entire contribution and review cycle without a GitHub account,
bot, issue or pull request, see the [standalone SQLite API](STANDALONE.md).
It uses its own database and is enabled explicitly by the operator.

## For volunteers

1. Open the workspace in a browser you control. No invitation, sign-up or
   GitHub account is required. Existing personal keys still work.
2. Choose 1, 5 or 10 consecutive sections. Inspect the source and confirm the
   reservation. The section IDs become public. The reservation lasts seven days.
3. Choose **Copy task for AI** or **Show template**. Inspect the answer against
   the [draft format](../contributions/README.md#draft-format) and the source.
   Use fictional examples. Keep personal information out of the draft.
4. Paste the JSON and confirm publication. If a section fails, correct just
   that section and resubmit it with its ID. The other sections stay saved.
5. Return to **My submissions** in the same browser for feedback. Reviewers
   decide whether to include the draft. Lean checks the written implication and
   examples. It cannot decide whether the model faithfully represents the law.

### Submit a finding

From [Findings](https://matanpaul.github.io/lean-israel-law/findings.html),
choose **View evidence** and select the exact record if several citations
share a row. Choose **Open report form**. Describe what you checked and cite the
source, section and relevant date. Explain any uncertainty or AI assistance.
You can add a public display name. Leave private details out.

Choose **Publish report for review** to post the report publicly on GitHub
through the project account. The team must review and approve any site change.
Open **My submissions** in the same browser to check the status, see replies
and send corrections on the same issue. No GitHub account or section
reservation is required. Reporting a finding runs no Lean proof.
The original report and corrections remain public. Closing an issue records
the review status. A maintainer separately documents any
[finding decision](../tools/FINDING_REVIEW.md).

### Follow a review

Look for the blue number beside **My submissions**. It counts new reviewer
replies across your current submissions, including while you work on another
report. Open a highlighted submission and scroll through the new replies to
clear its count. A list preview leaves them unread. Earlier revisions and
status changes alone do not add to the count.

The workspace checks active reviews automatically, usually within a minute.
Checks pause in a hidden tab and resume when you return. You can also use
**Refresh**. After a visit to the workspace, guests can see the number on
the Findings and Review pages too, if their browser allows cross-site cookies.
If those cookies are blocked, the count still works inside the workspace.

### Browser access

Your first reservation or report starts a private session lasting up to 90 days.
Anyone using that browser profile can access it. Clearing cookies, closing a
private window, or choosing **Forget this browser** ends your access. Keep
a local copy. There is no email recovery. Signing out with an existing personal
key leaves the key usable on another device.

The service stores submitted text, including rejected versions until replaced.
Unsubmitted edits stay in the page. Passing drafts and revision history are
public on GitHub. A display name is optional and can appear in the public
review description with explicit consent. A contributor's personal key, account
number and contact details are never part of the submission.

## Try locally

Use macOS or Linux, Python 3.11+ and [elan](https://github.com/leanprover/elan)
with the repository's pinned toolchain. From the checkout root run

```sh
python3 -m venv .intake-venv
.intake-venv/bin/python -m pip install -r intake/requirements.txt
elan toolchain install "$(cat lean-toolchain)"
lean --version
.intake-venv/bin/python -m intake preview
```

Open [the local workspace](http://127.0.0.1:8787). Preview uses a temporary
database, a shared local identity and the checkout's task inventory. It runs
real Lean, ignores external reservations and never calls GitHub. A passing
submission ends at `previewed`. Stop with Ctrl+C to discard the preview.
Keep this unauthenticated mode local.

## HTTP contract

Use the same origin as the web app. Public guests use a secure browser cookie.
The API also accepts `Authorization: Bearer <workspace key>` for an existing
account. Bearer credentials take precedence over cookies. Never include
credentials in a URL or prompt. Send UTF-8 JSON with `Content-Type: application/json` for
writes. The service accepts at most 400 KiB per request and 32 KiB per
formatted draft. Every ID belongs to one account.

| Method | Path | Effect |
|---|---|---|
| GET | `/mode` | Reports preview mode. Public deployments also report `public` and whether a guest `session` is active. |
| POST / DELETE | `/session` | Public deployments accept `{}` with a matching HTTPS Origin. Start or reuse a browser session, or revoke it. Returns 200. |
| GET | `/tasks?size=5` | Offers one batch with ordered keys, pinned text, source links, paths and templates. No reservation. |
| GET | `/findings/{finding_id}` | Returns one record from the bundled evidence snapshot. Available to guests before a session starts. |
| POST | `/findings` | Accepts `finding` (64-character evidence ID), `publish:true`, and `report` with `text` (5–3,000 characters) and `source` (5–600). A public display name requires both `credit` and `creditConsent:true`. |
| POST | `/claim` | Accepts `{"keys":[...],"publish":true}`. Returns the assignment ID and a status location. |
| GET | `/submissions` | Lists your work newest first with each unread count. When available, `latestReply` previews the latest unread reply or, when caught up, the latest reply. It includes the author, up to 180 plain-text characters and the number of current-revision replies. |
| GET | `/submissions/{id}` | Returns sections, drafts, version, status, problems, feedback and unread count. Unread replies include a receipt and zero-based `unreadIndices` within current-revision feedback. |
| POST | `/submissions/{id}/read` | Send `{"receipt":"…"}` after viewing the replies. Returns 409 if they have changed. This spends no submission quota. |
| POST | `/submit` | Accepts `id`, `version`, `publish:true` and the full `drafts` object keyed by section. Optional `credit:true` uses the account display name. |
| PATCH | `/submissions/{id}` | Send the current `version`, `publish:true` and either a complete replacement `report` for a finding or a nonempty subset of complete replacement `drafts` for sections. |

Assignment writes return 202 and a `Location` header. Use the same ID throughout.
Poll every few seconds while work is pending and back off during review.
When a status read returns `refreshing: true`, a review check is pending.
Read again in a few seconds to get the latest feedback.
Times are Unix seconds except reviewer timestamps, which use ISO 8601.

| State | Next step |
|---|---|
| `reserving` | Wait while the service confirms there is no competing claim. |
| `claimed` | Submit all sections before `expires`. |
| `queued`, `publishing` | Checks or publication are in progress. A temporary outage sets `notice` and retries automatically. |
| `needs_changes` | Inspect `problems` by section key. Fix and PATCH. |
| `in_review`, `changes_requested` | Inspect `feedback`. Correct the same submission when needed. |
| `feedback` | A maintainer replied on the finding. Read the reply and update the report if needed. |
| `resolved` | The reviewer marked the finding review complete. Other closure reasons show as `closed`. |
| `merged`, `closed` | Review finished with or without inclusion. Interpretation remains provisional. |
| `expired`, `conflict` | Read the notice and pick again, or ask the maintainer to reconcile an existing submission. |
| `previewed` | A local report was saved or section proof checks passed. Nothing was published. |

Finding jobs have `kind: "finding"` and `findingId`. Use the private submission
ID from the 202 response for all status reads and edits. Reports are limited
to one thread per account and evidence ID, 20 new reports daily per account
and 20 versions per thread. New guest reports share the public reservation
quota. Edits share the submission quota. Keep the marker at the top of each
bot issue and comment so the worker can recover after an interrupted write.
Only comments from owners, members and collaborators appear as feedback.
Reopening a closed issue is detected on the next eligible detail refresh.

A replay of the same claim or accepted payload returns the existing record.
A stale edit gets 409. Reload before retrying. Other errors include 400 for
malformed data, 401 for missing or revoked access, 404 for unknown or other
people's submissions, 413 for size limits, 429 for quota and 503 for a
temporary outage. Validation failures after acceptance appear in status.

### Example with curl and jq

The following uses preview. On a hosted service supply the authorization
header privately, and only confirm each public action after the volunteer agrees.

```sh
base=http://127.0.0.1:8787
curl -fsS "$base/tasks?size=1" > offer.json
jq '.sections' offer.json
jq '{keys, publish:true}' offer.json | curl -fsS "$base/claim" --json @- > claim.json
id=$(jq -r '.id' claim.json)
curl -fsS "$base/submissions/$id" | jq '.state'
jq '.sections | map({key, value:.draft}) | from_entries' offer.json > drafts.json
```

Fill in `drafts.json` and wait for `claimed`. Review the exact drafts before
confirming the next operation.

```sh
jq --arg id "$id" '{id:$id, version:0, publish:true, drafts:.}' drafts.json |
  curl -fsS "$base/submit" --json @-
curl -fsS "$base/submissions/$id" > status.json
jq '{state, version, problems, feedback}' status.json
```

For a correction, put only the corrected section objects in `corrections.json`
and fetch the latest status before sending the version you edited.

```sh
jq --slurpfile current status.json '{version:$current[0].version, publish:true, drafts:.}' corrections.json |
  curl -fsS -X PATCH "$base/submissions/$id" --json @-
```

## Deploy a pilot

Use a single host with persistent local storage. Keep the web process and
one queue worker together. SQLite saves each transition. A process lock
prevents two servers from consuming the same database. Do not run replicas
against a shared file or put this database under the public document root.

1. Install the service from a reviewed checkout using the preview setup.
   Run as a dedicated OS user with a read-only checkout, the pinned Lean
   toolchain on PATH, a writable temporary directory and a private state
   directory. Limit CPU, memory and inbound request rates at the host.
2. Start with a disposable GitHub repository containing the same source
   files and tooling on `main`. Configure a dedicated bot account. Give it
   repository-scoped [Contents write](https://docs.github.com/en/rest/git/trees#create-a-tree),
   [Issues write](https://docs.github.com/en/rest/issues/issues#create-an-issue)
   and [Pull requests write](https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request).
   [Protect main](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
   with a pull request, at least one human approval, dismissal of stale
   approvals on new commits and the required check
   `Lean, decoder, site and calculators`. Exclude the bot from bypasses
   and automatic merge rules. Keep workflows triggered by bot branches
   read-only. The service never approves or merges.
3. For a private GitHub App installed on the target repository use its app
   ID, installation ID and exact login including `[bot]`. Set
   `INTAKE_APP_KEY_FILE` to a protected PEM file outside the checkout, or
   store the multiline PEM as the sealed service variable `INTAKE_APP_PRIVATE_KEY`.
   The service verifies the installation, requests access to only the named
   repo and caches its token in memory. It refreshes on the first request
   within five minutes of expiry and retries a rejected token once on HTTP 401.
   For an externally managed token, use only `INTAKE_TOKEN_FILE` instead of
   the app settings. The service rereads this file on each call.
   Avoid using an Actions job's temporary `GITHUB_TOKEN` for hosting.
   [Workflow triggers](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)
   differ for that token. Set the environment and issue one key per person.

```sh
export INTAKE_DB=/var/lib/lean-intake/intake.sqlite
export INTAKE_REPO=OWNER/REPOSITORY
export INTAKE_BOT='APP_SLUG[bot]'
export INTAKE_APP_ID=APP_ID
export INTAKE_INSTALLATION_ID=INSTALLATION_ID
export INTAKE_APP_KEY_FILE=/run/secrets/lean-intake.pem
.intake-venv/bin/python -m intake invite
.intake-venv/bin/python -m intake serve --https --port 8787
```

4. Run the last command under a process supervisor from the checkout root.
   Route a dedicated HTTPS hostname to `127.0.0.1:8787`, preserving the
   original Host. The `--https` flag tells Waitress the external scheme.
   Terminate TLS at the proxy. Do not log credentials or request bodies.
   For example, a Caddy site block can use

```caddy
volunteer.example.org {
    reverse_proxy 127.0.0.1:8787
}
```

5. Send the key privately. Keep the numeric account ID for recovery.
   Use `invite --credit "Display Name"` for opt-in attribution, `rotate ID`
   to replace a lost key or `revoke ID` to block future requests. Rotation
   preserves work. Revocation does not cancel an already approved publication.
   Add the bot to the homepage credit exclusions or label the bot PRs
   `no-homepage-credit` if using an ordinary GitHub user as the service account.
6. Before inviting the public, test a real reservation in the staging repo.
   Check that a failing example produces no PR. Correct it, request changes
   from a maintainer account and submit a correction. Verify one branch, one
   PR, no changes outside the assigned draft files and the final review state.
   Confirm the revision's commit is visible to reviewers, CI runs on it and
   merging closes the reservation. Stop staging. Switch to a **fresh database**,
   set `INTAKE_REPO=matanpaul/lean-israel-law` and configure the project bot.
   Never reuse the test database, keys or token on production.

### Railway deployment

The volunteer service uses a dedicated Railway domain. GitHub Pages continues to
serve the existing static site. Deploy a single container with a persistent
volume at `/data`. Keep sleeping disabled so the background queue can run.

1. Set the repository, bot, app and installation IDs as above. Set
   `INTAKE_APP_PRIVATE_KEY` using the Railway secret control or
   `railway variable set INTAKE_APP_PRIVATE_KEY --stdin --skip-deploys < /path/to/key.pem`
   in the linked service, then seal it. Do not expose the value in commands,
   logs, container layers or Git. Set `INTAKE_DB=/data/intake.sqlite` for
   production or `/data/staging.sqlite` for a disposable staging repo.
   The database is bound to its repository on first use. Never transfer
   staging invitations or jobs into production.
2. A fresh database optionally accepts `INTAKE_FIRST_KEY_SHA256`, the lowercase
   SHA-256 hex digest of a randomly generated workspace key (at least 32 random
   bytes, encoded as URL-safe text, hashed without a trailing newline).
   Keep the original private. The digest is ignored once any account exists,
   including a revoked one. Remove the variable after initial setup so a
   replacement volume will not reactivate the original key.
3. Production deploys automatically on a push to `main` after the CI checks
   succeed. Keep the GitHub environment `volunteer-production` restricted to
   the `main` branch. Store a Railway project token scoped to production as
   its `RAILWAY_TOKEN` secret. Keep the GitHub App private key sealed on
   Railway. Leave the native repository trigger off so only CI deploys.
   The job runs serially, skips superseded commits, compares the packaged
   files to the live release and waits for Railway and the public health
   endpoint. Ordinary draft merges appear in the live queue without a restart.
   The image includes only drafts needed by the cross-section proofs.

   For a manual recovery, deploy an audited commit from the repository root.
   The script exports
   a small bundle with a root Dockerfile and prints its temporary path.
   The image verifies the Linux x86-64 Lean archive and executes a proof
   before deployment. When changing `lean-toolchain`, update its checksum
   in `intake/Dockerfile` as well.

```sh
bundle=$(bash intake/bundle.sh HEAD)
railway up "$bundle" --path-as-root --project "$PROJECT_ID" --service volunteer --environment production
```

4. Route the service domain to `PORT` and check `/mode`. The entrypoint
   requires the volume, drops privileges and runs Waitress on `0.0.0.0`
   with the external scheme set to HTTPS. Keep preview local. Schedule volume
   backups before onboarding. Expect brief downtime when swapping a deployment
   with attached storage. The next successful main deployment reconciles any
   manual upload.
5. To issue more personal keys, open a private Railway SSH session on the
   service and run `gosu intake python -m intake invite` from `/app` as
   root (omit `gosu intake` if already running as intake). Run `rotate ID`
   or `revoke ID` in place of `invite` to manage access. Never share the
   publisher's PEM or a GitHub installation token with contributors.

### Opening the workspace to everyone

The default is key-only. On an HTTPS host, set `INTAKE_PUBLIC=1` to allow
public offers and separate browser sessions. Unset it and redeploy to return
to key-only access. The app sets a host-only Secure, HttpOnly, SameSite=Strict
cookie and verifies the Origin on guest writes. Sessions store only a digest
of the token. The publication confirmation, Lean checks and review still apply.

In public Railway mode an authenticated guest visit to the submission list
also sets an independent Secure, HttpOnly, SameSite=None count cookie.
Only `GET /reply-count` accepts it. The project Pages origin
(`https://matanpaul.github.io`) can read just `{"count":N}`. No cross-origin
access to submissions, reply content or writes is allowed. The count cookie
expires with the guest session and is revoked by **Forget this browser**.
Personal keys never enable it. The first upgrade treats replies already
present as read. Read receipts store message fingerprints separately from
the worker's job snapshots.

New sessions, offers, reservations and submissions have separate rolling
limits per network and across the service in [visitors.py](visitors.py).
Railway uses the edge's X-Real-IP header. Other deployments use REMOTE_ADDR.
SQLite stores a keyed network digest, grouping IPv6 addresses by /64.
Counters expire within 24 hours and are pruned on subsequent requests.
Shared networks may encounter a 429. Monitor queue sizes and latency.

### Deployment smoke checks

Check the following from outside the host. Substitute the real hostname.

```sh
base=https://volunteer.example.org
curl -fsS "$base/mode"                          # preview must be false
curl -sS -o /dev/null -w '%{http_code}\n' "$base/submissions"  # 401
```

In public mode, use a fresh browser with no key. Find a task and verify that
the Hebrew source loads. Stop before reserving it to avoid a public write.
Test actual publication and review on a disposable repository.
To take the service offline, stop the supervisor and disable the proxy
route. Keep the database and its matching checkout for recovery. A restart
resumes pending publications.

### Operating notes

- Browser keys and publisher credentials are independent. SQLite stores a
  digest of each workspace key. Protect the drafts, feedback, database and
  backups as private data. Agree on retention before onboarding volunteers.
- One unsubmitted assignment and up to five unfinished assignments per
  account. Limits are 20 claims per rolling day and 50 versions per assignment.
  A single worker checks only generated expressions in the existing restricted
  syntax. Each Lean process has a 45-second timeout.
- Offers use a 30-second cache. Claims and publication read fresh main and
  [live reservations](../tools/contribute.py). A public issue uses the existing
  seven-day format so the CLI sees it too. In-progress reviews remain reserved
  in this service. A competing external claim or a maintainer edit stops
  publication. Coordinate with the reviewer for those cases.
- Reviewers can comment on the PR or an individual draft and request changes.
  Up to 80 recent comments from owners, members and collaborators are shown
  as text. Viewing the list or a submission schedules an active review check
  if the last sync was at least 45 seconds ago. The visible client checks
  every 15 seconds during review and every two seconds while processing.
  Idle reviews are checked hourly. Corrected drafts
  update only the service branch via a non-forced fast-forward.
- Watch the service log for provider failures. Jobs back off and retry up to
  every 15 minutes. The service checks for a complete Git tree, matching
  sources and matching contributor tooling. Redeploy when those pins change.
  Back up SQLite consistently before upgrading. Restore the database together
  with its matching repository configuration.

## Verification

From the repository root run the focused suite against a local Lean installation.

```sh
python3 -m unittest discover -s tools -p 'test_intake*.py' -v
```

The normal CI discovery step includes these tests. GitHub responses are
simulated. To exercise the browser, start a fresh preview, install the existing
[Chrome test dependencies](../tools/browser/package.json) with `npm ci --prefix tools/browser`,
then run

```sh
NODE_PATH="$PWD/tools/browser/node_modules" node intake/tests/browser.cjs
```

The browser test uses loopback only. It checks Hebrew and English, five-section
selection, a rejected example, correction, status after reload and mobile layout.
