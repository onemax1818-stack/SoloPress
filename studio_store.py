"""Server-side SQLite persistence for Pianshang multi-account matrix, published snapshots, and learning proposals."""

from contextlib import closing
import csv
import io
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
from statistics import median
from threading import Lock
from time import time

VALID_PLATFORMS = {
    "dy", "xhs", "wx", "bili", "ks", "wb", "tieba", "mp", "zhihu", "toutiao",
    "youtube", "tiktok", "x", "instagram", "threads", "linkedin",
}
PLATFORM_LABELS = {
    "dy": "抖音",
    "xhs": "小红书",
    "wx": "视频号",
    "bili": "B 站",
    "ks": "快手",
    "wb": "微博",
    "tieba": "贴吧",
    "mp": "公众号",
    "zhihu": "知乎",
    "toutiao": "今日头条",
    "youtube": "YouTube",
    "tiktok": "TikTok",
    "x": "X (Twitter)",
    "instagram": "Instagram",
    "threads": "Threads",
    "linkedin": "LinkedIn",
}

DEFAULT_ACCOUNTS = [
    {
        "id": "douyin-main",
        "platform": "dy",
        "name": "抖音主号",
        "alias": "主号",
        "handle": "",
        "positioning": "抖音短视频主号，重前 3 秒留存、节奏紧凑与口播情绪钩子。",
        "persona_rules": "开头 3 秒直接抛结论或反常识冲突；句式短、口语化；结尾给具体评论引导问题。",
        "formats": "短视频口播",
        "status": "active",
        "browser_profile": "douyin-main",
    },
    {
        "id": "xhs-1",
        "platform": "xhs",
        "name": "小红书1号",
        "alias": "1号",
        "handle": "",
        "positioning": "小红书 1 号账号，独立人设与垂类方向，与 2 号严格隔离记忆和技巧。",
        "persona_rules": "标题有清晰情绪或干货收益；首图信息一眼看懂；正文分段清晰带实用清单与自然话题标签。",
        "formats": "图文笔记 / 短视频",
        "status": "active",
        "browser_profile": "xhs-1",
    },
    {
        "id": "xhs-2",
        "platform": "xhs",
        "name": "小红书2号",
        "alias": "2号",
        "handle": "",
        "positioning": "小红书 2 号账号，差异化受众与内容定位，独立沉淀专属爆款技巧。",
        "persona_rules": "与小红书 1 号保持差异化口吻与封面风格；强场景代入、真实体验与高收藏价值。",
        "formats": "图文笔记 / 种草分享",
        "status": "active",
        "browser_profile": "xhs-2",
    },
    {
        "id": "wx-channels",
        "platform": "wx",
        "name": "视频号",
        "alias": "规划中",
        "handle": "",
        "positioning": "未来拓展的视频号账号，面向微信熟人社交转发与中短视频深度表达。",
        "persona_rules": "注重转发社交货币与正能量/实用价值；标题克制可信、适合私域和朋友圈转发。",
        "formats": "中短视频",
        "status": "planned",
        "browser_profile": "wx-channels",
    },
]


def _int_or_none(value):
    if value is None or value == "" or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return max(0, int(round(value)))
    text = str(value).strip().replace(",", "").replace(" ", "")
    if not text or text in {"-", "--", "暂无", "N/A", "null", "None"}:
        return None
    m = re.fullmatch(r"([0-9]+(?:\.[0-9]+)?)\s*(万|w|W|千|k|K)?", text)
    if not m:
        return None
    num = float(m.group(1))
    unit = m.group(2)
    if unit in {"万", "w", "W"}:
        num *= 10000
    elif unit in {"千", "k", "K"}:
        num *= 1000
    return max(0, int(round(num)))


def _float_or_none(value):
    if value is None or value == "" or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return round(float(value), 2) if value >= 0 else None
    text = str(value).strip().replace(",", "").replace("%", "").replace("秒", "").replace("s", "").replace("S", "").strip()
    if not text or text in {"-", "--", "暂无", "N/A", "null", "None"}:
        return None
    # Handle mm:ss durations like 04:15
    mmss = re.fullmatch(r"(\d+):(\d{1,2})", text)
    if mmss:
        return float(int(mmss.group(1)) * 60 + int(mmss.group(2)))
    try:
        num = float(text)
        return round(num, 2) if num >= 0 else None
    except ValueError:
        return None


def _percentile(vals, q):
    if not vals:
        return None
    arr = sorted(vals)
    if len(arr) == 1:
        return round(arr[0], 2)
    pos = (len(arr) - 1) * q
    lo = int(pos)
    hi = min(lo + 1, len(arr) - 1)
    frac = pos - lo
    return round(arr[lo] + (arr[hi] - arr[lo]) * frac, 2)


def parse_platform_table(text):
    """Parse CSV/TSV/pasted spreadsheet rows from Douyin, Xiaohongshu, or WeChat Channels."""
    cleaned = str(text or "").strip().lstrip("\ufeff")
    if not cleaned:
        return []
    sample = cleaned.splitlines()[0]
    delimiter = "\t" if "\t" in sample else ","
    reader = csv.reader(io.StringIO(cleaned), delimiter=delimiter)
    rows = [[cell.strip() for cell in row] for row in reader if any(cell.strip() for cell in row)]
    if len(rows) < 2:
        return []
    header = rows[0]

    def match_col(patterns):
        for idx, col in enumerate(header):
            low = col.lower()
            for pat in patterns:
                if pat in low:
                    return idx
        return None

    col_title = match_col(["标题", "作品", "笔记", "视频名称", "内容", "title", "name"])
    col_pub = match_col(["发布时间", "发表时间", "时间", "日期", "published", "date"])
    col_exposure = match_col(["曝光", "展现", "推荐", "exposure", "impressions"])
    col_views = match_col(["播放", "阅读", "观看", "浏览", "views"])
    col_ctr = match_col(["点击率", "封面点击", "ctr"])
    col_completion = match_col(["完播率", "完整播放", "completion"])
    col_bounce2 = match_col(["2秒跳出", "2s跳出", "跳出率", "bounce"])
    col_ret5 = match_col(["5秒完播", "5s完播", "5秒留存", "retention_5s"])
    col_watch = match_col(["平均播放时长", "人均观看", "平均停留", "平均观看", "avg_watch"])
    col_dur = match_col(["视频时长", "作品时长", "时长", "duration"])
    col_likes = match_col(["点赞", "赞", "喜欢", "likes"])
    col_comments = match_col(["评论", "留言", "comments"])
    col_saves = match_col(["收藏", "collects", "saves", "favorite"])
    col_shares = match_col(["分享", "转发", "shares"])
    col_followers = match_col(["涨粉", "新增关注", "吸粉", "关注", "粉丝", "followers"])
    col_url = match_col(["链接", "url", "link"])
    col_notes = match_col(["备注", "观察", "评论摘要", "notes"])

    if col_title is None:
        col_title = 0

    parsed = []
    for row in rows[1:]:
        def cell(idx):
            return row[idx].strip() if idx is not None and idx < len(row) else ""

        title = cell(col_title)
        if not title:
            continue
        parsed.append({
            "title": title[:200],
            "published_at": cell(col_pub)[:64],
            "exposure": _int_or_none(cell(col_exposure)),
            "views": _int_or_none(cell(col_views)),
            "ctr": _float_or_none(cell(col_ctr)),
            "completion_rate": _float_or_none(cell(col_completion)),
            "bounce_2s_rate": _float_or_none(cell(col_bounce2)),
            "retention_5s_rate": _float_or_none(cell(col_ret5)),
            "avg_watch_sec": _float_or_none(cell(col_watch)),
            "duration_sec": _float_or_none(cell(col_dur)),
            "likes": _int_or_none(cell(col_likes)),
            "comments": _int_or_none(cell(col_comments)),
            "saves": _int_or_none(cell(col_saves)),
            "shares": _int_or_none(cell(col_shares)),
            "followers": _int_or_none(cell(col_followers)),
            "url": cell(col_url)[:400],
            "notes": cell(col_notes)[:800],
        })
    return parsed


