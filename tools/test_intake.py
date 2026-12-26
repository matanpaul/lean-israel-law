import copy
import io
import json
import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from importlib.util import find_spec
from pathlib import Path
from unittest.mock import Mock

from intake import findings
from intake.github import Conflict
from intake.service import Error, Preview, Service
from intake.validation import check
from intake.web import Application
import contribute


def valid(section):
    return dict(section["draft"], quote=section["text"][:40], effect="Fictional test outcome",
                limits="Synthetic condition for tests only.", facts={"flag": "Bool", "days": "Nat"},
                when="flag and days <= 14", requires="days < 15",
                examples=[dict(input=dict(flag=True, days=d), supports=d <= 14) for d in (14, 15)])


class Backend(Preview):
    demo = False

    def __init__(self):
        self.reserved = False
        self.published = []
        self.review_state = "in_review"

    def reserve(self, job, title):
        if self.reserved:
            raise Conflict("Someone else claimed this section.")
        self.reserved = True
        return 24, 1000 + 7 * 86400

    def publish(self, job, title):
        self.published.append(job)
        return 66, f"head-{job['version']}"

    def review(self, job):
        return self.review_state, [dict(author="tester", key="", text="Please check day zero.")]


class IntakeRequests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.queue = contribute.inventory()

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "state.sqlite"
        self.now = 1000
        self.backend = Backend()
        self.service = Service(self.path, self.backend, queue=self.queue, now=lambda: self.now)
        self.number, self.token = self.service.invite("Volunteer")
        self.owner = self.service.auth(self.token)
        self.other = self.service.auth(self.service.invite()[1])
        self.app = Application(self.service)

    def request(self, method, path, data=None, *, token=None, origin="", query="", guest=False,
                cookie="", ip="192.0.2.1", site="same-origin"):
        body = (data if isinstance(data, bytes) else json.dumps(data).encode())
        env = {"PATH_INFO": path, "REQUEST_METHOD": method, "QUERY_STRING": query,
               "HTTP_ORIGIN": origin, "HTTP_HOST": "intake.test", "wsgi.url_scheme": "https",
               "wsgi.input": io.BytesIO(body), "CONTENT_TYPE": "application/json",
               "CONTENT_LENGTH": str(len(body)), "HTTP_AUTHORIZATION": "Bearer " +
               (token if token is not None else self.token)}
        if guest:
            del env["HTTP_AUTHORIZATION"]
        env.update(HTTP_COOKIE=cookie, HTTP_X_REAL_IP=ip, HTTP_SEC_FETCH_SITE=site)
        result = []
        response = self.app(env, lambda status, headers: result.append((int(status[:3]), dict(headers))))
        self.assertEqual(result[0][1]["Cache-Control"], "no-store")
        self.headers = result[0][1]
        return result[0][0], json.loads(response[0])

    def browser(self, method, path, data=None, *, origin="https://intake.test", **kw):
        return self.request(method, path, data, origin=origin, guest=True, **kw)

    def start_session(self, **kw):
        self.assertEqual(self.browser("POST", "/session", {}, **kw), (200, {"session": True}))
        value = self.headers["Set-Cookie"]
        for attr in ("__Host-volunteer=", "HttpOnly", "Secure", "Path=/", "SameSite=Strict"):
            self.assertIn(attr, value)
        return value.split(";")[0]


