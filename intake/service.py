"""Small durable, single-worker intake queue. All edits are scoped to one account."""
from contextlib import contextmanager
import hashlib
import json
import logging
import re
import secrets
import sqlite3
import threading
import time
from collections import Counter

import contribute
from rule_drafts import template
from . import findings
from .github import Conflict
from .validation import canonical, check

FINAL = {"closed", "merged", "expired", "conflict", "previewed", "resolved", "approved"}
WORK = {"reserving", "queued", "publishing"}
REVIEW = {"in_review", "changes_requested"}
MAX_DRAFT = 32768


class Error(Exception):
    def __init__(self, status, message):
        self.status = status
        super().__init__(message)


def require(ok, message, status=400):
    if not ok:
        raise Error(status, message)


def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def current_replies(job):
    if job["state"] in WORK:
        return []
    return [note for note in job["feedback"] if note.get("current", True)]


def reply_keys(notes):
    # Worker timestamps change on every sync. Compare the actual messages, even
    # when an edit is beyond the preview, a message disappears or the 80th rolls off.
    return [token_hash(json.dumps([note.get(k) for k in ("at", "author", "key", "text")]))
            for note in notes]


def unread_indices(notes, seen):
    previous = Counter(json.loads(seen or "[]"))
    for index, key in enumerate(reply_keys(notes)):
        if previous[key]:
            previous[key] -= 1
        else:
            yield index


class Preview:
    """Local only. Cannot post reservations, create PRs or simulate approval."""
    demo = True

    def snapshot(self):
        return None, {p.stem for p in contribute.DRAFTS.glob("*.json")}, {}

    def reserve(self, job, title):
        return None, int(time.time()) + 7 * 86400