class StudioStore:
    def __init__(self, database):
        self.database = Path(database)
        self.lock = Lock()
        self.database.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.database, os.O_CREAT | os.O_RDWR, 0o600)
        os.fchmod(fd, 0o600)
        os.close(fd)
        with self.connection() as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS accounts(
                id TEXT PRIMARY KEY,
                platform TEXT NOT NULL,
                name TEXT NOT NULL,
                alias TEXT NOT NULL DEFAULT '',
                handle TEXT NOT NULL DEFAULT '',
                positioning TEXT NOT NULL DEFAULT '',
                persona_rules TEXT NOT NULL DEFAULT '',
                formats TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'active',
                browser_profile TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS publications(
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL,
                project_key TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL,
                format TEXT NOT NULL DEFAULT 'post',
                hook TEXT NOT NULL DEFAULT '',
                body TEXT NOT NULL DEFAULT '',
                cover_notes TEXT NOT NULL DEFAULT '',
                tags TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                published_at TEXT NOT NULL DEFAULT '',
                window_days INTEGER NOT NULL DEFAULT 7,
                views INTEGER,
                likes INTEGER,
                comments INTEGER,
                saves INTEGER,
                shares INTEGER,
                followers INTEGER,
                top_comments TEXT NOT NULL DEFAULT '',
                applied_skills TEXT NOT NULL DEFAULT '[]',
                notes TEXT NOT NULL DEFAULT '',
                synced_to_memory INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS learning_proposals(
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL,
                action TEXT NOT NULL,
                skill_name TEXT NOT NULL DEFAULT '',
                target_skill_id TEXT NOT NULL DEFAULT '',
                target_version INTEGER NOT NULL DEFAULT 0,
                category TEXT NOT NULL DEFAULT '内容制作',
                title TEXT NOT NULL,
                summary TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                evidence_ids TEXT NOT NULL DEFAULT '[]',
                evidence_summary TEXT NOT NULL DEFAULT '',
                confidence TEXT NOT NULL DEFAULT 'medium',
                status TEXT NOT NULL DEFAULT 'pending',
                created_at INTEGER NOT NULL,
                decided_at INTEGER
              );
              CREATE TABLE IF NOT EXISTS settings(
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS workspace_snapshot(
                key TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS publish_queue(
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL,
                platform TEXT NOT NULL,
                title TEXT NOT NULL,
                body TEXT NOT NULL DEFAULT '',
                tags TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'queued',
                target_url TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS benchmarks(
                id TEXT PRIMARY KEY,
                platform TEXT NOT NULL,
                name TEXT NOT NULL,
                handle TEXT NOT NULL DEFAULT '',
                url TEXT NOT NULL DEFAULT '',
                followers INTEGER NOT NULL DEFAULT 0,
                bio TEXT NOT NULL DEFAULT '',
                tags TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                breakdown_report TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS benchmark_works(
                id TEXT PRIMARY KEY,
                benchmark_id TEXT NOT NULL,
                title TEXT NOT NULL,
                url TEXT NOT NULL DEFAULT '',
                cover_url TEXT NOT NULL DEFAULT '',
                views INTEGER,
                likes INTEGER,
                comments INTEGER,
                saves INTEGER,
                published_at TEXT NOT NULL DEFAULT '',
                transcript TEXT NOT NULL DEFAULT '',
                top_comments TEXT NOT NULL DEFAULT '',
                breakdown TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS daily_snapshots(
                account_id TEXT NOT NULL,
                snap_date TEXT NOT NULL,
                followers_count INTEGER NOT NULL DEFAULT 0,
                total_views INTEGER NOT NULL DEFAULT 0,
                total_exposure INTEGER NOT NULL DEFAULT 0,
                total_interactions INTEGER NOT NULL DEFAULT 0,
                pub_count INTEGER NOT NULL DEFAULT 0,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY(account_id, snap_date)
              );
              CREATE TABLE IF NOT EXISTS analytics_reviews(
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL,
                publication_id TEXT NOT NULL DEFAULT '',
                review_type TEXT NOT NULL DEFAULT 'account',
                title TEXT NOT NULL,
                decision TEXT NOT NULL DEFAULT '',
                summary TEXT NOT NULL DEFAULT '',
                markdown_report TEXT NOT NULL,
                metrics_json TEXT NOT NULL DEFAULT '{}',
                experiment_json TEXT NOT NULL DEFAULT '{}',
                model_used TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS experiments(
                id TEXT PRIMARY KEY,
                account_id TEXT NOT NULL,
                review_id TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL,
                hypothesis TEXT NOT NULL DEFAULT '',
                control_vars TEXT NOT NULL DEFAULT '',
                single_change TEXT NOT NULL DEFAULT '',
                success_criteria TEXT NOT NULL DEFAULT '',
                window_days INTEGER NOT NULL DEFAULT 7,
                baseline_json TEXT NOT NULL DEFAULT '{}',
                status TEXT NOT NULL DEFAULT 'active',
                result_notes TEXT NOT NULL DEFAULT '',
                promoted_skill TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL,
                decided_at INTEGER
              );
            """)
            self._migrate(db)
            self._seed_defaults(db)

    def _migrate(self, db):
        acc_cols = {row["name"] for row in db.execute("PRAGMA table_info(accounts)").fetchall()}
        pub_cols = {row["name"] for row in db.execute("PRAGMA table_info(publications)").fetchall()}
        with db:
            if "followers_count" not in acc_cols:
                db.execute("ALTER TABLE accounts ADD COLUMN followers_count INTEGER NOT NULL DEFAULT 0")
            if "avatar_url" not in acc_cols:
                db.execute("ALTER TABLE accounts ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''")
            if "last_synced_at" not in acc_cols:
                db.execute("ALTER TABLE accounts ADD COLUMN last_synced_at INTEGER NOT NULL DEFAULT 0")
            if "overview_json" not in acc_cols:
                db.execute("ALTER TABLE accounts ADD COLUMN overview_json TEXT NOT NULL DEFAULT '{}'")
            if "exposure" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN exposure INTEGER")
            if "ctr" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN ctr REAL")
            if "avg_watch_sec" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN avg_watch_sec REAL")
            if "completion_rate" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN completion_rate REAL")
            if "bounce_2s_rate" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN bounce_2s_rate REAL")
            if "retention_5s_rate" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN retention_5s_rate REAL")
            if "duration_sec" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN duration_sec REAL")
            if "production_minutes" not in pub_cols:
                db.execute("ALTER TABLE publications ADD COLUMN production_minutes INTEGER")

    def connection(self):
        db = sqlite3.connect(self.database, timeout=10)
        db.row_factory = sqlite3.Row
        return closing(db)

    def _seed_defaults(self, db):
        count = db.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]
        if count == 0:
            now = int(time())
            with db:
                for acc in DEFAULT_ACCOUNTS:
                    db.execute(
                        """INSERT INTO accounts(id,platform,name,alias,handle,positioning,persona_rules,
                           formats,status,browser_profile,created_at,updated_at)
                           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (acc["id"], acc["platform"], acc["name"], acc["alias"], acc["handle"],
                         acc["positioning"], acc["persona_rules"], acc["formats"], acc["status"],
                         acc["browser_profile"], now, now),
                    )

    # --- Accounts ---
    def _decode_account(self, row):
        item = dict(row)
        item["platformName"] = PLATFORM_LABELS.get(item["platform"], item["platform"])
        try:
            item["overview"] = json.loads(item.get("overview_json") or "{}")
        except ValueError:
            item["overview"] = {}
        return item

    def list_accounts(self):
        with self.connection() as db:
            rows = db.execute("SELECT * FROM accounts ORDER BY created_at ASC, name ASC").fetchall()
            pubs = {
                row["account_id"]: row["cnt"]
                for row in db.execute("SELECT account_id, COUNT(*) AS cnt FROM publications GROUP BY account_id")
            }
            props = {
                row["account_id"]: row["cnt"]
                for row in db.execute(
                    "SELECT account_id, COUNT(*) AS cnt FROM learning_proposals WHERE status='pending' GROUP BY account_id"
                )
            }
        result = []
        for r in rows:
            item = self._decode_account(r)
            item["publicationCount"] = pubs.get(item["id"], 0)
            item["pendingProposals"] = props.get(item["id"], 0)
            result.append(item)
        return result

    def get_account(self, account_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM accounts WHERE id=?", (account_id,)).fetchone()
            return self._decode_account(row) if row else None

    def upsert_account(self, data):
        platform = str(data.get("platform") or "").strip()
        name = str(data.get("name") or "").strip()[:80]
        if platform not in VALID_PLATFORMS or not name:
            raise ValueError("请选择有效平台并填写账号名称。")
        raw_id = str(data.get("id") or "").strip()
        if raw_id:
            if not re.fullmatch(r"[a-zA-Z0-9_-]{2,64}", raw_id):
                raise ValueError("账号标识只能包含字母、数字、下划线或短横线。")
            acc_id = raw_id
        else:
            acc_id = f"{platform}-{secrets.token_hex(4)}"
        now = int(time())
        existing_acc = self.get_account(acc_id)
        alias = str(data.get("alias") or "").strip()[:40]
        handle = str(data.get("handle") or "").strip()[:80]
        positioning = str(data.get("positioning") or "").strip()[:600]
        persona_rules = str(data.get("persona_rules") or "").strip()[:2000]
        formats = str(data.get("formats") or "").strip()[:120]
        status = str(data.get("status") or "active").strip()
        if status not in {"active", "planned", "paused"}:
            status = "active"
        browser_profile = str(data.get("browser_profile") or acc_id).strip()[:64]
        followers_count = _int_or_none(data.get("followers_count"))
        if followers_count is None:
            followers_count = existing_acc.get("followers_count", 0) if existing_acc else 0
        avatar_url = str(data.get("avatar_url") if data.get("avatar_url") is not None else (existing_acc.get("avatar_url", "") if existing_acc else "")).strip()[:600]
        last_synced_at = int(data.get("last_synced_at") if data.get("last_synced_at") is not None else (existing_acc.get("last_synced_at", 0) if existing_acc else 0))
        if isinstance(data.get("overview"), dict):
            overview_json = json.dumps(data["overview"], ensure_ascii=False)
        elif isinstance(data.get("overview_json"), str):
            overview_json = data["overview_json"]
        else:
            overview_json = existing_acc.get("overview_json", "{}") if existing_acc else "{}"
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO accounts(id,platform,name,alias,handle,positioning,persona_rules,formats,
                   status,browser_profile,followers_count,avatar_url,last_synced_at,overview_json,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                     platform=excluded.platform, name=excluded.name, alias=excluded.alias,
                     handle=excluded.handle, positioning=excluded.positioning,
                     persona_rules=excluded.persona_rules, formats=excluded.formats,
                     status=excluded.status, browser_profile=excluded.browser_profile,
                     followers_count=excluded.followers_count,
                     avatar_url=excluded.avatar_url,
                     last_synced_at=excluded.last_synced_at,
                     overview_json=excluded.overview_json,
                     updated_at=excluded.updated_at""",
                (acc_id, platform, name, alias, handle, positioning, persona_rules,
                 formats, status, browser_profile, followers_count, avatar_url,
                 last_synced_at, overview_json, now, now),
            )
        return self.get_account(acc_id)

    def delete_account(self, account_id):
        with self.lock, self.connection() as db, db:
            cur = db.execute("DELETE FROM accounts WHERE id=?", (account_id,))
            return cur.rowcount > 0

    # --- Publications ---
    def _decode_pub(self, row):
        item = dict(row)
        try:
            item["applied_skills"] = json.loads(item.get("applied_skills") or "[]")
        except ValueError:
            item["applied_skills"] = []
        views = item.get("views")
        interactions = sum(v for v in (item.get("likes"), item.get("comments"), item.get("saves"), item.get("shares")) if isinstance(v, int))
        deep_inter = sum(v for v in (item.get("comments"), item.get("saves"), item.get("shares")) if isinstance(v, int))
        has_inter = any(isinstance(item.get(k), int) for k in ("likes", "comments", "saves", "shares"))
        has_deep = any(isinstance(item.get(k), int) for k in ("comments", "saves", "shares"))
        item["deep_rate"] = round(100.0 * interactions / views, 2) if views and views > 0 and has_inter else None
        item["strict_deep_rate"] = round(100.0 * deep_inter / views, 2) if views and views > 0 and has_deep else None
        item["follow_rate"] = round(1000.0 * item["followers"] / views, 2) if views and views > 0 and isinstance(item.get("followers"), int) else None
        if isinstance(item.get("avg_watch_sec"), (int, float)) and isinstance(item.get("duration_sec"), (int, float)) and item["duration_sec"] > 0:
            item["watch_ratio"] = round(100.0 * item["avg_watch_sec"] / item["duration_sec"], 2)
        else:
            item["watch_ratio"] = None
        return item

    def list_publications(self, account_id=None, limit=100):
        with self.connection() as db:
            if account_id:
                rows = db.execute(
                    "SELECT * FROM publications WHERE account_id=? ORDER BY updated_at DESC LIMIT ?",
                    (account_id, limit),
                ).fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM publications ORDER BY updated_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [self._decode_pub(r) for r in rows]

    def get_publication(self, pub_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM publications WHERE id=?", (pub_id,)).fetchone()
            return self._decode_pub(row) if row else None

    def upsert_publication(self, data):
        account_id = str(data.get("account_id") or "").strip()
        title = str(data.get("title") or "").strip()[:200]
        if not account_id or not self.get_account(account_id):
            raise ValueError("请选择有效的归属账号。")
        if not title:
            raise ValueError("请填写作品标题。")
        pub_id = str(data.get("id") or "").strip() or f"pub-{secrets.token_hex(6)}"
        fmt = str(data.get("format") or "post").strip()
        if fmt not in {"video", "post", "text"}:
            fmt = "post"
        window_days = _int_or_none(data.get("window_days")) or 7
        if window_days not in {1, 3, 7, 14, 30}:
            window_days = 7
        applied = data.get("applied_skills") or []
        if isinstance(applied, str):
            applied = [x.strip() for x in applied.split(",") if x.strip()]
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO publications(id,account_id,project_key,title,format,hook,body,cover_notes,
                   tags,url,published_at,window_days,views,likes,comments,saves,shares,followers,
                   exposure,ctr,avg_watch_sec,completion_rate,bounce_2s_rate,retention_5s_rate,
                   duration_sec,production_minutes,top_comments,applied_skills,notes,synced_to_memory,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                     account_id=excluded.account_id, project_key=excluded.project_key,
                     title=excluded.title, format=excluded.format, hook=excluded.hook,
                     body=excluded.body, cover_notes=excluded.cover_notes, tags=excluded.tags,
                     url=excluded.url, published_at=excluded.published_at, window_days=excluded.window_days,
                     views=excluded.views, likes=excluded.likes, comments=excluded.comments,
                     saves=excluded.saves, shares=excluded.shares, followers=excluded.followers,
                     exposure=COALESCE(excluded.exposure, publications.exposure),
                     ctr=COALESCE(excluded.ctr, publications.ctr),
                     avg_watch_sec=COALESCE(excluded.avg_watch_sec, publications.avg_watch_sec),
                     completion_rate=COALESCE(excluded.completion_rate, publications.completion_rate),
                     bounce_2s_rate=COALESCE(excluded.bounce_2s_rate, publications.bounce_2s_rate),
                     retention_5s_rate=COALESCE(excluded.retention_5s_rate, publications.retention_5s_rate),
                     duration_sec=COALESCE(excluded.duration_sec, publications.duration_sec),
                     production_minutes=COALESCE(excluded.production_minutes, publications.production_minutes),
                     top_comments=excluded.top_comments, applied_skills=excluded.applied_skills,
                     notes=excluded.notes, synced_to_memory=excluded.synced_to_memory,
                     updated_at=excluded.updated_at""",
                (
                    pub_id, account_id, str(data.get("project_key") or "")[:80], title, fmt,
                    str(data.get("hook") or "")[:500], str(data.get("body") or "")[:12000],
                    str(data.get("cover_notes") or "")[:500], str(data.get("tags") or "")[:300],
                    str(data.get("url") or "")[:400], str(data.get("published_at") or "")[:64],
                    window_days, _int_or_none(data.get("views")), _int_or_none(data.get("likes")),
                    _int_or_none(data.get("comments")), _int_or_none(data.get("saves")),
                    _int_or_none(data.get("shares")), _int_or_none(data.get("followers")),
                    _int_or_none(data.get("exposure")), _float_or_none(data.get("ctr")),
                    _float_or_none(data.get("avg_watch_sec")),
                    _float_or_none(data.get("completion_rate")),
                    _float_or_none(data.get("bounce_2s_rate")),
                    _float_or_none(data.get("retention_5s_rate")),
                    _float_or_none(data.get("duration_sec")),
                    _int_or_none(data.get("production_minutes")),
                    str(data.get("top_comments") or "")[:3000],
                    json.dumps(applied[:20], ensure_ascii=False),
                    str(data.get("notes") or "")[:1500],
                    1 if data.get("synced_to_memory") else 0, now, now,
                ),
            )
        return self.get_publication(pub_id)

    def mark_publication_synced(self, pub_id):
        with self.lock, self.connection() as db, db:
            db.execute("UPDATE publications SET synced_to_memory=1 WHERE id=?", (pub_id,))

    def delete_publication(self, pub_id):
        with self.lock, self.connection() as db, db:
            cur = db.execute("DELETE FROM publications WHERE id=?", (pub_id,))
            return cur.rowcount > 0

    def import_publications_table(self, account_id, table_text, fmt="post", window_days=7):
        if not self.get_account(account_id):
            raise ValueError("请选择有效的归属账号。")
        rows = parse_platform_table(table_text)
        if not rows:
            raise ValueError("没有识别到有效数据行，请确认包含表头和至少一行作品数据。")
        created = []
        for row in rows[:200]:
            created.append(self.upsert_publication({
                **row,
                "account_id": account_id,
                "format": fmt,
                "window_days": window_days,
            }))
        return created

    def record_daily_snapshot(self, account_id):
        from datetime import datetime
        acc = self.get_account(account_id)
        if not acc:
            return None
        pubs = self.list_publications(account_id=account_id, limit=200)
        today = datetime.now().strftime("%Y-%m-%d")
        total_views = sum(p["views"] for p in pubs if isinstance(p.get("views"), int))
        total_exp = sum(p["exposure"] for p in pubs if isinstance(p.get("exposure"), int))
        total_inter = sum(
            sum(v for v in (p.get("likes"), p.get("comments"), p.get("saves"), p.get("shares")) if isinstance(v, int))
            for p in pubs
        )
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO daily_snapshots(account_id,snap_date,followers_count,total_views,total_exposure,total_interactions,pub_count,updated_at)
                   VALUES(?,?,?,?,?,?,?,?)
                   ON CONFLICT(account_id,snap_date) DO UPDATE SET
                     followers_count=excluded.followers_count, total_views=excluded.total_views,
                     total_exposure=excluded.total_exposure, total_interactions=excluded.total_interactions,
                     pub_count=excluded.pub_count, updated_at=excluded.updated_at""",
                (account_id, today, acc.get("followers_count") or 0, total_views, total_exp, total_inter, len(pubs), now),
            )
        return today

    def list_daily_snapshots(self, account_id=None, days=30):
        with self.connection() as db:
            if account_id:
                rows = db.execute(
                    "SELECT * FROM daily_snapshots WHERE account_id=? ORDER BY snap_date ASC LIMIT ?",
                    (account_id, days),
                ).fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM daily_snapshots ORDER BY snap_date ASC LIMIT ?",
                    (days * 10,),
                ).fetchall()
        return [dict(r) for r in rows]

    def compute_account_stats(self, account_id):
        acc = self.get_account(account_id) or {}
        acc_followers = acc.get("followers_count") or 0
        pubs = self.list_publications(account_id=account_id, limit=200)
        # Sort publications by published_at descending (newest first), falling back to updated_at
        pubs.sort(key=lambda p: (str(p.get("published_at") or ""), p.get("updated_at") or 0), reverse=True)
        views_list = [p["views"] for p in pubs if isinstance(p.get("views"), int) and p["views"] > 0]
        exp_list = [p["exposure"] for p in pubs if isinstance(p.get("exposure"), int) and p["exposure"] > 0]
        ctr_list = [p["ctr"] for p in pubs if isinstance(p.get("ctr"), (int, float)) and p["ctr"] > 0]
        watch_list = [p["avg_watch_sec"] for p in pubs if isinstance(p.get("avg_watch_sec"), (int, float)) and p["avg_watch_sec"] > 0]
        comp_list = [p["completion_rate"] for p in pubs if isinstance(p.get("completion_rate"), (int, float)) and p["completion_rate"] >= 0]
        bounce2_list = [p["bounce_2s_rate"] for p in pubs if isinstance(p.get("bounce_2s_rate"), (int, float)) and p["bounce_2s_rate"] >= 0]
        ret5_list = [p["retention_5s_rate"] for p in pubs if isinstance(p.get("retention_5s_rate"), (int, float)) and p["retention_5s_rate"] >= 0]
        deep_list = [p["deep_rate"] for p in pubs if isinstance(p.get("deep_rate"), (int, float))]
        strict_deep_list = [p["strict_deep_rate"] for p in pubs if isinstance(p.get("strict_deep_rate"), (int, float))]
        follow_list = [p["follow_rate"] for p in pubs if isinstance(p.get("follow_rate"), (int, float))]

        med_views = round(median(views_list), 1) if views_list else None
        p75_views = _percentile(views_list, 0.75)
        med_exp = round(median(exp_list), 1) if exp_list else None
        p75_exp = _percentile(exp_list, 0.75)
        med_ctr = round(median(ctr_list), 2) if ctr_list else None
        p75_ctr = _percentile(ctr_list, 0.75)
        med_watch = round(median(watch_list), 1) if watch_list else None
        med_comp = round(median(comp_list), 2) if comp_list else None
        p75_comp = _percentile(comp_list, 0.75)
        med_bounce2 = round(median(bounce2_list), 2) if bounce2_list else None
        med_ret5 = round(median(ret5_list), 2) if ret5_list else None
        med_deep = round(median(deep_list), 2) if deep_list else None
        p75_deep = _percentile(deep_list, 0.75)
        med_strict_deep = round(median(strict_deep_list), 2) if strict_deep_list else None
        med_follow = round(median(follow_list), 2) if follow_list else None
        p75_follow = _percentile(follow_list, 0.75)
        total_views = sum(views_list)
        total_exposure = sum(exp_list)
        total_likes = sum(p["likes"] for p in pubs if isinstance(p.get("likes"), int))
        total_comments = sum(p["comments"] for p in pubs if isinstance(p.get("comments"), int))
        total_saves = sum(p["saves"] for p in pubs if isinstance(p.get("saves"), int))
        total_shares = sum(p["shares"] for p in pubs if isinstance(p.get("shares"), int))
        total_new_followers = sum(p["followers"] for p in pubs if isinstance(p.get("followers"), int))

        scored = []
        skill_perf = {}
        for p in pubs:
            views_val = p.get("views")
            has_views = isinstance(views_val, int) and views_val > 0
            views_ratio = (views_val / med_views) if (med_views and has_views) else None

            score = 0.0
            signals = 0.0
            if views_ratio is not None:
                score += min(views_ratio, 4.0) * 2.0
                signals += 2.0
            if med_ctr and isinstance(p.get("ctr"), (int, float)) and p["ctr"] > 0:
                score += min(p["ctr"] / max(med_ctr, 0.2), 3.0) * 0.8
                signals += 0.8
            # Only blend deep_rate when sample size is meaningful so tiny-view posts
            # (e.g. 7 views / 3 interactions) cannot inflate into false "爆款" ratings.
            min_views_for_deep = max(15, int((med_views or 0) * 0.5))
            if med_deep and isinstance(p.get("deep_rate"), (int, float)) and (not has_views or views_val >= min_views_for_deep):
                score += min(p["deep_rate"] / max(med_deep, 0.1), 3.0) * 0.7
                signals += 0.7

            rel = round(score / signals, 2) if signals else None
            # Anchor severely underperforming view posts directly to views_ratio
            if views_ratio is not None and views_ratio < 0.65:
                rel = round(min(rel if rel is not None else views_ratio, views_ratio), 2)

            tier = "unknown"
            if rel is not None:
                if rel >= 1.25 and (views_ratio is None or views_ratio >= 1.0):
                    tier = "top"
                elif rel <= 0.78 or (views_ratio is not None and views_ratio < 0.65):
                    tier = "low"
                else:
                    tier = "mid"
            p["relative_score"] = rel
            p["tier"] = tier
            eng = sum(v for v in (p.get("likes"), p.get("saves"), p.get("comments")) if isinstance(v, int))
            if acc_followers > 0 and eng > 0:
                p["viral_ratio"] = round(100.0 * eng / acc_followers, 1)
                p["viral_basis"] = "互动/粉丝"
            elif med_views and has_views:
                p["viral_ratio"] = round(100.0 * views_val / med_views, 0)
                p["viral_basis"] = "播放/中位数"
            else:
                p["viral_ratio"] = None
                p["viral_basis"] = ""
            scored.append(p)
            for sk in p.get("applied_skills") or []:
                st = skill_perf.setdefault(sk, {"name": sk, "uses": 0, "wins": 0, "losses": 0, "avg_score": 0.0, "_sum": 0.0, "_n": 0})
                st["uses"] += 1
                if rel is not None:
                    st["_sum"] += rel
                    st["_n"] += 1
                    if rel >= 1.05:
                        st["wins"] += 1
                    elif rel < 0.9:
                        st["losses"] += 1

        skill_summary = []
        for sk, st in skill_perf.items():
            avg = round(st["_sum"] / st["_n"], 2) if st["_n"] else None
            verdict = "试验中"
            if st["_n"] >= 2 and avg is not None:
                verdict = "已验证有效" if avg >= 1.1 else ("效果偏弱·建议迭代" if avg < 0.92 else "表现持平")
            skill_summary.append({
                "name": sk, "uses": st["uses"], "wins": st["wins"], "losses": st["losses"],
                "avg_score": avg, "verdict": verdict,
            })

        # Chronological points (oldest -> newest, up to 20 recent pubs) for multi-metric trend chart
        recent_points = [
            {
                "label": (p.get("published_at") or p["title"])[5:10] if len(str(p.get("published_at") or "")) >= 10 else (p.get("published_at") or p["title"])[:8],
                "published_at": p.get("published_at") or "",
                "title": p["title"][:28],
                "views": p.get("views") or 0,
                "exposure": p.get("exposure") or 0,
                "ctr": p.get("ctr") or 0,
                "saves": p.get("saves") or 0,
                "deep_rate": p.get("deep_rate") or 0,
                "followers": p.get("followers") or 0,
            }
            for p in reversed(scored[:20])
        ]

        # Build Maitian-style plain-language diagnostics from real numbers
        insights = []
        ov = acc.get("overview") or {}
        if scored:
            latest = scored[0]
            if med_views and isinstance(latest.get("views"), int):
                diff_pct = round((latest["views"] - med_views) / max(med_views, 1) * 100)
                rel_word = f"高于中位数 {abs(diff_pct)}%" if diff_pct >= 0 else f"低于中位数 {abs(diff_pct)}%（刚发布可再观察 24 小时）"
                insights.append({
                    "tag": "最新发片",
                    "text": f"最新一篇《{latest['title'][:22]}》观看 {latest['views']}，点赞 {latest.get('likes') or 0} / 收藏 {latest.get('saves') or 0}，{rel_word}。",
                })
        if ov.get("exposure") is not None:
            ctr_str = f"，封面点击率 {ov.get('ctr')}%" if ov.get("ctr") is not None else ""
            delta_str = f"（环比 {ov.get('exposure_delta')}）" if ov.get("exposure_delta") else ""
            insights.append({
                "tag": "流量漏斗",
                "text": f"近 7 天曝光 {ov['exposure']}{delta_str}、观看 {ov.get('views') or 0}{ctr_str}。"
                        + ("封面点击率偏低（<3.5%），下期优先只优化封面大字和首行钩子。" if isinstance(ov.get("ctr"), (int, float)) and ov["ctr"] < 3.5 else "封面点击率表现健康，可把重点放在正文收藏价值与结尾关注引导。"),
            })
        elif med_ctr is not None:
            insights.append({
                "tag": "封面效率",
                "text": f"近 {len(ctr_list)} 篇有曝光记录的作品，封面点击率中位数 {med_ctr}%（人均观看中位数 {med_watch or '-'} 秒）。"
                        + ("低于 3.5% 建议优先测试对比感更强的首图。" if med_ctr < 3.5 else "封面点击率达标，建议保持现有视觉模板。"),
            })
        if scored:
            best_view = max(scored, key=lambda x: x.get("views") or 0)
            best_ctr = max((x for x in scored if isinstance(x.get("ctr"), (int, float))), key=lambda x: x["ctr"], default=None)
            if (best_view.get("views") or 0) > 0:
                extra_ctr = f"；封面点击率最高的是《{best_ctr['title'][:18]}》（{best_ctr['ctr']}%）" if best_ctr and best_ctr["id"] != best_view["id"] else ""
                insights.append({
                    "tag": "标杆作品",
                    "text": f"观看最高的是《{best_view['title'][:20]}》（观看 {best_view['views']} / 收藏 {best_view.get('saves') or 0}）{extra_ctr}，最值得放进 AI 学习复刻。",
                })
        if total_likes + total_saves > 0:
            ratio = round(total_saves / max(total_likes, 1), 2)
            insights.append({
                "tag": "内容价值",
                "text": f"累计获赞 {total_likes}、收藏 {total_saves}（收藏/点赞比 {ratio}x）。"
                        + ("收藏高于点赞，说明干货工具属性极强，非常适合做系列清单与合集！" if ratio >= 1.0 else "点赞高于收藏，可增加可套用的模板/步骤清单来拉高收藏和长尾推荐。"),
            })

        # Time-slot median comparison (e.g. evening vs morning performance)
        slot_buckets = {"上午档(06-12)": [], "午后档(12-16:30)": [], "傍晚档(16:30-21)": [], "晚间档(21-06)": []}
        for p in scored:
            if not (isinstance(p.get("views"), int) and p["views"] > 0):
                continue
            tm = re.search(r"(\d{1,2}):(\d{2})", str(p.get("published_at") or ""))
            if not tm:
                continue
            hm = int(tm.group(1)) * 60 + int(tm.group(2))
            if 360 <= hm < 720:
                slot_buckets["上午档(06-12)"].append(p["views"])
            elif 720 <= hm < 990:
                slot_buckets["午后档(12-16:30)"].append(p["views"])
            elif 990 <= hm < 1260:
                slot_buckets["傍晚档(16:30-21)"].append(p["views"])
            else:
                slot_buckets["晚间档(21-06)"].append(p["views"])
        time_slot_stats = [
            {"slot": k, "count": len(v), "median_views": round(median(v), 1)}
            for k, v in slot_buckets.items() if v
        ]

        # Deterministic funnel red flags (pre-LLM telemetry checks)
        red_flags = []
        if len(pubs) < 4:
            red_flags.append({
                "level": "warn",
                "code": "sample_small",
                "title": "样本量偏少（< 4 篇）",
                "detail": f"当前仅 {len(pubs)} 篇样本，暂不宜大调长期内容方向，先补齐至少 4 篇同类样本。",
            })
        if med_comp is not None and med_comp < 5.0:
            red_flags.append({
                "level": "high",
                "code": "low_completion",
                "title": f"完播率红灯（中位数 {med_comp}%）",
                "detail": "完播率低于 5% 容易触发推荐池一票否决，优先砍片长、提快前 30 秒节奏与镜头密度。",
            })
        if med_bounce2 is not None and med_bounce2 >= 35.0:
            red_flags.append({
                "level": "high",
                "code": "high_2s_bounce",
                "title": f"2 秒跳出率偏高（{med_bounce2}%）",
                "detail": "超过 1/3 观众在前 2 秒划走，优先强化第一帧画面辨识度、亮度和开头第一句反常识钩子。",
            })
        if med_ctr is not None and med_ctr < 3.5:
            red_flags.append({
                "level": "warn",
                "code": "low_ctr",
                "title": f"封面点击率偏低（中位数 {med_ctr}%）",
                "detail": "低于 3.5% 健康线，优先测试大字收益标题与更强主体对比的封面包装。",
            })
        if acc_followers >= 500 and total_new_followers > 0 and acc_followers > total_new_followers * 4:
            red_flags.append({
                "level": "info",
                "code": "legacy_followers",
                "title": "可能存在老粉残余干扰",
                "detail": f"总粉 {acc_followers} 远高于近 {len(pubs)} 期累计涨粉 {total_new_followers}，判断流量应以自然推荐与每千浏览新关注为准。",
            })

        return {
            "count": len(pubs),
            "total_views": total_views,
            "total_exposure": total_exposure,
            "total_likes": total_likes,
            "total_comments": total_comments,
            "total_saves": total_saves,
            "total_shares": total_shares,
            "total_new_followers": total_new_followers,
            "followers_count": acc_followers,
            "median_views": med_views,
            "p75_views": p75_views,
            "median_exposure": med_exp,
            "p75_exposure": p75_exp,
            "median_ctr": med_ctr,
            "p75_ctr": p75_ctr,
            "median_watch_sec": med_watch,
            "median_completion_rate": med_comp,
            "p75_completion_rate": p75_comp,
            "median_bounce_2s_rate": med_bounce2,
            "median_retention_5s_rate": med_ret5,
            "median_deep_rate": med_deep,
            "p75_deep_rate": p75_deep,
            "median_strict_deep_rate": med_strict_deep,
            "median_follow_rate": med_follow,
            "p75_follow_rate": p75_follow,
            "time_slot_stats": time_slot_stats,
            "red_flags": red_flags,
            "recent_points": recent_points,
            "snapshots": self.list_daily_snapshots(account_id=account_id, days=30),
            "insights": insights,
            "publications": scored,
            "skill_verification": skill_summary,
        }

    # --- Learning Proposals ---
    def _decode_prop(self, row):
        item = dict(row)
        try:
            item["evidence_ids"] = json.loads(item.get("evidence_ids") or "[]")
        except ValueError:
            item["evidence_ids"] = []
        return item

    def list_proposals(self, account_id=None, status=None, limit=60):
        clauses, params = [], []
        if account_id:
            clauses.append("account_id=?")
            params.append(account_id)
        if status:
            clauses.append("status=?")
            params.append(status)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        with self.connection() as db:
            rows = db.execute(
                f"SELECT * FROM learning_proposals {where} ORDER BY created_at DESC LIMIT ?",
                (*params, limit),
            ).fetchall()
        return [self._decode_prop(r) for r in rows]

    def get_proposal(self, prop_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM learning_proposals WHERE id=?", (prop_id,)).fetchone()
            return self._decode_prop(row) if row else None

    def create_proposal(self, data):
        prop_id = f"prop-{secrets.token_hex(6)}"
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO learning_proposals(id,account_id,action,skill_name,target_skill_id,
                   target_version,category,title,summary,content,evidence_ids,evidence_summary,
                   confidence,status,created_at,decided_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)""",
                (
                    prop_id, data["account_id"], data.get("action") or "create_skill",
                    str(data.get("skill_name") or "")[:64], str(data.get("target_skill_id") or "")[:80],
                    int(data.get("target_version") or 0), str(data.get("category") or "内容制作")[:40],
                    str(data.get("title") or "新制作技巧")[:120], str(data.get("summary") or "")[:400],
                    str(data.get("content") or "")[:12000],
                    json.dumps(data.get("evidence_ids") or [], ensure_ascii=False),
                    str(data.get("evidence_summary") or "")[:600],
                    str(data.get("confidence") or "medium")[:20],
                    "pending", now,
                ),
            )
        return self.get_proposal(prop_id)

    def update_proposal_status(self, prop_id, status, content=None):
        now = int(time())
        with self.lock, self.connection() as db, db:
            if content is not None:
                db.execute(
                    "UPDATE learning_proposals SET status=?, content=?, decided_at=? WHERE id=?",
                    (status, content, now, prop_id),
                )
            else:
                db.execute(
                    "UPDATE learning_proposals SET status=?, decided_at=? WHERE id=?",
                    (status, now, prop_id),
                )
        return self.get_proposal(prop_id)

    # --- Settings & Backup ---
    def get_setting(self, key, default=None):
        with self.connection() as db:
            row = db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
            if not row:
                return default
            try:
                return json.loads(row["value"])
            except ValueError:
                return default

    def set_setting(self, key, value):
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO settings(key,value,updated_at) VALUES(?,?,?)
                   ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at""",
                (key, json.dumps(value, ensure_ascii=False), now),
            )
        return value

    def save_workspace_snapshot(self, key, payload):
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO workspace_snapshot(key,payload,updated_at) VALUES(?,?,?)
                   ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at""",
                (key, json.dumps(payload, ensure_ascii=False), now),
            )
        return {"saved": True, "updated_at": now}

    def get_workspace_snapshot(self, key):
        with self.connection() as db:
            row = db.execute("SELECT payload, updated_at FROM workspace_snapshot WHERE key=?", (key,)).fetchone()
            if not row:
                return None
            return {"payload": json.loads(row["payload"]), "updated_at": row["updated_at"]}

    def export_full_backup(self):
        with self.connection() as db:
            return {
                "version": 1,
                "exported_at": int(time()),
                "accounts": [dict(r) for r in db.execute("SELECT * FROM accounts")],
                "publications": [self._decode_pub(r) for r in db.execute("SELECT * FROM publications")],
                "learning_proposals": [self._decode_prop(r) for r in db.execute("SELECT * FROM learning_proposals")],
                "workspace_snapshot": {
                    r["key"]: json.loads(r["payload"])
                    for r in db.execute("SELECT key, payload FROM workspace_snapshot")
                },
            }

    def import_full_backup(self, backup):
        if not isinstance(backup, dict):
            raise ValueError("备份格式无效。")
        counts = {"accounts": 0, "publications": 0}
        for acc in backup.get("accounts") or []:
            self.upsert_account(acc)
            counts["accounts"] += 1
        for pub in backup.get("publications") or []:
            self.upsert_publication(pub)
            counts["publications"] += 1
        for k, v in (backup.get("workspace_snapshot") or {}).items():
            self.save_workspace_snapshot(str(k)[:64], v)
        return counts

    # --- Publish Queue (for Chrome Extension "片场同步助手") ---
    def list_publish_queue(self, limit=40):
        with self.connection() as db:
            rows = db.execute(
                "SELECT * FROM publish_queue ORDER BY CASE status WHEN 'queued' THEN 0 WHEN 'filled' THEN 1 ELSE 2 END, updated_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        acc_map = {a["id"]: a for a in self.list_accounts()}
        result = []
        for r in rows:
            item = dict(r)
            acc = acc_map.get(item["account_id"])
            item["accountName"] = acc["name"] if acc else item["account_id"]
            item["platformName"] = PLATFORM_LABELS.get(item["platform"], item["platform"])
            result.append(item)
        return result

    def enqueue_publish(self, data):
        account_id = str(data.get("account_id") or "").strip()
        acc = self.get_account(account_id)
        if not acc:
            raise ValueError("请选择有效的发布账号。")
        title = str(data.get("title") or "").strip()[:200]
        if not title:
            raise ValueError("请填写要同步的标题。")
        qid = f"q-{secrets.token_hex(6)}"
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO publish_queue(id,account_id,platform,title,body,tags,status,target_url,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?)""",
                (
                    qid, account_id, acc["platform"], title,
                    str(data.get("body") or "")[:12000], str(data.get("tags") or "")[:300],
                    "queued", str(data.get("target_url") or "")[:400], now, now,
                ),
            )
        return next((x for x in self.list_publish_queue(50) if x["id"] == qid), None)

    def update_queue_status(self, qid, status, target_url=None):
        if status == "delete":
            with self.lock, self.connection() as db, db:
                db.execute("DELETE FROM publish_queue WHERE id=?", (qid,))
            return {"deleted": True}
        if status not in {"queued", "filled", "published"}:
            raise ValueError("无效的队列状态。")
        now = int(time())
        with self.lock, self.connection() as db, db:
            if target_url is not None:
                db.execute("UPDATE publish_queue SET status=?, target_url=?, updated_at=? WHERE id=?",
                           (status, str(target_url)[:400], now, qid))
            else:
                db.execute("UPDATE publish_queue SET status=?, updated_at=? WHERE id=?", (status, now, qid))
            row = db.execute("SELECT * FROM publish_queue WHERE id=?", (qid,)).fetchone()
        return dict(row) if row else None

    # --- Benchmarks (对标博主追踪与作品拆解 + 低粉爆款赞粉比雷达) ---
    @staticmethod
    def _calc_ratio(likes, followers, saves=None, comments=None):
        lk = likes if isinstance(likes, int) and likes >= 0 else 0
        fl = followers if isinstance(followers, int) and followers > 0 else 0
        if fl <= 0:
            return None, False
        ratio = round(lk / fl, 2)
        is_hit = (ratio >= 5.0) or (fl <= 50000 and ratio >= 2.0 and lk >= 100)
        return ratio, is_hit

    def list_benchmarks(self, platform=None):
        with self.connection() as db:
            if platform and platform in VALID_PLATFORMS:
                rows = db.execute("SELECT * FROM benchmarks WHERE platform=? ORDER BY updated_at DESC", (platform,)).fetchall()
            else:
                rows = db.execute("SELECT * FROM benchmarks ORDER BY updated_at DESC").fetchall()
            work_rows = db.execute(
                "SELECT benchmark_id, likes, saves, comments FROM benchmark_works"
            ).fetchall()
        by_bm = {}
        for w in work_rows:
            by_bm.setdefault(w["benchmark_id"], []).append(dict(w))
        out = []
        for r in rows:
            item = dict(r)
            item["platformName"] = PLATFORM_LABELS.get(item["platform"], item["platform"])
            wlist = by_bm.get(item["id"], [])
            item["workCount"] = len(wlist)
            fl = item.get("followers") or 0
            ratios = []
            hits = 0
            for w in wlist:
                rt, is_hit = self._calc_ratio(w.get("likes"), fl, w.get("saves"), w.get("comments"))
                if rt is not None:
                    ratios.append(rt)
                if is_hit:
                    hits += 1
            item["maxRatio"] = round(max(ratios), 1) if ratios else None
            item["hitCount"] = hits
            out.append(item)
        return out

    def get_benchmark(self, bid):
        with self.connection() as db:
            row = db.execute("SELECT * FROM benchmarks WHERE id=?", (bid,)).fetchone()
            if not row:
                return None
            works = [dict(w) for w in db.execute(
                "SELECT * FROM benchmark_works WHERE benchmark_id=? ORDER BY created_at DESC", (bid,)
            ).fetchall()]
        item = dict(row)
        item["platformName"] = PLATFORM_LABELS.get(item["platform"], item["platform"])
        fl = item.get("followers") or 0
        for w in works:
            rt, is_hit = self._calc_ratio(w.get("likes"), fl, w.get("saves"), w.get("comments"))
            w["like_follower_ratio"] = rt
            w["is_low_fan_hit"] = is_hit
        item["works"] = works
        return item

    def list_radar_works(self, platform=None, min_ratio=0.0, sort="ratio", include_own=False, limit=80):
        with self.connection() as db:
            sql = """SELECT w.*, b.name AS creator_name, b.platform AS platform,
                            b.followers AS creator_followers, b.url AS creator_url, b.bio AS creator_bio
                     FROM benchmark_works w
                     JOIN benchmarks b ON b.id = w.benchmark_id"""
            params = []
            if platform and platform in VALID_PLATFORMS:
                sql += " WHERE b.platform = ?"
                params.append(platform)
            sql += " ORDER BY w.created_at DESC LIMIT 300"
            rows = [dict(r) for r in db.execute(sql, params).fetchall()]

        items = []
        missing_followers = 0
        for r in rows:
            fl = r.get("creator_followers") or 0
            if fl <= 0:
                missing_followers += 1
            rt, is_hit = self._calc_ratio(r.get("likes"), fl, r.get("saves"), r.get("comments"))
            r["source"] = "benchmark"
            r["platformName"] = PLATFORM_LABELS.get(r["platform"], r["platform"])
            r["like_follower_ratio"] = rt
            r["is_low_fan_hit"] = is_hit
            items.append(r)

        if include_own:
            accs = {a["id"]: a for a in self.list_accounts()}
            for p in self.list_publications(limit=120):
                acc = accs.get(p["account_id"])
                if not acc:
                    continue
                if platform and platform in VALID_PLATFORMS and acc["platform"] != platform:
                    continue
                fl = acc.get("followers_count") or 0
                lk = p.get("likes") or 0
                sv = p.get("saves") or 0
                rt, is_hit = self._calc_ratio(lk + sv, fl)
                items.append({
                    "id": p["id"],
                    "benchmark_id": "",
                    "account_id": acc["id"],
                    "source": "own",
                    "platform": acc["platform"],
                    "platformName": PLATFORM_LABELS.get(acc["platform"], acc["platform"]),
                    "creator_name": acc["name"],
                    "creator_followers": fl,
                    "title": p["title"],
                    "url": p.get("url") or "",
                    "cover_url": "",
                    "views": p.get("views"),
                    "likes": lk,
                    "comments": p.get("comments") or 0,
                    "saves": sv,
                    "ctr": p.get("ctr"),
                    "published_at": p.get("published_at") or "",
                    "transcript": p.get("body") or p.get("hook") or "",
                    "top_comments": p.get("top_comments") or "",
                    "like_follower_ratio": rt,
                    "is_low_fan_hit": bool(is_hit or (isinstance(p.get("ctr"), (int, float)) and p["ctr"] >= 5.0)),
                    "created_at": p.get("updated_at") or 0,
                })

        hit_count = sum(1 for x in items if x["is_low_fan_hit"])
        ratios_all = [x["like_follower_ratio"] for x in items if x["like_follower_ratio"] is not None]
        top_ratio = round(max(ratios_all), 1) if ratios_all else None

        if min_ratio and min_ratio > 0:
            items = [x for x in items if (x["like_follower_ratio"] is not None and x["like_follower_ratio"] >= min_ratio)]

        if sort == "likes":
            items.sort(key=lambda x: (x.get("likes") or 0, x.get("saves") or 0), reverse=True)
        elif sort == "saves":
            items.sort(key=lambda x: (x.get("saves") or 0, x.get("likes") or 0), reverse=True)
        elif sort == "recent":
            items.sort(key=lambda x: (str(x.get("published_at") or ""), x.get("created_at") or 0), reverse=True)
        else:
            items.sort(
                key=lambda x: (
                    1 if x["is_low_fan_hit"] else 0,
                    x["like_follower_ratio"] if x["like_follower_ratio"] is not None else -1.0,
                    x.get("likes") or 0,
                ),
                reverse=True,
            )

        return {
            "works": items[:limit],
            "summary": {
                "total": len(items),
                "hitCount": hit_count,
                "topRatio": top_ratio,
                "missingFollowers": missing_followers,
            },
        }

    def upsert_benchmark(self, data):
        raw_url = str(data.get("url") or "").strip()
        platform = str(data.get("platform") or "").strip()
        if not platform or platform not in VALID_PLATFORMS:
            low = raw_url.lower()
            if "xiaohongshu" in low or "xhslink" in low:
                platform = "xhs"
            elif "bilibili" in low or "b23.tv" in low:
                platform = "bili"
            elif "weixin" in low or "channels" in low:
                platform = "wx"
            else:
                platform = "dy"
        name = str(data.get("name") or "").strip()[:80]
        if not name:
            # Try to derive name from share text or URL
            m = re.search(r"[@＠]([^\s,，。:：]{2,24})", raw_url)
            name = m.group(1) if m else f"{PLATFORM_LABELS.get(platform, platform)}对标博主"
        url_match = re.search(r"https?://[^\s\"'<>]+", raw_url)
        clean_url = url_match.group(0)[:400] if url_match else raw_url[:400]
        bid = str(data.get("id") or "").strip() or f"bm-{secrets.token_hex(5)}"
        now = int(time())
        followers = _int_or_none(data.get("followers")) or 0
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO benchmarks(id,platform,name,handle,url,followers,bio,tags,notes,breakdown_report,created_at,updated_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                     platform=excluded.platform, name=excluded.name, handle=excluded.handle,
                     url=excluded.url, followers=excluded.followers, bio=excluded.bio,
                     tags=excluded.tags, notes=excluded.notes,
                     breakdown_report=CASE WHEN excluded.breakdown_report!='' THEN excluded.breakdown_report ELSE benchmarks.breakdown_report END,
                     updated_at=excluded.updated_at""",
                (
                    bid, platform, name, str(data.get("handle") or "")[:80], clean_url, followers,
                    str(data.get("bio") or "")[:500], str(data.get("tags") or "")[:200],
                    str(data.get("notes") or "")[:1500], str(data.get("breakdown_report") or "")[:16000],
                    now, now,
                ),
            )
        return self.get_benchmark(bid)

    def delete_benchmark(self, bid):
        with self.lock, self.connection() as db, db:
            db.execute("DELETE FROM benchmark_works WHERE benchmark_id=?", (bid,))
            cur = db.execute("DELETE FROM benchmarks WHERE id=?", (bid,))
            return cur.rowcount > 0

    def upsert_benchmark_work(self, data):
        bid = str(data.get("benchmark_id") or "").strip()
        if not bid or not self.get_benchmark(bid):
            raise ValueError("找不到对应的对标博主。")
        title = str(data.get("title") or "").strip()[:200]
        if not title:
            raise ValueError("请填写作品标题。")
        wid = str(data.get("id") or "").strip() or f"bmw-{secrets.token_hex(6)}"
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO benchmark_works(id,benchmark_id,title,url,cover_url,views,likes,comments,saves,
                   published_at,transcript,top_comments,breakdown,created_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                     title=excluded.title, url=excluded.url, cover_url=excluded.cover_url,
                     views=excluded.views, likes=excluded.likes, comments=excluded.comments,
                     saves=excluded.saves, published_at=excluded.published_at,
                     transcript=excluded.transcript, top_comments=excluded.top_comments,
                     breakdown=CASE WHEN excluded.breakdown!='' THEN excluded.breakdown ELSE benchmark_works.breakdown END""",
                (
                    wid, bid, title, str(data.get("url") or "")[:400], str(data.get("cover_url") or "")[:400],
                    _int_or_none(data.get("views")), _int_or_none(data.get("likes")),
                    _int_or_none(data.get("comments")), _int_or_none(data.get("saves")),
                    str(data.get("published_at") or "")[:64], str(data.get("transcript") or "")[:16000],
                    str(data.get("top_comments") or "")[:4000], str(data.get("breakdown") or "")[:8000],
                    now,
                ),
            )
            db.execute("UPDATE benchmarks SET updated_at=? WHERE id=?", (now, bid))
        return self.get_benchmark(bid)

    def delete_benchmark_work(self, wid):
        with self.lock, self.connection() as db, db:
            cur = db.execute("DELETE FROM benchmark_works WHERE id=?", (wid,))
            return cur.rowcount > 0

    # --- Analytics Deep Reviews (self-media-content-analytics 深度复盘库) ---
    def _decode_review(self, row):
        item = dict(row)
        for col, key in (("metrics_json", "metrics"), ("experiment_json", "experiment")):
            try:
                item[key] = json.loads(item.get(col) or "{}")
            except ValueError:
                item[key] = {}
        return item

    def list_reviews(self, account_id=None, limit=30):
        with self.connection() as db:
            if account_id:
                rows = db.execute(
                    "SELECT * FROM analytics_reviews WHERE account_id=? ORDER BY created_at DESC LIMIT ?",
                    (account_id, limit),
                ).fetchall()
            else:
                rows = db.execute(
                    "SELECT * FROM analytics_reviews ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [self._decode_review(r) for r in rows]

    def get_review(self, review_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM analytics_reviews WHERE id=?", (review_id,)).fetchone()
            return self._decode_review(row) if row else None

    def save_review(self, data):
        rid = str(data.get("id") or "").strip() or f"rev-{secrets.token_hex(6)}"
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO analytics_reviews(id,account_id,publication_id,review_type,title,decision,
                   summary,markdown_report,metrics_json,experiment_json,model_used,created_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    rid,
                    str(data.get("account_id") or ""),
                    str(data.get("publication_id") or ""),
                    str(data.get("review_type") or "account")[:24],
                    str(data.get("title") or "深度数据复盘")[:200],
                    str(data.get("decision") or "")[:40],
                    str(data.get("summary") or "")[:1200],
                    str(data.get("markdown_report") or "")[:40000],
                    json.dumps(data.get("metrics") or {}, ensure_ascii=False),
                    json.dumps(data.get("experiment") or {}, ensure_ascii=False),
                    str(data.get("model_used") or "")[:80],
                    now,
                ),
            )
        return self.get_review(rid)

    def delete_review(self, review_id):
        with self.lock, self.connection() as db, db:
            cur = db.execute("DELETE FROM analytics_reviews WHERE id=?", (review_id,))
            return cur.rowcount > 0

    # --- Single-Variable Experiments (唯一对照实验卡) ---
    def _decode_experiment(self, row):
        item = dict(row)
        try:
            item["baseline"] = json.loads(item.get("baseline_json") or "{}")
        except ValueError:
            item["baseline"] = {}
        return item

    def list_experiments(self, account_id=None, status=None, limit=40):
        clauses, params = [], []
        if account_id:
            clauses.append("account_id=?")
            params.append(account_id)
        if status:
            clauses.append("status=?")
            params.append(status)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        with self.connection() as db:
            rows = db.execute(
                f"SELECT * FROM experiments {where} ORDER BY created_at DESC LIMIT ?",
                (*params, limit),
            ).fetchall()
        return [self._decode_experiment(r) for r in rows]

    def get_experiment(self, exp_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM experiments WHERE id=?", (exp_id,)).fetchone()
            return self._decode_experiment(row) if row else None

    def save_experiment(self, data):
        eid = str(data.get("id") or "").strip() or f"exp-{secrets.token_hex(6)}"
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """INSERT INTO experiments(id,account_id,review_id,title,hypothesis,control_vars,
                   single_change,success_criteria,window_days,baseline_json,status,result_notes,
                   promoted_skill,created_at,decided_at)
                   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                   ON CONFLICT(id) DO UPDATE SET
                     title=excluded.title, hypothesis=excluded.hypothesis,
                     control_vars=excluded.control_vars, single_change=excluded.single_change,
                     success_criteria=excluded.success_criteria, window_days=excluded.window_days,
                     status=excluded.status, result_notes=excluded.result_notes,
                     promoted_skill=excluded.promoted_skill, decided_at=excluded.decided_at""",
                (
                    eid,
                    str(data.get("account_id") or ""),
                    str(data.get("review_id") or ""),
                    str(data.get("title") or "单一变量对照实验")[:200],
                    str(data.get("hypothesis") or "")[:1000],
                    str(data.get("control_vars") or "")[:1000],
                    str(data.get("single_change") or "")[:1000],
                    str(data.get("success_criteria") or "")[:1000],
                    _int_or_none(data.get("window_days")) or 7,
                    json.dumps(data.get("baseline") or {}, ensure_ascii=False),
                    str(data.get("status") or "active")[:24],
                    str(data.get("result_notes") or "")[:2000],
                    str(data.get("promoted_skill") or "")[:200],
                    now,
                    data.get("decided_at"),
                ),
            )
        return self.get_experiment(eid)

    def update_experiment_status(self, exp_id, status, result_notes="", promoted_skill=""):
        now = int(time())
        with self.lock, self.connection() as db, db:
            db.execute(
                """UPDATE experiments SET status=?, result_notes=?,
                   promoted_skill=CASE WHEN ?!='' THEN ? ELSE promoted_skill END,
                   decided_at=? WHERE id=?""",
                (status, str(result_notes or "")[:2000], promoted_skill, promoted_skill, now, exp_id),
            )
        return self.get_experiment(exp_id)

    def delete_experiment(self, exp_id):
        with self.lock, self.connection() as db, db:
            cur = db.execute("DELETE FROM experiments WHERE id=?", (exp_id,))
            return cur.rowcount > 0
