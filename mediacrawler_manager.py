"""Managed MediaCrawler runner & JSONL-to-benchmark auto-ingestor for Pianshang.

Uses only the Python standard library so sync_server.py stays zero-dependency,
while launching MediaCrawler inside its own Python 3.11 .venv subprocess and
reusing Pianshang's isolated per-account Chrome CDP debug ports.
"""

from collections import deque
from datetime import datetime
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import subprocess
import sys
from threading import Lock, Thread
from time import sleep, time
from urllib.error import URLError
from urllib.request import urlopen


SUPPORTED_PLATFORMS = [
    {"id": "xhs", "name": "小红书", "supportsCreator": True, "supportsMedia": True},
    {"id": "dy", "name": "抖音", "supportsCreator": True, "supportsMedia": True},
    {"id": "bili", "name": "B 站", "supportsCreator": True, "supportsMedia": True},
    {"id": "ks", "name": "快手", "supportsCreator": True, "supportsMedia": True},
    {"id": "zhihu", "name": "知乎", "supportsCreator": False, "supportsMedia": False},
    {"id": "wb", "name": "微博", "supportsCreator": True, "supportsMedia": True},
    {"id": "tieba", "name": "贴吧", "supportsCreator": True, "supportsMedia": False},
]
SUPPORTED_PLATFORM_IDS = {p["id"] for p in SUPPORTED_PLATFORMS}
PLATFORM_NAME_MAP = {p["id"]: p["name"] for p in SUPPORTED_PLATFORMS}

VALID_CRAWLER_TYPES = {"search", "detail", "creator"}
VALID_LOGIN_TYPES = {"qrcode", "cookie", "phone"}
VALID_BROWSER_MODES = {"profile", "existing", "managed"}

# Bootstrap executed inside MediaCrawler's .venv so we never need to modify MediaCrawler source files.
_MC_BOOTSTRAP = r"""
import asyncio
import os
import sys

mc_dir = os.environ["PS_MC_DIR"]
if mc_dir not in sys.path:
    sys.path.insert(0, mc_dir)
os.chdir(mc_dir)

import config
import main as mc_main

def _env_bool(key, default):
    val = os.environ.get(key)
    if val is None or val == "":
        return default
    return val.strip().lower() in ("1", "true", "yes", "y", "on")

config.ENABLE_CDP_MODE = _env_bool("PS_MC_ENABLE_CDP", True)
config.CDP_CONNECT_EXISTING = _env_bool("PS_MC_CDP_EXISTING", True)
if os.environ.get("PS_MC_CDP_PORT"):
    config.CDP_DEBUG_PORT = int(os.environ["PS_MC_CDP_PORT"])
if os.environ.get("PS_MC_TIMEOUT"):
    config.BROWSER_LAUNCH_TIMEOUT = int(os.environ["PS_MC_TIMEOUT"])
config.AUTO_CLOSE_BROWSER = False
config.ENABLE_GET_WORDCLOUD = False

async def _run():
    try:
        await mc_main.main()
    finally:
        try:
            await mc_main.async_cleanup()
        except Exception as err:
            print(f"[PianshangBridge] cleanup note: {err}", flush=True)

asyncio.run(_run())
"""


def _parse_int(val):
    if val is None or val == "":
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return int(val)
    s = str(val).strip().replace(",", "")
    if not s or s in ("-", "--", "None", "null"):
        return None
    m = re.match(r"^([0-9]+(?:\.[0-9]+)?)\s*(万|w|W|千|k|K|\+)?$", s)
    if m:
        n = float(m.group(1))
        unit = m.group(2) or ""
        if unit in ("万", "w", "W"):
            n *= 10000
        elif unit in ("千", "k", "K"):
            n *= 1000
        return int(round(n))
    digits = re.search(r"\d+", s)
    return int(digits.group(0)) if digits else None


