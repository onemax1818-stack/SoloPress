"""Isolated per-account Chrome profile manager for simultaneous multi-account matrix login."""

from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import tempfile
from threading import Lock
from time import time

CHROME_EPOCH_OFFSET = 11644473600

# Read-only check on cookie *names* & expiry only (never reads or decrypts cookie values)
PLATFORM_AUTH_COOKIES = {
    "xhs": (
        "xiaohongshu.com",
        {"web_session", "id_token", "customer-sso-sid", "access-token-creator.xiaohongshu.com",
         "galaxy_creator_session_id", "x-user-id-creator.xiaohongshu.com"},
    ),
    "dy": (
        "douyin.com",
        {"sessionid", "sessionid_ss", "sid_tt", "uid_tt", "sessionid_creator"},
    ),
    "wx": (
        "weixin.qq.com",
        {"sessionid", "wxuin", "finder_session", "channels_session"},
    ),
    "bili": (
        "bilibili.com",
        {"SESSDATA", "DedeUserID"},
    ),
    "ks": (
        "kuaishou.com",
        {"kuaishou.web.cp.api_st", "userId"},
    ),
    "youtube": (
        "youtube.com",
        {"SAPISID", "SID", "__Secure-3PSID", "LOGIN_INFO"},
    ),
    "tiktok": (
        "tiktok.com",
        {"sessionid", "sessionid_ss", "sid_tt", "uid_tt"},
    ),
    "x": (
        "x.com",
        {"auth_token", "ct0", "twid"},
    ),
    "instagram": (
        "instagram.com",
        {"sessionid", "ds_user_id"},
    ),
    "threads": (
        "threads.net",
        {"sessionid", "ds_user_id", "ig_did"},
    ),
    "linkedin": (
        "linkedin.com",
        {"li_at", "JSESSIONID"},
    ),
}

PLATFORM_CREATOR_URLS = {
    "xhs": "https://creator.xiaohongshu.com/creator/home",
    "dy": "https://creator.douyin.com/",
    "wx": "https://channels.weixin.qq.com/platform",
    "bili": "https://member.bilibili.com/platform/home",
    "ks": "https://cp.kuaishou.com/profile",
    "mp": "https://mp.weixin.qq.com/",
    "zhihu": "https://www.zhihu.com/creator",
    "toutiao": "https://mp.toutiao.com/",
    "youtube": "https://studio.youtube.com/",
    "tiktok": "https://www.tiktok.com/tiktokstudio",
    "x": "https://x.com/home",
    "instagram": "https://www.instagram.com/",
    "threads": "https://www.threads.net/",
    "linkedin": "https://www.linkedin.com/feed/",
}

CHROME_CANDIDATES = [
    Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    Path("/Applications/Chromium.app/Contents/MacOS/Chromium"),
    Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
    Path("/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"),
]


def _safe_profile_id(account_id):
    clean = str(account_id or "").strip()
    if not re.fullmatch(r"[a-zA-Z0-9_-]{2,64}", clean):
        raise ValueError("无效的账号标识。")
    return clean


