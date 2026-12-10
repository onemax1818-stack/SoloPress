"""Official Xiaohongshu Web device grant for basic identity only."""

from hashlib import sha256
import json
import re
import secrets
from threading import Lock
from time import monotonic, time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, build_opener

from sync_server import NoRedirect


API = "https://openaccount.xiaohongshu.com/api/sns/v1/oauth2/"
VERIFY = "https://openaccount.xiaohongshu.com/device"


class IdentityError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def request_identity(path, payload, token=None):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = Request(API + path, json.dumps(payload).encode(), headers)
    try:
        try:
            with build_opener(NoRedirect).open(request, timeout=12) as response:
                result = json.loads(response.read(65536))
        except HTTPError as error:
            with error:
                if not 400 <= error.code < 500:
                    raise IdentityError("小红书开放平台暂时无法响应。")
                result = json.loads(error.read(65536))
    except (URLError, OSError, ValueError):
        raise IdentityError("暂时无法连接小红书开放平台。") from None
    if not isinstance(result, dict) or type(result.get("code")) is not int:
        raise IdentityError("小红书开放平台返回了无法识别的结果。")
    return result


class XhsIdentity:
    def __init__(self, app_id, app_secret, api=request_identity, clock=monotonic):
        self.credentials = {"app_id": app_id, "app_secret": app_secret}
        self.configured = bool(app_id and app_secret)
        self.api = api
        self.clock = clock
        self.sessions = {}
        self.lock = Lock()

    def dispatch(self, operation, payload):
        if operation == "status":
            return {"configured": self.configured}
        if not self.configured:
            raise IdentityError("请先在片场本机服务配置审核通过的小红书开放应用。", 503)
        if not self.lock.acquire(timeout=2):
            raise IdentityError("小红书授权请求正在处理，请稍后重试。", 409)
        try:
            now = self.clock()
            self.sessions = {key: value for key, value in self.sessions.items() if value["deadline"] > now}
            if operation == "start":
                return self.start(now)
            key = payload.get("session")
            if not isinstance(key, str) or key not in self.sessions:
                raise IdentityError("本次小红书授权已过期，请重新发起。", 410)
            return self.poll(self.sessions[key], now)
        finally:
            self.lock.release()

    def start(self, now):
        if len(self.sessions) >= 12:
            raise IdentityError("等待授权的请求过多，请稍后重试。", 429)
        result = self.api("device/code", {**self.credentials, "scopes": ["basic_info"],
                                         "scene": "web", "client_name": "片场"})
        data = result.get("data") or {}
        if result["code"] or not isinstance(data, dict):
            raise IdentityError("小红书未开启扫码授权，请检查应用凭证与 basic_info 权限。")
        device, user = data.get("device_code"), data.get("user_code")
        ttl, interval = data.get("expires_in"), data.get("interval")
        if (not isinstance(device, str) or not device or not isinstance(user, str)
                or not re.fullmatch(r"[A-Z0-9]{4}-[A-Z0-9]{4}", user)
                or type(ttl) is not int or not 1 <= ttl <= 1800 or type(interval) is not int or not 1 <= interval <= ttl):
            raise IdentityError("小红书未返回有效的设备授权信息。")
        verification_url = VERIFY + "?" + urlencode({"user_code": user})
        if data.get("verification_uri_complete") != verification_url:
            raise IdentityError("小红书返回的授权地址无法核验。")
        key = secrets.token_urlsafe(24)
        self.sessions[key] = {"device": device, "deadline": now + ttl, "next": now + interval,
                              "interval": interval, "state": "pending"}
        return {"session": key, "verificationUrl": verification_url,
                "userCode": user, "interval": interval, "expiresIn": ttl}

    def poll(self, session, now):
        if "result" in session:
            return session["result"]
        if now < session["next"]:
            return {"state": session["state"], "interval": session["interval"]}
        session["next"] = now + session["interval"]
        if "token" not in session:
            result = self.api("device/token", {**self.credentials, "device_code": session["device"]})
            code = result["code"]
            if code in (37002, 37009):
                session["state"] = "scanned" if code == 37009 else "pending"
                return {"state": session["state"], "interval": session["interval"]}
            if code == 37003:
                session["interval"] = min(session["interval"] + 5, 60)
                session["next"] = now + session["interval"]
                return {"state": session["state"], "interval": session["interval"]}
            if code:
                session["result"] = {"state": "failed"}
                session.pop("device")
                return session["result"]
            data = result.get("data") or {}
            if not isinstance(data, dict) or not data.get("access_token") or not data.get("open_id"):
                raise IdentityError("小红书未返回有效的授权结果，请重新发起。")
            session["token"] = data["access_token"]
            session["open_id"] = data["open_id"]
            session.pop("device")
        profile = self.api("batch_get_min_user_info", {}, session["token"])
        data = profile.get("data") or {}
        if (profile["code"] or not isinstance(data, dict) or data.get("open_id") != session["open_id"]
                or not isinstance(data.get("nickname"), str) or not data["nickname"].strip()):
            raise IdentityError("未能核实小红书授权账号的昵称，请重试或重新发起。")
        account_id = sha256((self.credentials["app_id"] + ":" + data["open_id"]).encode()).hexdigest()
        session["result"] = {"state": "authorized", "profile": {"id": account_id,
                             "nickname": data["nickname"].strip()[:100], "verifiedAt": int(time() * 1000)}}
        session.pop("token")
        session.pop("open_id")
        return session["result"]
