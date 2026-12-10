"""Loopback HTTP client for local TencentDB Agent Memory (MemoryCore v3)."""

import json
import re
import secrets
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from sync_server import NoRedirect

DEFAULT_TEAM_ID = "pianshang-studio"
DEFAULT_USER_ID = "owner"
DEFAULT_SERVICE_ID = "default"


class MemoryCoreError(Exception):
    def __init__(self, message, status=502, code=None):
        super().__init__(message)
        self.status = status
        self.code = code


def sanitize_skill_name(name):
    raw = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+", "-", str(name or "").strip()).strip("-_")
    if not raw:
        raw = "content-technique"
    return raw[:60]


def ensure_skill_frontmatter(name, content, description=""):
    clean_name = sanitize_skill_name(name)
    text = str(content or "").strip()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) == 3:
            fm = parts[1]
            if re.search(r"(?m)^name\s*:", fm):
                fm = re.sub(r"(?m)^name\s*:.*$", f"name: {clean_name}", fm)
            else:
                fm = f"\nname: {clean_name}" + fm
            if description and not re.search(r"(?m)^description\s*:", fm):
                fm = fm.rstrip() + f"\ndescription: {description[:240]}\n"
            return f"---{fm}---\n{parts[2].lstrip()}"
    desc = (description or f"{clean_name} 创作技巧").replace("\n", " ").strip()[:240]
    return f"---\nname: {clean_name}\ndescription: {desc}\n---\n\n{text}\n"