class Service:
    standalone = False

    def __init__(self, path, backend, *, queue=None, validator=check, now=time.time):
        self.path = path
        self.backend = backend
        self.queue = contribute.inventory() if queue is None else queue
        self.validator = validator
        self.now = now
        self.lock = threading.Lock()
        self.cache = None
        self.cache_lock = threading.Lock()
        with self.transaction() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS accounts(
                    id INTEGER PRIMARY KEY, digest TEXT UNIQUE, credit TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions(
                    digest TEXT PRIMARY KEY, owner INTEGER UNIQUE NOT NULL, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS jobs(
                    id TEXT PRIMARY KEY, owner INTEGER, state TEXT, due INTEGER, data TEXT);
                CREATE INDEX IF NOT EXISTS inbox ON jobs(owner, state);
                CREATE INDEX IF NOT EXISTS work ON jobs(due);
            """)
            # Keep receipts separate from worker-owned job snapshots. On upgrade,
            # don't announce the whole existing discussion as new.
            if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='reply_reads'").fetchone():
                db.execute("CREATE TABLE reply_reads(id TEXT PRIMARY KEY, seen TEXT NOT NULL)")
                for identifier, data in db.execute("SELECT id,data FROM jobs"):
                    keys = reply_keys(current_replies(json.loads(data)))
                    if keys:
                        db.execute("INSERT INTO reply_reads VALUES(?,?)", (identifier, json.dumps(keys)))

    def bind(self, repo, initial_digest=None):
        """Refuse a staging/production mix-up and allow one first invitation on an empty host."""
        if initial_digest and not re.fullmatch(r"[a-f0-9]{64}", initial_digest):
            raise ValueError("Initial invitation must be a SHA-256 digest")
        with self.transaction() as db:
            db.execute("CREATE TABLE IF NOT EXISTS binding (id INTEGER PRIMARY KEY, repo TEXT NOT NULL)")
            db.execute("INSERT OR IGNORE INTO binding VALUES (1, ?)", (repo,))
            if db.execute("SELECT repo FROM binding WHERE id=1").fetchone()[0] != repo:
                raise ValueError("Database belongs to another repository")
            if initial_digest:
                db.execute("INSERT INTO accounts(digest,credit) SELECT ?, '' "
                           "WHERE NOT EXISTS (SELECT 1 FROM accounts)", (initial_digest,))

    @contextmanager
    def transaction(self):
        db = sqlite3.connect(self.path, timeout=5)
        try:
            with db:
                db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    def invite(self, credit=""):
        if credit and not re.fullmatch(r"[a-zA-Z0-9א-ת][a-zA-Z0-9א-ת .'-]{0,59}", credit):
            raise ValueError("Use a short display name without links or markup")
        token = secrets.token_urlsafe(32)
        with self.transaction() as db:
            cursor = db.execute("INSERT INTO accounts(digest,credit) VALUES(?,?)", (token_hash(token), credit))
        return cursor.lastrowid, token

    def rotate(self, account, *, revoke=False):
        token = secrets.token_urlsafe(32)
        with self.transaction() as db:
            result = db.execute("UPDATE accounts SET digest=? WHERE id=?",
                                (None if revoke else token_hash(token), account))
            if result.rowcount != 1:
                raise ValueError("Unknown account number")
            db.execute("DELETE FROM sessions WHERE owner=?", (account,))
        return token if not revoke else None

    def auth(self, token):
        with self.transaction() as db:
            account = db.execute("SELECT id, credit FROM accounts WHERE digest=?",
                                 (token_hash(token),)).fetchone()
        require(account, "Enter a valid personal access key.", 401)
        return account

    def _save(self, db, job, delay=0):
        now = int(self.now())
        job["updated"] = now
        due = None if (job["state"] in FINAL and not job["attempts"]) or job["state"] == "claimed" or (
            job["state"] == "needs_changes" and not job["pr"]) else now + delay
        db.execute("INSERT OR REPLACE INTO jobs VALUES(?,?,?,?,?)",
                   (job["id"], job["owner"], job["state"], due, json.dumps(job)))

    @staticmethod
    def _submitted(job):
        return job["pr"] is not None

    def _expire(self, db):
        for data, in db.execute("SELECT data FROM jobs WHERE state IN ('claimed','needs_changes')").fetchall():
            job = json.loads(data)
            if not self._submitted(job) and job["expires"] <= self.now():
                job["state"] = "expired"
                self._save(db, job)

    def _find(self, db, owner, identifier):
        row = db.execute("SELECT data FROM jobs WHERE id=? AND owner=?", (identifier, owner)).fetchone()
        require(row, "Submission not found.", 404)
        return json.loads(row[0])

    def _held(self, db):
        marks = ",".join("?" for _ in FINAL)
        rows = db.execute(f"SELECT json_extract(data, '$.keys') FROM jobs WHERE state NOT IN ({marks})",
                          tuple(FINAL))
        return {key for (keys,) in rows for key in json.loads(keys)}

    def _sections(self, keys):
        return [dict(self.queue[key], key=key, draft=template(self.queue[key]),
                     display=contribute.batch_labels(self.queue, [key])) for key in keys if key in self.queue]

    def _public(self, job, *, full=True):
        fields = ("id", "title", "state", "keys", "version", "expires", "updated", "credit", "notice")
        if full:
            fields += ("drafts", "problems", "feedback")
        result = {k: job[k] for k in fields}
        if "finding" in job:
            result.update(kind="finding", findingId=job["finding"]["id"])
            if full:
                result.update(finding=job["finding"], report=job["report"])
        if full:
            result["sections"] = self._sections(job["keys"])
        return result

    def listing(self, account):
        with self.transaction() as db:
            self._expire(db)
            # A worker sync replaces the SQLite row, even when nothing changed.
            # Keep the list stable while someone is reading a reply.
            rows = db.execute("SELECT data,seen FROM jobs LEFT JOIN reply_reads USING(id) WHERE owner=? "
                              "ORDER BY json_extract(data, '$.created') DESC, id DESC", (account[0],))
            jobs = []
            for data, seen in rows.fetchall():
                job = json.loads(data)
                summary = self._public(job, full=False)
                if self._watching(job):
                    summary["refreshing"] = self._refresh(db, job)
                # Only show feedback for the current revision in the list. Full
                # comments, including prior rounds, stay on the individual submission.
                replies = current_replies(job)
                unseen = list(unread_indices(replies, seen))
                summary["unread"] = len(unseen)
                if replies:
                    last = replies[unseen[-1] if unseen else -1]
                    message = " ".join(last["text"].split())
                    summary["latestReply"] = dict(author=last.get("author", ""), count=len(replies),
                                                  text=message if len(message) <= 180 else message[:179] + "…")
                jobs.append(summary)
        return dict(submissions=jobs, credit=account[1], preview=self.backend.demo)

    def _watching(self, job, *, on_demand=False):
        if self.standalone or self.backend.demo:
            return False
        if "finding" in job:
            # A maintainer can reopen a GitHub issue. Sync closed reports only on demand.
            return job["state"] in {"in_review", "feedback"} or (
                on_demand and job["state"] in {"closed", "resolved"})
        return job["pr"] is not None and job["state"] not in FINAL | WORK

    def _refresh(self, db, job):
        now = int(self.now())
        if job["attempts"] or now - job["updated"] < 45:
            return False
        # Repeated browser polls must not move a pending check to the back of the queue.
        db.execute("UPDATE jobs SET due=min(coalesce(due, ?), ?) WHERE id=?", (now, now, job["id"]))
        return True

    def status(self, account, identifier):
        with self.transaction() as db:
            self._expire(db)
            job = self._find(db, account[0], identifier)
            refreshing = self._watching(job, on_demand=True) and self._refresh(db, job)
            row = db.execute("SELECT seen FROM reply_reads WHERE id=?", (identifier,)).fetchone()
            replies = current_replies(job)
            unseen = list(unread_indices(replies, row[0] if row else None))
        result = dict(self._public(job), refreshing=refreshing, unread=len(unseen))
        if unseen:
            result["unreadIndices"] = unseen
            result["receipt"] = token_hash(json.dumps(reply_keys(replies)))
        return result

    def mark_read(self, account, identifier, data):
        # A reply arriving between display and acknowledgement must stay unread.
        with self.transaction() as db:
            job = self._find(db, account[0], identifier)
            keys = reply_keys(current_replies(job))
            seen = json.dumps(keys)
            require(keys and data == {"receipt": token_hash(seen)}, "Replies changed.", 409)
            db.execute("INSERT OR REPLACE INTO reply_reads VALUES(?,?)", (identifier, seen))
        return {"unread": 0}

    def tasks(self, size):
        require(type(size) is int and size in contribute.SIZES, "Choose 1, 5 or 10 sections.")
        with self.cache_lock:
            if not self.cache or self.now() - self.cache[0] > 30:
                self.cache = (self.now(), self.backend.snapshot())
            _, existing, taken = self.cache[1]
        with self.transaction() as db:
            self._expire(db)
            existing = existing | self._held(db)
        try:
            keys = contribute.choose(self.queue, existing, taken, None, size)
        except ValueError as exc:
            raise Error(409, str(exc)) from exc
        return dict(keys=keys, sections=self._sections(keys), title=self._title(keys))

    def _title(self, keys):
        return self.queue[keys[0]]["title"] + " · §" + contribute.batch_labels(self.queue, keys)

    def claim(self, account, data):
        require(set(data) == {"keys", "publish"} and data["publish"] is True,
                "Confirm the public reservation of these sections.")
        keys = data["keys"]
        require(isinstance(keys, list) and len(keys) in contribute.SIZES
                and all(isinstance(k, str) and k in self.queue for k in keys)
                and keys in contribute.batches(self.queue, contribute.candidates(self.queue, set(), {}), len(keys)),
                "Select one complete assignment in source order.")
        with self.transaction() as db:
            self._expire(db)
            active = [json.loads(row[0]) for row in db.execute(
                "SELECT data,state FROM jobs WHERE owner=? AND json_extract(data,'$.finding') IS NULL",
                (account[0],)) if row[1] not in FINAL]
            for job in active:
                if keys == job["keys"]:
                    return self._public(job)
            require(len(active) < 5 and all(self._submitted(j) for j in active),
                    "Finish the current assignment before reserving another.", 409)
            require(not self._held(db).intersection(keys), "Already reserved. Pick another assignment.", 409)
            recent = db.execute("SELECT count(*) FROM jobs WHERE owner=? AND json_extract(data,'$.finding') IS NULL "
                                "AND json_extract(data,'$.created')>?",
                                (account[0], int(self.now()) - 86400)).fetchone()[0]
            require(recent < 20, "Daily assignment limit reached.", 429)
            now = int(self.now())
            job = dict(id=secrets.token_hex(16), keys=keys, owner=account[0], title=self._title(keys),
                       credit="", version=0, state="reserving", issue=None, head=None, pr=None,
                       feedback=[], problems={}, drafts={}, created=now, expires=now + 7 * 86400,
                       attempts=0, notice="")
            self._save(db, job)
        return self._public(job)

    def finding(self, key):
        record = findings.catalog().get(key) if isinstance(key, str) else None
        require(record, "This finding is unavailable. Reopen it from the findings page.", 404)
        return record

    def report(self, account, data, identifier=None):
        require(data.get("publish") is True, "Confirm publication of this report.")
        fields = {"report", "publish", "version"} if identifier else {"report", "publish", "finding"}
        if not identifier and "credit" in data:
            fields.update({"credit", "creditConsent"})
            require(data.get("creditConsent") is True and isinstance(data["credit"], str)
                    and re.fullmatch(r"[a-zA-Z0-9א-ת][a-zA-Z0-9א-ת .'-]{0,59}", data["credit"]),
                    "Use a short display name without links or markup.")
        report = data.get("report")
        require(set(data) == fields and isinstance(report, dict) and set(report) == {"text", "source"},
                "Include your observations and the source.")
        for field, limit in (("text", 3000), ("source", 600)):
            value = report[field]
            require(isinstance(value, str) and 5 <= len(value.strip()) <= limit and len(value) <= limit
                    and not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]", value),
                    "Check your observations and source. Use at least five characters in each.")
            report[field] = value.strip()

        now = int(self.now())
        record = None if identifier else self.finding(data["finding"])
        with self.transaction() as db:
            if identifier:
                job = self._find(db, account[0], identifier)
                require("finding" in job, "Expected a finding report.")
                version = data["version"]
                require(type(version) is int and version > 0, "Supply a revision number.")
                if report == job["report"] and version in (job["version"], job["version"] - 1):
                    return self._public(job)
                require(version == job["version"], "This copy is stale. Reload before editing.", 409)
                require(job["state"] in ("in_review", "feedback"), "This report cannot be edited.", 409)
                require(version < 20, "Revision limit reached. Contact a maintainer.", 429)
            else:
                # One report per browser account and evidence ID, including retries after a lost reply.
                row = db.execute("SELECT data FROM jobs WHERE owner=? AND json_extract(data, '$.finding.id')=?",
                                 (account[0], record["id"])).fetchone()
                if row:
                    job = json.loads(row[0])
                    require(job["report"] == report and job["credit"] == data.get("credit", ""),
                            "You already submitted this finding. Reopen it in My submissions.", 409)
                    return self._public(job)
                recent = db.execute("SELECT count(*) FROM jobs WHERE owner=? AND json_extract(data,'$.finding.id') "
                                    "IS NOT NULL AND json_extract(data,'$.created')>?",
                                    (account[0], now - 86400)).fetchone()[0]
                require(recent < 20, "Daily report limit reached.", 429)
                context = record["row"].get("section") or record["row"].get("cited_section")
                title = record["title"] + (f" · §{context}" if context else "")
                job = dict(id=secrets.token_hex(16), owner=account[0], created=now, finding=record,
                           title=f"{title} · #{record['line']}", keys=[],
                           credit=data.get("credit", ""), version=0, issue=None, pr=None, expires=None,
                           feedback=[], problems={}, drafts={})
            job.update(report=report, version=job["version"]+1, state="publishing", notice="", attempts=0)
            self._save(db, job)
        return self._public(job)

    def submit(self, account, identifier, data, *, patch=False):
        if patch and "report" in data:
            return self.report(account, data, identifier)
        require(set(data) <= {"version", "drafts", "publish", "credit"} and data.get("publish") is True,
                "Confirm publication of the checked drafts.")
        version, drafts = data.get("version"), data.get("drafts")
        require(type(version) is int and version >= 0 and isinstance(drafts, dict) and drafts,
                "Supply the current version and a draft object keyed by section.")
        require(type(data.get("credit", False)) is bool, "Credit must be true or false.")
        with self.transaction() as db:
            self._expire(db)
            job = self._find(db, account[0], identifier)
            require("finding" not in job, "Expected a section assignment.")
            keys = set(job["keys"])
            require(drafts.keys() <= keys and (patch or drafts.keys() == keys),
                    "Submit exactly your assigned keys, or patch only corrected sections.")
            require(not patch or job["version"], "Submit the full assignment first.", 409)
            for key, record in drafts.items():
                require(isinstance(record, dict), f"{key} must be a draft object.")
                require(len(canonical(record).encode()) <= MAX_DRAFT, f"{key} exceeds 32 KiB.", 413)
            combined = {**job["drafts"], **drafts}
            # A repeated request after a lost response must never publish twice.
            if canonical(combined) == canonical(job["drafts"]) and version in (job["version"], job["version"] - 1):
                return self._public(job)
            require(version == job["version"], "This copy is stale. Reload before editing.", 409)
            require(job["state"] in {"claimed", "needs_changes"} | REVIEW,
                    "This submission cannot be edited in its current state.", 409)
            require(job["version"] < 50, "Revision limit reached. Contact a maintainer.", 429)
            if not self._submitted(job):
                job["credit"] = account[1] if data.get("credit") else ""
            job.update(drafts=combined, version=version+1, state="queued",
                       problems={}, notice="", attempts=0)
            self._save(db, job)
        return self._public(job)

    def _step(self, job):
        state = job["state"]
        if "finding" in job:
            if self.backend.demo:
                job["state"] = "previewed"
            else:
                job["issue"], job["state"], job["feedback"] = self.backend.finding_review(job)
        elif state in WORK and not job["pr"] and job["expires"] <= self.now():
            job["state"] = "expired"
        elif state in WORK and any(k not in self.queue for k in job["keys"]):
            raise Conflict("Source revision changed. Please choose another assignment.")
        elif state == "reserving":
            if self.backend.demo and self.backend.snapshot()[1].intersection(job["keys"]):
                raise Conflict("A section has already landed. Pick another assignment.")
            number, expires = self.backend.reserve(job, job["title"])
            job.update(state="claimed", issue=number, expires=expires)
        elif state == "queued":
            problems = self.validator(self.queue, job["drafts"])
            job.update(problems=problems, state="needs_changes" if problems else
                       "previewed" if self.backend.demo else "publishing")
        elif state == "publishing":
            if any(job["drafts"][k]["source"] != self.queue[k]["source"] for k in job["keys"]):
                raise Conflict("The source text changed during validation. Please check the new version.")
            number, head = self.backend.publish(job, job["title"])
            job.update(state="in_review", pr=number, head=head, expires=None)
            # Keep earlier guidance readable without attributing it to this revision.
            job["feedback"] = [dict(note, current=False) for note in job["feedback"]]
        else:
            status, feedback = self.backend.review(job)
            if state == "needs_changes" and status in REVIEW:
                status = state
            job.update(state=status, feedback=feedback)

    def work(self):
        """One durable transition. On restart the same step is safe to repeat."""
        with self.lock:
            with self.transaction() as db:
                row = db.execute("SELECT data, state, id FROM jobs WHERE due <= ? ORDER BY due, rowid LIMIT 1",
                                 (int(self.now()),)).fetchone()
                if not row:
                    return False
                data, state, identifier = row
                if self.standalone and state not in WORK:
                    # Discard stale refreshes without rewriting a local decision or its timestamp.
                    db.execute("UPDATE jobs SET due=NULL WHERE id=?", (identifier,))
                    return True
            job = json.loads(data)
            prior = job["state"]
            try:
                self._step(job)
                job.update(attempts=0, notice="")
                # Check idle submissions hourly. Opening one brings its next check forward.
                refresh = prior == "publishing" and job["state"] == "in_review" and job["feedback"]
                delay = 0 if job["state"] in WORK or refresh else 3600
            except Conflict as exc:
                job.update(state="conflict", notice=str(exc))
                delay = 0
            except Exception as exc:
                # Never log headers, tokens, draft contents or provider error bodies.
                logging.warning("Job %s / %s failed (%s)", job["id"], prior, type(exc).__name__)
                job["attempts"] += 1
                job["notice"] = "Service temporarily unavailable. Your work is saved. Retrying automatically."
                delay = min(900, 10 * 2 ** min(7, job["attempts"] - 1))
            with self.transaction() as db:
                current = self._find(db, job["owner"], job["id"])
                if current["state"] == prior and current["version"] == job["version"]:
                    self._save(db, job, delay)
            return True
