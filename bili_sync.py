"""Bilibili's Open Platform OAuth and signed read-only video metrics."""
from datetime import datetime, timezone
import hashlib
import hmac
import secrets
from time import time
from urllib.parse import urlencode

from sync_server import RevokedGrant, SyncError, SyncStore, YT_ID

AUTH = "https://account.bilibili.com/pc/account-pc/auth/oauth"
TOKEN = "https://api.bilibili.com/x/account-oauth2/v1/"
API = "https://member.bilibili.com/arcopen/fn/"
SCOPES = {"USER_INFO", "ARC_BASE", "ARC_DATA"}
FIELDS = {"views": "view", "likes": "like", "comments": "reply", "saves": "favorite", "shares": "share"}


def bili_headers(client_id, secret, token, *, timestamp=None, nonce=None):
    signed = {
        "x-bili-accesskeyid": client_id,
        "x-bili-content-md5": hashlib.md5(b"").hexdigest(),
        "x-bili-signature-method": "HMAC-SHA256",
        "x-bili-signature-nonce": nonce or secrets.token_hex(16),
        "x-bili-signature-version": "2.0",
        "x-bili-timestamp": str(timestamp if timestamp is not None else int(time())),
    }
    text = "\n".join(f"{key}:{value}" for key, value in sorted(signed.items()))
    signature = hmac.new(secret.encode(), text.encode(), hashlib.sha256).hexdigest()
    return {**signed, "Authorization": signature, "Access-Token": token, "Content-Type": "application/json"}


def unwrap(response):
    code = response.get("code")
    if code in {122007, 127001}:
        raise RevokedGrant("B 站授权已失效，请重新授权。")
    data = response.get("data")
    if code != 0 or not isinstance(data, dict):
        error = f"（{code}）" if isinstance(code, int) else ""
        raise SyncError("B 站开放接口请求未通过" + error + "，请检查授权和权限。")
    return data


class BiliSyncStore(SyncStore):
    provider = "bili"

    def authorize(self):
        state = self.authorization_state()
        return state, AUTH + "?" + urlencode(dict(client_id=self.client_id, gourl=self.callback, state=state))

    def read_bili(self, path, token, **query):
        url = API + path
        if query:
            url += "?" + urlencode(query)
        return unwrap(self.api(url, extra_headers=bili_headers(self.client_id, self.client_secret, token)))

    def grant(self, route, **query):
        url = TOKEN + route + "?" + urlencode(dict(client_id=self.client_id, client_secret=self.client_secret, **query))
        data = unwrap(self.api(url, form={}))
        if not data.get("access_token") or not data.get("refresh_token"):
            raise SyncError("B 站未返回完整授权凭据。")
        return data

    def finish(self, state, cookie, code):
        self.consume_state(state, cookie, code)
        grant = self.grant("token", code=code, grant_type="authorization_code")
        if not SCOPES.issubset(grant.get("scopes", [])):
            raise SyncError("请为 B 站应用开通并授权 USER_INFO、ARC_BASE、ARC_DATA。")
        profile = self.read_bili("user/account/info", grant["access_token"])
        uid = profile.get("openid") or profile.get("open_id") or ""
        if not YT_ID.fullmatch(uid):
            raise SyncError("B 站未返回有效账号标识。")
        name = profile.get("name") or profile.get("nickname") or "B 站账号"
        return self.store_grant([(uid, name, "")], grant, int(grant["expires_in"]))

    def refresh(self, db, channel):
        if channel["expires"] > time() + 90:
            return channel["access"]
        grant = self.grant("refresh_token", refresh_token=channel["refresh"], grant_type="refresh_token")
        db.execute("UPDATE channels SET access=?,refresh=?,expires=? WHERE id=?",
                   (grant["access_token"], grant["refresh_token"], int(grant["expires_in"]), channel["id"]))
        db.commit()
        return grant["access_token"]

    def disconnect(self, channel_id):
        # Account owners can revoke the platform grant from Bilibili's authorization manager.
        with self.sync_lock, self.connection() as db, db:
            channel = db.execute("SELECT * FROM channels WHERE id=?", (channel_id,)).fetchone()
            if channel:
                self.remove_authorization(db, channel)

    def fetch_works(self, token, channel):
        listing = self.read_bili("archive/viewlist", token, pn=1, ps=20, status="all")
        works = []
        for archive in listing.get("list", []):
            work_id, stamp = archive.get("resource_id", ""), archive.get("ptime")
            if not isinstance(stamp, (int, float)) or isinstance(stamp, bool) or stamp <= 0 or not YT_ID.fullmatch(work_id):
                continue
            try:
                stats = self.read_bili("data/arc/stat", token, resource_id=work_id)
            except RevokedGrant:
                raise
            except SyncError:
                # A manuscript may have been removed or not published yet.
                continue
            published = datetime.fromtimestamp(stamp, timezone.utc).isoformat()
            values = {key:stats.get(field) if type(stats.get(field)) is int and stats[field] >= 0 else None
                      for key,field in FIELDS.items()}
            values["followers"] = None
            works.append((work_id, archive.get("title") or work_id, published, values))
        if not works and any(isinstance(item.get("ptime"), int) and item["ptime"] > 0 for item in listing.get("list", [])):
            raise SyncError("B 站已返回稿件列表，但未取得稿件数据，请检查 ARC_DATA 权限。")
        return works
