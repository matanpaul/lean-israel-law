"""Same-origin web client and JSON API. Tokens never travel in query strings."""
from http import HTTPStatus
import json
import logging
from pathlib import Path
import re
from urllib.parse import parse_qs

import contribute
import rule_drafts
from . import ROOT
from .service import Error, require
from .visitors import Visitors

STATIC = Path(__file__).with_name("static")
FILES = {
    "/": (STATIC / "index.html", "text/html; charset=utf-8"),
    "/intake.js": (STATIC / "intake.js", "text/javascript; charset=utf-8"),
    "/intake.css": (STATIC / "intake.css", "text/css; charset=utf-8"),
    "/mark.svg": (ROOT / "site-src/mark.svg", "image/svg+xml"),
    "/reading.webp": (ROOT / "site-src/reading.webp", "image/webp"),
    "/rubik.woff2": (ROOT / "site-src/fonts/rubik.woff2", "font/woff2"),
    "/dm-sans.woff2": (ROOT / "site-src/fonts/dm-sans.woff2", "font/woff2"),
}
LIMIT = 400 * 1024
PAGES = "https://matanpaul.github.io"


def body(env):
    require(env.get("CONTENT_TYPE", "").split(";")[0].strip() == "application/json",
            "Send a JSON object.", 415)
    length = env.get("CONTENT_LENGTH", "")
    require(length.isdecimal(), "A content length is required.", 411)
    require(len(length) < 9 and int(length) <= LIMIT, "Request exceeds 400 KiB.", 413)
    try:
        data = json.loads(env["wsgi.input"].read(int(length)).decode(),
                          object_pairs_hook=rule_drafts.unique_fields)
        # Reject non-finite numbers and isolated surrogates before persistence.
        json.dumps(data, allow_nan=False, ensure_ascii=False).encode()
    except (ValueError, OverflowError, RecursionError) as exc:
        raise Error(400, "Invalid JSON. Check duplicate fields, numbers and encoding.") from exc
    require(isinstance(data, dict), "Send a JSON object.")
    return data


