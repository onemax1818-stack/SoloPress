#!/usr/bin/env python3
"""Official Douyin Open CLI (douyin-open-cli) bridge for Pianshang Creator Studio.

Provides safe, local-only JSON wrappers around the user's installed `douyin-open-cli`:
- Non-blocking QR OAuth login (`auth login --begin` / `--complete` / `auth status` / `auth logout`)
- Official profile, follower count & published video sync (complementary to Chrome sync)
- Official V3 video / image-text search -> Low-Follower Viral Ratio Radar + transcript extraction
- Official comments query & confirmed reply/comment posting
- Explicit-confirmation official video + custom cover upload & publish (never auto-retries writes)
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
from datetime import datetime
from pathlib import Path
from time import time

NOTICE_URL = "https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html"

DEFAULT_CANDIDATES = (
    Path.home() / ".local" / "bin" / "douyin-open-cli",
    Path("/usr/local/bin/douyin-open-cli"),
    Path("/opt/homebrew/bin/douyin-open-cli"),
)


class DouyinCLIError(Exception):
    def __init__(self, message: str, status: int = 400, details: dict | None = None):
        super().__init__(message)
        self.status = status
        self.details = details or {}


def _find_cli_binary() -> str | None:
    for cand in DEFAULT_CANDIDATES:
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    found = shutil.which("douyin-open-cli")
    if found:
        return found
    return None


def _pick(obj: dict, *keys, default=None):
    if not isinstance(obj, dict):
        return default
    for k in keys:
        if k in obj and obj[k] not in (None, ""):
            return obj[k]
    return default


def _to_int(val) -> int | None:
    if val is None or val == "":
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, int):
        return val
    if isinstance(val, float):
        return int(val)
    s = str(val).strip().replace(",", "")
    m = re.match(r"^(-?\d+(?:\.\d+)?)\s*([万wW])?$", s)
    if not m:
        return None
    num = float(m.group(1))
    if m.group(2):
        num *= 10000
    return int(round(num))


def _fmt_ts(val) -> str:
    n = _to_int(val)
    if not n or n <= 0:
        return str(val or "")[:32]
    if n > 10_000_000_000:
        n = n // 1000
    try:
        return datetime.fromtimestamp(n).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def _human_error(res: dict, fallback: str = "抖音官方 CLI 请求失败") -> str:
    err = res.get("error")
    if isinstance(err, dict):
        code = str(err.get("code") or "")
        msg = str(err.get("message") or "").strip()
        if code == "AUTH_REQUIRED":
            return "尚未完成抖音官方 CLI 扫码授权或授权已失效，请先扫码登录。"
        if code == "AUTH_DEVICE_UNAVAILABLE":
            return "当前设备身份初始化失败，请稍后重试扫码登录。"
        if code == "REQUEST_TIMEOUT":
            return "请求抖音官方接口超时，请先核对实际状态再决定是否重试。"
        if msg:
            return f"{msg}（{code}）" if code else msg
    data = res.get("data")
    if isinstance(data, dict):
        for k in ("description", "message", "msg", "status_msg", "error_msg"):
            if data.get(k):
                return str(data[k])
    return fallback


class DouyinCLIBridge:
    def __init__(self, auth_root: Path | None = None):
        # Resolve executable once and keep consistent for the process lifetime
        self.bin_path = _find_cli_binary()
        self.auth_root = Path(auth_root) if auth_root else None
        self._auth_lock = threading.Lock()
        self._version_cache: str | None = None

    def _ensure_bin(self) -> str:
        if not self.bin_path:
            self.bin_path = _find_cli_binary()
        if not self.bin_path:
            raise DouyinCLIError("本机未检测到 douyin-open-cli，请确认已安装并在 ~/.local/bin 或 PATH 中。", 404)
        return self.bin_path

    def _build_env(self, account_auth_dir: Path | None = None) -> dict:
        env = os.environ.copy()
        env.setdefault("METRICS_LOG_LEVEL", "none")
        if account_auth_dir is not None:
            account_auth_dir.mkdir(parents=True, exist_ok=True)
            os.chmod(account_auth_dir, 0o700)
            env["DOUYIN_OPEN_CLI_AUTH_DIR"] = str(account_auth_dir.resolve())
        return env

    def _run_json(self, args: list[str], timeout: int = 35, account_auth_dir: Path | None = None) -> dict:
        exe = self._ensure_bin()
        cmd = [exe, *args]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout,
                env=self._build_env(account_auth_dir),
            )
        except subprocess.TimeoutExpired:
            raise DouyinCLIError("调用抖音官方 CLI 超时，请先核对状态，不要重复提交写操作。", 504)
        except OSError as exc:
            raise DouyinCLIError(f"无法启动 douyin-open-cli：{exc}", 500)

        out = (proc.stdout or "").strip()
        if not out:
            err_txt = (proc.stderr or "").strip()
            raise DouyinCLIError(err_txt[:220] or f"douyin-open-cli 返回空输出（退出码 {proc.returncode}）", 502)

        # CLI always outputs JSON; guard against any stray leading line
        try:
            parsed = json.loads(out)
        except json.JSONDecodeError:
            idx = out.find("{")
            if idx >= 0:
                parsed = json.loads(out[idx:])
            else:
                raise DouyinCLIError(f"无法解析抖音 CLI 输出：{out[:180]}", 502)

        if not isinstance(parsed, dict):
            raise DouyinCLIError("抖音 CLI 返回格式异常。", 502)
        return parsed

    def get_version(self) -> str:
        if self._version_cache is not None:
            return self._version_cache
        if not self.bin_path:
            self.bin_path = _find_cli_binary()
        if not self.bin_path:
            return ""
        try:
            proc = subprocess.run([self.bin_path, "--version"], capture_output=True, text=True, timeout=6)
            line = (proc.stdout or proc.stderr or "").strip().splitlines()[0] if (proc.stdout or proc.stderr) else ""
            self._version_cache = line.replace("douyin-open-cli version", "").strip() or line
        except Exception:
            self._version_cache = ""
        return self._version_cache

    # --- 1. Auth & Capability Matrix ---
    def status(self) -> dict:
        if not self.bin_path:
            self.bin_path = _find_cli_binary()
        if not self.bin_path:
            return {
                "installed": False,
                "binPath": "",
                "version": "",
                "loggedIn": False,
                "credentialStatus": "not_installed",
                "capabilities": {},
            }
        try:
            res = self._run_json(["auth", "status"], timeout=15)
        except DouyinCLIError as exc:
            return {
                "installed": True,
                "binPath": self.bin_path,
                "version": self.get_version(),
                "loggedIn": False,
                "credentialStatus": "error",
                "error": str(exc),
                "capabilities": {},
            }
        data = res.get("data") or {}
        logged_in = bool(data.get("logged_in"))
        missing = set(data.get("missing_scopes") or [])
        requested = set(data.get("requested_scopes") or [])

        def _cap(required_scopes: tuple[str, ...]) -> bool:
            if not logged_in:
                return False
            return all(sc not in missing for sc in required_scopes)

        return {
            "installed": True,
            "binPath": self.bin_path,
            "version": self.get_version(),
            "loggedIn": logged_in,
            "credentialStatus": str(data.get("credential_status") or ("valid" if logged_in else "missing")),
            "tokenExpired": bool(data.get("token_expired")) if data.get("token_expired") is not None else False,
            "expiresAt": data.get("expires_at") or "",
            "reauthRequired": bool(data.get("reauthorization_required")),
            "requestedCount": len(requested),
            "missingCount": len(missing),
            "missingScopes": sorted(missing),
            "capabilities": {
                "profile": _cap(("user.video.list.info",)),
                "videoRead": _cap(("user.video.list.info", "user.video.engagement.records")),
                "search": _cap(("aweme.dy.video_search_v3",)),
                "publish": _cap(("video.create",)),
                "comment": _cap(("user.video.list.info", "douyin_comment_write")),
                "avatar": _cap(("aweme_ai.avatar.manage",)),
            },
        }

    def auth_begin(self, force: bool = False) -> dict:
        with self._auth_lock:
            args = ["auth", "login", "--begin"]
            if force:
                args.append("--force")
            res = self._run_json(args, timeout=30)

        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "发起抖音扫码登录失败"), 502)

        data = res.get("data") or {}
        st = str(data.get("status") or "")
        if st == "success":
            return {
                "status": "success",
                "message": "已复用本机有效的抖音官方登录态，无需重新扫码。",
                "cliStatus": self.status(),
            }

        qr_path_str = str(data.get("qr_image_path") or "")
        qr_data_url = ""
        if qr_path_str:
            qr_file = Path(qr_path_str)
            if qr_file.is_file():
                try:
                    b64 = base64.b64encode(qr_file.read_bytes()).decode("ascii")
                    qr_data_url = f"data:image/png;base64,{b64}"
                except OSError:
                    qr_data_url = ""

        return {
            "status": st or "pending",
            "qrDataUrl": qr_data_url,
            "qrPath": qr_path_str,
            "expiresAt": data.get("expires_at") or "",
            "retryAfterSeconds": int(data.get("retry_after_seconds") or 3),
            "verificationUrl": str(data.get("verification_url") or ""),
            "noticeUrl": NOTICE_URL,
            "message": "请用抖音「扫一扫」扫描下方二维码完成登录，确认后点击「已扫码，核对登录」。",
        }

    def auth_complete(self) -> dict:
        with self._auth_lock:
            res = self._run_json(["auth", "login", "--complete"], timeout=25)
        data = res.get("data") or {}
        st = str(data.get("status") or "")
        if res.get("ok") and st == "success":
            return {
                "status": "success",
                "message": "抖音官方 CLI 登录成功！",
                "cliStatus": self.status(),
            }
        if st == "pending":
            return {
                "status": "pending",
                "retryAfterSeconds": int(data.get("retry_after_seconds") or 3),
                "expiresAt": data.get("expires_at") or "",
                "message": "尚未检测到手机端确认，请在抖音 App 点确认后再核对。",
            }
        raise DouyinCLIError(_human_error(res, "核对登录状态未完成"), 400)

    def auth_logout(self) -> dict:
        with self._auth_lock:
            res = self._run_json(["auth", "logout"], timeout=15)
        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "退出抖音官方登录失败"), 502)
        return {"ok": True, "message": "已退出抖音官方 CLI 登录态", "cliStatus": self.status()}

    # --- 2. Official Profile + Published Video Sync ---
    def sync_account(self, store, account_id: str) -> dict:
        acc = store.get_account(account_id)
        if not acc:
            raise DouyinCLIError("找不到指定账号。", 404)
        if acc.get("platform") != "dy":
            raise DouyinCLIError("该同步通道仅适用于抖音账号。", 400)

        profile_res = self._run_json(["user", "profile"], timeout=25)
        if not profile_res.get("ok"):
            raise DouyinCLIError(_human_error(profile_res, "查询抖音账号资料失败"), 401 if (profile_res.get("error") or {}).get("code") == "AUTH_REQUIRED" else 502)

        pdata = profile_res.get("data") or {}
        uinfo = _pick(pdata, "UserInfo", "user_info", "user", default=pdata)
        if not isinstance(uinfo, dict):
            uinfo = {}

        nickname = str(_pick(uinfo, "NickName", "nickname", "nick_name", "name", default="") or "").strip()
        avatar = str(_pick(uinfo, "Avatar", "avatar", "avatar_url", "avatar_thumb", default="") or "").strip()
        bio = str(_pick(uinfo, "Signature", "signature", "bio", default="") or "").strip()

        followers = _to_int(_pick(uinfo, "FollowerCount", "follower_count", "fans_count"))
        try:
            fc_res = self._run_json(["user", "follower-count"], timeout=20)
            if fc_res.get("ok"):
                fcd = fc_res.get("data") or {}
                fc_val = _to_int(_pick(fcd, "follower_count", "FollowerCount", "count", "fans_count"))
                if fc_val is None and isinstance(fcd.get("data"), dict):
                    fc_val = _to_int(_pick(fcd["data"], "follower_count", "FollowerCount", "count"))
                if fc_val is not None:
                    followers = fc_val
        except DouyinCLIError:
            pass

        upd = {**acc, "last_synced_at": int(time())}
        if nickname:
            upd["name"] = nickname
        if avatar:
            upd["avatar_url"] = avatar
        if bio and not acc.get("positioning"):
            upd["positioning"] = bio[:200]
        if isinstance(followers, int):
            upd["followers_count"] = followers
        updated_acc = store.upsert_account(upd)

        # Fetch own published videos
        saved_pubs = 0
        raw_videos = []
        vlist_res = self._run_json(["video", "list", "--count", "20"], timeout=30)
        if vlist_res.get("ok"):
            vd = vlist_res.get("data") or {}
            candidates = _pick(vd, "VideoList", "video_list", "list", "items", "aweme_list", default=[])
            if isinstance(candidates, list):
                raw_videos = candidates

        # Optionally batch-fetch stats via video get if IDs present
        detail_map = {}
        ids_to_pack = []
        for rv in raw_videos[:20]:
            if not isinstance(rv, dict):
                continue
            vid = _to_int(_pick(rv, "ItemId", "item_id", "VideoId", "video_id", "aweme_id", "id"))
            if vid and vid > 0:
                ids_to_pack.append(vid)
        if ids_to_pack:
            try:
                pack_payload = json.dumps({"VideoIds": ids_to_pack[:20]}, ensure_ascii=False)
                pack_res = self._run_json(["video", "get", "--data", pack_payload], timeout=30)
                if pack_res.get("ok"):
                    pd = pack_res.get("data") or {}
                    vinfos = _pick(pd, "VideoInfo", "video_info", "VideoInfos", "video_infos", "list", default=[])
                    if isinstance(vinfos, list):
                        for vi in vinfos:
                            if isinstance(vi, dict):
                                k = str(_pick(vi, "ItemId", "item_id", "VideoId", "video_id", "aweme_id", "id", default=""))
                                if k:
                                    detail_map[k] = vi
                    elif isinstance(vinfos, dict):
                        for k, vi in vinfos.items():
                            if isinstance(vi, dict):
                                detail_map[str(k)] = vi
            except DouyinCLIError:
                pass

        for rv in raw_videos[:30]:
            if not isinstance(rv, dict):
                continue
            vid_str = str(_pick(rv, "ItemId", "item_id", "VideoId", "video_id", "aweme_id", "id", default="") or "")
            merged = {**rv, **(detail_map.get(vid_str) or {})}
            stats = merged.get("Statistics") or merged.get("statistics") or merged.get("stats") or {}
            if not isinstance(stats, dict):
                stats = {}
            title = str(_pick(merged, "Title", "title", "Desc", "desc", "text", default="") or "").strip()
            if not title:
                title = f"抖音作品 {vid_str}" if vid_str else ""
            if not title:
                continue
            pub_at = _fmt_ts(_pick(merged, "CreateTime", "create_time", "PublishTime", "publish_time"))
            views = _to_int(_pick(stats, "PlayCount", "play_count", "ViewCount", "view_count")) or _to_int(_pick(merged, "PlayCount", "play_count", "views"))
            likes = _to_int(_pick(stats, "DiggCount", "digg_count", "LikeCount", "like_count")) or _to_int(_pick(merged, "DiggCount", "digg_count", "likes"))
            comments = _to_int(_pick(stats, "CommentCount", "comment_count")) or _to_int(_pick(merged, "CommentCount", "comment_count", "comments"))
            saves = _to_int(_pick(stats, "CollectCount", "collect_count", "FavoriteCount")) or _to_int(_pick(merged, "CollectCount", "collect_count", "saves"))
            shares = _to_int(_pick(stats, "ShareCount", "share_count")) or _to_int(_pick(merged, "ShareCount", "share_count", "shares"))
            url = str(_pick(merged, "ShareUrl", "share_url", "Url", "url", default="") or "")
            if not url and vid_str:
                url = f"https://www.douyin.com/video/{vid_str}"

            # Match existing synced publication by title or item_id to avoid duplicates & preserve Chrome metrics
            existing_pubs = store.list_publications(account_id=account_id, limit=120)
            matched = next((p for p in existing_pubs if (vid_str and vid_str in str(p.get("url") or "")) or p.get("title") == title), None)
            det_id = matched["id"] if matched else f"dycli-{account_id}-{hashlib.sha1((vid_str or title).encode('utf-8')).hexdigest()[:12]}"

            payload = {**(matched or {}), "id": det_id, "account_id": account_id, "title": title, "format": "video"}
            if pub_at:
                payload["published_at"] = pub_at
            if url:
                payload["url"] = url
            if views is not None:
                payload["views"] = views
            if likes is not None:
                payload["likes"] = likes
            if comments is not None:
                payload["comments"] = comments
            if saves is not None:
                payload["saves"] = saves
            if shares is not None:
                payload["shares"] = shares
            store.upsert_publication(payload)
            saved_pubs += 1

        store.record_daily_snapshot(account_id)
        return {
            "ok": True,
            "source": "douyin-open-cli",
            "account": updated_acc,
            "savedPublications": saved_pubs,
            "message": f"已通过抖音官方 CLI 同步「{updated_acc['name']}」（粉丝 {updated_acc.get('followers_count', 0)}，作品 {saved_pubs} 条）。",
        }

    # --- 3. Official V3 Search -> Viral Ratio Radar ---
    def search_content(
        self,
        keyword: str,
        mode: str = "video",
        count: int = 8,
        sort_type: int = 1,
        publish_time: int = 7,
        save_to_radar: bool = False,
        store=None,
    ) -> dict:
        kw = str(keyword or "").strip()
        if not kw:
            raise DouyinCLIError("请输入要搜索的关键词。", 400)
        cnt = max(1, min(20, int(count or 8)))
        sub = "image-text" if mode == "image-text" else ("all" if mode == "all" else "video")
        args = [
            "search", sub,
            "--keyword", kw,
            "--count", str(cnt),
            "--sort-type", str(max(0, min(2, int(sort_type)))),
            "--publish-time", str(publish_time if publish_time in (0, 1, 7, 180) else 7),
        ]
        res = self._run_json(args, timeout=35)
        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "抖音官方 V3 搜索失败"), 502)

        data = res.get("data") or {}
        raw_list = _pick(data, "video_list", "result", "data", "aweme_list", "items", default=[])
        if not isinstance(raw_list, list):
            raw_list = []

        items = []
        saved_count = 0
        for r in raw_list:
            if not isinstance(r, dict):
                continue
            inner = r.get("aweme_info") or r.get("video_info") or r
            if not isinstance(inner, dict):
                continue
            author = inner.get("author") or inner.get("Author") or {}
            if not isinstance(author, dict):
                author = {}
            stats = inner.get("statistics") or inner.get("Statistics") or {}
            if not isinstance(stats, dict):
                stats = {}

            item_id = str(_pick(inner, "aweme_id", "item_id", "video_id", "id", default="") or "")
            title = str(_pick(inner, "desc", "title", "caption", "text", default="") or "").strip()
            if not title:
                continue
            author_name = str(_pick(author, "nickname", "nick_name", "name", default="抖音创作者") or "抖音创作者").strip()
            author_followers = _to_int(_pick(author, "follower_count", "fans_count", "followers")) or 0
            likes = _to_int(_pick(stats, "digg_count", "like_count")) or _to_int(_pick(inner, "digg_count", "likes")) or 0
            comments = _to_int(_pick(stats, "comment_count")) or _to_int(_pick(inner, "comment_count", "comments")) or 0
            saves = _to_int(_pick(stats, "collect_count", "favorite_count")) or _to_int(_pick(inner, "collect_count", "saves")) or 0
            shares = _to_int(_pick(stats, "share_count")) or 0
            views = _to_int(_pick(stats, "play_count")) or _to_int(_pick(inner, "play_count", "views"))
            hq_text = str(_pick(inner, "high_quality_text", "transcript", default="") or _pick(r, "high_quality_text", default="") or "").strip()
            pub_at = _fmt_ts(_pick(inner, "create_time", "publish_time"))
            share_url = str(_pick(inner, "share_url", "url", default="") or (f"https://www.douyin.com/video/{item_id}" if item_id else ""))
            ratio = round(likes / author_followers, 2) if author_followers > 0 else None

            entry = {
                "item_id": item_id,
                "title": title,
                "author_name": author_name,
                "author_followers": author_followers,
                "likes": likes,
                "comments": comments,
                "saves": saves,
                "shares": shares,
                "views": views,
                "published_at": pub_at,
                "url": share_url,
                "high_quality_text": hq_text,
                "like_follower_ratio": ratio,
                "is_low_fan_hit": bool(ratio is not None and (ratio >= 5.0 or (author_followers <= 50000 and ratio >= 2.0 and likes >= 100))),
            }
            items.append(entry)

            if save_to_radar and store is not None:
                bm_id = f"bm-dy-{hashlib.sha1(author_name.encode('utf-8')).hexdigest()[:8]}"
                store.upsert_benchmark({
                    "id": bm_id,
                    "platform": "dy",
                    "name": author_name,
                    "followers": author_followers,
                    "notes": f"来自抖音官方 V3 搜索「{kw}」",
                })
                wk_id = f"bmw-dy-{hashlib.sha1((item_id or title).encode('utf-8')).hexdigest()[:10]}"
                store.upsert_benchmark_work({
                    "id": wk_id,
                    "benchmark_id": bm_id,
                    "title": title,
                    "url": share_url,
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                    "saves": saves,
                    "published_at": pub_at,
                    "transcript": hq_text,
                })
                saved_count += 1

        return {
            "ok": True,
            "keyword": kw,
            "mode": sub,
            "count": len(items),
            "savedToRadar": saved_count,
            "items": items,
        }

    def get_video_text(self, video_id: str) -> dict:
        vid = re.sub(r"\D+", "", str(video_id or ""))
        if not vid:
            raise DouyinCLIError("请提供有效的纯数字抖音作品 ID（可从作品链接中的 /video/ 后提取）。", 400)
        res = self._run_json(["video", "text", "--video-id", vid], timeout=30)
        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "获取作品文本失败"), 502)
        data = res.get("data") or {}
        text = str(_pick(data, "high_quality_text", "text", "content", default="") or "").strip()
        return {"ok": True, "video_id": vid, "text": text}

    # --- 4. Comments Query & Confirmed Reply/Create ---
    def list_comments(self, video_id: str, page_size: int = 20, page_token: str = "0") -> dict:
        vid = re.sub(r"\D+", "", str(video_id or ""))
        if not vid:
            raise DouyinCLIError("请提供有效的抖音作品 ID。", 400)
        ps = max(1, min(50, int(page_size or 20)))
        res = self._run_json([
            "comment", "list",
            "--video-id", vid,
            "--page-size", str(ps),
            "--page-token", str(page_token or "0"),
        ], timeout=25)
        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "查询作品评论失败"), 502)
        data = res.get("data") or {}
        raw_list = _pick(data, "comments", "Comments", "list", "comment_list", default=[])
        if not isinstance(raw_list, list):
            raw_list = []
        comments = []
        for c in raw_list:
            if not isinstance(c, dict):
                continue
            user = c.get("user") or c.get("User") or {}
            if not isinstance(user, dict):
                user = {}
            comments.append({
                "comment_id": str(_pick(c, "comment_id", "CommentId", "cid", "id", default="")),
                "text": str(_pick(c, "text", "Text", "content", default="")),
                "author": str(_pick(user, "nickname", "NickName", "name", default=_pick(c, "author", default="抖音用户"))),
                "likes": _to_int(_pick(c, "digg_count", "DiggCount", "like_count", "likes")) or 0,
                "reply_count": _to_int(_pick(c, "reply_comment_total", "ReplyCount", "reply_count")) or 0,
                "created_at": _fmt_ts(_pick(c, "create_time", "CreateTime")),
            })
        return {
            "ok": True,
            "video_id": vid,
            "comments": comments,
            "has_more": bool(_pick(data, "has_more", "HasMore", default=False)),
            "cursor": str(_pick(data, "cursor", "Cursor", "next_page_token", default="0")),
        }

    def post_comment(self, video_id: str, text: str, reply_comment_id: str = "", confirmed: bool = False) -> dict:
        vid = re.sub(r"\D+", "", str(video_id or ""))
        content = str(text or "").strip()
        if not vid or not content:
            raise DouyinCLIError("请填写目标作品 ID 和评论内容。", 400)
        if not confirmed:
            return {
                "ok": True,
                "needsConfirmation": True,
                "preview": {
                    "video_id": vid,
                    "reply_comment_id": str(reply_comment_id or "").strip(),
                    "text": content,
                },
                "message": "请核对作品与评论正文，确认后提交发送。",
            }
        rcid = str(reply_comment_id or "").strip()
        if rcid:
            args = ["comment", "reply", "--video-id", vid, "--comment-id", rcid, "--text", content, "--yes"]
        else:
            args = ["comment", "create", "--video-id", vid, "--text", content, "--yes"]
        res = self._run_json(args, timeout=25)
        if not res.get("ok"):
            raise DouyinCLIError(_human_error(res, "发布评论失败"), 502)
        return {"ok": True, "message": "回复已提交" if rcid else "评论已提交"}

    # --- 5. Explicit-Confirmation Official Video + Cover Publish ---
    def publish_video(
        self,
        video_path: str,
        title: str,
        cover_path: str = "",
        private_status: int = 0,
        confirmed: bool = False,
    ) -> dict:
        vp = Path(str(video_path or "").strip()).expanduser()
        clean_title = str(title or "").strip()[:1000]
        if not clean_title:
            raise DouyinCLIError("请填写投稿标题/文案。", 400)
        if not vp.is_file():
            raise DouyinCLIError(f"找不到本地视频文件：{vp}", 400)

        cp = Path(str(cover_path or "").strip()).expanduser() if str(cover_path or "").strip() else None
        if cp is not None and not cp.is_file():
            raise DouyinCLIError(f"找不到本地封面图片：{cp}", 400)

        vis_map = {0: "全部人可见", 1: "仅自己可见", 2: "好友可见"}
        priv = int(private_status) if int(private_status) in (0, 1, 2) else 0

        plan = {
            "videoFile": vp.name,
            "videoPath": str(vp.resolve()),
            "videoSizeMB": round(vp.stat().st_size / (1024 * 1024), 2),
            "coverFile": cp.name if cp else "",
            "coverPath": str(cp.resolve()) if cp else "",
            "title": clean_title,
            "privateStatus": priv,
            "visibilityLabel": vis_map[priv],
        }
        if not confirmed:
            return {
                "ok": True,
                "needsConfirmation": True,
                "plan": plan,
                "message": "请核对视频文件、封面图、可见范围与最终文案，确认后正式投稿。",
            }

        # Step A: Optional custom cover upload -> image_id
        image_id = ""
        if cp is not None:
            img_res = self._run_json(["video", "upload-image", "--file", str(cp.resolve()), "--yes"], timeout=90)
            if not img_res.get("ok"):
                raise DouyinCLIError(_human_error(img_res, "自定义封面上传失败，已停止后续投稿"), 502)
            img_data = img_res.get("data") or {}
            img_obj = img_data.get("image") if isinstance(img_data.get("image"), dict) else img_data
            image_id = str(_pick(img_obj, "image_id", "ImageId", default="") or "")
            if not image_id:
                raise DouyinCLIError("封面上传未返回 image_id，已停止后续投稿。", 502)

        # Step B: Video upload -> encrypted video_id
        up_res = self._run_json(["video", "upload", "--file", str(vp.resolve()), "--yes"], timeout=300)
        if not up_res.get("ok"):
            raise DouyinCLIError(
                _human_error(up_res, "视频上传失败，未执行投稿"),
                502,
                details={"image_id": image_id},
            )
        up_data = up_res.get("data") or {}
        up_vid_obj = up_data.get("video") if isinstance(up_data.get("video"), dict) else up_data
        encrypted_video_id = str(_pick(up_vid_obj, "video_id", "VideoId", default="") or "")
        if not encrypted_video_id:
            raise DouyinCLIError("视频上传未返回 video_id，已停止投稿，请核对后台状态。", 502, details={"image_id": image_id})

        # Step C: Official publish via --data @temp_utf8.json --yes (never auto-retry)
        body = {
            "video_id": encrypted_video_id,
            "text": clean_title,
            "private_status": priv,
            "publish_way": 0,
        }
        if image_id:
            body["custom_cover_image_url"] = image_id

        tmp_file = None
        try:
            with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".json", delete=False) as tf:
                json.dump(body, tf, ensure_ascii=False)
                tmp_file = tf.name
            pub_res = self._run_json(["video", "publish", "--data", f"@{tmp_file}", "--yes"], timeout=90)
        finally:
            if tmp_file and os.path.exists(tmp_file):
                try:
                    os.unlink(tmp_file)
                except OSError:
                    pass

        if not pub_res.get("ok"):
            raise DouyinCLIError(
                _human_error(pub_res, "视频已上传但正式投稿未确认成功，请勿重复上传，先核对抖音作品列表"),
                502,
                details={"video_id": encrypted_video_id, "image_id": image_id},
            )
        pub_data = pub_res.get("data") or {}
        item_id = str(_pick(pub_data, "item_id", "ItemId", "aweme_id", default="") or "")
        return {
            "ok": True,
            "message": "运行成功，投稿已提交（审核与展示状态请在抖音作品列表核对）。",
            "itemId": item_id,
            "videoId": encrypted_video_id,
            "imageId": image_id,
            "plan": plan,
        }