class TencentMemoryClient:
    def __init__(self, base_url="http://127.0.0.1:8420", api_key="local-standalone",
                 service_id=DEFAULT_SERVICE_ID, team_id=DEFAULT_TEAM_ID, user_id=DEFAULT_USER_ID,
                 settings_store=None):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key or "local-standalone"
        self.service_id = service_id or DEFAULT_SERVICE_ID
        self.team_id = team_id or DEFAULT_TEAM_ID
        self.user_id = user_id or DEFAULT_USER_ID
        self.settings_store = settings_store
        self._meta_lock = Lock()
        self._meta_cache = None

    def _headers(self, extra=None):
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
            "x-tdai-service-id": self.service_id,
        }
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if extra:
            headers.update(extra)
        return headers

    def health(self, timeout=2.5):
        req = Request(self.base_url + "/health", headers={"Accept": "application/json"})
        try:
            with build_opener(NoRedirect).open(req, timeout=timeout) as resp:
                data = json.loads(resp.read(65536))
                return {"available": True, **data}
        except (HTTPError, URLError, OSError, ValueError) as exc:
            return {"available": False, "error": str(exc)}

    def post(self, path, payload=None, timeout=12, extra_headers=None):
        body = json.dumps(payload if payload is not None else {}, ensure_ascii=False).encode("utf-8")
        req = Request(self.base_url + path, data=body, headers=self._headers(extra_headers), method="POST")
        try:
            with build_opener(NoRedirect).open(req, timeout=timeout) as resp:
                result = json.loads(resp.read(2 * 1024 * 1024))
        except HTTPError as err:
            raw = ""
            try:
                raw = err.read(65536).decode("utf-8", errors="replace")
                parsed = json.loads(raw)
                msg = parsed.get("message") or raw or f"HTTP {err.code}"
                raise MemoryCoreError(msg, status=err.code, code=parsed.get("code")) from None
            except (ValueError, AttributeError):
                raise MemoryCoreError(f"TencentDB MemoryCore 返回 HTTP {err.code}: {raw[:200]}", status=err.code) from None
        except (URLError, OSError, ValueError) as err:
            raise MemoryCoreError(f"无法连接本机 TencentDB MemoryCore ({self.base_url}): {err}", status=503) from None
        if not isinstance(result, dict):
            raise MemoryCoreError("TencentDB MemoryCore 返回了非 JSON 对象。", status=502)
        if result.get("code", 0) != 0:
            raise MemoryCoreError(result.get("message") or "MemoryCore 请求失败", status=400, code=result.get("code"))
        return result.get("data")

    def _load_meta(self):
        if self._meta_cache is not None:
            return self._meta_cache
        saved = self.settings_store.get_setting("tencent_meta", {}) if self.settings_store else {}
        if not isinstance(saved, dict):
            saved = {}
        saved.setdefault("agents", {})
        self._meta_cache = saved
        return saved

    def _save_meta(self, meta):
        self._meta_cache = meta
        if self.settings_store:
            self.settings_store.set_setting("tencent_meta", meta)

    def ensure_identity(self):
        """Ensure system_admin user + team exist in TencentDB Meta store."""
        meta = self._load_meta()
        if meta.get("user_id") and meta.get("user_key") and meta.get("team_id"):
            return meta
        with self._meta_lock:
            meta = self._load_meta()
            if meta.get("user_id") and meta.get("user_key") and meta.get("team_id"):
                return meta
            # 1. Init or recover admin user
            if not (meta.get("user_id") and meta.get("user_key")):
                local_key = "tk_pianshang_" + secrets.token_hex(16)
                try:
                    u = self.post("/v3/internal/meta/user/init-admin", {
                        "username": "pianshang-owner",
                        "user_key": local_key,
                    })
                    meta["user_id"] = u["user_id"]
                    meta["user_key"] = u["user_key"]
                except MemoryCoreError:
                    # Already initialized previously; list admin user
                    listed = self.post("/v3/internal/meta/user/list-by-instance", {
                        "user_type": "system_admin", "limit": 5, "offset": 0,
                    }) or {}
                    items = listed.get("items") or []
                    if items:
                        meta["user_id"] = items[0]["user_id"]
            if not meta.get("user_id"):
                return meta
            # 2. Ensure team exists
            if not meta.get("team_id") and meta.get("user_key"):
                hdr = {"x-tdai-user-key": meta["user_key"]}
                teams = (self.post("/v3/meta/team/list", {"user_id": meta["user_id"], "limit": 20, "offset": 0}, extra_headers=hdr) or {}).get("items") or []
                found = next((t for t in teams if t.get("name") == "片场自媒体矩阵"), None)
                if found:
                    meta["team_id"] = found["team_id"]
                else:
                    created = self.post("/v3/meta/team/create", {
                        "name": "片场自媒体矩阵",
                        "owner_user_id": meta["user_id"],
                        "description": "片场工作台多账号矩阵隔离空间",
                    }, extra_headers=hdr)
                    meta["team_id"] = created["team_id"]
            self._save_meta(meta)
            return meta

    def ensure_agent(self, account_id, display_name=""):
        """Resolve a Pianshang account_id to its registered TencentDB (team_id, agent_id, user_id)."""
        meta = self.ensure_identity()
        if not (meta.get("team_id") and meta.get("user_id") and meta.get("user_key")):
            return {"team_id": self.team_id, "agent_id": account_id, "user_id": self.user_id}
        if account_id in meta.get("agents", {}):
            return {"team_id": meta["team_id"], "agent_id": meta["agents"][account_id], "user_id": meta["user_id"]}
        with self._meta_lock:
            meta = self._load_meta()
            if account_id in meta.get("agents", {}):
                return {"team_id": meta["team_id"], "agent_id": meta["agents"][account_id], "user_id": meta["user_id"]}
            hdr = {"x-tdai-user-key": meta["user_key"]}
            existing = (self.post("/v3/meta/agent/list", {
                "team_id": meta["team_id"], "limit": 100, "offset": 0,
            }, extra_headers=hdr) or {}).get("items") or []
            found = next((a for a in existing if a.get("name") == account_id), None)
            if found:
                agt_id = found["agent_id"]
            else:
                created = self.post("/v3/meta/agent/create", {
                    "team_id": meta["team_id"],
                    "owner_user_id": meta["user_id"],
                    "name": account_id,
                    "description": display_name or f"片场账号 {account_id}",
                    "visibility": "team",
                }, extra_headers=hdr)
                agt_id = created["agent_id"]
            meta.setdefault("agents", {})[account_id] = agt_id
            self._save_meta(meta)
            return {"team_id": meta["team_id"], "agent_id": agt_id, "user_id": meta["user_id"]}

    def _scope(self, agent_id, team_id=None, user_id=None):
        resolved = self.ensure_agent(agent_id)
        return {
            "team_id": team_id or resolved["team_id"],
            "agent_id": resolved["agent_id"],
            "user_id": user_id or resolved["user_id"],
        }

    # --- L0 Conversation ---
    def add_conversation(self, agent_id, session_id, messages, team_id=None, user_id=None):
        return self.post("/v3/conversation/add", {
            **self._scope(agent_id, team_id, user_id),
            "session_id": session_id,
            "messages": messages,
        })

    def search_conversations(self, agent_id, query, limit=5, team_id=None, user_id=None):
        return self.post("/v3/conversation/search", {
            **self._scope(agent_id, team_id, user_id),
            "query": query[:2000],
            "limit": limit,
        }) or {"messages": []}

    def query_conversations(self, agent_id, limit=20, offset=0, team_id=None, user_id=None):
        return self.post("/v3/conversation/query", {
            **self._scope(agent_id, team_id, user_id),
            "limit": limit,
            "offset": offset,
        }) or {"messages": [], "total": 0}

    # --- L1 Atomic ---
    def query_atomics(self, agent_id, limit=20, offset=0, atomic_type=None, team_id=None, user_id=None):
        body = {**self._scope(agent_id, team_id, user_id), "limit": limit, "offset": offset}
        if atomic_type:
            body["type"] = atomic_type
        return self.post("/v3/atomic/query", body) or {"items": [], "total": 0}

    def search_atomics(self, agent_id, query, limit=6, team_id=None, user_id=None):
        return self.post("/v3/atomic/search", {
            **self._scope(agent_id, team_id, user_id),
            "query": query[:2000],
            "limit": limit,
        }) or {"items": []}

    # --- L2 Scenario ---
    def ls_scenarios(self, agent_id, path_prefix="", team_id=None, user_id=None):
        body = self._scope(agent_id, team_id, user_id)
        if path_prefix:
            body["path_prefix"] = path_prefix
        return self.post("/v3/scenario/ls", body) or {"entries": [], "total": 0}

    def read_scenario(self, agent_id, path, team_id=None, user_id=None):
        return self.post("/v3/scenario/read", {
            **self._scope(agent_id, team_id, user_id),
            "path": path,
        }) or {"path": path, "content": None}

    def write_scenario(self, agent_id, path, content, summary="", team_id=None, user_id=None):
        body = {
            **self._scope(agent_id, team_id, user_id),
            "path": path,
            "content": content,
        }
        if summary:
            body["summary"] = summary[:200]
        return self.post("/v3/scenario/write", body)

    # --- L3 Core Persona ---
    def read_core(self, agent_id, team_id=None, user_id=None):
        return self.post("/v3/core/read", self._scope(agent_id, team_id, user_id)) or {"content": None}

    def write_core(self, agent_id, content, team_id=None, user_id=None):
        return self.post("/v3/core/write", {
            **self._scope(agent_id, team_id, user_id),
            "content": content,
        })

    # --- Skill Memory ---
    def list_skills(self, agent_id=None, limit=100, offset=0, team_id=None, user_id=None):
        if agent_id:
            sc = self._scope(agent_id, team_id, user_id)
            body = {
                "team_id": sc["team_id"],
                "user_id": sc["user_id"],
                "agent_id": sc["agent_id"],
                "filters": {"owner_agent_id": sc["agent_id"], "status": ["active"]},
                "pagination": {"limit": limit, "offset": offset},
            }
        else:
            meta = self.ensure_identity()
            body = {
                "team_id": team_id or meta.get("team_id") or self.team_id,
                "user_id": user_id or meta.get("user_id") or self.user_id,
                "filters": {"status": ["active"]},
                "pagination": {"limit": limit, "offset": offset},
            }
        return self.post("/v3/skill/list", body) or {"items": [], "total": 0}

    def get_skill(self, agent_id, skill_id, include_content=True, team_id=None, user_id=None):
        return self.post("/v3/skill/get", {
            **self._scope(agent_id, team_id, user_id),
            "skill_id": skill_id,
            "include_content": include_content,
            "include_manifest": False,
        })

    def search_skills(self, agent_id, query, top_k=8, scope=None, team_id=None, user_id=None):
        body = {
            **self._scope(agent_id, team_id, user_id),
            "query": query[:2000],
            "top_k": top_k,
            "mode": "bm25",
        }
        if scope:
            body["scope"] = scope
        return self.post("/v3/skill/search", body) or {"items": []}

    def create_skill(self, agent_id, name, content, description="", metadata=None, team_id=None, user_id=None):
        clean_name = sanitize_skill_name(name)
        body = {
            **self._scope(agent_id, team_id, user_id),
            "name": clean_name,
            "content": ensure_skill_frontmatter(clean_name, content, description=description),
        }
        if metadata:
            body["metadata"] = metadata
        return self.post("/v3/skill/create", body)

    def update_skill(self, agent_id, skill_id, expected_version, name, content, description="",
                     team_id=None, user_id=None):
        clean_name = sanitize_skill_name(name)
        return self.post("/v3/skill/update", {
            **self._scope(agent_id, team_id, user_id),
            "skill_id": skill_id,
            "expected_version": int(expected_version),
            "content": ensure_skill_frontmatter(clean_name, content, description=description),
        })

    def delete_skill(self, agent_id, skill_id, expected_version, team_id=None, user_id=None):
        return self.post("/v3/skill/delete", {
            **self._scope(agent_id, team_id, user_id),
            "skill_id": skill_id,
            "expected_version": int(expected_version),
        })

    def skill_versions(self, agent_id, skill_id, team_id=None, user_id=None):
        return self.post("/v3/skill/versions", {
            **self._scope(agent_id, team_id, user_id),
            "skill_id": skill_id,
        }) or {"items": [], "total": 0}

    def upsert_skill(self, agent_id, name, content, description="", metadata=None,
                     target_skill_id=None, expected_version=None):
        clean_name = sanitize_skill_name(name)
        if target_skill_id and expected_version:
            return self.update_skill(agent_id, target_skill_id, expected_version, clean_name, content, description)
        existing_list = self.list_skills(agent_id=agent_id).get("items", [])
        for item in existing_list:
            if item.get("name") == clean_name:
                return self.update_skill(
                    agent_id, item["skill_id"], item.get("version", 1), clean_name, content, description
                )
        return self.create_skill(agent_id, clean_name, content, description=description, metadata=metadata)

    # --- High-level account recall for Pianshang Studio ---
    def recall_account_context(self, agent_id, query="", include_full_skills=True):
        status = self.health()
        if not status.get("available"):
            return {"available": False, "persona": "", "skills": [], "atomics": [], "conversations": []}
        persona = ""
        skills_out = []
        atomics = []
        conversations = []
        try:
            core = self.read_core(agent_id)
            persona = (core or {}).get("content") or ""
        except MemoryCoreError:
            pass
        try:
            listed = self.list_skills(agent_id=agent_id, limit=30).get("items", [])
            for item in listed[:12]:
                entry = {
                    "skill_id": item.get("skill_id"),
                    "name": item.get("name"),
                    "version": item.get("version", 1),
                    "description": item.get("description") or "",
                    "owner_agent_id": item.get("owner_agent_id") or agent_id,
                    "content": "",
                }
                if include_full_skills and entry["skill_id"]:
                    try:
                        detail = self.get_skill(agent_id, entry["skill_id"], include_content=True)
                        entry["content"] = (detail or {}).get("content") or ""
                    except MemoryCoreError:
                        pass
                skills_out.append(entry)
        except MemoryCoreError:
            pass
        try:
            if query.strip():
                atomics = self.search_atomics(agent_id, query, limit=6).get("items", [])
            if not atomics:
                atomics = self.query_atomics(agent_id, limit=8).get("items", [])
        except MemoryCoreError:
            pass
        try:
            if query.strip():
                conversations = self.search_conversations(agent_id, query, limit=4).get("messages", [])
        except MemoryCoreError:
            pass
        return {
            "available": True,
            "agentId": agent_id,
            "persona": persona,
            "skills": skills_out,
            "atomics": atomics,
            "conversations": conversations,
        }