class TestIntake(IntakeRequests):
    def test_public_browsing_and_private_guest_history(self):
        self.assertEqual(self.browser("GET", "/tasks")[0], 401)
        self.assertEqual(self.browser("POST", "/session", {})[0], 401)
        self.app = Application(self.service, public=True, railway=True)
        self.assertEqual(self.browser("GET", "/mode")[1], dict(public=True, session=False, preview=False))
        status, offer = self.browser("GET", "/tasks", query="size=5")
        self.assertEqual((status, len(offer["keys"])), (200, 5))
        self.assertNotIn("Set-Cookie", self.headers)
        body = dict(keys=offer["keys"], publish=True)
        self.assertEqual(self.browser("POST", "/claim", body)[0], 401)
        self.assertEqual(self.browser("GET", "/submissions")[0], 401)
        a, b = self.start_session(), self.start_session()
        self.assertNotEqual(a, b)
        self.assertEqual(self.browser("POST", "/session", {}, cookie=a)[0], 200)
        self.assertNotIn("Set-Cookie", self.headers)
        self.assertTrue(self.browser("GET", "/mode", cookie=a)[1]["session"])
        self.assertEqual(self.browser("POST", "/claim", dict(keys=offer["keys"]), cookie=a)[0], 400)
        status, job = self.browser("POST", "/claim", body, cookie=a)
        self.assertEqual(status, 202)
        self.service.work()
        path = "/submissions/" + job["id"]
        self.assertEqual(self.browser("GET", path, cookie=b)[0], 404)
        self.assertEqual(self.browser("GET", "/submissions", cookie=b)[1]["submissions"], [])
        self.assertEqual(self.request("GET", path, cookie=a)[0], 404)  # bearer takes precedence
        self.assertEqual(self.request("GET", path, token=a.split("=")[1])[0], 401)
        self.assertEqual(self.browser("GET", path, cookie="__Host-volunteer=" + self.token)[0], 401)
        drafts = {s["key"]: valid(s) for s in job["sections"]}
        first = dict(id=job["id"], drafts=drafts, version=0, publish=True)
        self.assertEqual(self.browser("POST", "/submit", first, cookie=b)[0], 404)
        self.assertEqual(self.browser("POST", "/submit", first, cookie=a)[0], 202)
        self.service.work()
        self.service.work()
        self.app = Application(Service(self.path, self.backend, queue=self.queue, now=lambda: self.now),
                               public=True, railway=True)
        self.assertEqual(self.browser("GET", path, cookie=a)[1]["state"], "in_review")
        self.assertEqual(self.browser("PATCH", path, dict(version=1, drafts=drafts, publish=True),
                                      cookie=b)[0], 404)
        self.assertEqual(self.browser("DELETE", "/session", {}, cookie=a)[0], 200)
        self.assertIn("Max-Age=0", self.headers["Set-Cookie"])
        self.assertEqual(self.browser("GET", path, cookie=a)[0], 401)
        self.assertEqual(self.browser("GET", "/submissions", cookie=b)[0], 200)
        self.now += 90 * 86400
        self.assertEqual(self.browser("GET", "/submissions", cookie=b)[0], 401)
        self.assertEqual(self.request("GET", "/submissions")[0], 200)

    def test_public_sessions_require_origin_and_limit_abuse_across_restarts(self):
        self.app = Application(self.service, public=True, railway=True)
        for origin in ("", "null", "https://somewhere.test", "http://intake.test"):
            self.assertEqual(self.browser("POST", "/session", {}, origin=origin)[0], 403)
        self.assertEqual(self.browser("POST", "/session", {}, site="cross-site")[0], 403)
        first = self.start_session()
        self.assertEqual(self.browser("POST", "/claim", {}, cookie=first, origin="")[0], 403)
        self.assertEqual(self.browser("DELETE", "/session", {}, cookie=first, origin="")[0], 403)
        for n in range(6):
            self.assertEqual(self.browser("POST", "/claim", {}, cookie=self.start_session())[0], 400)
        self.app = Application(self.service, public=True, railway=True)
        self.assertEqual(self.browser("POST", "/claim", {}, cookie=first)[0], 429)
        self.start_session()
        self.assertEqual(self.browser("POST", "/session", {})[0], 429)
        self.start_session(ip="192.0.2.2")
        self.now += 601
        self.start_session()
        for n in range(8):
            self.start_session(ip=f"2001:db8::{n}")
        self.assertEqual(self.browser("POST", "/session", {}, ip="2001:db8::f")[0], 429)
        self.assertNotIn(b"192.0.2.1", self.path.read_bytes())
        self.assertNotIn(first.split("=")[1].encode(), self.path.read_bytes())

    def report(self):
        key = next(k for k, f in findings.catalog().items() if f["type"] == "duplicates")
        return dict(finding=key, publish=True, report=dict(text="בדקתי את הנוסח", source="דוגמה לבדיקה בלבד"))

    def test_badge_counts_only_and_review_receipts_are_private(self):
        self.app = Application(self.service, public=True, railway=True)
        pages = "https://matanpaul.github.io"
        a, b = self.start_session(), self.start_session()
        self.browser("GET", "/submissions", cookie=a)
        value = self.headers["Set-Cookie"]
        for attr in ("__Host-volunteer-count=", "HttpOnly", "Secure", "SameSite=None", "Path=/"):
            self.assertIn(attr, value)
        badge = value.split(";")[0]
        self.assertNotIn(badge.split("=")[1].encode(), self.path.read_bytes())
        self.browser("GET", "/submissions", cookie=a+"; "+badge)
        self.assertNotIn("Set-Cookie", self.headers)
        self.assertEqual(self.browser("GET", "/submissions", cookie=badge)[0], 401)
        self.assertEqual(self.browser("GET", "/submissions", cookie=a, origin=pages)[0], 403)
        self.assertNotIn("Access-Control-Allow-Origin", self.headers)
        for origin in ("", "null", "https://elsewhere.github.io", pages+".test"):
            self.assertEqual(self.browser("GET", "/reply-count", cookie=badge, origin=origin)[0], 403)
            self.assertNotIn("Access-Control-Allow-Origin", self.headers)
        self.assertEqual(self.request("GET", "/reply-count", origin=pages)[0], 403)

        def count(cookie):
            result = self.browser("GET", "/reply-count", cookie=cookie, origin=pages, site="cross-site")
            self.assertEqual(self.headers["Access-Control-Allow-Origin"], pages)
            self.assertEqual(self.headers["Access-Control-Allow-Credentials"], "true")
            self.assertNotIn("Set-Cookie", self.headers)
            return result

        self.assertEqual(count(badge), (200, {"count":0}))
        self.browser("POST", "/findings", self.report(), cookie=a)
        url = self.headers["Location"]
        notes = [dict(text="Old guidance", current=False), dict(text="One", current=True)]
        self.backend.finding_review = Mock(return_value=(41, "feedback", notes))
        self.assertTrue(self.service.work())
        self.assertEqual(count(badge), (200, {"count":1}))
        for cookie in ("", a, b, badge+"; "+badge):
            self.assertEqual(count(cookie), (200, {"count":0}))
        get = lambda: self.browser("GET", url, cookie=a)[1]
        receipt = {"receipt":get()["receipt"]}
        self.assertEqual(get()["unread"], 1)
        self.assertEqual(self.browser("POST", url+"/read", receipt, cookie=b)[0], 404)
        self.assertEqual(self.browser("POST", url+"/read", receipt, cookie=badge)[0], 401)
        self.assertEqual(self.browser("POST", url+"/read", receipt, cookie=a, origin=pages)[0], 403)
        self.now += 46
        self.assertEqual(count(badge), (200, {"count":1}))
        notes.append(dict(text="Two", current=True))
        self.assertTrue(self.service.work())
        self.assertEqual(self.browser("POST", url+"/read", receipt, cookie=a)[0], 409)
        self.assertEqual(count(badge), (200, {"count":2}))
        receipt = {"receipt":get()["receipt"]}
        # Reading replies never spends the public submission budget.
        for _ in range(21):
            self.assertEqual(self.browser("POST", url+"/read", receipt, cookie=a), (200, {"unread":0}))
        self.assertNotIn("receipt", get())
        self.assertEqual(count(badge), (200, {"count":0}))
        self.now += 46
        notes.pop()
        notes.append(dict(text="Replacement", current=True))
        self.backend.finding_review.return_value = (41, "closed", notes)
        self.assertEqual(count(badge), (200, {"count":0}))
        self.assertTrue(self.service.work())
        self.assertEqual(count(badge), (200, {"count":1}))
        self.assertEqual(self.browser("DELETE", "/session", {}, cookie=a)[0], 200)
        self.assertEqual(count(badge), (200, {"count":0}))

    def test_existing_replies_start_read_and_new_ones_survive_restart(self):
        self.service.validator = lambda *_: {}
        self.submit(self.reserve())
        self.service.work()
        self.service.work()
        self.now += 46
        self.assertTrue(self.status()["refreshing"])
        self.service.work()
        self.assertEqual(self.status()["unread"], 1)
        # Emulate a database created before reply receipts were added.
        with self.service.transaction() as db:
            db.execute("DROP TABLE reply_reads")
        def restart():
            return Service(self.path, self.backend, queue=self.queue, now=lambda: self.now)
        self.assertEqual(restart().status(self.owner, self.id)["unread"], 0)
        self.now += 46
        self.assertTrue(self.status()["refreshing"])
        previous = self.status()["feedback"]
        self.backend.review = Mock(return_value=("in_review", previous + [{"text":"Another reply"}]))
        self.service.work()
        self.assertEqual(restart().listing(self.owner)["submissions"][0]["unread"], 1)
        data = {"receipt":self.status()["receipt"]}
        self.assertEqual(self.request("POST", self.url+"/read", data)[0], 200)
        self.assertEqual(restart().status(self.owner, self.id)["unread"], 0)

    def test_guest_finding_lifecycle_and_section_history(self):
        self.app = Application(self.service, public=True)
        data = self.report()
        path = "/findings/" + data["finding"]
        self.assertEqual(self.browser("GET", path)[1]["type"], "duplicates")
        self.assertNotIn("Set-Cookie", self.headers)
        self.assertEqual(self.browser("POST", "/findings", data)[0], 401)
        a, b = self.start_session(), self.start_session()
        self.assertEqual(self.browser("POST", "/findings", data, cookie=a, origin="")[0], 403)
        self.assertEqual(self.browser("POST", "/findings", data, cookie=a, site="cross-site")[0], 403)
        status, job = self.browser("POST", "/findings", data, cookie=a)
        url = self.headers["Location"]
        self.assertEqual((status, job["kind"], job["state"]), (202, "finding", "publishing"))
        self.assertEqual(self.browser("POST", "/findings", data, cookie=a)[1]["id"], job["id"])
        self.assertEqual(self.browser("GET", url, cookie=b)[0], 404)
        self.assertEqual(self.browser("GET", "/submissions", cookie=b)[1]["submissions"], [])
        update = dict(report=dict(data["report"], text="תיקון של הדיווח"), publish=True, version=1)
        self.assertEqual(self.browser("PATCH", url, update, cookie=b)[0], 404)
        self.assertEqual(self.browser("PATCH", url, update, cookie=a)[0], 409)
        self.assertEqual(self.browser("PATCH", url, dict(drafts={"id":{}}, publish=True, version=1), cookie=a)[0], 400)
        self.backend.finding_review = Mock(return_value=(41, "in_review", []))
        self.assertTrue(self.service.work())
        self.assertFalse(self.backend.published or self.backend.reserved)
        self.now += 46
        summary = self.browser("GET", "/submissions", cookie=a)[1]["submissions"][0]
        self.assertTrue(summary["refreshing"])
        self.assertEqual(summary["findingId"], data["finding"])
        self.assertNotIn("report", summary)
        self.backend.finding_review.return_value = (41, "feedback", [{"text":"Please clarify"}])
        self.assertTrue(self.service.work())
        get = lambda: self.browser("GET", url, cookie=a)[1]
        self.assertEqual(get()["feedback"][0]["text"], "Please clarify")
        listing = lambda: self.browser("GET", "/submissions", cookie=a)[1]["submissions"][0]
        self.assertEqual(listing()["latestReply"]["text"], "Please clarify")
        self.assertNotIn("feedback", listing())
        self.assertEqual(self.browser("GET", "/submissions", cookie=b)[1]["submissions"], [])
        self.now += 45
        self.assertTrue(listing()["refreshing"])
        replies = [dict(text="old", current=False), dict(text="Please clarify", current=True),
                   dict(text="new\n" + "x" * 300, current=True, author="reviewer")]
        self.backend.finding_review.return_value = (41, "feedback", replies)
        self.assertTrue(self.service.work())
        self.assertEqual(listing()["latestReply"], dict(author="reviewer", count=2, text="new " + "x"*175 + "…"))
        self.assertEqual(len(get()["feedback"][-1]["text"]), 304)
        for _ in range(2):
            self.assertEqual(self.browser("PATCH", url, update, cookie=a)[1]["version"], 2)
        self.assertNotIn("latestReply", listing())
        self.assertEqual(self.browser("PATCH", url, dict(update,report=data["report"]), cookie=a)[0], 409)
        self.backend.finding_review.return_value = (41, "resolved", [dict(text="previous", current=False)])
        self.service.work()
        self.assertEqual(get()["state"], "resolved")
        self.now += 46
        self.assertNotIn("latestReply", listing())
        self.assertNotIn("refreshing", listing())
        self.assertFalse(self.service.work())
        self.assertTrue(get()["refreshing"])
        self.backend.finding_review.return_value = (41, "in_review", [])
        self.service.work()
        self.assertEqual(get()["state"], "in_review")
        keys = self.service.tasks(1)["keys"]
        self.assertEqual(self.browser("POST", "/claim", dict(keys=keys,publish=True), cookie=a)[0], 202)
        self.assertEqual(len(self.browser("GET", "/submissions", cookie=a)[1]["submissions"]), 2)
        self.assertEqual(self.browser("DELETE", "/session", {}, cookie=a)[0], 200)
        self.assertEqual(self.browser("GET", url, cookie=a)[0], 401)

    def test_finding_validation_limits_and_preview(self):
        data = self.report()
        for change in ({"finding":"a"*64}, {"finding":[]}, {"publish":1}, {"publish":False},
                       {"credit":"Guest"}, {"creditConsent":True}, {"credit":"@org", "creditConsent":True},
                       {"issue":42}, {"report":[]}, {"report":dict(data["report"], extra="no")},
                       *({"report":dict(data["report"],text=t)} for t in
                         (True, "    ", "a"*3001, "test\x00message", "mismatch\u202e"))):
            self.assertIn(self.request("POST", "/findings", dict(data,**change))[0], (400,404))
        self.assertFalse(self.service.work())
        self.app = Application(self.service, public=True)
        cookie = self.start_session()
        for _ in range(6):
            self.assertEqual(self.browser("POST", "/findings", {}, cookie=cookie)[0], 400)
        self.assertEqual(self.browser("POST", "/findings", data, cookie=cookie)[0], 429)
        self.service.backend = Preview()
        jobs = list(ThreadPoolExecutor(4).map(lambda _: self.service.report(self.owner, copy.deepcopy(data)), range(4)))
        self.assertEqual(len({j["id"] for j in jobs}), 1)
        self.assertTrue(self.service.work())
        self.assertEqual(self.service.status(self.owner, jobs[0]["id"])["state"], "previewed")
        self.assertFalse(self.service.work())
        self.assertEqual(self.request("POST", "/findings", dict(data,report=dict(data["report"],text="Other notes")))[0],409)

    def test_every_published_finding_resolves_to_the_correct_record(self):
        catalog = findings.catalog()
        self.assertEqual(set(f["type"] for f in catalog.values()),
                         {"internal","external","ambiguous","cross","subdivision","notinforce","coverage","duplicates"})
        for page in (findings.ROOT / "docs/data/evidence").glob("*.json"):
            meta = json.loads(page.read_text(encoding="utf-8"))
            for group in meta["groups"]:
                for item in group:
                    bound = self.service.finding(item["id"])
                    self.assertEqual((bound["type"],bound["revision"],bound["line"]),
                                     (meta["type"],item["revision"],item["line"]))

    def reserve(self, size=1):
        offer = self.service.tasks(size)
        claim = {"keys": offer["keys"], "publish": True}
        status, job = self.request("POST", "/claim", claim)
        self.assertEqual((status, job["state"]), (202, "reserving"))
        self.assertEqual(self.service.claim(self.owner, claim)["id"], job["id"])
        self.assertTrue(self.service.work())
        self.id = job["id"]
        self.url = "/submissions/" + self.id
        self.assertEqual(self.status()["state"], "claimed")
        return {s["key"]: valid(s) for s in job["sections"]}

    def status(self):
        return self.request("GET", self.url)[1]

    def submit(self, drafts, version=0):
        return self.request("POST", "/submit", dict(id=self.id, version=version, drafts=drafts,
                                                      publish=True, credit=True))

    def test_history_refreshes_section_reviews_and_keeps_the_list_in_creation_order(self):
        self.service.validator = lambda *_: {}
        self.submit(self.reserve())
        self.assertTrue(self.service.work())
        self.assertTrue(self.service.work())
        self.now += 10
        report = self.service.report(self.owner, self.report())
        self.backend.finding_review = Mock(return_value=(41, "in_review", []))
        self.assertTrue(self.service.work())

        def history():
            rows = self.service.listing(self.owner)["submissions"]
            self.assertEqual([row["id"] for row in rows], [report["id"], self.id])
            return rows

        self.now += 34
        self.assertFalse(history()[1]["refreshing"])
        self.now += 1
        self.assertTrue(history()[1]["refreshing"])
        self.assertFalse(history()[0]["refreshing"])
        self.backend.review_state = "changes_requested"
        self.assertTrue(self.service.work())
        section = history()[1]
        self.assertEqual(section["state"], "changes_requested")
        self.assertEqual(section["latestReply"]["text"], "Please check day zero.")
        self.assertNotIn("drafts", section)
        self.assertFalse(self.service.work())
        self.now += 45
        self.backend.review_state = "merged"
        self.assertTrue(history()[1]["refreshing"])
        self.assertTrue(self.service.work())
        self.assertTrue(self.service.work())
        self.assertFalse(self.service.work())
        self.assertEqual(history()[1]["state"], "merged")
        self.assertNotIn("refreshing", history()[1])

    def test_submit_lean_fix_and_human_review(self):
        drafts = self.reserve(5)
        key = next(iter(drafts))
        broken = copy.deepcopy(drafts[key])
        broken["examples"][1]["input"]["days"] = 12
        data = {**drafts, key: broken}
        self.assertEqual(self.submit(data)[0], 202)
        self.assertEqual(self.submit(data)[1]["version"], 1)
        self.service.work()
        self.assertEqual(self.status()["state"], "needs_changes")
        self.assertIn("Example 2", self.status()["problems"][key][0])
        self.assertEqual(self.backend.published, [])
        patch = dict(drafts={key: drafts[key]}, version=1, publish=True)
        self.assertEqual(self.request("PATCH", self.url, patch)[1]["version"], 2)
        self.service.work()
        self.assertEqual(self.status()["state"], "publishing")
        # Restart the worker after checking, before publishing.
        self.service = Service(self.path, self.backend, queue=self.queue, now=lambda: self.now)
        self.app = Application(self.service)
        self.service.work()
        self.assertEqual(len(self.backend.published), 1)
        self.assertEqual(self.backend.published[0]["drafts"], drafts)
        self.assertEqual(self.status()["state"], "in_review")
        self.assertNotIn("pr", self.status())
        self.backend.review_state = "changes_requested"
        self.now += 44
        self.assertFalse(self.status()["refreshing"])
        self.now += 1
        self.assertTrue(self.status()["refreshing"])
        due = self.now
        self.now += 2
        self.assertTrue(self.status()["refreshing"])
        with self.service.transaction() as db:
            self.assertEqual(db.execute("SELECT due FROM jobs WHERE id=?", (self.id,)).fetchone()[0], due)
        self.service.work()
        self.assertFalse(self.status()["refreshing"])
        self.assertEqual(self.status()["feedback"][0]["text"], "Please check day zero.")
        self.assertEqual(self.status()["state"], "changes_requested")
        drafts[key]["limits"] = "Day zero is included in this example."
        patch.update(version=2, drafts={key: drafts[key]})
        self.assertEqual(self.request("PATCH", self.url, patch)[0], 202)
        self.service.work()
        self.service.work()
        self.assertEqual(self.backend.published[-1]["pr"], 66)
        self.assertFalse(self.status()["feedback"][0]["current"])
        self.backend.review_state = "merged"
        self.now += 3610
        self.service.work()
        self.assertEqual(self.status()["state"], "merged")
        self.assertEqual(self.submit(data, 3)[0], 409)

    def test_auth_scope_consent_and_expiry(self):
        self.assertEqual(self.request("GET", "/submissions", token="wrong")[0], 401)
        self.assertEqual(self.request("GET", "/tasks", origin="https://elsewhere.test")[0], 403)
        offer = self.service.tasks(1)
        self.assertEqual(self.request("POST", "/claim", dict(keys=offer["keys"]))[0], 400)
        drafts = self.reserve()
        self.assertEqual(self.request("POST", "/submit", dict(id=self.id, drafts=drafts, version=0))[0], 400)
        with self.assertRaises(Error) as raised:
            self.service.status(self.other, self.id)
        self.assertEqual(raised.exception.status, 404)
        with self.assertRaises(Error):
            self.service.submit(self.other, self.id, dict(version=0, drafts=drafts, publish=True))
        self.assertEqual(self.service.listing(self.other)["submissions"], [])
        self.assertEqual(self.submit({"../../wrong": {}})[0], 400)
        self.assertEqual(self.submit(drafts, 99)[0], 409)
        self.now += 7 * 86400
        self.assertEqual(self.submit(drafts)[0], 409)
        self.assertEqual(self.status()["state"], "expired")
        new_token = self.service.rotate(self.number)
        self.assertEqual(self.request("GET", self.url)[0], 401)
        self.assertEqual(self.request("GET", self.url, token=new_token)[0], 200)
        self.service.rotate(self.number, revoke=True)
        self.assertEqual(self.request("GET", self.url, token=new_token)[0], 401)

    def test_one_winner_per_section(self):
        _, offer = self.request("GET", "/tasks", query="size=10")
        self.assertEqual(len(offer["keys"]), 10)
        data = dict(publish=True, keys=offer["keys"])

        def claim(owner):
            try:
                return self.service.claim(owner, data)["state"]
            except Error as exc:
                return exc.status

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertCountEqual(pool.map(claim, [self.owner, self.other]), [409, "reserving"])
        self.backend.reserved = True
        self.service.work()
        rows = [r for a in [self.owner, self.other] for r in self.service.listing(a)["submissions"]]
        self.assertEqual(rows[0]["state"], "conflict")

    def test_reject_malformed_data_before_proof(self):
        self.assertEqual(self.request("GET", "/tasks", query="size=3")[0], 400)
        self.assertEqual(self.request("POST", "/claim", b'{"keys": [],"keys": []}')[0], 400)
        self.assertEqual(self.request("POST", "/claim", b'{"keys":NaN}')[0], 400)
        self.assertEqual(self.request("POST", "/submit", b'x' * 410000)[0], 413)
        self.assertEqual(self.request("POST", "/claim", {"keys": ["unknown"], "publish": True})[0], 400)
        drafts = self.reserve()
        k = next(iter(drafts))
        self.assertEqual(self.submit({k: {"effect": "x" * 34000}})[0], 413)
        runner = Mock()
        for invalid in (dict(human=True), dict(quote="missing from the source"),
                        dict(when="foreignCall()"), dict(source="old revision")):
            errors = check(self.queue, {k: {**drafts[k], **invalid}}, runner)
            self.assertIn(k, errors)
        runner.assert_not_called()

    def test_transient_failure_does_not_publish_unchecked_drafts(self):
        drafts = self.reserve()
        self.service.validator = Mock(side_effect=[TimeoutError(), {}])
        self.submit(drafts)
        with self.assertLogs(level="WARNING"):
            self.service.work()
        self.assertEqual(self.status()["state"], "queued")
        self.assertFalse(self.service.work())
        self.assertEqual(self.backend.published, [])
        self.now += 12
        self.service.work()
        self.service.work()
        self.assertEqual(self.status()["state"], "in_review")

    def test_lean_timeout_is_actionable_per_section(self):
        drafts = self.reserve()
        errors = check(self.queue, drafts, Mock(side_effect=subprocess.TimeoutExpired("lean", 45)))
        self.assertIn("timed out", errors[next(iter(drafts))][0])

    def test_bool_fix_is_a_new_version_even_when_numeric_value_is_equal(self):
        drafts = self.reserve()
        key = next(iter(drafts))
        drafts[key]["examples"][0]["input"]["flag"] = 1
        self.submit(drafts)
        self.service.work()
        self.assertEqual(self.status()["state"], "needs_changes")
        drafts[key]["examples"][0]["input"]["flag"] = True
        self.assertEqual(self.submit(drafts, 1)[1]["version"], 2)

    def test_local_preview_never_writes_to_github(self):
        self.service.backend = Preview()
        self.service.validator = lambda q, drafts: {}
        self.submit(self.reserve())
        self.service.work()
        self.assertEqual(self.status()["state"], "previewed")
        self.assertFalse(self.service.work())


