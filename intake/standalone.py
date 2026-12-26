"""Single-host review and publication, with SQLite as the authority."""
import json
import time

import contribute
import review_drafts
from rule_drafts import unique_fields
from . import ROOT
from .github import Conflict
from .service import Error, MAX_DRAFT, Service, WORK, require
from .validation import canonical, check


class Inventory:
    demo = False

    def __init__(self):
        self.existing = {p.stem for p in contribute.DRAFTS.glob("*.json")}

    def snapshot(self):
        return None, self.existing, {}


class Standalone(Service):
    standalone = True

    def __init__(self, path, *, queue=None, now=time.time):
        super().__init__(path, Inventory(), queue=queue, now=now)
        self.bind("standalone")
        self.cases = review_drafts.load_cases(self.queue)
        self.pin = (ROOT / "lean-toolchain").read_text().strip()
        with self.transaction() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS reviewers(owner INTEGER PRIMARY KEY);
                CREATE TABLE IF NOT EXISTS revisions(
                    id TEXT, version INTEGER, data TEXT NOT NULL, PRIMARY KEY(id, version));
                CREATE TABLE IF NOT EXISTS decisions(
                    id TEXT, version INTEGER, reviewer INTEGER, action TEXT, comment TEXT,
                    decided INTEGER, PRIMARY KEY(id, version));
                CREATE TABLE IF NOT EXISTS rules(
                    key TEXT PRIMARY KEY, id TEXT NOT NULL, version INTEGER NOT NULL);
                CREATE INDEX IF NOT EXISTS review_queue ON jobs(state, id);
            """)
        # Older workers could reopen a decided revision. Never carry a decision
        # forward to a contributor's subsequent edit.
        with self.transaction() as db:
            reopened = db.execute("""
                SELECT data, action, decided FROM jobs JOIN decisions USING(id)
                WHERE state='in_review' AND version=json_extract(data, '$.version')
            """).fetchall()
            for data, action, decided in reopened:
                job = json.loads(data)
                job.update(state=self._decision_state(job, action), updated=decided)
                db.execute("UPDATE jobs SET state=?, due=NULL, data=? WHERE id=?",
                           (job["state"], json.dumps(job), job["id"]))

    @staticmethod
    def _decision_state(job, action):
        finding = "finding" in job
        return {"approve": "resolved" if finding else "approved", "reject": "closed",
                "request_changes": "feedback" if finding else "changes_requested"}[action]

    def invite_reviewer(self, credit):
        owner, token = self.invite(credit)
        with self.transaction() as db:
            db.execute("INSERT INTO reviewers VALUES(?)", (owner,))
        return owner, token

    @staticmethod
    def _submitted(job):
        return job["expires"] is None

    def _held(self, db):
        return (super()._held(db) | self.backend.existing |
                {key for key, in db.execute("SELECT key FROM rules")})

    def _save(self, db, job, delay=0):
        if job["state"] in {"queued", "publishing"}:
            for key in ("lean", "toolchain", "reviewChecks"):
                job.pop(key, None)
            for note in job["feedback"]:
                note["current"] = False
        super()._save(db, job, delay)
        if job["state"] not in WORK:
            db.execute("UPDATE jobs SET due=NULL WHERE id=?", (job["id"],))
        # Persist the result of each completed check alongside the exact input.
        # A subsequent correction can never replace that revision.
        if job["state"] in {"in_review", "needs_changes", "conflict", "expired"} and job["version"]:
            db.execute("INSERT OR IGNORE INTO revisions VALUES(?,?,?)",
                       (job["id"], job["version"], json.dumps(job)))

    def _public(self, job, *, full=True):
        result = super()._public(job, full=full)
        if full:
            for key in ("lean", "toolchain", "reviewChecks"):
                if key in job:
                    result[key] = job[key]
        return result

    def _check_sources(self, job, *, checked=False):
        for key in job["keys"]:
            if key in self.backend.existing or key not in self.queue or (
                    checked and job["drafts"][key]["source"] != self.queue[key]["source"]):
                raise Conflict("Section unavailable or source changed. Choose a new assignment.")

    def _step(self, job):
        if "finding" not in job:
            if job["expires"] is not None and job["expires"] <= self.now():
                job["state"] = "expired"
                return
            self._check_sources(job)
            if job["state"] == "reserving":
                job["state"] = "claimed"
                return
            artifacts = {}
            problems = check(self.queue, job["drafts"], artifacts=artifacts)
            if not problems:
                raw = ((k, canonical(v).encode()) for k, v in job["drafts"].items())
                checks = {}
                for row in review_drafts.inspect(raw, self.queue, self.cases):
                    key = row["key"]
                    checks[key] = row["findings"]
                    for issue in row["findings"]:
                        if issue["level"] == "error":
                            problems.setdefault(key, []).append(issue["message"])
                job["reviewChecks"] = checks
            if problems:
                job.update(state="needs_changes", problems=problems)
                return
            job.update(lean=artifacts, toolchain=self.pin)
        job.update(state="in_review", expires=None)

    @staticmethod
    def _reviewer(db, account):
        require(db.execute("SELECT 1 FROM reviewers WHERE owner=?", (account[0],)).fetchone(),
                "Reviewer access required.", 403)

    def inbox(self, account, after):
        with self.transaction() as db:
            self._reviewer(db, account)
            rows = db.execute("SELECT data FROM jobs WHERE state='in_review' AND id>? ORDER BY id LIMIT 50",
                              (after,))
            return {"submissions": [self._public(json.loads(data), full=False) for data, in rows]}

    def review(self, account, identifier, decision=None):
        with self.transaction() as db:
            self._reviewer(db, account)
            row = db.execute("SELECT data FROM jobs WHERE id=?", (identifier,)).fetchone()
            require(row, "Submission not found.", 404)
            job = json.loads(row[0])
            if decision is None:
                return self._public(job)
            action, version = decision.get("action"), decision.get("version")
            comment = decision.get("comment", "")
            require(set(decision) <= {"action", "version", "comment"} and
                    action in ("approve", "request_changes", "reject") and type(version) is int and
                    isinstance(comment, str) and len(comment) <= 3000 and
                    (action == "approve" or comment.strip()), "Check action, version and feedback.")
            require(account[0] != job["owner"], "Cannot review your own submission.", 403)
            require(job["state"] == "in_review" and version == job["version"],
                    "Review has changed. Reload the submission.", 409)
            now = int(self.now())
            if action == "approve" and "finding" not in job:
                try:
                    self._check_sources(job, checked=True)
                except Conflict as exc:
                    raise Error(409, str(exc)) from exc
                require(job["toolchain"] == self.pin, "Toolchain changed. Request a revision.", 409)
                db.executemany("INSERT INTO rules VALUES(?,?,?)",
                               [(key, identifier, version) for key in job["keys"]])
            db.execute("INSERT INTO decisions VALUES(?,?,?,?,?,?)",
                       (identifier, version, account[0], action, comment, now))
            if comment:
                job["feedback"].append(dict(author=account[1] or "Reviewer", text=comment, at=now,
                                            version=version, current=True))
            job["state"] = self._decision_state(job, action)
            self._save(db, job)
            return self._public(job)

    def revision(self, account, identifier, version):
        with self.transaction() as db:
            row = db.execute("SELECT data FROM revisions WHERE id=? AND version=?",
                             (identifier, version)).fetchone()
            require(row, "Revision not found.", 404)
            job = json.loads(row[0])
            if account[0] != job["owner"]:
                self._reviewer(db, account)
            result = self._public(job)
            decision = db.execute("SELECT action, comment, decided FROM decisions WHERE id=? AND version=?",
                                  (identifier, version)).fetchone()
            if decision:
                result["decision"] = dict(zip(("action", "comment", "at"), decision))
            return result

    def catalog(self, collection, key, after):
        if collection != "rules":
            inventory = self.queue if collection == "sources" else self.backend.existing
            if key is None:
                return {"keys": sorted(k for k in inventory if k > after)[:100]}
            require(key in inventory, "Section not found.", 404)
            if collection == "sources":
                revision = key[1:].split("L")[0]
                text = (contribute.SOURCES / (revision + ".txt")).read_text(encoding="utf-8")
                return dict(section=self._sections([key])[0], text=text)
            # Apply the byte limit to LF text even in a Windows checkout.
            raw = (contribute.DRAFTS / (key + ".json")).read_text(encoding="utf-8")
            require(len(raw.encode()) <= MAX_DRAFT, "Oversized baseline draft.", 413)
            return dict(key=key, draft=json.loads(raw, object_pairs_hook=unique_fields))
        with self.transaction() as db:
            if key is None:
                rows = db.execute("SELECT key FROM rules WHERE key>? ORDER BY key LIMIT 100", (after,))
                return {"keys": [key for key, in rows]}
            row = db.execute("""
                SELECT data, decided FROM rules JOIN revisions USING(id,version)
                JOIN decisions USING(id,version) WHERE key=?""", (key,)).fetchone()
            require(row, "Approved rule not found.", 404)
            job = json.loads(row[0])
            return dict(key=key, version=job["version"], draft=job["drafts"][key],
                        lean=job["lean"][key], toolchain=job["toolchain"],
                        approvedAt=row[1], credit=job["credit"])