def _format_ts(val):
    if not val:
        return ""
    if isinstance(val, str):
        s = val.strip()
        if re.match(r"^\d{4}-\d{2}-\d{2}", s):
            return s[:10]
        if s.isdigit():
            val = int(s)
        else:
            return s[:32]
    if isinstance(val, (int, float)):
        ts = float(val)
        if ts > 1e12:
            ts /= 1000.0
        if 946684800 <= ts <= 4102444800:
            try:
                return datetime.fromtimestamp(ts).strftime("%Y-%m-%d")
            except (OSError, ValueError):
                return ""
    return ""


def _extract_cover(item):
    for key in ("cover_url", "video_cover_url", "cover", "pic"):
        v = item.get(key)
        if isinstance(v, str) and v.strip().startswith("http"):
            return v.strip()[:400]
    imgs = item.get("image_list") or item.get("note_download_url")
    if isinstance(imgs, list):
        for u in imgs:
            if isinstance(u, str) and u.strip().startswith("http"):
                return u.strip()[:400]
    elif isinstance(imgs, str) and imgs.strip():
        first = imgs.split(",")[0].strip()
        if first.startswith("http"):
            return first[:400]
    return ""


def _extract_content_id(item):
    for key in ("note_id", "aweme_id", "video_id", "content_id", "id"):
        v = item.get(key)
        if v is not None and str(v).strip():
            return str(v).strip()
    return ""


def _extract_url(item, platform):
    for key in ("note_url", "aweme_url", "video_url", "content_url", "url"):
        v = item.get(key)
        if isinstance(v, str) and v.strip():
            return v.strip()[:400]
    cid = _extract_content_id(item)
    if cid:
        if platform == "xhs":
            return f"https://www.xiaohongshu.com/explore/{cid}"
        if platform == "dy":
            return f"https://www.douyin.com/video/{cid}"
        if platform == "bili":
            return f"https://www.bilibili.com/video/av{cid}"
        if platform == "ks":
            return f"https://www.kuaishou.com/short-video/{cid}"
        if platform == "wb":
            return f"https://m.weibo.cn/detail/{cid}"
        if platform == "tieba":
            return f"https://tieba.baidu.com/p/{cid}"
    return ""


def _extract_author(item, platform, fallback_name=""):
    for key in ("nickname", "user_name", "author", "screen_name", "uname"):
        v = str(item.get(key) or "").strip()
        if v and v not in ("None", "null", "匿名用户"):
            return v[:60]
    if fallback_name:
        return fallback_name[:60]
    kw = str(item.get("source_keyword") or "").strip()
    if kw:
        return f"关键词「{kw[:20]}」"
    return f"{PLATFORM_NAME_MAP.get(platform, platform)}采集样本"


def _read_records_file(path):
    records = []
    try:
        text = path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return records
    if not text:
        return records
    if path.suffix.lower() == ".jsonl":
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                if isinstance(obj, dict):
                    records.append(obj)
            except ValueError:
                continue
    else:
        try:
            raw = json.loads(text)
            if isinstance(raw, list):
                records.extend(x for x in raw if isinstance(x, dict))
            elif isinstance(raw, dict):
                records.append(raw)
        except ValueError:
            pass
    return records


def _check_cdp_port(port, timeout=1.5):
    try:
        with urlopen(f"http://127.0.0.1:{int(port)}/json/version", timeout=timeout) as resp:
            if resp.status == 200:
                data = json.loads(resp.read(65536).decode("utf-8", errors="replace"))
                return True, str(data.get("Browser") or "Chrome")
    except (URLError, OSError, ValueError):
        pass
    return False, ""