@unittest.skipUnless(find_spec("z3"), "Install tools/requirements-discovery.txt")
class TestStandalone(IntakeRequests):
    def setUp(self):
        super().setUp()
        self.restart()
        self.reviewer = self.service.invite_reviewer("Reviewer")[1]

    def restart(self):
        from intake.standalone import Standalone
        self.service = Standalone(self.path, queue=self.queue, now=lambda: self.now)
        self.app = Application(self.service)

    def reserve(self, size=1):
        status, offer = self.request("GET", "/tasks", query=f"size={size}")
        self.assertEqual(status, 200)
        self.claim = dict(keys=offer["keys"], publish=True)
        status, job = self.request("POST", "/claim", self.claim)
        self.assertEqual(status, 202)
        self.url = self.headers["Location"]
        self.review = "/reviews/" + job["id"]
        self.assertTrue(self.service.work())
        self.assertEqual(self.request("GET", self.url)[1]["state"], "claimed")
        self.drafts = {}
        for section in job["sections"]:
            draft = valid(section)
            draft["examples"] = [dict(input=dict(flag=f, days=d), supports=f and d <= 14)
                                 for f in (True, False) for d in (13, 14, 15, 16)]
            self.drafts[section["key"]] = draft
        self.key = job["keys"][0]
        self.data = dict(id=job["id"], drafts=self.drafts, version=0, publish=True, credit=True)

    def test_review_revision_and_atomic_publication(self):
        self.assertTrue(self.request("GET", "/mode")[1]["standalone"])
        self.reserve()
        self.assertEqual(self.request("POST", "/submit", self.data)[0], 202)
        approve = dict(action="approve", version=1)
        self.assertEqual(self.request("POST", self.review, approve, token=self.reviewer)[0], 409)
        self.restart()
        self.assertTrue(self.service.work())
        self.assertFalse(self.service.work())
        first = self.request("GET", self.review, token=self.reviewer)[1]
        self.assertEqual(first["state"], "in_review", first.get("reviewChecks"))
        self.assertIn("namespace Draft." + self.key, first["lean"][self.key])
        self.assertEqual(self.request("GET", "/reviews")[0], 403)
        self.assertEqual(self.request("POST", self.review, approve)[0], 403)
        self.assertEqual(self.request("GET", "/reviews", token=self.reviewer)[1]
                         ["submissions"][0]["id"], self.data["id"])
        rule = "/rules/" + self.key
        self.assertEqual(self.request("GET", rule)[0], 404)
        change = dict(action="request_changes", version=1, comment="Explain the limit.")
        self.assertEqual(self.request("POST", self.review, change, token=self.reviewer)[0], 200)
        self.assertEqual(self.request("GET", self.url)[1]["unread"], 1)
        self.drafts[self.key]["limits"] = "Changed explanation for testing."
        update = dict(version=1, drafts=self.drafts, publish=True)
        status, edited = self.request("PATCH", self.url, update)
        self.assertEqual((status, edited["version"]), (202, 2))
        self.assertNotIn("lean", edited)
        self.assertTrue(self.service.work())
        self.assertEqual(self.request("POST", self.review, approve, token=self.reviewer)[0], 409)
        old = self.request("GET", self.url + "/revisions/1")[1]
        self.assertEqual(old["drafts"], first["drafts"])
        self.assertEqual(old["decision"]["action"], "request_changes")
        approve["version"] = 2
        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(lambda _: self.request("POST", self.review, approve,
                                                            token=self.reviewer)[0], range(2)))
        self.assertEqual(sorted(responses), [200, 409])
        self.restart()
        self.assertEqual(self.request("GET", self.url)[1]["state"], "approved")
        self.assertEqual(self.request("GET", "/rules")[1], {"keys": [self.key]})
        self.assertEqual(self.request("GET", "/rules", query="after=" + self.key)[1], {"keys": []})
        result = self.request("GET", rule)[1]
        self.assertEqual(result["draft"], self.drafts[self.key])
        self.assertEqual(result["credit"], "Volunteer")
        self.assertFalse(set(result) & {"owner", "feedback", "id", "reviewer"})
        self.assertEqual(self.request("POST", "/claim", self.claim)[0], 409)
        self.assertEqual(self.browser("GET", rule)[0], 401)
        self.app = Application(self.service, public=True)
        self.assertEqual(self.browser("GET", rule)[1], result)
        self.assertEqual(self.browser("GET", self.review, cookie=self.start_session())[0], 403)
        self.assertEqual(self.request("GET", self.url + "/revisions/1",
                                      token=self.service.invite()[1])[0], 403)

    def test_snapshot_and_expiry(self):
        self.assertEqual(self.request("GET", "/baseline/R3080133L279")[0], 200)
        key = "R2934042L109"
        base = self.request("GET", "/baseline/" + key)[1]
        source = self.request("GET", "/sources/" + key)[1]
        self.assertEqual(source["section"]["source"], base["draft"]["source"])
        self.assertIn(base["draft"]["quote"], source["text"])
        self.assertEqual(self.request("GET", "/rules/" + key)[0], 404)
        self.assertEqual(self.request("POST", "/claim", dict(keys=[key], publish=True))[0], 409)
        self.reserve()
        self.now += 7 * 86400
        self.assertEqual(self.request("GET", self.url)[1]["state"], "expired")
        self.assertEqual(self.request("POST", "/claim", self.claim)[0], 202)

    def test_checks_corrections_and_rejection(self):
        self.reserve()
        draft = self.drafts[self.key]
        original = draft["examples"]
        draft["examples"] = original[:4]
        self.request("POST", "/submit", self.data)
        self.assertTrue(self.service.work())
        failed = self.request("GET", self.url)[1]
        self.assertEqual(failed["state"], "needs_changes")
        self.assertIn("coverage", [x["code"] for x in failed["reviewChecks"][self.key]])
        draft["examples"] = original
        self.assertEqual(self.request("PATCH", self.url, dict(version=1, drafts=self.drafts,
                                                              publish=True))[0], 202)
        self.assertTrue(self.service.work())
        decision = dict(action="reject", version=2, comment="Out of scope.")
        self.assertEqual(self.request("POST", self.review, decision, token=self.reviewer)[1]["state"], "closed")
        self.assertEqual(self.request("POST", "/claim", self.claim)[0], 202)
        self.assertEqual(self.request("GET", "/rules")[1]["keys"], [])

    def test_no_self_review_or_database_reuse(self):
        with self.assertRaises(ValueError):
            self.service.bind("owner/repo")
        self.token = self.reviewer
        self.reserve()
        self.request("POST", "/submit", self.data)
        self.assertTrue(self.service.work())
        self.assertEqual(self.request("POST", self.review, dict(action="approve", version=1))[0], 403)
        self.assertEqual(self.request("GET", "/rules")[1]["keys"], [])

    def decide_finding(self, key, action, expected):
        data = dict(finding=key, publish=True,
                    report=dict(text="Review these words.", source="Example only"))
        status, job = self.request("POST", "/findings", data)
        self.assertEqual(status, 202)
        self.assertTrue(self.service.work())
        review = "/reviews/" + job["id"]
        decision = dict(action=action, version=1, comment="Reviewer note.")
        status, result = self.request("POST", review, decision, token=self.reviewer)
        self.assertEqual((status, result["state"]), (200, expected))
        return "/submissions/" + job["id"], review, decision

    def test_polling_preserves_finding_decisions(self):
        keys = iter(findings.catalog())
        for action, state in (("approve", "resolved"), ("reject", "closed")):
            with self.subTest(action=action):
                url, review, decision = self.decide_finding(next(keys), action, state)
                original = dict(action=action, comment=decision["comment"], at=self.now)
                self.now += 60
                polled = self.request("GET", url)[1]
                self.assertEqual(polled["state"], state)
                self.assertFalse(self.service.work())
                self.assertEqual(self.request("GET", url)[1]["state"], state)
                self.assertFalse(polled["refreshing"])
                self.assertEqual(self.request("GET", url + "/revisions/1")[1]["decision"], original)
                self.assertEqual(self.request("POST", review, decision, token=self.reviewer)[0], 409)
        self.assertEqual(self.request("GET", "/rules")[1]["keys"], [])
        self.assertEqual(self.request("GET", "/reviews", token=self.reviewer)[1]["submissions"], [])

    def test_stale_work_cannot_reopen_decided_submissions(self):
        keys = iter(findings.catalog())
        urls = [self.decide_finding(next(keys), action, state)[0] for action, state in
                (("approve", "resolved"), ("reject", "closed"), ("request_changes", "feedback"))]
        self.reserve()
        self.assertEqual(self.request("POST", "/submit", self.data)[0], 202)
        self.assertTrue(self.service.work())
        decision = dict(action="approve", version=1)
        self.assertEqual(self.request("POST", self.review, decision, token=self.reviewer)[0], 200)
        urls.append(self.url)
        before = [self.request("GET", url) for url in urls]
        self.now += 60
        # Simulate old refreshes persisted before the worker restarted.
        with self.service.transaction() as db:
            db.execute("UPDATE jobs SET due=?", (self.now,))
        self.restart()
        for _ in urls:
            self.assertTrue(self.service.work())
        self.assertFalse(self.service.work())
        self.assertEqual([self.request("GET", url) for url in urls], before)
        self.assertEqual(self.request("GET", "/reviews", token=self.reviewer)[1]["submissions"], [])

    def test_restart_recovers_only_the_decided_revision(self):
        keys = iter(findings.catalog())
        url, review, decision = self.decide_finding(next(keys), "reject", "closed")
        closed = self.request("GET", url)
        edited, _, _ = self.decide_finding(next(keys), "request_changes", "feedback")
        update = dict(version=1, publish=True, report=dict(text="Revised report.", source="Example only"))
        self.assertEqual(self.request("PATCH", edited, update)[0], 202)
        self.assertTrue(self.service.work())
        self.now += 60
        # An earlier worker already reopened the rejected version, leaving its decision intact.
        with self.service.transaction() as db:
            job = self.service._find(db, self.number, closed[1]["id"])
            job["state"] = "in_review"
            self.service._save(db, job)
        self.restart()
        self.assertEqual(self.request("GET", url), closed)
        self.assertEqual(self.request("POST", review, decision, token=self.reviewer)[0], 409)
        current = self.request("GET", edited)[1]
        self.assertEqual((current["version"], current["state"]), (2, "in_review"))
