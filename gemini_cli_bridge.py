#!/usr/bin/env python3
"""Official @google/gemini-cli headless bridge for Pianshang Creator Studio.

Calls the locally installed official `gemini` CLI in documented non-interactive mode
(`gemini -p ... -o json --approval-mode plan`) without extracting credentials or
proxying undocumented endpoints.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from threading import Lock
from time import monotonic

CANDIDATES = (
    Path.home() / ".local" / "bin" / "gemini",
    Path.home() / ".local" / "node" / "bin" / "gemini",
    Path("/opt/homebrew/bin/gemini"),
    Path("/usr/local/bin/gemini"),
)


class GeminiCLIError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def _find_gemini_binary() -> str | None:
    for cand in CANDIDATES:
        if cand.is_file() and os.access(cand, os.X_OK):
            return str(cand)
    found = shutil.which("gemini")
    return found if found else None


class GeminiCLIBridge:
    def __init__(self, workdir: Path | None = None, binary: str | None = None):
        self.binary = binary or _find_gemini_binary()
        self.workdir = Path(workdir) if workdir else (Path.home() / ".gemini" / "antigravity" / "scratch" / "pianshang-data" / "gemini-cli-workdir")
        self.lock = Lock()
        self._version_cache: str | None = None

    def _resolve_bin(self) -> str:
        if not self.binary:
            self.binary = _find_gemini_binary()
        if not self.binary:
            raise GeminiCLIError("本机未检测到官方 gemini CLI，请先执行 npm install -g @google/gemini-cli。", 404)
        return self.binary

    def _build_env(self) -> dict:
        env = os.environ.copy()
        extra_paths = [
            str(Path.home() / ".local" / "bin"),
            str(Path.home() / ".local" / "node" / "bin"),
            "/opt/homebrew/bin",
            "/usr/local/bin",
        ]
        cur_path = env.get("PATH", "")
        env["PATH"] = ":".join([*extra_paths, cur_path]) if cur_path else ":".join(extra_paths)
        env["NO_COLOR"] = "1"
        return env

    def get_version(self) -> str:
        if self._version_cache is not None:
            return self._version_cache
        if not self.binary:
            self.binary = _find_gemini_binary()
        if not self.binary:
            return ""
        try:
            proc = subprocess.run(
                [self.binary, "--version"],
                capture_output=True,
                text=True,
                timeout=8,
                env=self._build_env(),
            )
            line = (proc.stdout or proc.stderr or "").strip().splitlines()
            self._version_cache = line[-1].strip() if line else ""
        except Exception:
            self._version_cache = ""
        return self._version_cache

    def _detect_auth(self) -> tuple[bool, str]:
        # Strictly check file/env existence without reading or printing secret token contents
        if os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"):
            return True, "env_api_key"
        gemini_dir = Path.home() / ".gemini"
        oauth_file = gemini_dir / "oauth_creds.json"
        if oauth_file.is_file() and oauth_file.stat().st_size > 20:
            return True, "google_oauth"
        accounts_file = gemini_dir / "google_accounts.json"
        if accounts_file.is_file() and accounts_file.stat().st_size > 20:
            return True, "google_oauth"
        return False, "not_signed_in"

    def status(self) -> dict:
        if not self.binary:
            self.binary = _find_gemini_binary()
        installed = bool(self.binary)
        signed_in, auth_method = self._detect_auth() if installed else (False, "not_installed")
        return {
            "available": installed,
            "installed": installed,
            "binPath": self.binary or "",
            "version": self.get_version() if installed else "",
            "signedIn": signed_in,
            "authMethod": auth_method,
        }

    def generate(self, instructions: str, user_input: str, model: str | None = None, timeout: int = 110) -> tuple[str, str]:
        exe = self._resolve_bin()
        signed_in, _ = self._detect_auth()
        if not signed_in:
            raise GeminiCLIError("官方 Gemini CLI 尚未登录：请在终端运行一次 `gemini` 完成 Google 账号登录后再试。", 401)

        self.workdir.mkdir(parents=True, exist_ok=True)
        combined_stdin = (
            f"=== 系统指令 ===\n{(instructions or '').strip()}\n\n"
            f"=== 用户输入 ===\n{(user_input or '').strip()}\n"
        )[:120000]

        cmd = [
            exe,
            "--skip-trust",
            "-p",
            "请严格按照 stdin 提供的系统指令与用户输入直接给出最终结果，不要调用任何本地文件或终端工具。",
            "-o",
            "json",
            "--approval-mode",
            "plan",
        ]
        clean_model = str(model or "").strip()
        if clean_model and clean_model not in {"default", "auto", "gemini-default"}:
            cmd.extend(["-m", clean_model])

        if not self.lock.acquire(timeout=3):
            raise GeminiCLIError("Gemini CLI 正在处理上一条请求，请稍后再试。", 409)
        try:
            proc = subprocess.run(
                cmd,
                input=combined_stdin,
                capture_output=True,
                text=True,
                timeout=timeout,
                cwd=str(self.workdir),
                env=self._build_env(),
            )
        except subprocess.TimeoutExpired:
            raise GeminiCLIError("官方 Gemini CLI 响应超时，请稍后重试。", 504)
        except OSError as exc:
            raise GeminiCLIError(f"无法执行官方 Gemini CLI：{exc}", 500)
        finally:
            self.lock.release()

        stdout = (proc.stdout or "").strip()
        stderr = (proc.stderr or "").strip()

        if "no longer supported for gemini code assist for individuals" in (stderr + stdout).lower():
            raise GeminiCLIError("Google 已停止个人账号 OAuth 在 gemini-cli 上的调用并迁移至 Antigravity；请改用 Google AI Studio API Key 或 Antigravity SDK/CLI。", 403)
        if proc.returncode != 0 and not stdout:
            low = stderr.lower()
            if "auth" in low or "login" in low or "credential" in low:
                raise GeminiCLIError("Gemini CLI 登录态未就绪或已过期，请在终端运行一次 `gemini` 重新登录。", 401)
            raise GeminiCLIError(stderr[:240] or f"Gemini CLI 执行失败（退出码 {proc.returncode}）", 502)

        text = ""
        used_model = clean_model or "gemini-cli"
        if stdout:
            parsed = None
            try:
                parsed = json.loads(stdout)
            except json.JSONDecodeError:
                idx = stdout.find("{")
                if idx >= 0:
                    try:
                        parsed = json.loads(stdout[idx:])
                    except json.JSONDecodeError:
                        parsed = None
            if isinstance(parsed, dict):
                if parsed.get("error"):
                    err_obj = parsed["error"]
                    msg = err_obj.get("message") if isinstance(err_obj, dict) else str(err_obj)
                    raise GeminiCLIError(f"Gemini CLI 返回错误：{str(msg)[:200]}", 502)
                text = str(parsed.get("response") or parsed.get("text") or "").strip()
                stats = parsed.get("stats") or {}
                models_stat = stats.get("models") if isinstance(stats, dict) else None
                if isinstance(models_stat, dict) and models_stat:
                    used_model = next(iter(models_stat.keys()), used_model)
            else:
                text = stdout

        if not text:
            raise GeminiCLIError(stderr[:200] or "Gemini CLI 未返回文本内容。", 502)
        return text, used_model

    def test_connection(self, model: str | None = None) -> dict:
        t0 = monotonic()
        text, used_model = self.generate(
            "你是一个连通性测试助手。",
            "只回复两个字：正常",
            model=model,
            timeout=45,
        )
        ms = int((monotonic() - t0) * 1000)
        return {
            "ok": True,
            "model": used_model,
            "latencyMs": ms,
            "reply": text[:120],
        }