class BrowserProfileManager:
    def __init__(self, profiles_root, extension_dir=None):
        self.profiles_root = Path(profiles_root).resolve()
        self.profiles_root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.extension_dir = Path(extension_dir).resolve() if extension_dir else None
        self.lock = Lock()
        self.browser_bin = self._find_browser()

    @staticmethod
    def _find_browser():
        for path in CHROME_CANDIDATES:
            if path.is_file():
                return str(path)
        for name in ("google-chrome", "chromium", "chromium-browser"):
            found = shutil.which(name)
            if found:
                return found
        return None

    def profile_dir(self, account_id):
        safe_id = _safe_profile_id(account_id)
        target = (self.profiles_root / safe_id).resolve()
        if not target.is_relative_to(self.profiles_root):
            raise ValueError("非法的浏览器配置目录。")
        return target

    def _running_profile_dirs(self):
        """Return set of active --user-data-dir strings currently running under profiles_root."""
        active = set()
        try:
            out = subprocess.check_output(["ps", "-ax", "-o", "command="], text=True, timeout=3)
            prefix = f"--user-data-dir={self.profiles_root}/"
            for line in out.splitlines():
                idx = line.find(prefix)
                if idx >= 0:
                    rest = line[idx + len(prefix):]
                    acc_id = rest.split()[0].strip("/\"'")
                    if acc_id:
                        active.add(acc_id)
        except Exception:
            pass
        return active

    def _detect_login_state(self, pdir, platform, is_running):
        """Detect whether this isolated Chrome profile holds non-expired auth cookies for the platform."""
        cdb = pdir / "Default" / "Cookies"
        if not cdb.exists():
            cdb = pdir / "Default" / "Network" / "Cookies"
        if not cdb.exists():
            return {"loggedIn": False, "expired": False, "matchedCookies": 0}
        rule = PLATFORM_AUTH_COOKIES.get(platform)
        if not rule:
            return {"loggedIn": False, "expired": False, "matchedCookies": 0}
        domain_kw, cookie_names = rule
        now_chrome_us = int((time() + CHROME_EPOCH_OFFSET) * 1_000_000)
        tmp = Path(tempfile.mkdtemp(prefix="ps_ck_"))
        try:
            for ext in ("", "-wal", "-shm"):
                src = Path(str(cdb) + ext)
                if src.exists():
                    shutil.copy2(src, tmp / ("Cookies" + ext))
            conn = sqlite3.connect(tmp / "Cookies", timeout=2)
            rows = conn.execute(
                "SELECT name, expires_utc FROM cookies WHERE host_key LIKE ?",
                (f"%{domain_kw}%",),
            ).fetchall()
            conn.close()
        except Exception:
            return {"loggedIn": False, "expired": False, "matchedCookies": 0}
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

        valid_hits = set()
        expired_hits = set()
        for name, exp in rows:
            if name in cookie_names:
                # exp == 0 means session cookie (valid while browser running); exp > now means persistent valid
                if (exp == 0 and is_running) or (isinstance(exp, int) and exp > now_chrome_us):
                    valid_hits.add(name)
                elif isinstance(exp, int) and 0 < exp <= now_chrome_us:
                    expired_hits.add(name)
        return {
            "loggedIn": len(valid_hits) > 0,
            "expired": len(valid_hits) == 0 and len(expired_hits) > 0,
            "matchedCookies": len(valid_hits),
        }

    def status_map(self, accounts):
        running = self._running_profile_dirs()
        result = {}
        for acc in accounts:
            aid = acc["id"]
            pdir = self.profile_dir(aid)
            is_running = aid in running
            has_session = (pdir / "Default" / "Cookies").exists() or (pdir / "Default" / "Preferences").exists()
            auth = self._detect_login_state(pdir, acc.get("platform"), is_running)
            result[aid] = {
                "accountId": aid,
                "browserAvailable": bool(self.browser_bin),
                "running": is_running,
                "initialized": has_session,
                "loggedIn": auth["loggedIn"],
                "expired": auth["expired"],
                "profileDir": str(pdir),
                "creatorUrl": PLATFORM_CREATOR_URLS.get(acc.get("platform"), "https://creator.xiaohongshu.com/"),
            }
        return result

    def debug_port(self, account_id):
        safe_id = _safe_profile_id(account_id)
        fixed = {"douyin-main": 9321, "xhs-1": 9322, "xhs-2": 9323, "wx-channels": 9324}
        if safe_id in fixed:
            return fixed[safe_id]
        return 9325 + (sum(ord(c) for c in safe_id) % 40)

    def launch(self, account, extra_url=None):
        if not self.browser_bin:
            raise RuntimeError("本机未检测到 Google Chrome / Edge / Brave 浏览器，请先安装 Google Chrome。")
        aid = _safe_profile_id(account["id"])
        pdir = self.profile_dir(aid)
        pdir.mkdir(mode=0o700, parents=True, exist_ok=True)
        port = self.debug_port(aid)

        target_url = extra_url or PLATFORM_CREATOR_URLS.get(account.get("platform"), "http://localhost:4190/offline-preview.html")
        already_init = (pdir / "Default" / "Preferences").exists()

        args = [
            self.browser_bin,
            f"--user-data-dir={pdir}",
            f"--remote-debugging-port={port}",
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
        ]
        if self.extension_dir and self.extension_dir.is_dir():
            args.append(f"--load-extension={self.extension_dir}")

        args.append(target_url)
        if not already_init:
            args.append(f"http://localhost:4190/offline-preview.html?matrix_window={aid}")

        with self.lock:
            subprocess.Popen(
                args,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        return {
            "launched": True,
            "accountId": aid,
            "profileDir": str(pdir),
            "debugPort": port,
            "url": target_url,
            "firstRun": not already_init,
        }

    def close(self, account_id):
        aid = _safe_profile_id(account_id)
        pdir = self.profile_dir(aid)
        marker = f"--user-data-dir={pdir}"
        killed = 0
        try:
            out = subprocess.check_output(["ps", "-ax", "-o", "pid=,command="], text=True, timeout=3)
            for line in out.splitlines():
                if marker in line and "--type=" not in line:
                    pid_str = line.strip().split(None, 1)[0]
                    if pid_str.isdigit():
                        subprocess.run(["kill", "-TERM", pid_str], check=False)
                        killed += 1
        except Exception:
            pass
        return {"closed": killed > 0, "processes": killed}

    def reset(self, account_id):
        aid = _safe_profile_id(account_id)
        self.close(aid)
        pdir = self.profile_dir(aid)
        if pdir.exists():
            shutil.rmtree(pdir, ignore_errors=True)
        return {"reset": True, "accountId": aid}

    @staticmethod
    def _free_loopback_port():
        import socket
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.bind(("127.0.0.1", 0))
            return sock.getsockname()[1]

    @staticmethod
    def _clone_auth_profile(src_dir):
        """Clone lightweight auth/session files into a private temp profile for 100% invisible headless sync."""
        tmp = Path(tempfile.mkdtemp(prefix="ps_headless_sync_"))
        tmp.chmod(0o700)
        try:
            local_state = src_dir / "Local State"
            if local_state.exists():
                shutil.copy2(local_state, tmp / "Local State")
            d_src = src_dir / "Default"
            d_dst = tmp / "Default"
            d_dst.mkdir(mode=0o700, parents=True, exist_ok=True)
            for fname in ("Cookies", "Cookies-wal", "Cookies-shm", "Preferences", "Secure Preferences", "Web Data"):
                f_src = d_src / fname
                if f_src.exists():
                    try:
                        shutil.copy2(f_src, d_dst / fname)
                    except OSError:
                        pass
            for sub in ("Network", "Local Storage", "Session Storage"):
                s_src = d_src / sub
                if s_src.is_dir():
                    try:
                        shutil.copytree(s_src, d_dst / sub, dirs_exist_ok=True)
                    except OSError:
                        pass
            return tmp
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)
            raise

    def sync_account_data(self, account, sync_script_path, node_bin):
        """Invisible headless read-only sync via cloned session profile (never pops tabs or interrupts user window)."""
        if not self.browser_bin:
            raise RuntimeError("本机未检测到 Google Chrome。")
        aid = _safe_profile_id(account["id"])
        pdir = self.profile_dir(aid)
        if not ((pdir / "Default" / "Cookies").exists() or (pdir / "Default" / "Network" / "Cookies").exists()):
            raise RuntimeError("该账号尚未在独立窗口登录，请先扫码登录。")
        import json
        tmp_profile = self._clone_auth_profile(pdir)
        port = self._free_loopback_port()
        try:
            proc = subprocess.run(
                [str(node_bin), str(sync_script_path), str(account.get("platform") or "xhs"),
                 str(tmp_profile), str(port), str(self.browser_bin)],
                capture_output=True, text=True, timeout=60, check=False,
            )
        finally:
            shutil.rmtree(tmp_profile, ignore_errors=True)
        raw = (proc.stdout or "").strip().splitlines()
        if not raw:
            raise RuntimeError(f"同步脚本未返回结果：{(proc.stderr or '')[:200]}")
        try:
            return json.loads(raw[-1])
        except ValueError:
            raise RuntimeError(f"同步结果解析失败：{raw[-1][:200]}") from None