class MediaCrawlerManager:
    def __init__(self, studio, data_root, profiles=None, project_root=None):
        self.studio = studio
        self.data_root = Path(data_root).resolve()
        self.runs_dir = self.data_root / "crawler-runs"
        self.runs_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.jobs_index_path = self.runs_dir / "jobs.json"
        self.profiles = profiles
        self.project_root = Path(project_root).resolve() if project_root else Path(__file__).resolve().parent
        self.lock = Lock()
        self._jobs = {}
        self._procs = {}
        self._logs = {}
        self._load_jobs_index()

    # --- Repo & runtime detection ---
    def _candidate_repo_dirs(self):
        candidates = []
        saved = self.studio.get_setting("mediacrawler_dir", "")
        if isinstance(saved, str) and saved.strip():
            candidates.append(Path(saved.strip()).expanduser())
        env_dir = (os.environ.get("SOLOPRESS_MEDIACRAWLER_DIR") or os.environ.get("PIANSHANG_MEDIACRAWLER_DIR") or "").strip()
        if env_dir:
            candidates.append(Path(env_dir).expanduser())
        candidates.extend([
            self.data_root / "tools" / "MediaCrawler",
            self.project_root.parent / "MediaCrawler",
        ])
        return candidates

    def resolve_repo_dir(self):
        for cand in self._candidate_repo_dirs():
            try:
                p = cand.resolve()
            except OSError:
                continue
            if (p / "main.py").is_file() and (p / "cmd_arg").is_dir():
                return p
        return None

    def resolve_python_bin(self, repo_dir):
        if not repo_dir:
            return None
        for rel in (".venv/bin/python", ".venv/bin/python3", "venv/bin/python", ".venv/Scripts/python.exe"):
            cand = repo_dir / rel
            if cand.is_file():
                return str(cand)
        return shutil.which("python3")

    @staticmethod
    def resolve_node_bin():
        for cand in (
            shutil.which("node"),
            str(Path.home() / ".local" / "bin" / "node"),
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
        ):
            if cand and Path(cand).is_file():
                return str(cand)
        return ""

    def save_config(self, repo_dir):
        cleaned = str(repo_dir or "").strip()
        if cleaned:
            p = Path(cleaned).expanduser().resolve()
            if not (p / "main.py").is_file():
                raise ValueError(f"目录中未找到 MediaCrawler 的 main.py：{p}")
            self.studio.set_setting("mediacrawler_dir", str(p))
        else:
            self.studio.set_setting("mediacrawler_dir", "")
        return self.status()

    # --- Persistence of recent jobs ---
    def _load_jobs_index(self):
        if not self.jobs_index_path.is_file():
            return
        try:
            raw = json.loads(self.jobs_index_path.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                for job in raw[:40]:
                    if isinstance(job, dict) and job.get("id"):
                        if job.get("status") in ("queued", "running"):
                            job["status"] = "interrupted"
                            job["error"] = job.get("error") or "服务重启导致采集任务中断"
                        self._jobs[job["id"]] = job
        except (OSError, ValueError):
            pass

    def _persist_jobs_index(self):
        ordered = sorted(self._jobs.values(), key=lambda j: j.get("createdAt", 0), reverse=True)[:40]
        try:
            self.jobs_index_path.write_text(json.dumps(ordered, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass

    def _append_log(self, job_id, line):
        clean = str(line or "").rstrip("\r\n")
        if not clean:
            return
        with self.lock:
            buf = self._logs.setdefault(job_id, deque(maxlen=250))
            buf.append(clean)
            job = self._jobs.get(job_id)
            if job is not None:
                job["lastLog"] = clean[:240]
                log_file = job.get("logFile")
                if log_file:
                    try:
                        with open(log_file, "a", encoding="utf-8") as fh:
                            fh.write(clean + "\n")
                    except OSError:
                        pass

    def _running_job_for_platform(self, platform):
        for job in self._jobs.values():
            if job.get("platform") == platform and job.get("status") in ("queued", "running"):
                return job
        return None

    # --- Status & job inspection ---
    def status(self):
        repo_dir = self.resolve_repo_dir()
        py_bin = self.resolve_python_bin(repo_dir)
        node_bin = self.resolve_node_bin()
        venv_ok = bool(repo_dir and py_bin and (str(repo_dir) in py_bin))
        with self.lock:
            jobs = sorted(self._jobs.values(), key=lambda j: j.get("createdAt", 0), reverse=True)[:25]
            running_count = sum(1 for j in jobs if j.get("status") in ("queued", "running"))
            job_views = [self._job_summary(j) for j in jobs]
        cdp_9222_ok, cdp_9222_browser = _check_cdp_port(9222, timeout=0.6)
        return {
            "available": bool(repo_dir and py_bin),
            "venvReady": venv_ok,
            "repoDir": str(repo_dir) if repo_dir else "",
            "configuredDir": self.studio.get_setting("mediacrawler_dir", "") or "",
            "pythonBin": py_bin or "",
            "nodeBin": node_bin,
            "defaultCdp9222Ready": cdp_9222_ok,
            "defaultCdp9222Browser": cdp_9222_browser,
            "supportedPlatforms": SUPPORTED_PLATFORMS,
            "runningCount": running_count,
            "jobs": job_views,
        }

    def _job_summary(self, job):
        jid = job["id"]
        logs = list(self._logs.get(jid, []))[-40:]
        if not logs and job.get("logFile") and Path(job["logFile"]).is_file():
            try:
                lines = Path(job["logFile"]).read_text(encoding="utf-8", errors="replace").splitlines()
                logs = lines[-40:]
            except OSError:
                logs = []
        return {**job, "logs": logs}

    def get_job(self, job_id):
        with self.lock:
            job = self._jobs.get(str(job_id or "").strip())
            if not job:
                return None
            return self._job_summary(job)

    # --- Launch a crawl job ---
    def start_job(self, payload):
        repo_dir = self.resolve_repo_dir()
        py_bin = self.resolve_python_bin(repo_dir)
        if not repo_dir or not py_bin:
            raise ValueError("未检测到本机 MediaCrawler 目录或虚拟环境，请先在设置中填写 MediaCrawler 路径。")

        platform = str(payload.get("platform") or "xhs").strip().lower()
        if platform not in SUPPORTED_PLATFORM_IDS:
            raise ValueError(f"暂不支持的采集平台：{platform}")

        crawler_type = str(payload.get("crawler_type") or payload.get("type") or "search").strip().lower()
        if crawler_type not in VALID_CRAWLER_TYPES:
            raise ValueError("采集模式必须是 search（关键词搜索）、detail（指定作品）或 creator（博主主页）。")

        if crawler_type == "creator" and platform == "zhihu":
            raise ValueError("MediaCrawler 暂不支持知乎 creator 模式，请改用关键词搜索或指定链接。")

        login_type = str(payload.get("login_type") or "qrcode").strip().lower()
        if login_type not in VALID_LOGIN_TYPES:
            login_type = "qrcode"

        keywords = str(payload.get("keywords") or "").strip()
        specified_id = str(payload.get("specified_id") or "").strip()
        creator_id = str(payload.get("creator_id") or "").strip()
        cookies = str(payload.get("cookies") or "").strip()

        # Normalize newline/semicolon separated URLs/IDs into comma-separated strings for MediaCrawler
        if specified_id:
            specified_id = ",".join(s.strip() for s in re.split(r"[\n,;，]+", specified_id) if s.strip())
        if creator_id:
            creator_id = ",".join(s.strip() for s in re.split(r"[\n,;，]+", creator_id) if s.strip())
        if keywords:
            keywords = ",".join(s.strip() for s in re.split(r"[\n,;，]+", keywords) if s.strip())

        if crawler_type == "search" and not keywords:
            raise ValueError("关键词搜索模式请至少填写一个关键词。")
        if crawler_type == "detail" and not specified_id:
            raise ValueError("指定作品模式请填写帖子/视频链接或 ID。")
        if crawler_type == "creator" and not creator_id:
            raise ValueError("博主主页模式请填写博主主页链接或创作者 ID。")

        max_notes = max(1, min(60, _parse_int(payload.get("max_notes")) or 15))
        max_comments = max(0, min(50, _parse_int(payload.get("max_comments")) or 15))
        get_comment = bool(payload.get("get_comment", True))
        get_sub_comment = bool(payload.get("get_sub_comment", False))
        get_media = bool(payload.get("get_media", False))
        headless = bool(payload.get("headless", False))
        auto_import = bool(payload.get("auto_import", True))
        target_benchmark_id = str(payload.get("target_benchmark_id") or "").strip()
        if target_benchmark_id and not self.studio.get_benchmark(target_benchmark_id):
            target_benchmark_id = ""

        # Resolve browser / CDP mode
        browser_account_id = str(payload.get("browser_account_id") or "").strip()
        browser_mode = str(payload.get("browser_mode") or ("profile" if browser_account_id else "existing")).strip().lower()
        if browser_mode not in VALID_BROWSER_MODES:
            browser_mode = "existing"
        auto_launch_browser = bool(payload.get("auto_launch_browser", True))

        cdp_port = _parse_int(payload.get("cdp_port")) or 9222
        cdp_connect_existing = browser_mode in ("profile", "existing")
        browser_label = f"已有 Chrome (CDP:{cdp_port})"

        if browser_mode == "profile":
            if not browser_account_id or not self.profiles:
                raise ValueError("请选择一个片场账号独立浏览器窗口，或切换为「连接已有 Chrome / 自动启动浏览器」。")
            acc = self.studio.get_account(browser_account_id)
            if not acc:
                raise ValueError("找不到选中的片场账号窗口。")
            cdp_port = self.profiles.debug_port(acc["id"])
            browser_label = f"{acc['name']} 独立窗口 (CDP:{cdp_port})"
            ready, _ = _check_cdp_port(cdp_port, timeout=1.0)
            if not ready:
                if auto_launch_browser:
                    self.profiles.launch(acc)
                    for _ in range(16):
                        sleep(0.5)
                        ready, _ = _check_cdp_port(cdp_port, timeout=0.8)
                        if ready:
                            break
                if not ready:
                    raise ValueError(
                        f"账号「{acc['name']}」的独立 Chrome 窗口（端口 {cdp_port}）尚未就绪。"
                        "请先在「账号」页打开该窗口并确认已登录，再重试采集。"
                    )
        elif browser_mode == "existing":
            ready, _ = _check_cdp_port(cdp_port, timeout=1.0)
            if not ready:
                raise ValueError(
                    f"未检测到本机 Chrome 远程调试端口 {cdp_port}。"
                    "请在 Chrome 打开 chrome://inspect/#remote-debugging 勾选允许远程调试，或改选「片场独立账号窗口 / MediaCrawler 自动启动窗口」。"
                )
        else:
            browser_label = "MediaCrawler 自动启动 Chrome (CDP)"

        with self.lock:
            conflict = self._running_job_for_platform(platform)
            if conflict:
                raise ValueError(
                    f"{PLATFORM_NAME_MAP.get(platform, platform)} 当前已有运行中的采集任务（{conflict['id']}），"
                    "为避免抢占浏览器和触发风控，请等待完成或先停止当前任务。"
                )

            job_id = f"mc-{datetime.now().strftime('%m%d%H%M%S')}-{secrets.token_hex(3)}"
            run_dir = self.runs_dir / job_id
            run_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            log_file = run_dir / "runner.log"

            target_display = keywords if crawler_type == "search" else (specified_id if crawler_type == "detail" else creator_id)
            job = {
                "id": job_id,
                "platform": platform,
                "platformName": PLATFORM_NAME_MAP.get(platform, platform),
                "crawlerType": crawler_type,
                "target": target_display[:200],
                "keywords": keywords,
                "specifiedId": specified_id,
                "creatorId": creator_id,
                "maxNotes": max_notes,
                "maxComments": max_comments,
                "getComment": get_comment,
                "getSubComment": get_sub_comment,
                "getMedia": get_media,
                "browserMode": browser_mode,
                "browserAccountId": browser_account_id,
                "browserLabel": browser_label,
                "cdpPort": cdp_port,
                "autoImport": auto_import,
                "targetBenchmarkId": target_benchmark_id,
                "status": "running",
                "createdAt": int(time()),
                "startedAt": int(time()),
                "finishedAt": None,
                "exitCode": None,
                "runDir": str(run_dir),
                "logFile": str(log_file),
                "lastLog": "正在启动 MediaCrawler 采集任务…",
                "error": "",
                "importSummary": None,
            }
            self._jobs[job_id] = job
            self._logs[job_id] = deque(maxlen=250)
            self._persist_jobs_index()

        cli_args = [
            py_bin, "-u", "-c", _MC_BOOTSTRAP,
            "--platform", platform,
            "--lt", login_type,
            "--type", crawler_type,
            "--save_data_option", "jsonl",
            "--save_data_path", str(run_dir),
            "--crawler_max_notes_count", str(max_notes),
            "--get_comment", "true" if get_comment else "false",
            "--get_sub_comment", "true" if get_sub_comment else "false",
            "--max_comments_count_singlenotes", str(max_comments),
            "--get_media", "true" if get_media else "false",
            "--headless", "true" if headless else "false",
        ]
        if crawler_type == "search":
            cli_args.extend(["--keywords", keywords])
        elif crawler_type == "detail":
            cli_args.extend(["--specified_id", specified_id])
        elif crawler_type == "creator":
            cli_args.extend(["--creator_id", creator_id])
        if login_type == "cookie" and cookies:
            cli_args.extend(["--cookies", cookies])

        env = os.environ.copy()
        node_bin = self.resolve_node_bin()
        extra_paths = [str(Path(py_bin).parent)]
        if node_bin:
            extra_paths.append(str(Path(node_bin).parent))
        env["PATH"] = os.pathsep.join(extra_paths + [env.get("PATH", "")])
        env["PYTHONUNBUFFERED"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        env["PS_MC_DIR"] = str(repo_dir)
        env["PS_MC_ENABLE_CDP"] = "1"
        env["PS_MC_CDP_EXISTING"] = "1" if cdp_connect_existing else "0"
        env["PS_MC_CDP_PORT"] = str(cdp_port)
        env["PS_MC_TIMEOUT"] = "35"

        Thread(target=self._run_worker, args=(job_id, cli_args, str(repo_dir), env), daemon=True).start()
        return self.get_job(job_id)

    def _run_worker(self, job_id, cli_args, cwd, env):
        self._append_log(job_id, f"[片场] 启动采集命令: platform={self._jobs[job_id]['platform']} type={self._jobs[job_id]['crawlerType']} cdp={env['PS_MC_CDP_PORT']} existing={env['PS_MC_CDP_EXISTING']}")
        try:
            proc = subprocess.Popen(
                cli_args,
                cwd=cwd,
                env=env,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                start_new_session=True,
            )
        except Exception as err:
            with self.lock:
                job = self._jobs.get(job_id)
                if job:
                    job["status"] = "failed"
                    job["error"] = f"启动子进程失败：{err}"
                    job["finishedAt"] = int(time())
                    self._persist_jobs_index()
            self._append_log(job_id, f"[片场] 启动失败: {err}")
            return

        with self.lock:
            self._procs[job_id] = proc

        try:
            assert proc.stdout is not None
            for raw_line in proc.stdout:
                self._append_log(job_id, raw_line)
            exit_code = proc.wait()
        except Exception as err:
            exit_code = -1
            self._append_log(job_id, f"[片场] 监听输出异常: {err}")
        finally:
            with self.lock:
                self._procs.pop(job_id, None)

        with self.lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            was_cancelled = job.get("status") == "cancelled"
            job["exitCode"] = exit_code
            job["finishedAt"] = int(time())
            if not was_cancelled:
                job["status"] = "succeeded" if exit_code == 0 else "failed"
                if exit_code != 0 and not job.get("error"):
                    job["error"] = f"MediaCrawler 退出码 {exit_code}，请展开日志排查（常见原因：未登录或触发滑块验证）。"
            self._persist_jobs_index()

        # Even if cancelled or partially finished, auto-import any JSONL files produced if autoImport is enabled
        if job.get("autoImport"):
            try:
                summary = self.ingest_run_dir(
                    Path(job["runDir"]),
                    platform_hint=job["platform"],
                    target_benchmark_id=job.get("targetBenchmarkId") or "",
                    fallback_group_name=(f"关键词「{job['keywords'][:24]}」" if job.get("crawlerType") == "search" and job.get("keywords") else ""),
                    source_label=f"MediaCrawler ({job['id']})",
                )
                with self.lock:
                    job["importSummary"] = summary
                    self._persist_jobs_index()
                self._append_log(
                    job_id,
                    f"[片场] 自动入库完成：新增/更新 {summary['importedWorks']} 篇作品、关联 {summary['matchedComments']} 条评论（{summary['importedCreators']} 位新博主）。",
                )
            except Exception as err:
                self._append_log(job_id, f"[片场] 自动入库失败: {err}")

    def cancel_job(self, job_id):
        jid = str(job_id or "").strip()
        with self.lock:
            job = self._jobs.get(jid)
            if not job:
                raise ValueError("找不到指定的采集任务。")
            proc = self._procs.get(jid)
            if proc and proc.poll() is None:
                job["status"] = "cancelled"
                job["error"] = "已由用户手动停止"
                try:
                    os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
                except Exception:
                    try:
                        proc.terminate()
                    except Exception:
                        pass
                self._persist_jobs_index()
                self._append_log(jid, "[片场] 收到停止指令，正在优雅结束采集进程…")
                return self._job_summary(job)
            return self._job_summary(job)

    def reimport_job(self, job_id, target_benchmark_id=""):
        job = self.get_job(job_id)
        if not job:
            raise ValueError("找不到指定的采集任务。")
        run_dir = Path(job["runDir"])
        if not run_dir.is_dir():
            raise ValueError("该任务的数据目录不存在。")
        summary = self.ingest_run_dir(
            run_dir,
            platform_hint=job["platform"],
            target_benchmark_id=target_benchmark_id or job.get("targetBenchmarkId") or "",
            fallback_group_name=(f"关键词「{job['keywords'][:24]}」" if job.get("crawlerType") == "search" and job.get("keywords") else ""),
            source_label=f"MediaCrawler ({job['id']})",
        )
        with self.lock:
            self._jobs[job["id"]]["importSummary"] = summary
            self._persist_jobs_index()
        return {"job": self.get_job(job["id"]), "importSummary": summary}

    # --- Structured JSONL/JSON ingestion into Pianshang benchmarks + comments ---
    def ingest_run_dir(self, data_dir, platform_hint="", target_benchmark_id="", fallback_group_name="", source_label="MediaCrawler"):
        data_dir = Path(data_dir)
        if not data_dir.is_dir():
            return {"importedCreators": 0, "importedWorks": 0, "matchedComments": 0, "totalComments": 0, "benchmarkIds": [], "files": []}

        files = sorted(
            [p for p in data_dir.rglob("*") if p.is_file() and p.suffix.lower() in (".jsonl", ".json") and p.name != "jobs.json"]
        )
        content_files = []
        comment_files = []
        for f in files:
            low = f.name.lower()
            if "comment" in low:
                comment_files.append(f)
            elif "creator" in low:
                continue
            else:
                content_files.append(f)

        # 1. Index comments by content_id
        comments_by_cid = {}
        total_comments = 0
        for cf in comment_files:
            for rec in _read_records_file(cf):
                cid = _extract_content_id(rec)
                text = str(rec.get("content") or rec.get("text") or rec.get("message") or "").strip()
                if not cid or not text:
                    continue
                likes = _parse_int(rec.get("like_count") or rec.get("comment_like_count") or rec.get("digg_count")) or 0
                comments_by_cid.setdefault(cid, []).append((likes, text))
                total_comments += 1

        # 2. Import content items & attach top comments
        imported_creators = 0
        imported_works = 0
        matched_comments = 0
        touched_bm_ids = []
        target_bm = self.studio.get_benchmark(target_benchmark_id) if target_benchmark_id else None

        existing_bms = self.studio.list_benchmarks()
        bm_cache = {}
        for b in existing_bms:
            bm_cache[(b["platform"], b["name"])] = b

        for f in content_files:
            path_low = str(f).lower()
            plat = platform_hint
            if not plat:
                for p_id, kw in (("xhs", "xhs"), ("dy", "douyin"), ("dy", "/dy/"), ("bili", "bili"), ("ks", "kuaishou"), ("ks", "/ks/"), ("zhihu", "zhihu"), ("wb", "weibo"), ("wb", "/wb/"), ("tieba", "tieba")):
                    if kw in path_low:
                        plat = p_id
                        break
                plat = plat or "xhs"

            for rec in _read_records_file(f)[:100]:
                cid = _extract_content_id(rec)
                raw_title = str(rec.get("title") or "").strip()
                raw_desc = str(rec.get("desc") or rec.get("content") or rec.get("content_text") or "").strip()
                title = (raw_title or raw_desc).replace("\n", " ").strip()[:180]
                if not title:
                    continue

                if target_bm is not None:
                    bm = target_bm
                else:
                    author = _extract_author(rec, plat, fallback_name=fallback_group_name)
                    cache_key = (plat, author)
                    bm = bm_cache.get(cache_key)
                    if not bm:
                        bm = self.studio.upsert_benchmark({
                            "platform": plat,
                            "name": author,
                            "bio": f"来自 {source_label} 自动采集",
                            "tags": str(rec.get("source_keyword") or "")[:120],
                        })
                        bm_cache[cache_key] = bm
                        imported_creators += 1

                if bm["id"] not in touched_bm_ids:
                    touched_bm_ids.append(bm["id"])

                # Format top comments for this content item
                c_list = comments_by_cid.get(cid, [])
                top_comments_str = ""
                if c_list:
                    c_sorted = sorted(c_list, key=lambda x: x[0], reverse=True)
                    seen_c = set()
                    formatted_lines = []
                    for lk, txt in c_sorted:
                        norm = txt.replace("\n", " ").strip()
                        if not norm or norm in seen_c:
                            continue
                        seen_c.add(norm)
                        prefix = f"[赞{lk}] " if lk > 0 else ""
                        formatted_lines.append(f"{prefix}{norm[:200]}")
                        if len(formatted_lines) >= 30:
                            break
                    top_comments_str = "\n".join(formatted_lines)
                    matched_comments += len(formatted_lines)

                work_url = _extract_url(rec, plat)
                cover_url = _extract_cover(rec)
                tags = str(rec.get("tag_list") or "").strip()
                transcript_parts = []
                if raw_desc:
                    transcript_parts.append(raw_desc)
                if tags:
                    transcript_parts.append(f"话题标签：{tags}")
                transcript = "\n\n".join(transcript_parts)[:14000]

                # Deduplicate within benchmark by URL or title (update metrics/comments if already exists)
                bm_detail = self.studio.get_benchmark(bm["id"])
                existing_work = None
                for w in bm_detail.get("works", []):
                    if (work_url and w.get("url") and w["url"].split("?")[0] == work_url.split("?")[0]) or w.get("title") == title:
                        existing_work = w
                        break

                payload = {
                    "id": existing_work["id"] if existing_work else "",
                    "benchmark_id": bm["id"],
                    "title": title,
                    "url": work_url or (existing_work.get("url") if existing_work else ""),
                    "cover_url": cover_url or (existing_work.get("cover_url") if existing_work else ""),
                    "views": _parse_int(rec.get("video_play_count") or rec.get("viewd_count") or rec.get("views")),
                    "likes": _parse_int(rec.get("liked_count") or rec.get("voteup_count") or rec.get("likes")),
                    "comments": _parse_int(rec.get("comment_count") or rec.get("comments_count") or rec.get("video_comment") or rec.get("comments")),
                    "saves": _parse_int(rec.get("collected_count") or rec.get("video_favorite_count") or rec.get("saves")),
                    "published_at": _format_ts(rec.get("time") or rec.get("create_time") or rec.get("create_date_time")),
                    "transcript": transcript or (existing_work.get("transcript") if existing_work else ""),
                    "top_comments": top_comments_str or (existing_work.get("top_comments") if existing_work else ""),
                }
                self.studio.upsert_benchmark_work(payload)
                imported_works += 1

        return {
            "importedCreators": imported_creators,
            "importedWorks": imported_works,
            "matchedComments": matched_comments,
            "totalComments": total_comments,
            "benchmarkIds": touched_bm_ids,
            "files": [f.name for f in files],
        }