class Application:
    def __init__(self, service, preview_key=None, *, public=False, railway=False):
        self.service = service
        self.preview_key = preview_key
        if preview_key and not service.backend.demo:
            raise ValueError("Preview access cannot publish")
        if public and (preview_key or service.backend.demo):
            raise ValueError("Public sessions cannot share a preview account")
        self.visitors = Visitors(service, railway=railway) if public else None

    def route(self, env, headers):
        service = self.service
        path, method = env["PATH_INFO"], env["REQUEST_METHOD"]
        visitors = self.visitors
        if path == "/mode" and method == "GET":
            mode = {"standalone": True} if service.standalone else {}
            if visitors:
                return 200, dict(mode, preview=False, public=True, session=bool(visitors.account(env)))
            return 200, dict(mode, preview=service.backend.demo)
        origin = env.get("HTTP_ORIGIN", "")
        if visitors and visitors.railway and path == "/reply-count" and method == "GET":
            require(origin == PAGES and not env.get("HTTP_AUTHORIZATION"), "Use the project site.", 403)
            headers.extend([("Access-Control-Allow-Origin", PAGES),
                            ("Access-Control-Allow-Credentials", "true"), ("Vary", "Origin")])
            return 200, {"count": visitors.badge_count(env)}
        require(not origin or origin == env["wsgi.url_scheme"] + "://" + env.get("HTTP_HOST", ""),
                "Use the service origin.", 403)
        auth = env.get("HTTP_AUTHORIZATION", "")
        catalog = service.standalone and re.fullmatch(
            rf"/(rules|baseline|sources)(?:/({contribute.KEY}))?", path)
        finding = re.fullmatch(r"/findings/([0-9a-f]{64})", path)
        read = re.fullmatch(r"/submissions/([0-9a-f]{32})/read", path)
        if visitors and not auth:
            if method != "GET":
                require(origin and env["wsgi.url_scheme"] == "https"
                        and env.get("HTTP_SEC_FETCH_SITE", "same-origin") == "same-origin",
                        "Use the service origin.", 403)
            if path == "/session" and method in {"POST", "DELETE"}:
                require(not body(env), "Send an empty object.")
                visitors.session(env, headers, end=method == "DELETE")
                return 200, {"session": method == "POST"}
            if (path == "/tasks" or finding or catalog) and method == "GET":
                visitors.limit(env, "browse")
            else:
                account = visitors.account(env)
                require(account, "Please enable cookies and reopen the workspace.", 401)
                if not read and method in {"POST", "PATCH"} and (path in {"/claim", "/submit", "/findings"}
                                                    or path.startswith("/submissions/")):
                    visitors.limit(env, "claim" if path in {"/claim", "/findings"} else "submit")
        else:
            token = auth[7:] if auth.startswith("Bearer ") else ""
            account = service.auth(self.preview_key or token)
        if service.standalone:
            after = parse_qs(env.get("QUERY_STRING", "")).get("after", [""])[0]
            if method == "GET" and catalog:
                return 200, service.catalog(catalog[1], catalog[2], after)
            if method == "GET" and path == "/reviews":
                return 200, service.inbox(account, after)
            review = re.fullmatch(r"/reviews/([a-f0-9]{32})", path)
            if review and method in {"GET", "POST"}:
                return 200, service.review(account, review[1], body(env) if method == "POST" else None)
            revision = re.fullmatch(r"/submissions/([a-f0-9]{32})/revisions/([1-9][0-9]?)", path)
            if revision and method == "GET":
                return 200, service.revision(account, revision[1], int(revision[2]))
        if finding and method == "GET":
            return 200, service.finding(finding[1])
        if path == "/findings" and method == "POST":
            return 202, service.report(account, body(env))
        if path == "/tasks" and method == "GET":
            params = parse_qs(env.get("QUERY_STRING", ""), keep_blank_values=True)
            value = params.get("size", ["1"])
            require(len(value) == 1 and value[0] in ("1", "5", "10"), "Choose size 1, 5 or 10.")
            return 200, service.tasks(int(value[0]))
        if path == "/claim" and method == "POST":
            return 202, service.claim(account, body(env))
        if path == "/submit" and method == "POST":
            data = body(env)
            identifier = data.pop("id", None)
            require(isinstance(identifier, str), "Include the assignment id.")
            return 202, service.submit(account, identifier, data)
        if path == "/submissions" and method == "GET":
            if visitors and visitors.railway and not auth and env.get("HTTP_SEC_FETCH_SITE") == "same-origin":
                visitors.enable_badge(env, headers)
            return 200, service.listing(account)
        if read and method == "POST":
            return 200, service.mark_read(account, read[1], body(env))
        match = re.fullmatch(r"/submissions/([0-9a-f]{32})", path)
        if match:
            if method == "GET":
                return 200, service.status(account, match[1])
            if method == "PATCH":
                return 202, service.submit(account, match[1], body(env), patch=True)
        raise Error(404, "No such endpoint.")

    def __call__(self, env, start_response):
        path = env["PATH_INFO"]
        headers = []
        mime = "application/json; charset=utf-8"
        if not self.service.standalone and path in FILES and env["REQUEST_METHOD"] == "GET":
            file, mime = FILES[path]
            code, payload = 200, file.read_bytes()
        else:
            try:
                code, data = self.route(env, headers)
            except Error as exc:
                code, data = exc.status, {"error": str(exc)}
            except Exception as exc:
                logging.warning("Request failed (%s)", type(exc).__name__)
                code, data = 503, {"error": "Temporarily unavailable. Try again shortly."}
            payload = json.dumps(data, ensure_ascii=False).encode()
        headers += [
            ("Content-Type", mime), ("Content-Length", str(len(payload))),
            ("Cache-Control", "no-store"), ("Referrer-Policy", "no-referrer"),
            ("X-Content-Type-Options", "nosniff"),
            ("Content-Security-Policy", "default-src 'self'; object-src 'none'; frame-ancestors 'none'; "
             "base-uri 'none'; form-action 'none'"),
        ]
        if code == 202:
            headers.append(("Location", "/submissions/" + data["id"]))
        start_response(f"{code} {HTTPStatus(code).phrase}", headers)
        return [payload]
