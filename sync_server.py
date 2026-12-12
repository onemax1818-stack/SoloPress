"""Single-user loopback server for platform synchronization and Codex writing."""
import argparse
from contextlib import closing
from datetime import datetime
from functools import partial
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import signal
import sqlite3
from threading import Lock, Thread
from time import time, sleep
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from codex_subscription import CodexError, CodexSubscription

ROOT = Path(__file__).resolve().parent
WINDOWS = (1, 7, 30)
SCOPE = "https://www.googleapis.com/auth/youtube.readonly"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
YOUTUBE = "https://www.googleapis.com/youtube/v3/"
YT_ID = re.compile(r"[A-Za-z0-9_-]{1,96}")


class SyncError(Exception):
    pass

class RevokedGrant(SyncError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request_json(url, form=None, token=None, extra_headers=None):
    headers = {"Accept": "application/json", **(extra_headers or {})}
    body = None
    if form is not None:
        body = urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        with build_opener(NoRedirect).open(Request(url, body, headers), timeout=15) as response:
            if url == REVOKE_URL:
                return {}
            return json.load(response)
    except HTTPError as error:
        if url == TOKEN_URL and error.code == 400:
            try:
                if json.loads(error.read(8192)).get("error") == "invalid_grant":
                    raise RevokedGrant("Google 授权已过期或撤销，请重新授权。")
            except ValueError:
                pass
        if url == REVOKE_URL and error.code == 400:
            try:
                if json.loads(error.read(8192)).get("error") in ("invalid_token", "invalid_grant"):
                    return {}
            except ValueError:
                pass
        raise SyncError(f"平台接口返回 HTTP {error.code}，请检查授权、API 启用状态或配额。") from None
    except (URLError, ValueError, OSError):
        raise SyncError("无法读取平台接口响应，请稍后重试。") from None


def metrics_of(item):
    stats = item.get("statistics", {})
    def count(name):
        val = stats.get(name)
        return int(val) if isinstance(val, str) and val.isascii() and val.isdecimal() and len(val) <= 15 else None
    return dict(views=count("viewCount"), likes=count("likeCount"), comments=count("commentCount"),
                saves=None, shares=None, followers=None)


class SyncStore:
    provider = "youtube"

    def __init__(self, database, origin, client_id="", client_secret="", api=request_json):
        self.database = Path(database)
        self.origin = origin
        self.api_prefix = "/api/sync/" + self.provider
        self.callback = origin + self.api_prefix + "/callback"
        self.client_id = client_id
        self.client_secret = client_secret
        self.api = api
        self.lock = Lock()
        self.sync_lock = Lock()
        self.states = {}
        self.database.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.database, os.O_CREAT | os.O_RDWR, 0o600)
        os.fchmod(fd, 0o600)
        os.close(fd)
        with self.connection() as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS channels(
                id TEXT PRIMARY KEY, name TEXT NOT NULL, uploads TEXT NOT NULL, access TEXT NOT NULL,
                refresh TEXT NOT NULL, expires INTEGER NOT NULL, synced INTEGER, error TEXT NOT NULL DEFAULT ''
              );
              CREATE TABLE IF NOT EXISTS works(
                channel TEXT, id TEXT, title TEXT, published TEXT, metrics TEXT, captured INTEGER,
                PRIMARY KEY(channel,id)
              );
              CREATE TABLE IF NOT EXISTS windows(
                channel TEXT, work TEXT, days INTEGER, metrics TEXT, captured INTEGER,
                PRIMARY KEY(channel,work,days)
              );
            """)

    def connection(self):
        return closing(self.connect())

    def connect(self):
        db = sqlite3.connect(self.database, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    @property
    def configured(self):
        return bool(self.client_id and self.client_secret)

    def authorization_state(self):
        if not self.configured:
            raise SyncError("采集服务尚未配置平台应用。")
        now = time()
        state = secrets.token_urlsafe(32)
        with self.lock:
            self.states = {key: until for key, until in self.states.items() if until > now}
            self.states[state] = now + 600
        return state

    def authorize(self):
        state = self.authorization_state()
        query = dict(client_id=self.client_id, redirect_uri=self.callback, response_type="code",
                     scope=SCOPE, access_type="offline", prompt="consent", state=state)
        return state, AUTH_URL + "?" + urlencode(query)

    def read_api(self, resource, token, **query):
        return self.api(YOUTUBE + resource + "?" + urlencode(query), token=token).get("items", [])

    def consume_state(self, state, cookie, code):
        if not state or not cookie or not secrets.compare_digest(state, cookie):
            raise SyncError("授权请求不匹配，请从 SoloPress 重新授权。")
        with self.lock:
            until = self.states.pop(state, 0)
        if until < time() or not code:
            raise SyncError("授权已取消或过期，请从 SoloPress 重新授权。")

    def finish(self, state, cookie, code):
        self.consume_state(state, cookie, code)
        grant = self.api(TOKEN_URL, form=dict(code=code, client_id=self.client_id, client_secret=self.client_secret,
                                             redirect_uri=self.callback, grant_type="authorization_code"))
        token = grant.get("access_token")
        if not token:
            raise SyncError("Google 未返回可用授权凭据。")
        channels = self.read_api("channels", token, part="id,snippet,contentDetails", mine="true")
        pairs = []
        for channel in channels:
            channel_id = channel.get("id", "")
            uploads = channel.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads", "")
            if YT_ID.fullmatch(channel_id) and YT_ID.fullmatch(uploads):
                pairs.append((channel_id, channel.get("snippet", {}).get("title") or channel_id, uploads))
        if not pairs:
            raise SyncError("未找到该 Google 授权所对应的 YouTube 频道。")
        return self.store_grant(pairs, grant, int(time()) + int(grant.get("expires_in", 0)))

    def store_grant(self, pairs, grant, expires):
        token = grant["access_token"]
        with self.sync_lock, self.connection() as db, db:
            for channel_id, name, uploads in pairs:
                old = db.execute("SELECT refresh FROM channels WHERE id=?", (channel_id,)).fetchone()
                refresh = grant.get("refresh_token") or (old["refresh"] if old else "")
                if not refresh:
                    raise SyncError("平台未授予离线同步权限，请重新授权。")
                db.execute("""INSERT INTO channels(id,name,uploads,access,refresh,expires) VALUES(?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET name=excluded.name,uploads=excluded.uploads,
                    access=excluded.access,refresh=excluded.refresh,expires=excluded.expires,error=''""",
                           (channel_id, name, uploads, token, refresh, expires))
        return [channel_id for channel_id, _, _ in pairs]

    def refresh(self, db, channel):
        if channel["expires"] > time() + 90:
            return channel["access"]
        grant = self.api(TOKEN_URL, form=dict(client_id=self.client_id, client_secret=self.client_secret,
                         refresh_token=channel["refresh"], grant_type="refresh_token"))
        token = grant.get("access_token")
        if not token:
            raise SyncError("频道授权需要更新，请重新授权。")
        db.execute("UPDATE channels SET access=?,refresh=?,expires=? WHERE id=?",
                   (token, grant.get("refresh_token") or channel["refresh"],
                    int(time()) + int(grant.get("expires_in", 0)), channel["id"]))
        db.commit()
        return token

    def remove_authorization(self, db, channel):
        for row in db.execute("SELECT id FROM channels WHERE refresh=?", (channel["refresh"],)).fetchall():
            for table, column in (("windows", "channel"), ("works", "channel"), ("channels", "id")):
                db.execute(f"DELETE FROM {table} WHERE {column}=?", (row["id"],))

    def disconnect(self, channel_id):
        with self.sync_lock, self.connection() as db, db:
            channel = db.execute("SELECT * FROM channels WHERE id=?", (channel_id,)).fetchone()
            if channel:
                self.api(REVOKE_URL, form={"token": channel["refresh"]})
                self.remove_authorization(db, channel)

    def sync(self, channel_id):
        if not self.configured:
            raise SyncError("采集服务尚未配置应用凭据。")
        with self.sync_lock, self.connection() as db:
            channel = db.execute("SELECT * FROM channels WHERE id=?", (channel_id,)).fetchone()
            if not channel:
                raise SyncError("请先授权频道。")
            try:
                token = self.refresh(db, channel)
                works = self.fetch_works(token, channel)
                now = int(time())
                with db:
                    for work_id, title, published, values in works:
                        stamp = datetime.fromisoformat(published.replace("Z", "+00:00")).timestamp()
                        encoded = json.dumps(values)
                        db.execute("INSERT OR REPLACE INTO works VALUES(?,?,?,?,?,?)",
                                   (channel_id, work_id, title, published, encoded, now))
                        for days in WINDOWS:
                            age = now - stamp
                            if days * 86400 <= age < days * 86400 + 3 * 3600:
                                db.execute("INSERT OR IGNORE INTO windows VALUES(?,?,?,?,?)",
                                           (channel_id, work_id, days, encoded, now))
                    db.execute("UPDATE channels SET synced=?,error='' WHERE id=?", (now, channel_id))
            except RevokedGrant:
                with db:
                    self.remove_authorization(db, channel)
                raise
            except (SyncError, ValueError, TypeError, AttributeError) as error:
                message = str(error) if isinstance(error, SyncError) else "平台返回的数据格式发生变化。"
                with db:
                    db.execute("UPDATE channels SET error=? WHERE id=?", (message, channel_id))
                raise SyncError(message) from None
        return len(works)

    def fetch_works(self, token, channel):
        upload_items = self.read_api("playlistItems", token, part="contentDetails",
                                     playlistId=channel["uploads"], maxResults=50)
        ids = [row.get("contentDetails", {}).get("videoId", "") for row in upload_items]
        ids = [video for video in ids if YT_ID.fullmatch(video)]
        works = self.read_api("videos", token, part="snippet,statistics", id=",".join(ids)) if ids else []
        normalized = []
        for work in works:
            details = work.get("snippet", {})
            work_id = work.get("id")
            published = details.get("publishedAt", "")
            if work_id in ids and details.get("channelId") == channel["id"] and published:
                normalized.append((work_id, details.get("title") or work_id, published, metrics_of(work)))
        return normalized

    def status(self):
        with self.connection() as db, db:
            expiry = int(time()) - 30 * 86400
            db.execute("DELETE FROM works WHERE captured < ?", (expiry,))
            db.execute("DELETE FROM windows WHERE captured < ?", (expiry,))
            accounts = [dict(row) for row in db.execute("SELECT id,name,synced,error FROM channels ORDER BY name")]
            works = [dict(row) for row in db.execute("SELECT * FROM works ORDER BY published DESC")]
            windows = {}
            for row in db.execute("SELECT * FROM windows ORDER BY days"):
                windows.setdefault((row["channel"], row["work"]), []).append(
                    dict(days=row["days"], captured=row["captured"], metrics=json.loads(row["metrics"])))
        for row in works:
            row["metrics"] = json.loads(row["metrics"])
            row["windows"] = windows.get((row["channel"], row["id"]), [])
        return dict(available=True, provider=self.provider, configured=self.configured, accounts=accounts, works=works)

    def sync_loop(self):
        while True:
            if self.configured:
                for channel in self.status()["accounts"]:
                    if not channel["synced"] or time() - channel["synced"] >= 3600:
                        try:
                            self.sync(channel["id"])
                        except SyncError:
                            pass
            sleep(3600)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, store, codex=None, xhs_identity=None,
                 studio=None, memory=None, learner=None, profiles=None, crawler=None, dycli=None, monid=None, **kwargs):
        self.store = store
        self.codex = codex
        self.xhs_identity = xhs_identity
        self.studio = studio
        self.memory = memory
        self.learner = learner
        self.profiles = profiles
        self.crawler = crawler
        self.dycli = dycli
        self.monid = monid
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass  # Authorization callback queries contain short-lived codes.

    def safe_host(self):
        origin = urlsplit(self.store.origin)
        port = origin.port or 80
        return self.headers.get("Host") in {f"localhost:{port}", f"127.0.0.1:{port}"}

    def list_directory(self, path):
        self.send_error(404)
        return None

    def json_response(self, payload, status=200, cors_origin=None):
        body = json.dumps(payload, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        if cors_origin:
            self.send_header("Access-Control-Allow-Origin", cors_origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def _ext_origin(self):
        origin = self.headers.get("Origin", "")
        if origin.startswith("chrome-extension://") or origin in {
            self.store.origin,
            self.store.origin.replace("localhost", "127.0.0.1"),
            self.store.origin.replace("127.0.0.1", "localhost"),
        }:
            return origin
        return None

    def do_OPTIONS(self):
        if not self.safe_host():
            return self.send_error(403)
        cors = self._ext_origin()
        if urlsplit(self.path).path.startswith("/api/ext/") and cors:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", cors)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            return
        return self.send_error(404)

    def redirect(self, destination, cookie=None):
        self.send_response(303)
        self.send_header("Location", destination)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()

    def do_GET(self):
        if not self.safe_host():
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path == "/sync-setup":
            self.path = "/sync-setup.txt" if self.store.provider == "bili" else "/sync-setup-youtube.txt"
            return super().do_GET()
        if path == "/api/sync/status":
            return self.json_response({**self.store.status(), "xhsLoginConfigured":
                                       bool(self.xhs_identity and self.xhs_identity.configured)})
        if path == "/xhs-login-setup":
            self.path = "/xhs-login-setup.txt"
            return super().do_GET()
        if path == self.store.api_prefix + "/authorize":
            if self.headers.get("Sec-Fetch-Site") == "cross-site":
                return self.send_error(403)
            if self.headers.get("Host") != urlsplit(self.store.origin).netloc:
                return self.redirect(self.store.origin + path)
            try:
                state, url = self.store.authorize()
            except SyncError as error:
                return self.json_response({"error": str(error)}, 400)
            return self.redirect(url, f"pianshang_oauth={state}; Path={self.store.api_prefix}; HttpOnly; SameSite=Lax; Max-Age=600")
        if path == self.store.api_prefix + "/callback":
            query = parse_qs(urlsplit(self.path).query)
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            state_cookie = cookie["pianshang_oauth"].value if "pianshang_oauth" in cookie else ""
            try:
                ids = self.store.finish(query.get("state", [""])[0], state_cookie, query.get("code", [""])[0])
                for channel in ids:
                    try:
                        self.store.sync(channel)
                    except SyncError:
                        pass
                status = "authorized"
            except (SyncError, ValueError, TypeError, AttributeError):
                status = "failed"
            return self.redirect("/offline-preview.html?sync=" + status,
                                 f"pianshang_oauth=; Path={self.store.api_prefix}; HttpOnly; SameSite=Lax; Max-Age=0")
        if path.startswith("/api/ext/"):
            return self.ext_get(path.removeprefix("/api/ext/"))
        if path.startswith("/api/matrix/"):
            return self.matrix_get(path.removeprefix("/api/matrix/"), parse_qs(urlsplit(self.path).query))
        if path == "/":
            self.path = "/offline-preview.html"
        elif path not in {
            "/offline-preview.html", "/favicon.ico",
            "/pianshang-matrix.js", "/pianshang-cards.js", "/pianshang-studio-next.js",
            "/pianshang-douyin-cli.js", "/pianshang-studio-v2.js", "/pianshang-topic-radar.js",
            "/pianshang-matrix.css",
        }:
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if not self.safe_host() or urlsplit(self.path).path not in {
            "/", "/offline-preview.html",
            "/pianshang-matrix.js", "/pianshang-cards.js", "/pianshang-studio-next.js",
            "/pianshang-douyin-cli.js", "/pianshang-studio-v2.js", "/pianshang-topic-radar.js",
            "/pianshang-matrix.css",
        }:
            return self.send_error(404)
        if urlsplit(self.path).path == "/":
            self.path = "/offline-preview.html"
        return super().do_HEAD()

    def do_POST(self):
        path = urlsplit(self.path).path
        if path == "/api/codex-openai/v1/chat/completions":
            return self.codex_openai_bridge()
        if path.startswith("/api/ext/"):
            return self.ext_post(path.removeprefix("/api/ext/"))
        origins = {self.store.origin, self.store.origin.replace("localhost", "127.0.0.1"),
                   self.store.origin.replace("127.0.0.1", "localhost")}
        if not self.safe_host() or self.headers.get("Origin") not in origins:
            return self.json_response({"error": "仅接受来自 SoloPress 本机页面的请求。"}, 403)
        if path.startswith("/api/matrix/"):
            return self.matrix_post(path.removeprefix("/api/matrix/"))
        if path.startswith("/api/codex/"):
            return self.codex_request(path.removeprefix("/api/codex/"))
        if path.startswith("/api/xhs-login/"):
            return self.xhs_login_request(path.removeprefix("/api/xhs-login/"))
        if path == "/api/sync/xhs/probe":
            return self.xhs_probe()
        if path not in {self.store.api_prefix+"/run",self.store.api_prefix+"/disconnect"}:
            return self.send_error(404)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 1024:
                raise ValueError
            channel = json.loads(self.rfile.read(length))["channel"]
            if not isinstance(channel, str) or not YT_ID.fullmatch(channel):
                raise ValueError
            if self.path.endswith("/disconnect"):
                self.store.disconnect(channel)
                return self.json_response({"disconnected": True})
            count = self.store.sync(channel)
            return self.json_response({"count": count})
        except (ValueError, TypeError, KeyError):
            return self.json_response({"error": "无效的频道标识。"}, 400)
        except SyncError as error:
            return self.json_response({"error": str(error)}, 502)

    def codex_request(self, operation):
        if self.codex is None or operation not in {"status", "login", "logout", "models", "generate"}:
            return self.send_error(404)
        limit = 160 * 1024 if operation == "generate" else 1024
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= limit:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, TypeError):
            return self.json_response({"error": "请求格式错误或文案资料过长。"}, 400)
        try:
            return self.json_response(self.codex.dispatch(operation, data))
        except CodexError as error:
            return self.json_response({"error": str(error)}, error.status)

    def xhs_login_request(self, operation):
        from xhs_identity import IdentityError

        if self.xhs_identity is None or operation not in {"start", "poll"}:
            return self.send_error(404)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.headers.get_content_type() != "application/json" or not 0 < size <= 1024:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError
        except (ValueError, TypeError):
            return self.json_response({"error": "无效的小红书授权请求。"}, 400)
        try:
            return self.json_response(self.xhs_identity.dispatch(operation, data))
        except IdentityError as error:
            return self.json_response({"error": str(error)}, error.status)

    def xhs_probe(self):
        from xhs_probe import probe

        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1024:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            port, expected = data["port"], data["account"]
            if type(port) is not int or not 1024 <= port <= 65535 or not isinstance(expected, str):
                raise ValueError
            expected = expected.strip()
            if not expected or len(expected) > 64:
                raise ValueError
            return self.json_response(probe(port, expected))
        except (ValueError, TypeError, KeyError):
            return self.json_response({"error": "请填写有效的本机端口和小红书号。"}, 400)
        except SyncError as error:
            return self.json_response({"error": str(error)}, 502)

    def _read_json_body(self, limit=512 * 1024):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 <= size <= limit:
            raise ValueError("请求体超过限制。")
        if size == 0:
            return {}
        data = json.loads(self.rfile.read(size))
        if not isinstance(data, dict):
            raise ValueError("请求体必须是 JSON 对象。")
        return data

    def codex_openai_bridge(self):
        from learning_engine import LearningError
        if not self.safe_host() or self.learner is None:
            return self.json_response({"error": "bridge unavailable"}, 403)
        auth = self.headers.get("Authorization", "")
        if not secrets.compare_digest(auth, "Bearer pianshang-local-bridge"):
            return self.json_response({"error": "unauthorized"}, 401)
        try:
            payload = self._read_json_body(limit=2 * 1024 * 1024)
            return self.json_response(self.learner.openai_compat_chat(payload))
        except (ValueError, TypeError) as err:
            return self.json_response({"error": str(err)}, 400)
        except LearningError as err:
            return self.json_response({"error": str(err)}, err.status)

    def matrix_get(self, op, query):
        from tencent_memory import MemoryCoreError
        if self.studio is None or self.memory is None or self.learner is None:
            return self.send_error(404)
        try:
            if op == "overview":
                accounts = self.studio.list_accounts()
                stats_map = {a["id"]: self.studio.compute_account_stats(a["id"]) for a in accounts}
                pending = self.studio.list_proposals(status="pending", limit=50)
                return self.json_response({
                    "memoryHealth": self.memory.health(),
                    "llmStatus": self.learner.llm_status(),
                    "accounts": accounts,
                    "browserProfiles": self.profiles.status_map(accounts) if self.profiles else {},
                    "statsByAccount": {
                        aid: {
                            "count": st["count"],
                            "total_views": st["total_views"],
                            "total_exposure": st["total_exposure"],
                            "total_likes": st["total_likes"],
                            "total_comments": st["total_comments"],
                            "total_saves": st["total_saves"],
                            "followers_count": st["followers_count"],
                            "median_views": st["median_views"],
                            "p75_views": st["p75_views"],
                            "median_exposure": st["median_exposure"],
                            "p75_exposure": st["p75_exposure"],
                            "median_ctr": st["median_ctr"],
                            "p75_ctr": st["p75_ctr"],
                            "median_watch_sec": st["median_watch_sec"],
                            "median_completion_rate": st["median_completion_rate"],
                            "p75_completion_rate": st["p75_completion_rate"],
                            "median_bounce_2s_rate": st["median_bounce_2s_rate"],
                            "median_retention_5s_rate": st["median_retention_5s_rate"],
                            "median_deep_rate": st["median_deep_rate"],
                            "p75_deep_rate": st["p75_deep_rate"],
                            "median_strict_deep_rate": st["median_strict_deep_rate"],
                            "median_follow_rate": st["median_follow_rate"],
                            "p75_follow_rate": st["p75_follow_rate"],
                            "time_slot_stats": st["time_slot_stats"],
                            "red_flags": st["red_flags"],
                            "recent_points": st["recent_points"],
                            "snapshots": st["snapshots"],
                            "insights": st["insights"],
                            "skill_verification": st["skill_verification"],
                        }
                        for aid, st in stats_map.items()
                    },
                    "reviewsByAccount": {
                        a["id"]: self.studio.list_reviews(account_id=a["id"], limit=10)
                        for a in accounts
                    },
                    "experimentsByAccount": {
                        a["id"]: self.studio.list_experiments(account_id=a["id"], limit=10)
                        for a in accounts
                    },
                    "pendingProposals": pending,
                    "crawlerStatus": self.crawler.status() if self.crawler else None,
                })
            if op == "accounts":
                return self.json_response({"accounts": self.studio.list_accounts()})
            if op == "publications":
                account_id = query.get("account_id", [""])[0] or None
                if account_id:
                    stats = self.studio.compute_account_stats(account_id)
                    return self.json_response({"publications": stats["publications"], "stats": stats})
                return self.json_response({"publications": self.studio.list_publications(limit=200)})
            if op == "memory":
                account_id = query.get("account_id", [""])[0]
                q = query.get("query", [""])[0]
                if not account_id:
                    return self.json_response({"error": "缺少 account_id。"}, 400)
                ctx = self.memory.recall_account_context(account_id, query=q, include_full_skills=True)
                stats = self.studio.compute_account_stats(account_id)
                proposals = self.studio.list_proposals(account_id=account_id, limit=40)
                return self.json_response({
                    **ctx,
                    "skill_verification": stats["skill_verification"],
                    "proposals": proposals,
                })
            if op == "settings":
                return self.json_response({
                    "model_services": self.studio.get_setting("model_services", {}),
                    "codex_model": self.studio.get_setting("codex_model", ""),
                    "notify_webhooks": self.studio.get_setting("notify_webhooks", {}),
                    "llmStatus": self.learner.llm_status(),
                })
            if op == "backup/export":
                return self.json_response(self.studio.export_full_backup())
            if op == "snapshot/load":
                key = query.get("key", ["default"])[0]
                return self.json_response(self.studio.get_workspace_snapshot(key) or {"payload": None})
            if op == "queue":
                return self.json_response({"queue": self.studio.list_publish_queue()})
            if op == "benchmarks":
                plat = query.get("platform", [""])[0] or None
                bid = query.get("id", [""])[0] or None
                if bid:
                    bm = self.studio.get_benchmark(bid)
                    return self.json_response({"benchmark": bm}) if bm else self.json_response({"error": "未找到该对标博主"}, 404)
                return self.json_response({"benchmarks": self.studio.list_benchmarks(platform=plat)})
            if op == "radar":
                plat = query.get("platform", [""])[0] or None
                sort = query.get("sort", ["ratio"])[0] or "ratio"
                include_own = query.get("include_own", ["0"])[0] in {"1", "true", "yes"}
                try:
                    min_ratio = float(query.get("min_ratio", ["0"])[0] or 0)
                except ValueError:
                    min_ratio = 0.0
                return self.json_response(self.studio.list_radar_works(
                    platform=plat, min_ratio=min_ratio, sort=sort, include_own=include_own, limit=80
                ))
            if op == "reviews":
                rid = query.get("id", [""])[0] or None
                if rid:
                    rev = self.studio.get_review(rid)
                    return self.json_response({"review": rev}) if rev else self.json_response({"error": "未找到该复盘报告"}, 404)
                aid = query.get("account_id", [""])[0] or None
                return self.json_response({"reviews": self.studio.list_reviews(account_id=aid, limit=30)})
            if op == "experiments":
                aid = query.get("account_id", [""])[0] or None
                status = query.get("status", [""])[0] or None
                return self.json_response({"experiments": self.studio.list_experiments(account_id=aid, status=status, limit=40)})
            if op == "dycli/status":
                if self.dycli is None:
                    return self.json_response({"installed": False, "loggedIn": False})
                return self.json_response(self.dycli.status())
            if op == "dycli/comments":
                from douyin_cli_bridge import DouyinCLIError
                if self.dycli is None:
                    return self.json_response({"error": "抖音官方 CLI 未初始化。"}, 404)
                try:
                    return self.json_response(self.dycli.list_comments(
                        query.get("video_id", [""])[0],
                        page_size=int(query.get("page_size", ["20"])[0] or 20),
                        page_token=query.get("page_token", ["0"])[0] or "0",
                    ))
                except DouyinCLIError as err:
                    return self.json_response({"error": str(err), "details": err.details}, err.status)
            if op == "crawler/status":
                if self.crawler is None:
                    return self.json_response({"available": False, "jobs": [], "supportedPlatforms": []})
                return self.json_response(self.crawler.status())
            if op == "crawler/job":
                if self.crawler is None:
                    return self.json_response({"error": "采集引擎未启用。"}, 404)
                jid = query.get("id", [""])[0]
                job = self.crawler.get_job(jid)
                return self.json_response({"job": job}) if job else self.json_response({"error": "未找到该采集任务。"}, 404)
            if op == "monid/status":
                if self.monid is None:
                    return self.json_response({"configured": False, "maskedKey": "", "activeJob": None})
                return self.json_response(self.monid.status())
            return self.send_error(404)
        except MemoryCoreError as err:
            return self.json_response({"error": str(err)}, err.status)
        except ValueError as err:
            return self.json_response({"error": str(err)}, 400)

    def matrix_post(self, op):
        from learning_engine import LearningError, _openai_chat_request
        from tencent_memory import MemoryCoreError
        if self.studio is None or self.memory is None or self.learner is None:
            return self.send_error(404)
        try:
            limit = 8 * 1024 * 1024 if op in {"backup/import", "snapshot/save", "publications/import"} else 512 * 1024
            data = self._read_json_body(limit=limit)
            if op == "accounts/save":
                acc = self.studio.upsert_account(data)
                sync_res = self.learner.sync_account_persona(acc, force=bool(data.get("sync_persona")))
                return self.json_response({"account": acc, "memory": sync_res})
            if op == "accounts/delete":
                ok = self.studio.delete_account(str(data.get("id") or ""))
                return self.json_response({"deleted": ok})
            if op == "publications/save":
                pub = self.studio.upsert_publication(data)
                mem = self.learner.ingest_publication(pub)
                return self.json_response({"publication": self.studio.get_publication(pub["id"]), "memory": mem})
            if op == "publications/import":
                created = self.studio.import_publications_table(
                    str(data.get("account_id") or ""),
                    str(data.get("table") or ""),
                    fmt=str(data.get("format") or "post"),
                    window_days=data.get("window_days") or 7,
                )
                synced = 0
                for pub in created:
                    if self.learner.ingest_publication(pub).get("synced"):
                        synced += 1
                return self.json_response({"imported": len(created), "synced": synced, "publications": created})
            if op == "publications/delete":
                ok = self.studio.delete_publication(str(data.get("id") or ""))
                return self.json_response({"deleted": ok})
            if op == "persona/save":
                account_id = str(data.get("account_id") or "")
                content = str(data.get("content") or "").strip()
                acc = self.studio.get_account(account_id)
                if not acc or not content:
                    raise ValueError("请提供有效账号和画像内容。")
                res = self.memory.write_core(account_id, content)
                self.studio.upsert_account({**acc, "persona_rules": content[:1900]})
                return self.json_response({"saved": True, "memory": res})
            if op == "skills/save":
                account_id = str(data.get("account_id") or "")
                name = str(data.get("name") or "").strip()
                content = str(data.get("content") or "").strip()
                desc = str(data.get("description") or "").strip()
                if not self.studio.get_account(account_id) or not name or not content:
                    raise ValueError("请填写账号、技巧名称与正文内容。")
                res = self.memory.upsert_skill(
                    agent_id=account_id, name=name, content=content, description=desc,
                    target_skill_id=data.get("skill_id") or None,
                    expected_version=data.get("expected_version") or None,
                )
                return self.json_response({"saved": True, "skill": res})
            if op == "skills/delete":
                account_id = str(data.get("account_id") or "")
                skill_id = str(data.get("skill_id") or "")
                version = int(data.get("version") or 1)
                res = self.memory.delete_skill(account_id, skill_id, version)
                return self.json_response({"deleted": True, "result": res})
            if op == "learn/run":
                account_id = str(data.get("account_id") or "")
                auto_apply = bool(data.get("auto_apply"))
                return self.json_response(self.learner.run_learning_cycle(account_id, auto_apply=auto_apply))
            if op == "learn/approve":
                prop_id = str(data.get("id") or "")
                edited = data.get("content")
                return self.json_response(self.learner.approve_proposal(prop_id, edited_content=edited))
            if op == "learn/reject":
                prop_id = str(data.get("id") or "")
                return self.json_response(self.learner.reject_proposal(prop_id))
            if op == "tools/banned-words":
                return self.json_response(self.learner.check_banned_words(
                    str(data.get("platform") or "xhs"),
                    str(data.get("title") or ""),
                    str(data.get("body") or ""),
                ))
            if op == "tools/deai":
                return self.json_response(self.learner.deai_rewrite(
                    str(data.get("account_id") or ""),
                    str(data.get("title") or ""),
                    str(data.get("body") or ""),
                    str(data.get("style_hint") or ""),
                ))
            if op == "tools/comment-painpoints":
                return self.json_response(self.learner.mine_comment_painpoints(
                    str(data.get("account_id") or ""),
                    str(data.get("comments") or ""),
                ))
            if op == "settings/save":
                if "model_services" in data and isinstance(data["model_services"], dict):
                    self.studio.set_setting("model_services", data["model_services"])
                if "codex_model" in data:
                    self.studio.set_setting("codex_model", str(data["codex_model"] or ""))
                if "notify_webhooks" in data and isinstance(data["notify_webhooks"], dict):
                    self.studio.set_setting("notify_webhooks", data["notify_webhooks"])
                return self.json_response({"saved": True, "llmStatus": self.learner.llm_status()})
            if op == "model/proxy":
                kind = str(data.get("kind") or "text")
                action = str(data.get("action") or "chat")
                cfg = (self.studio.get_setting("model_services") or {}).get(kind) or {}
                base_url = str(data.get("url") or cfg.get("url") or "").strip().rstrip("/")
                api_key = str(data.get("apiKey") or cfg.get("apiKey") or "").strip()
                if not base_url:
                    raise ValueError("请先填写模型服务 Base URL。")
                if action == "models":
                    url = base_url if base_url.endswith("/models") else base_url + "/models"
                    headers = {"Accept": "application/json"}
                    if api_key:
                        headers["Authorization"] = f"Bearer {api_key}"
                    with build_opener(NoRedirect).open(Request(url, headers=headers), timeout=15) as resp:
                        body = json.loads(resp.read(2 * 1024 * 1024))
                    ids = sorted({str(m.get("id")) for m in (body.get("data") or []) if isinstance(m, dict) and m.get("id")})
                    return self.json_response({"models": ids})
                model = str(data.get("model") or cfg.get("model") or "")
                messages = data.get("messages") or []
                text = _openai_chat_request(base_url, api_key, model, messages)
                return self.json_response({"text": text})
            if op == "backup/import":
                return self.json_response({"imported": self.studio.import_full_backup(data)})
            if op == "snapshot/save":
                key = str(data.get("key") or "default")[:64]
                return self.json_response(self.studio.save_workspace_snapshot(key, data.get("payload")))
            if op == "queue/add":
                account_ids = data.get("account_ids")
                if isinstance(account_ids, list) and account_ids:
                    items = [self.studio.enqueue_publish({**data, "account_id": aid}) for aid in account_ids]
                    return self.json_response({"added": len(items), "items": items})
                item = self.studio.enqueue_publish(data)
                return self.json_response({"added": 1, "item": item})
            if op == "queue/status":
                res = self.studio.update_queue_status(str(data.get("id") or ""), str(data.get("status") or ""), data.get("target_url"))
                return self.json_response({"result": res})
            if op == "benchmarks/save":
                return self.json_response({"benchmark": self.studio.upsert_benchmark(data)})
            if op == "benchmarks/delete":
                return self.json_response({"deleted": self.studio.delete_benchmark(str(data.get("id") or ""))})
            if op == "benchmarks/work/save":
                return self.json_response({"benchmark": self.studio.upsert_benchmark_work(data)})
            if op == "benchmarks/work/delete":
                return self.json_response({"deleted": self.studio.delete_benchmark_work(str(data.get("id") or ""))})
            if op == "benchmarks/breakdown":
                return self.json_response(self.learner.breakdown_benchmark(
                    str(data.get("id") or ""), str(data.get("target_account_id") or "")
                ))
            if op == "benchmarks/import-local":
                return self.json_response(self.learner.import_local_crawler_assets(crawler=self.crawler))
            if op == "crawler/config":
                if self.crawler is None:
                    raise ValueError("采集引擎未启用。")
                return self.json_response(self.crawler.save_config(data.get("repo_dir", "")))
            if op == "crawler/start":
                if self.crawler is None:
                    raise ValueError("采集引擎未启用。")
                return self.json_response({"job": self.crawler.start_job(data), "status": self.crawler.status()})
            if op == "crawler/cancel":
                if self.crawler is None:
                    raise ValueError("采集引擎未启用。")
                return self.json_response({"job": self.crawler.cancel_job(data.get("id", "")), "status": self.crawler.status()})
            if op == "crawler/reimport":
                if self.crawler is None:
                    raise ValueError("采集引擎未启用。")
                return self.json_response(self.crawler.reimport_job(data.get("id", ""), str(data.get("target_benchmark_id") or "")))
            if op == "browser/launch":
                if self.profiles is None:
                    raise ValueError("浏览器多开管理器未启用。")
                ids = data.get("account_ids")
                if isinstance(ids, list) and ids:
                    launched = []
                    for aid in ids[:10]:
                        acc = self.studio.get_account(str(aid))
                        if acc:
                            launched.append(self.profiles.launch(acc))
                    return self.json_response({"launched": launched, "count": len(launched)})
                acc = self.studio.get_account(str(data.get("account_id") or ""))
                if not acc:
                    raise ValueError("找不到指定账号。")
                return self.json_response(self.profiles.launch(acc, extra_url=data.get("url")))
            if op == "browser/close":
                if self.profiles is None:
                    raise ValueError("浏览器多开管理器未启用。")
                return self.json_response(self.profiles.close(str(data.get("account_id") or "")))
            if op == "browser/reset":
                if self.profiles is None:
                    raise ValueError("浏览器多开管理器未启用。")
                return self.json_response(self.profiles.reset(str(data.get("account_id") or "")))
            if op == "accounts/sync":
                if self.profiles is None:
                    raise ValueError("浏览器多开管理器未启用。")
                account_id = str(data.get("account_id") or "")
                acc = self.studio.get_account(account_id)
                if not acc:
                    raise ValueError("找不到指定账号。")
                import shutil
                found_node = None
                for cand in (
                    shutil.which("node"),
                    str(Path.home() / ".local" / "bin" / "node"),
                    "/opt/homebrew/bin/node",
                    "/usr/local/bin/node",
                ):
                    if cand and Path(cand).is_file():
                        found_node = cand
                        break
                if not found_node:
                    raise ValueError("本机未找到 Node 运行时。")
                node_bin = Path(found_node)

                def _run_sync_job(target_acc):
                    import hashlib
                    res = self.profiles.sync_account_data(target_acc, ROOT / "account_sync.mjs", node_bin)
                    if not res.get("ok"):
                        return res
                    prof = res.get("profile") or {}
                    updated_acc_payload = {**target_acc, "last_synced_at": int(time())}
                    if prof.get("nickname"):
                        updated_acc_payload["name"] = prof["nickname"]
                    if prof.get("handle"):
                        updated_acc_payload["handle"] = prof["handle"]
                    if prof.get("bio"):
                        updated_acc_payload["positioning"] = prof["bio"]
                    if prof.get("avatar_url"):
                        updated_acc_payload["avatar_url"] = prof["avatar_url"]
                    if isinstance(prof.get("followers_count"), int):
                        updated_acc_payload["followers_count"] = prof["followers_count"]
                    if isinstance(prof.get("overview"), dict) and prof["overview"]:
                        updated_acc_payload["overview"] = prof["overview"]
                    updated_acc = self.studio.upsert_account(updated_acc_payload)
                    self.learner.sync_account_persona(updated_acc, force=False)

                    saved_pubs = 0
                    synced_mem = 0
                    for item in (res.get("publications") or [])[:100]:
                        if not isinstance(item, dict) or not item.get("title"):
                            continue
                        key_src = f"{target_acc['id']}|{item.get('published_at', '')}|{item['title']}".encode("utf-8")
                        det_id = f"sync-{target_acc['id']}-{hashlib.sha1(key_src).hexdigest()[:12]}"
                        existing = self.studio.get_publication(det_id)
                        pub = self.studio.upsert_publication({
                            **(existing or {}),
                            **item,
                            "id": det_id,
                            "account_id": target_acc["id"],
                        })
                        saved_pubs += 1
                        if not existing or not existing.get("synced_to_memory"):
                            if self.learner.ingest_publication(pub).get("synced"):
                                synced_mem += 1
                    self.studio.record_daily_snapshot(target_acc["id"])
                    return {
                        "ok": True,
                        "account": updated_acc,
                        "profile": prof,
                        "savedPublications": saved_pubs,
                        "syncedToMemory": synced_mem,
                    }

                if bool(data.get("background")):
                    import threading
                    cls = type(self)
                    if not hasattr(cls, "_bg_sync_lock"):
                        cls._bg_sync_lock = threading.Lock()
                        cls._bg_sync_inflight = set()
                    with cls._bg_sync_lock:
                        if account_id in cls._bg_sync_inflight:
                            return self.json_response({"ok": True, "queued": False, "alreadyRunning": True, "background": True})
                        cls._bg_sync_inflight.add(account_id)

                    def _bg_worker():
                        try:
                            # Wait briefly for Chrome to flush newly-written login cookies to disk
                            from time import sleep as _sleep
                            _sleep(1.2)
                            fresh_acc = self.studio.get_account(account_id) or acc
                            _run_sync_job(fresh_acc)
                        except Exception:
                            pass
                        finally:
                            with cls._bg_sync_lock:
                                cls._bg_sync_inflight.discard(account_id)

                    threading.Thread(target=_bg_worker, daemon=True, name=f"bg-sync-{account_id}").start()
                    return self.json_response({"ok": True, "queued": True, "background": True})

                result = _run_sync_job(acc)
                if not result.get("ok"):
                    return self.json_response({"error": result.get("error") or "同步失败", "needLogin": bool(result.get("needLogin"))}, 400)
                return self.json_response(result)
            if op == "accounts/check-health":
                accounts = self.studio.list_accounts()
                bp = self.profiles.status_map(accounts) if self.profiles else {}
                return self.json_response({
                    "checkedAt": int(time()),
                    "accounts": accounts,
                    "browserProfiles": bp,
                })
            if op == "analytics/review":
                account_id = str(data.get("account_id") or "")
                review_type = str(data.get("review_type") or "account")
                publication_id = str(data.get("publication_id") or "")
                auto_exp = bool(data.get("auto_create_experiment"))
                return self.json_response(self.learner.run_deep_analytics_review(
                    account_id, review_type=review_type, publication_id=publication_id, auto_create_experiment=auto_exp
                ))
            if op == "reviews/delete":
                return self.json_response({"deleted": self.studio.delete_review(str(data.get("id") or ""))})
            if op == "experiments/save":
                acc_id = str(data.get("account_id") or "")
                if not self.studio.get_account(acc_id):
                    raise ValueError("请选择有效账号。")
                baseline = data.get("baseline")
                if not isinstance(baseline, dict) or not baseline:
                    st = self.studio.compute_account_stats(acc_id)
                    baseline = {
                        "median_views": st["median_views"],
                        "p75_views": st["p75_views"],
                        "median_ctr": st["median_ctr"],
                        "median_completion_rate": st["median_completion_rate"],
                        "median_deep_rate": st["median_deep_rate"],
                    }
                exp = self.studio.save_experiment({**data, "baseline": baseline})
                return self.json_response({"experiment": exp})
            if op == "experiments/status":
                eid = str(data.get("id") or "")
                status = str(data.get("status") or "active")
                notes = str(data.get("result_notes") or "")
                if status == "passed" and bool(data.get("promote_to_skill")):
                    return self.json_response(self.learner.promote_experiment_to_skill(eid, result_notes=notes))
                return self.json_response({"experiment": self.studio.update_experiment_status(eid, status, result_notes=notes)})
            if op == "experiments/delete":
                return self.json_response({"deleted": self.studio.delete_experiment(str(data.get("id") or ""))})
            if op == "tools/xhs-cards":
                return self.json_response(self.learner.generate_xhs_card_slides(
                    str(data.get("account_id") or ""),
                    str(data.get("title") or ""),
                    str(data.get("body") or ""),
                ))
            if op == "tools/rewrite-pipeline":
                return self.json_response(self.learner.rewrite_and_score_pipeline(
                    str(data.get("account_id") or ""),
                    str(data.get("title") or ""),
                    str(data.get("body") or ""),
                    str(data.get("reference_text") or ""),
                ))
            if op == "llm/preference":
                pref = str(data.get("preferred_provider") or "auto")
                if pref not in {"auto", "gemini_cli", "codex", "api"}:
                    raise ValueError("无效的模型优先通道。")
                self.studio.set_setting("preferred_llm_provider", pref)
                if "gemini_model" in data:
                    self.studio.set_setting("gemini_cli_model", str(data.get("gemini_model") or "").strip()[:64])
                return self.json_response({"ok": True, "llmStatus": self.learner.llm_status()})
            if op == "llm/test-gemini-cli":
                from gemini_cli_bridge import GeminiCLIError
                if self.learner.gemini_cli is None:
                    raise ValueError("Gemini CLI 桥接未初始化。")
                try:
                    m = str(data.get("model") or self.studio.get_setting("gemini_cli_model", "") or "")
                    return self.json_response(self.learner.gemini_cli.test_connection(model=m or None))
                except GeminiCLIError as err:
                    return self.json_response({"error": str(err)}, err.status)
            if op.startswith("dycli/"):
                from douyin_cli_bridge import DouyinCLIError
                if self.dycli is None:
                    raise ValueError("抖音官方 CLI 桥接未启用。")
                try:
                    if op == "dycli/auth/begin":
                        return self.json_response(self.dycli.auth_begin(force=bool(data.get("force"))))
                    if op == "dycli/auth/complete":
                        return self.json_response(self.dycli.auth_complete())
                    if op == "dycli/auth/logout":
                        return self.json_response(self.dycli.auth_logout())
                    if op == "dycli/sync":
                        return self.json_response(self.dycli.sync_account(self.studio, str(data.get("account_id") or "douyin-main")))
                    if op == "dycli/search":
                        return self.json_response(self.dycli.search_content(
                            str(data.get("keyword") or ""),
                            mode=str(data.get("mode") or "video"),
                            count=int(data.get("count") or 8),
                            sort_type=int(data.get("sort_type") if data.get("sort_type") is not None else 1),
                            publish_time=int(data.get("publish_time") if data.get("publish_time") is not None else 7),
                            save_to_radar=bool(data.get("save_to_radar")),
                            store=self.studio,
                        ))
                    if op == "dycli/video/text":
                        return self.json_response(self.dycli.get_video_text(str(data.get("video_id") or "")))
                    if op == "dycli/comment/post":
                        return self.json_response(self.dycli.post_comment(
                            str(data.get("video_id") or ""),
                            str(data.get("text") or ""),
                            str(data.get("reply_comment_id") or ""),
                            confirmed=bool(data.get("confirmed")),
                        ))
                    if op == "dycli/publish":
                        return self.json_response(self.dycli.publish_video(
                            str(data.get("video_path") or ""),
                            str(data.get("title") or ""),
                            str(data.get("cover_path") or ""),
                            int(data.get("private_status") or 0),
                            confirmed=bool(data.get("confirmed")),
                        ))
                except DouyinCLIError as err:
                    return self.json_response({"error": str(err), "details": err.details}, err.status)
            if op.startswith("monid/"):
                from monid_topic_engine import MonidError
                if self.monid is None:
                    return self.json_response({"error": "Monid 跨平台选题引擎未初始化。"}, 404)
                try:
                    if op == "monid/config":
                        return self.json_response(self.monid.save_config(str(data.get("api_key") or "")))
                    if op == "monid/balance":
                        return self.json_response(self.monid.check_balance(str(data.get("api_key") or "")))
                    if op == "monid/collect":
                        return self.json_response(self.monid.start_collect(data))
                    if op == "monid/distill":
                        return self.json_response(self.monid.distill_topics(
                            account_id=str(data.get("account_id") or ""),
                            user_note=str(data.get("user_note") or ""),
                        ))
                except MonidError as err:
                    return self.json_response({"error": str(err)}, err.status)
            return self.send_error(404)
        except (ValueError, TypeError, KeyError) as err:
            return self.json_response({"error": str(err)}, 400)
        except (LearningError, MemoryCoreError) as err:
            return self.json_response({"error": str(err)}, err.status)
        except (HTTPError, URLError, OSError) as err:
            return self.json_response({"error": f"上游请求失败：{err}"}, 502)

    def ext_get(self, op):
        cors = self._ext_origin()
        if not self.safe_host() or not cors or self.studio is None:
            return self.json_response({"error": "仅接受本机 SoloPress 扩展请求。"}, 403)
        if op == "state":
            return self.json_response({
                "ok": True,
                "accounts": self.studio.list_accounts(),
                "queue": self.studio.list_publish_queue(40),
                "benchmarks": self.studio.list_benchmarks(),
            }, cors_origin=cors)
        return self.send_error(404)

    def ext_post(self, op):
        cors = self._ext_origin()
        if not self.safe_host() or not cors or self.studio is None or self.learner is None:
            return self.json_response({"error": "仅接受本机 SoloPress 扩展请求。"}, 403)
        try:
            data = self._read_json_body(limit=2 * 1024 * 1024)
            if op == "queue/status":
                qid = str(data.get("id") or "")
                status = str(data.get("status") or "")
                target_url = data.get("target_url")
                res = self.studio.update_queue_status(qid, status, target_url)
                if status == "published" and isinstance(res, dict) and data.get("archive_publication", True):
                    pub = self.studio.upsert_publication({
                        "account_id": res["account_id"],
                        "title": res["title"],
                        "format": "post" if res["platform"] == "xhs" else "video",
                        "body": res["body"],
                        "tags": res["tags"],
                        "url": res.get("target_url") or "",
                        "published_at": datetime.now().strftime("%Y-%m-%d"),
                    })
                    self.learner.ingest_publication(pub)
                return self.json_response({"ok": True, "result": res}, cors_origin=cors)
            if op == "sync-metrics":
                account_id = str(data.get("account_id") or "")
                acc = self.studio.get_account(account_id)
                if not acc:
                    raise ValueError("请选择有效的 SoloPress 账号。")
                if data.get("followers_count") is not None:
                    self.studio.upsert_account({**acc, "followers_count": data["followers_count"]})
                synced_count = 0
                saved_count = 0
                for item in (data.get("publications") or [])[:100]:
                    if not isinstance(item, dict) or not str(item.get("title") or "").strip():
                        continue
                    pub = self.studio.upsert_publication({
                        **item,
                        "account_id": account_id,
                        "format": item.get("format") or ("post" if acc["platform"] == "xhs" else "video"),
                    })
                    saved_count += 1
                    if self.learner.ingest_publication(pub).get("synced"):
                        synced_count += 1
                return self.json_response({"ok": True, "saved": saved_count, "synced": synced_count}, cors_origin=cors)
            if op == "capture-benchmark":
                bm = self.studio.upsert_benchmark({
                    "platform": data.get("platform"),
                    "name": data.get("name"),
                    "url": data.get("url"),
                    "followers": data.get("followers"),
                    "bio": data.get("bio"),
                })
                added_works = 0
                for w in (data.get("works") or [])[:30]:
                    if isinstance(w, dict) and str(w.get("title") or "").strip():
                        self.studio.upsert_benchmark_work({**w, "benchmark_id": bm["id"]})
                        added_works += 1
                return self.json_response({"ok": True, "benchmark": self.studio.get_benchmark(bm["id"]), "addedWorks": added_works}, cors_origin=cors)
            return self.send_error(404)
        except (ValueError, TypeError, KeyError) as err:
            return self.json_response({"error": str(err)}, 400, cors_origin=cors)


def main():
    from browser_profiles import BrowserProfileManager
    from douyin_cli_bridge import DouyinCLIBridge
    from gemini_cli_bridge import GeminiCLIBridge
    from learning_engine import LearningEngine
    from mediacrawler_manager import MediaCrawlerManager
    from studio_store import StudioStore
    from tencent_memory import TencentMemoryClient
    from xhs_identity import XhsIdentity

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4190)
    parser.add_argument("--provider", choices=["bili", "youtube"], default="bili")
    parser.add_argument("--database")
    args = parser.parse_args()
    database = Path(args.database or ROOT.parent / "pianshang-data" / (args.provider+".sqlite3"))
    if database.resolve().is_relative_to(ROOT):
        parser.error("数据库必须放在工作台网页目录之外。")
    if args.provider == "bili":
        from bili_sync import BiliSyncStore
        store_type, prefix = BiliSyncStore, "PIANSHANG_BILI_"
    else:
        store_type, prefix = SyncStore, "PIANSHANG_YOUTUBE_"
    store = store_type(database, f"http://localhost:{args.port}",
                       os.environ.get(prefix + "CLIENT_ID", ""),
                       os.environ.get(prefix + "CLIENT_SECRET", ""))
    codex = CodexSubscription(database.resolve().parent / "codex-subscription", os.environ.get("PIANSHANG_CODEX_BIN"))
    identity = XhsIdentity(os.environ.get("PIANSHANG_XHS_APP_ID"), os.environ.get("PIANSHANG_XHS_APP_SECRET"))
    studio = StudioStore(database.resolve().parent / "studio.sqlite3")
    memory = TencentMemoryClient(
        base_url=os.environ.get("PIANSHANG_TENCENT_MEMORY_URL", "http://127.0.0.1:8420"),
        api_key=os.environ.get("TDAI_GATEWAY_API_KEY", "local-standalone"),
        settings_store=studio,
    )
    gemini_cli = GeminiCLIBridge(database.resolve().parent / "gemini-cli-workdir")
    learner = LearningEngine(studio, memory, codex=codex, gemini_cli=gemini_cli)
    profiles = BrowserProfileManager(database.resolve().parent / "chrome-profiles", ROOT / "chrome-extension")
    crawler = MediaCrawlerManager(studio, database.resolve().parent, profiles=profiles, project_root=ROOT)
    from monid_topic_engine import MonidTopicEngine
    dycli = DouyinCLIBridge(database.resolve().parent / "douyin-cli-auth")
    monid = MonidTopicEngine(studio, learner=learner)
    Thread(target=learner.bootstrap_accounts, daemon=True).start()
    service = ThreadingHTTPServer(("127.0.0.1", args.port),
                                  partial(Handler, store=store, codex=codex, xhs_identity=identity,
                                          studio=studio, memory=memory, learner=learner, profiles=profiles,
                                          crawler=crawler, dycli=dycli, monid=monid))
    Thread(target=store.sync_loop, daemon=True).start()
    print(f"SoloPress · 独印 {store.origin}/offline-preview.html", flush=True)
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        service.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        service.server_close()
        with codex.lock:
            codex.close()


if __name__ == "__main__":
    import sys
    sys.modules["sync_server"] = sys.modules[__name__]
    main()
