"""Cross-platform viral topic collector & distiller powered by Monid (freeapi.so / monid.ai).

Supports:
- Free tier ($0.00, provider `sft`): YouTube search, TikTok search, YouTube channel videos,
  Reddit top posts, TikTok transcripts, YouTube top comments.
- Optional low-cost paid tier: X (`twitterdata.io`), Xiaohongshu (`anyapi`), Douyin (`tikhub`).
- One-click 10 data-backed topic distillation using SoloPress's configured LLM router.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import os
import re
import secrets
from threading import Lock, Thread
from time import sleep, time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

API_BASE = "https://api.monid.ai"
OVERFLOW_KEYS = {"download_link", "content_type", "link_expires_at", "file_expires_at"}


class MonidError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _split_list(val):
    if isinstance(val, list):
        return [str(x).strip() for x in val if str(x).strip()]
    return [s.strip() for s in re.split(r"[,，、\n]+", str(val or "")) if s.strip()]


def _mask_key(k):
    s = str(k or "").strip()
    if not s:
        return ""
    if len(s) <= 8:
        return "*" * len(s)
    return f"{s[:4]}••••{s[-4:]}"


def _find_rows(obj):
    if isinstance(obj, list) and obj and isinstance(obj[0], dict):
        return obj
    if isinstance(obj, dict):
        for v in obj.values():
            r = _find_rows(v)
            if r:
                return r
    return []


def _find_key_list(obj, target_key):
    if not isinstance(obj, dict):
        return None
    if isinstance(obj.get(target_key), list):
        return obj[target_key]
    for v in obj.values():
        if isinstance(v, dict):
            r = _find_key_list(v, target_key)
            if r is not None:
                return r
    return None


def _handle_of(v):
    if not isinstance(v, dict):
        return ""
    a = v.get("author")
    if isinstance(a, dict):
        return str(a.get("handle") or a.get("displayName") or a.get("name") or "")
    ch = v.get("channel")
    if isinstance(ch, dict) and ch.get("name"):
        return str(ch.get("name"))
    return str(a or "")


def _text_of(o):
    if isinstance(o, str):
        return o
    if isinstance(o, dict):
        if isinstance(o.get("text"), str):
            return o["text"]
        if isinstance(o.get("transcript"), str):
            return o["transcript"]
        data = o.get("data")
        if isinstance(data, dict) and isinstance(data.get("text"), str):
            return data["text"]
    return ""


def _zh_error(err):
    e = str(err or "请求失败")
    m = re.search(r"Rate limited\. Retry after (\d+)s", e, re.I)
    if m:
        mins = max(1, (int(m.group(1)) + 59) // 60)
        return f"免费额度暂时用完，约 {mins} 分钟后恢复"
    if re.search(r"temporarily unavailable", e, re.I):
        return "上游接口暂时不可用"
    if re.search(r"Nothing was found", e, re.I):
        return "没有找到匹配内容"
    return e[:120]


def _extract_json_block(text):
    raw = str(text or "").strip()
    m = re.search(r"```(?:json)?\s*([\[{][\s\S]*[\]}])\s*```", raw)
    if m:
        raw = m.group(1)
    for start_ch, end_ch in (("[", "]"), ("{", "}")):
        i = raw.find(start_ch)
        j = raw.rfind(end_ch)
        if i != -1 and j > i:
            try:
                return json.loads(raw[i:j + 1])
            except json.JSONDecodeError:
                continue
    return None


class MonidTopicEngine:
    def __init__(self, studio_store, learner=None):
        self.studio = studio_store
        self.learner = learner
        self.lock = Lock()
        self.active_job = None

    def _get_api_key(self, override=""):
        k = str(override or "").strip()
        if k:
            return k
        saved = str(self.studio.get_setting("monid_api_key", "") or "").strip()
        if saved:
            return saved
        return str(os.environ.get("MONID_API_KEY") or "").strip()

    def _http_json(self, method, path, api_key, body=None, timeout=60):
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = Request(
            API_BASE + path,
            data=data,
            method=method,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "User-Agent": "SoloPress/1.0",
            },
        )
        try:
            with urlopen(req, timeout=timeout) as resp:
                raw = resp.read().decode("utf-8", "replace")
                return resp.status, (json.loads(raw) if raw else {})
        except HTTPError as err:
            raw = err.read().decode("utf-8", "replace")
            try:
                parsed = json.loads(raw) if raw else {}
            except json.JSONDecodeError:
                parsed = {"error": raw[:200]}
            return err.code, parsed
        except URLError as err:
            raise MonidError(f"无法连接 api.monid.ai：{err.reason}", 502)

    def _fetch_sfs_file(self, url):
        pu = urlsplit(str(url or ""))
        host = pu.hostname or ""
        if pu.scheme != "https" or not (host == "sfs.monid.ai" or (host.startswith("sfs.") and host.endswith(".monid.ai"))):
            return None
        req = Request(url, headers={"User-Agent": "SoloPress/1.0"})
        with urlopen(req, timeout=90) as resp:
            return json.loads(resp.read().decode("utf-8", "replace"))

    def check_balance(self, api_key_override=""):
        key = self._get_api_key(api_key_override)
        if not key:
            raise MonidError("请先填入 Monid API Key（可在 freeapi.so / app.monid.ai 免费注册获取）。", 400)
        status, payload = self._http_json("GET", "/v1/wallet/balance", key, timeout=20)
        if status == 401:
            raise MonidError("Monid API Key 无效或已过期（HTTP 401）。", 401)
        if status >= 400:
            msg = payload.get("message") or payload.get("error") or f"HTTP {status}"
            raise MonidError(f"查询余额失败：{msg}", 502)
        bal = payload.get("balance")
        if isinstance(bal, dict):
            val = bal.get("value", bal.get("amount"))
        else:
            val = bal if bal is not None else payload.get("amount", payload.get("usd"))
        return {"ok": True, "balance": val, "raw": payload}

    def save_config(self, api_key):
        cleaned = str(api_key or "").strip()
        self.studio.set_setting("monid_api_key", cleaned)
        res = {"configured": bool(cleaned), "maskedKey": _mask_key(cleaned)}
        if cleaned:
            try:
                b = self.check_balance(cleaned)
                res["balance"] = b.get("balance")
                res["verified"] = True
            except MonidError as err:
                res["verified"] = False
                res["warning"] = str(err)
        return res

    def status(self):
        key = self._get_api_key()
        last_col = self.studio.get_setting("monid_last_collection", None)
        last_topics = self.studio.get_setting("monid_last_topics", None)
        with self.lock:
            job = dict(self.active_job) if self.active_job else None
        return {
            "configured": bool(key),
            "maskedKey": _mask_key(key),
            "activeJob": job,
            "lastCollection": last_col if isinstance(last_col, dict) else None,
            "lastTopics": last_topics if isinstance(last_topics, dict) else None,
        }

    @staticmethod
    def build_plan(params):
        keywords = _split_list(params.get("keywords"))[:4]
        channel = str(params.get("channel") or "").strip()
        subreddits = _split_list(params.get("subreddits"))[:3]
        x_users = _split_list(params.get("x_users"))[:4]
        xhs_kw = _split_list(params.get("xhs_keywords"))[:3]
        dy_kw = _split_list(params.get("dy_keywords"))[:3]
        time_range = str(params.get("range") or "").strip()
        deep = bool(params.get("deep", True))

        jobs = []
        for q in keywords:
            jobs.append({
                "src": "yt", "paid": 0.0, "q": q,
                "label": f"YouTube 搜「{q}」",
                "provider": "sft", "endpoint": "/free/youtube/search",
                "input": {"body": {"query": q, "limit": 10}},
            })
            tt_body = {"query": q, "limit": 20, "sortBy": "most-liked"}
            if time_range in {"this-week", "this-month", "this-year", "today"}:
                tt_body["postedWithin"] = time_range
            jobs.append({
                "src": "tt", "paid": 0.0, "q": q,
                "label": f"TikTok 搜「{q}」",
                "provider": "sft", "endpoint": "/free/tiktok/search",
                "input": {"body": tt_body},
            })
        if channel:
            jobs.append({
                "src": "ch", "paid": 0.0, "ch": channel,
                "label": f"频道 {channel} 最近视频",
                "provider": "sft", "endpoint": "/free/youtube/channel-videos",
                "input": {"body": {"channel": channel, "limit": 10}},
            })
        for sub in subreddits:
            clean_sub = re.sub(r"^r/", "", sub, flags=re.I)
            jobs.append({
                "src": "rd", "paid": 0.0, "sub": clean_sub,
                "label": f"Reddit r/{clean_sub}",
                "provider": "sft", "endpoint": "/free/reddit/subreddit-posts",
                "input": {"body": {"subreddit": clean_sub, "sort": "top", "postedWithin": "this-month", "limit": 15}},
            })
        for u in x_users:
            clean_u = u.lstrip("@")
            jobs.append({
                "src": "x", "paid": 0.00025, "u": clean_u,
                "label": f"X @{clean_u}",
                "provider": "twitterdata.io", "endpoint": "/users/tweets",
                "input": {"queryParams": {"username": clean_u, "filter": "original", "limit": 50}},
            })
        for q in xhs_kw:
            jobs.append({
                "src": "xhs", "paid": 0.012, "q": q,
                "label": f"小红书搜「{q}」",
                "provider": "anyapi", "endpoint": "/rednote.search",
                "input": {"body": {"query": q, "sort": "general", "max_cost_usd": 0.012}},
            })
        for q in dy_kw:
            jobs.append({
                "src": "dy", "paid": 0.01, "q": q,
                "label": f"抖音搜「{q}」",
                "provider": "tikhub", "endpoint": "/api/v1/douyin/search/fetch_general_search_v2",
                "input": {"body": {
                    "keyword": q, "sort_type": "1", "content_type": "1",
                    "publish_time": "0", "filter_duration": "0",
                    "cursor": 0, "search_id": "", "backtrace": "",
                }},
            })
        deep_n = ((3 if keywords else 0) + (3 if (keywords or channel) else 0)) if deep else 0
        free_calls = sum(1 for j in jobs if not j["paid"]) + deep_n
        paid_calls = sum(1 for j in jobs if j["paid"])
        max_cost = round(sum(j["paid"] for j in jobs), 5)
        return {
            "jobs": jobs,
            "deep": deep,
            "deepN": deep_n,
            "freeCalls": free_calls,
            "paidCalls": paid_calls,
            "maxCostUsd": max_cost,
            "channel": channel,
        }

    def _run_monid_once(self, api_key, provider, endpoint, payload):
        body = {"provider": provider, "endpoint": endpoint}
        if payload:
            body["input"] = payload
        status, j = self._http_json("POST", "/v1/run", api_key, body=body, timeout=60)
        if not isinstance(j, dict) or not j.get("runId"):
            err_msg = (j.get("error", {}).get("message") if isinstance(j.get("error"), dict) else None) or j.get("message") or j.get("error") or f"HTTP {status}"
            if status == 401:
                err_msg = f"{err_msg}（Key 无效）"
            elif status == 402:
                err_msg = f"{err_msg}（余额不足）"
            return {"ok": False, "httpStatus": status, "cost": 0.0, "output": None, "error": str(err_msg)}

        run_id = str(j["runId"])
        t0 = time()
        while j.get("status") not in {"COMPLETED", "FAILED"} and (time() - t0) < 180:
            sleep(1.5)
            _, polled = self._http_json("GET", f"/v1/runs/{run_id}", api_key, timeout=30)
            if isinstance(polled, dict) and polled.get("runId"):
                j = polled

        pr = j.get("providerResponse") or {}
        hs = int(pr.get("httpStatus") or 0)
        out = pr.get("data") if pr.get("data") is not None else (pr.get("error") if pr.get("error") is not None else j.get("output"))
        if isinstance(out, dict) and len(out) == 1:
            only_val = next(iter(out.values()))
            if isinstance(only_val, dict) and set(only_val.keys()).issubset(OVERFLOW_KEYS) and only_val.get("download_link"):
                try:
                    downloaded = self._fetch_sfs_file(only_val["download_link"])
                    if downloaded is not None:
                        out = downloaded
                except Exception:
                    pass

        ok = j.get("status") == "COMPLETED" and hs < 400
        cost_val = float((j.get("cost") or {}).get("value") or 0.0)
        err_out = None
        if not ok:
            if isinstance(out, dict):
                err_out = out.get("message") or (out.get("error", {}).get("message") if isinstance(out.get("error"), dict) else out.get("error"))
            err_out = str(err_out or j.get("status") or "调用失败")
        return {"ok": ok, "httpStatus": hs, "cost": cost_val, "output": out if ok else None, "error": err_out}

    def _run_monid_with_retry(self, api_key, provider, endpoint, payload):
        r = self._run_monid_once(api_key, provider, endpoint, payload)
        if not r["ok"] and re.search(r"temporarily unavailable|timed out", str(r.get("error") or ""), re.I):
            sleep(3.0)
            r = self._run_monid_once(api_key, provider, endpoint, payload)
        return r

    @staticmethod
    def _normalize_into(data, job, out):
        if not out:
            return
        src = job["src"]
        if src == "yt":
            for v in _find_rows(out):
                if not v.get("title"):
                    continue
                data["yt"].append({
                    "title": str(v.get("title") or "")[:140],
                    "ch": _handle_of(v),
                    "views": int(v.get("views") or 0),
                    "dur": v.get("durationSeconds"),
                    "url": str(v.get("url") or ""),
                    "thumb": str(v.get("thumbnailUrl") or ""),
                    "q": job.get("q", ""),
                })
        elif src == "tt":
            for v in _find_rows(out):
                data["tt"].append({
                    "title": str(v.get("text") or v.get("title") or "")[:140],
                    "ch": _handle_of(v),
                    "views": int(v.get("views") or 0),
                    "likes": int(v.get("likes") or 0),
                    "dur": v.get("durationSeconds"),
                    "url": str(v.get("url") or ""),
                    "thumb": str(v.get("thumbnailUrl") or ""),
                    "q": job.get("q", ""),
                })
        elif src == "ch":
            for v in _find_rows(out):
                if not v.get("title"):
                    continue
                data["ch"].append({
                    "title": str(v.get("title") or "")[:140],
                    "ch": _handle_of(v) or job.get("ch", ""),
                    "views": int(v.get("views") or 0),
                    "dur": v.get("durationSeconds"),
                    "url": str(v.get("url") or ""),
                    "thumb": str(v.get("thumbnailUrl") or ""),
                    "date": str(v.get("postedAt") or "")[:10],
                })
        elif src == "rd":
            for p in _find_rows(out):
                if not p.get("title"):
                    continue
                data["rd"].append({
                    "title": str(p.get("title") or "")[:180],
                    "sub": str(p.get("subreddit") or job.get("sub", "")),
                    "likes": int(p.get("likes") or p.get("score") or 0),
                    "comments": int(p.get("comments") or p.get("num_comments") or 0),
                    "url": str(p.get("url") or ""),
                })
        elif src == "x":
            for t in _find_rows(out):
                s = t.get("stats") or {}
                created = t.get("created_at")
                date_str = ""
                if isinstance(created, (int, float)) and created > 0:
                    date_str = datetime.fromtimestamp(created, tz=timezone.utc).strftime("%Y-%m-%d")
                data["x"].append({
                    "ch": f"@{job.get('u', '')}",
                    "title": re.sub(r"\s+", " ", str(t.get("text") or "")).strip()[:200],
                    "views": int(s.get("views") or 0),
                    "likes": int(s.get("likes") or 0),
                    "url": str(t.get("url") or ""),
                    "date": date_str,
                })
        elif src == "xhs":
            for n in _find_rows(out):
                nid = n.get("noteId") or n.get("id")
                if not nid:
                    continue
                data["xhs"].append({
                    "title": str(n.get("title") or n.get("description") or "")[:90],
                    "ch": str(n.get("authorNickname") or n.get("author_name") or ""),
                    "likes": int(n.get("likeCount") if n.get("likeCount") is not None else (n.get("like_count") or 0)),
                    "collects": int(n.get("collectCount") if n.get("collectCount") is not None else (n.get("collect_count") or 0)),
                    "comments": int(n.get("commentCount") if n.get("commentCount") is not None else (n.get("comment_count") or 0)),
                    "url": str(n.get("url") or f"https://www.xiaohongshu.com/explore/{nid}"),
                    "thumb": str(n.get("image") or n.get("image_url") or ""),
                    "q": job.get("q", ""),
                })
        elif src == "dy":
            for b in (_find_key_list(out, "business_data") or []):
                v = ((b.get("data") or {}).get("aweme_info") or b.get("aweme_info")) if isinstance(b, dict) else None
                if not isinstance(v, dict) or not v.get("aweme_id"):
                    continue
                s = v.get("statistics") or {}
                raw_desc = str(v.get("desc") or "").split("\n")[0].strip()
                clean_title = re.sub(r"#\S+", "", raw_desc).strip() or raw_desc
                dur_ms = v.get("duration")
                ct = v.get("create_time")
                cover_list = ((v.get("video") or {}).get("cover") or {}).get("url_list") or []
                data["dy"].append({
                    "title": clean_title[:90],
                    "ch": str((v.get("author") or {}).get("nickname") or ""),
                    "likes": int(s.get("digg_count") or 0),
                    "collects": int(s.get("collect_count") or 0),
                    "comments": int(s.get("comment_count") or 0),
                    "shares": int(s.get("share_count") or 0),
                    "dur": round(dur_ms / 1000) if isinstance(dur_ms, (int, float)) and dur_ms > 0 else None,
                    "url": f"https://www.douyin.com/video/{v['aweme_id']}",
                    "thumb": str(cover_list[0]) if cover_list else "",
                    "date": datetime.fromtimestamp(ct, tz=timezone.utc).strftime("%Y-%m-%d") if isinstance(ct, (int, float)) and ct > 0 else "",
                    "q": job.get("q", ""),
                })

    @staticmethod
    def _dedupe_sort(items, key_field="url", score_fn=None):
        seen = set()
        out = []
        for it in items:
            k = it.get(key_field) or it.get("title")
            if not k or k in seen:
                continue
            seen.add(k)
            out.append(it)
        if score_fn:
            out.sort(key=score_fn, reverse=True)
        return out

    def start_collect(self, params):
        api_key = self._get_api_key(params.get("api_key"))
        if not api_key:
            raise MonidError("请先填写 Monid API Key（在 freeapi.so / app.monid.ai 免费领取，YouTube / TikTok / Reddit 全免费）。", 400)
        plan = self.build_plan(params)
        if not plan["jobs"]:
            raise MonidError("请至少填写一个赛道关键词、对标频道或 Reddit 板块。", 400)

        with self.lock:
            if self.active_job and self.active_job.get("status") == "running":
                raise MonidError("已有跨平台爆款搜集任务正在运行，请稍候完成后再试。", 409)
            job_id = f"monid-{secrets.token_hex(4)}"
            job_state = {
                "id": job_id,
                "status": "running",
                "startedAt": int(time()),
                "finishedAt": 0,
                "total": len(plan["jobs"]) + plan["deepN"],
                "done": 0,
                "totalCostUsd": 0.0,
                "logs": [],
                "params": {
                    "keywords": str(params.get("keywords") or ""),
                    "channel": str(params.get("channel") or ""),
                    "subreddits": str(params.get("subreddits") or ""),
                    "x_users": str(params.get("x_users") or ""),
                    "xhs_keywords": str(params.get("xhs_keywords") or ""),
                    "dy_keywords": str(params.get("dy_keywords") or ""),
                    "range": str(params.get("range") or ""),
                    "deep": bool(params.get("deep", True)),
                },
                "data": {"yt": [], "tt": [], "ch": [], "cm": [], "rd": [], "x": [], "xhs": [], "dy": []},
                "error": "",
            }
            self.active_job = job_state

        def _worker():
            data = {"yt": [], "tt": [], "ch": [], "cm": [], "rd": [], "x": [], "xhs": [], "dy": []}
            data_lock = Lock()

            def _record(label, provider, endpoint, res):
                with self.lock:
                    if not self.active_job or self.active_job["id"] != job_id:
                        return
                    self.active_job["done"] += 1
                    self.active_job["totalCostUsd"] = round(self.active_job["totalCostUsd"] + float(res.get("cost") or 0.0), 6)
                    self.active_job["logs"].append({
                        "label": label,
                        "provider": provider,
                        "endpoint": endpoint,
                        "ok": bool(res.get("ok")),
                        "cost": float(res.get("cost") or 0.0),
                        "error": _zh_error(res.get("error")) if not res.get("ok") else "",
                    })

            def _exec_primary(j):
                res = self._run_monid_with_retry(api_key, j["provider"], j["endpoint"], j["input"])
                _record(j["label"], j["provider"], j["endpoint"], res)
                if not res["ok"] and j["src"] == "ch":
                    h = plan["channel"].lstrip("@").strip()
                    if h:
                        res2 = self._run_monid_with_retry(api_key, "sft", "/free/youtube/search", {"body": {"query": h, "limit": 10}})
                        _record(f"频道 {h}（改用搜索）", "sft", "/free/youtube/search", res2)
                        if res2["ok"]:
                            filtered = [v for v in _find_rows(res2["output"]) if _handle_of(v).lower().replace(" ", "") == h.lower().replace(" ", "")]
                            with data_lock:
                                self._normalize_into(data, j, {"videos": filtered})
                            return
                if res["ok"]:
                    with data_lock:
                        self._normalize_into(data, j, res["output"])

            try:
                with ThreadPoolExecutor(max_workers=3) as ex:
                    list(ex.map(_exec_primary, plan["jobs"]))

                for k in ("yt", "tt", "ch", "x"):
                    data[k] = self._dedupe_sort(data[k], "url", lambda x: int(x.get("views") or x.get("likes") or 0))
                for k in ("rd", "xhs", "dy"):
                    data[k] = self._dedupe_sort(data[k], "url", lambda x: int(x.get("likes") or 0))

                if plan["deep"]:
                    deep_tasks = []
                    for v in data["tt"][:3]:
                        if v.get("url"):
                            def _tt_tr(item=v):
                                r = self._run_monid_with_retry(api_key, "sft", "/free/tiktok/transcript", {"body": {"video": item["url"]}})
                                _record(f"TikTok 字幕：{(item.get('title') or '')[:18]}", "sft", "/free/tiktok/transcript", r)
                                if r["ok"]:
                                    item["open"] = _text_of(r["output"])[:240]
                            deep_tasks.append(_tt_tr)
                    yt_pool = data["ch"] if data["ch"] else data["yt"]
                    for v in yt_pool[:3]:
                        if v.get("url"):
                            def _yt_cm(item=v):
                                r = self._run_monid_with_retry(api_key, "sft", "/free/youtube/comments", {"body": {"video": item["url"], "limit": 20}})
                                _record(f"YouTube 热评：{(item.get('title') or '')[:18]}", "sft", "/free/youtube/comments", r)
                                if r["ok"]:
                                    cm_rows = sorted(_find_rows(r["output"]), key=lambda c: int(c.get("likes") or 0), reverse=True)[:6]
                                    with data_lock:
                                        for c in cm_rows:
                                            txt = re.sub(r"\s+", " ", str(c.get("text") or "")).strip()
                                            if txt:
                                                data["cm"].append({
                                                    "title": txt[:200],
                                                    "likes": int(c.get("likes") or 0),
                                                    "from": str(item.get("title") or "")[:60],
                                                })
                            deep_tasks.append(_yt_cm)
                    if deep_tasks:
                        with ThreadPoolExecutor(max_workers=3) as ex:
                            list(ex.map(lambda fn: fn(), deep_tasks))
                    data["cm"].sort(key=lambda c: int(c.get("likes") or 0), reverse=True)

                total_items = sum(len(data[k]) for k in data)
                with self.lock:
                    self.active_job["data"] = data
                    self.active_job["status"] = "completed"
                    self.active_job["finishedAt"] = int(time())
                    self.active_job["totalItems"] = total_items
                    snapshot = dict(self.active_job)
                self.studio.set_setting("monid_last_collection", snapshot)
            except Exception as err:
                with self.lock:
                    if self.active_job and self.active_job["id"] == job_id:
                        self.active_job["status"] = "failed"
                        self.active_job["finishedAt"] = int(time())
                        self.active_job["error"] = str(err)

        Thread(target=_worker, daemon=True).start()
        return {"job": dict(job_state), "plan": {"freeCalls": plan["freeCalls"], "paidCalls": plan["paidCalls"], "maxCostUsd": plan["maxCostUsd"]}}

    def distill_topics(self, account_id="", user_note=""):
        col = self.studio.get_setting("monid_last_collection", None)
        with self.lock:
            if self.active_job and self.active_job.get("status") == "completed":
                col = dict(self.active_job)
        if not isinstance(col, dict) or not isinstance(col.get("data"), dict):
            raise MonidError("还没有搜集到跨平台爆款数据，请先点击「开始扒爆款」。", 400)

        data = col["data"]
        total_items = sum(len(data.get(k) or []) for k in data)
        if total_items == 0:
            raise MonidError("本次搜集结果为空，请换一个关键词或检查 Monid 额度后重试。", 400)

        acc = self.studio.get_account(account_id) if account_id else None
        digest_lines = []

        def _add_sec(name, items, fmt_fn, limit=6):
            if not items:
                return
            digest_lines.append(f"## {name}（共 {len(items)} 条）")
            for it in items[:limit]:
                digest_lines.append("- " + fmt_fn(it))

        _add_sec("YouTube 热门视频", data.get("yt") or [], lambda x: f"{x.get('title','')[:60]} | 播放 {x.get('views',0)} | 频道 {x.get('ch','')}")
        _add_sec("TikTok 高赞短视频", data.get("tt") or [], lambda x: f"{x.get('title','')[:60]} | 播放 {x.get('views',0)} | 开头字幕：{x.get('open','')[:70]}")
        _add_sec("对标频道视频", data.get("ch") or [], lambda x: f"{x.get('title','')[:60]} | 播放 {x.get('views',0)} | 日期 {x.get('date','')}")
        _add_sec("观众热评痛点", data.get("cm") or [], lambda x: f"「{x.get('title','')[:90]}」（赞 {x.get('likes',0)}，来自《{x.get('from','')[:28]}》）", 8)
        _add_sec("Reddit 社区热帖", data.get("rd") or [], lambda x: f"r/{x.get('sub','')}：{x.get('title','')[:80]}（赞 {x.get('likes',0)} / 评 {x.get('comments',0)}）", 6)
        _add_sec("X (Twitter) 爆款帖", data.get("x") or [], lambda x: f"{x.get('ch','')}：{x.get('title','')[:90]}（浏览 {x.get('views',0)} / 赞 {x.get('likes',0)}）", 6)
        _add_sec("小红书高赞笔记", data.get("xhs") or [], lambda x: f"{x.get('title','')[:50]}（赞 {x.get('likes',0)} / 藏 {x.get('collects',0)} / 评 {x.get('comments',0)}）", 6)
        _add_sec("抖音高赞视频", data.get("dy") or [], lambda x: f"{x.get('title','')[:50]}（赞 {x.get('likes',0)} / 藏 {x.get('collects',0)} / 时长 {x.get('dur') or '-'}s）", 6)

        digest = "\n".join(digest_lines)
        acc_ctx = f"目标账号：{acc['name']}（平台 {acc['platform']}，定位：{acc.get('positioning') or '未填写'}）" if acc else "通用个人创作者账号（可兼顾短视频 / 图文 / 长文）"

        topics = None
        provider_used = "deterministic"
        if self.learner is not None:
            instructions = (
                "你是顶级跨平台内容策略编辑。请严格基于用户提供的真实抓取数据，蒸馏出 10 个能直接开拍/开写的爆款选题。\n"
                "硬性规则：\n"
                "1. 每条选题必须引用上面真实出现的视频/帖子/热评作为数据依据，禁止编造数字。\n"
                "2. 输出严格 JSON 数组（不要多余解释），共 10 个对象，每个包含字段：\n"
                "   - title: 清晰有钩子的中文标题（≤28字）\n"
                "   - format: 只能是 \"短视频\" | \"图文\" | \"长文\" 之一\n"
                "   - hook: 前 3 秒口播或首句切入原话\n"
                "   - evidence: 一句话数据出处（写明平台 + 样本数据）\n"
                "   - angle: 3 步内容骨架（用 1. 2. 3. 简短列出）"
            )
            prompt = f"{acc_ctx}\n补充需求：{user_note or '优先挑选低门槛、高收藏或高完播的选题'}\n\n真实搜集数据如下：\n{digest}"
            try:
                raw_out = self.learner.complete_text(instructions, prompt)
                parsed = _extract_json_block(raw_out)
                if isinstance(parsed, dict) and isinstance(parsed.get("topics"), list):
                    parsed = parsed["topics"]
                if isinstance(parsed, list) and len(parsed) >= 3:
                    topics = []
                    for item in parsed[:10]:
                        if not isinstance(item, dict) or not item.get("title"):
                            continue
                        fmt = str(item.get("format") or "短视频")
                        if fmt not in {"短视频", "图文", "长文"}:
                            fmt = "短视频"
                        topics.append({
                            "title": str(item.get("title") or "")[:60],
                            "format": fmt,
                            "hook": str(item.get("hook") or "")[:160],
                            "evidence": str(item.get("evidence") or "")[:180],
                            "angle": str(item.get("angle") or "")[:260],
                        })
                    if topics:
                        provider_used = "llm"
            except Exception:
                topics = None

        if not topics:
            topics = self._deterministic_topics(data)

        result = {
            "generatedAt": int(time()),
            "provider": provider_used,
            "sourceJobId": col.get("id", ""),
            "totalSourceItems": total_items,
            "topics": topics,
        }
        self.studio.set_setting("monid_last_topics", result)
        return result

    @staticmethod
    def _deterministic_topics(data):
        out = []
        for idx, v in enumerate((data.get("yt") or [])[:3], 1):
            out.append({
                "title": f"实测拆解：{v.get('title', '')[:22]}",
                "format": "短视频",
                "hook": f"这条海外视频跑了 {v.get('views', 0)} 播放，真正拉开差距的其实是这 3 步。",
                "evidence": f"YouTube 热门样本（{v.get('ch') or '频道'} · {v.get('views', 0)} 播放）",
                "angle": "1. 前 3 秒抛出最终成品效果\n2. 拆解核心做法与常见坑\n3. 给出中文创作者可直接复用的操作清单",
            })
        for v in (data.get("tt") or [])[:2]:
            out.append({
                "title": f"3 秒反转模板：{v.get('title', '')[:20]}",
                "format": "短视频",
                "hook": v.get("open")[:90] if v.get("open") else "别再做漫长铺垫了，直接把冲突放第一秒。",
                "evidence": f"TikTok 高赞样本（{v.get('views', 0)} 播放）",
                "angle": "1. 第 1 秒抛出结果/冲突画面\n2. 15 秒内交代反转原因\n3. 结尾抛二选一问题引导评论",
            })
        for c in (data.get("cm") or [])[:2]:
            out.append({
                "title": f"评论区都在问：{c.get('title', '')[:20]}",
                "format": "图文",
                "hook": "翻完高赞评论区发现，大家卡住的根本不是工具，而是这一步。",
                "evidence": f"YouTube 高赞热评（{c.get('likes', 0)} 赞 · 来自《{c.get('from', '')[:20]}》）",
                "angle": "1. 截出真实痛点原话\n2. 给出对比实测方案\n3. 末页附一键对照表引导收藏",
            })
        for p in (data.get("rd") or [])[:2]:
            out.append({
                "title": f"海外社区热议：{p.get('title', '')[:20]}",
                "format": "长文",
                "hook": f"Reddit r/{p.get('sub', '')} 这条热帖炸出 {p.get('comments', 0)} 条讨论，真相很扎心。",
                "evidence": f"Reddit r/{p.get('sub', '')}（{p.get('likes', 0)} 赞 / {p.get('comments', 0)} 评）",
                "angle": "1. 提炼原帖核心争议\n2. 汇总高赞回复的 3 种实战解法\n3. 结合本土场景给出避坑建议",
            })
        for n in (data.get("xhs") or data.get("dy") or data.get("x") or [])[:3]:
            if len(out) >= 10:
                break
            out.append({
                "title": f"爆款复刻：{n.get('title', '')[:22]}",
                "format": "图文" if data.get("xhs") else "短视频",
                "hook": "同样讲这个话题，为什么它收藏比点赞还高？核心就这一个结构。",
                "evidence": f"跨平台高互动样本（赞 {n.get('likes', 0)} / 藏 {n.get('collects', 0)}）",
                "angle": "1. 痛点场景一句话破冰\n2. 给出 3 个可直接照抄的步骤\n3. 结尾引导收藏与投票",
            })
        return out[:10]
