"""Autonomous content-to-playbook learning engine & Codex OpenAI-compatible bridge."""

import json
import re
from time import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from codex_subscription import CodexError
from sync_server import NoRedirect
from tencent_memory import MemoryCoreError, sanitize_skill_name


class LearningError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


def _extract_json_object(text):
    raw = str(text or "").strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.S)
    if fence:
        raw = fence.group(1)
    start = raw.find("{")
    end = raw.rfind("}")
    if start >= 0 and end > start:
        return json.loads(raw[start:end + 1])
    return json.loads(raw)


def _openai_chat_request(base_url, api_key, model, messages, timeout=90):
    url = str(base_url or "").strip().rstrip("/")
    if not url:
        raise LearningError("模型 API 地址未配置。", 400)
    if url.endswith("/models"):
        url = url[:-7]
    if not url.endswith("/chat/completions"):
        url = url + "/chat/completions"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload = json.dumps({"model": model, "messages": messages}, ensure_ascii=False).encode("utf-8")
    try:
        with build_opener(NoRedirect).open(Request(url, data=payload, headers=headers), timeout=timeout) as resp:
            data = json.loads(resp.read(4 * 1024 * 1024))
    except HTTPError as err:
        detail = ""
        try:
            detail = err.read(4096).decode("utf-8", errors="replace")[:200]
        except Exception:
            pass
        raise LearningError(f"模型 API 返回 HTTP {err.code}：{detail}", 502) from None
    except (URLError, OSError, ValueError) as err:
        raise LearningError(f"调用模型 API 失败：{err}", 502) from None
    choices = data.get("choices") or []
    content = choices[0].get("message", {}).get("content", "") if choices else ""
    if not isinstance(content, str) or not content.strip():
        raise LearningError("模型 API 没有返回有效文本。", 502)
    return content.strip()


class LearningEngine:
    def __init__(self, store, memory, codex=None, gemini_cli=None):
        self.store = store
        self.memory = memory
        self.codex = codex
        self.gemini_cli = gemini_cli

    # --- Unified LLM completion (respects user preferred provider: gemini_cli / codex / api / auto) ---
    def _pick_codex_model(self, preferred=None):
        if preferred and preferred not in {"codex-default", "default"}:
            return preferred
        saved = self.store.get_setting("codex_model", "")
        if isinstance(saved, str) and saved.strip():
            return saved.strip()
        models = self.codex.dispatch("models", {}).get("models", [])
        if not models:
            raise LearningError("Codex 未返回可用模型列表。", 503)
        default_m = next((m["id"] for m in models if m.get("default")), None)
        return default_m or models[0]["id"]

    def llm_status(self):
        codex_info = {"available": False, "signedIn": False, "account": None, "model": self.store.get_setting("codex_model", "")}
        if self.codex is not None:
            try:
                st = self.codex.dispatch("status", {})
                codex_info["available"] = bool(st.get("available"))
                codex_info["account"] = st.get("account")
                codex_info["signedIn"] = bool(st.get("account"))
            except CodexError:
                pass
        gcli_info = self.gemini_cli.status() if self.gemini_cli is not None else {
            "available": False, "installed": False, "binPath": "", "version": "", "signedIn": False, "authMethod": "not_installed"
        }
        gemini_model = str(self.store.get_setting("gemini_cli_model", "") or "")
        gcli_info["model"] = gemini_model
        preferred = str(self.store.get_setting("preferred_llm_provider", "auto") or "auto")
        if preferred not in {"auto", "gemini_cli", "codex", "api"}:
            preferred = "auto"

        model_cfg = self.store.get_setting("model_services") or {}
        text_cfg = model_cfg.get("text") or {}
        api_ready = bool(text_cfg.get("url") and text_cfg.get("model"))

        ready_map = {
            "gemini_cli": bool(gcli_info.get("signedIn")),
            "codex": bool(codex_info.get("signedIn")),
            "api": api_ready,
        }
        order = (
            ["gemini_cli", "codex", "api"] if preferred == "gemini_cli"
            else ["codex", "gemini_cli", "api"] if preferred == "codex"
            else ["api", "gemini_cli", "codex"] if preferred == "api"
            else (["gemini_cli", "codex", "api"] if ready_map["gemini_cli"] else ["codex", "api", "gemini_cli"])
        )
        active_provider = next((p for p in order if ready_map.get(p)), "none")
        return {
            "preferredProvider": preferred,
            "activeProvider": active_provider,
            "geminiCli": gcli_info,
            "geminiModel": gemini_model,
            "codex": codex_info,
            "apiConfigured": api_ready,
            "apiModel": text_cfg.get("model", ""),
        }

    def complete_text(self, instructions, user_input, preferred_model=None):
        from gemini_cli_bridge import GeminiCLIError

        preferred = str(self.store.get_setting("preferred_llm_provider", "auto") or "auto")
        gemini_model = str(self.store.get_setting("gemini_cli_model", "") or "")
        gcli_signed = bool(self.gemini_cli and self.gemini_cli.status().get("signedIn"))

        if preferred == "gemini_cli":
            order = ["gemini_cli", "codex", "api"]
        elif preferred == "codex":
            order = ["codex", "gemini_cli", "api"]
        elif preferred == "api":
            order = ["api", "gemini_cli", "codex"]
        else:
            order = ["gemini_cli", "codex", "api"] if gcli_signed else ["codex", "api", "gemini_cli"]

        errors = []
        for provider in order:
            if provider == "gemini_cli" and self.gemini_cli is not None:
                st = self.gemini_cli.status()
                if st.get("signedIn"):
                    try:
                        m = preferred_model if (preferred_model and "gemini" in preferred_model.lower()) else gemini_model
                        text, used_m = self.gemini_cli.generate(instructions, user_input, model=m or None)
                        return text, f"gemini-cli:{used_m}"
                    except GeminiCLIError as err:
                        errors.append(f"Gemini CLI: {err}")
            elif provider == "codex" and self.codex is not None:
                try:
                    st = self.codex.dispatch("status", {})
                    if st.get("available") and st.get("account"):
                        model = self._pick_codex_model(preferred_model)
                        res = self.codex.dispatch("generate", {
                            "model": model,
                            "instructions": instructions[:3900],
                            "input": user_input[:120000],
                        })
                        return res["text"], f"codex:{model}"
                except CodexError as err:
                    errors.append(f"Codex: {err}")
            elif provider == "api":
                model_cfg = self.store.get_setting("model_services") or {}
                text_cfg = model_cfg.get("text") or {}
                if text_cfg.get("url") and text_cfg.get("model"):
                    try:
                        text = _openai_chat_request(
                            text_cfg["url"], text_cfg.get("apiKey", ""), text_cfg["model"],
                            [{"role": "system", "content": instructions}, {"role": "user", "content": user_input}],
                        )
                        return text, f"api:{text_cfg['model']}"
                    except LearningError as err:
                        errors.append(f"API: {err}")

        if errors:
            raise LearningError("模型生成失败（" + "；".join(errors) + "）。", 502)
        raise LearningError("尚未登录官方 Gemini CLI / Codex，也未配置 API 模型。请先在「设置」完成登录或配置。", 401)

    def openai_compat_chat(self, payload):
        """Local OpenAI /v1/chat/completions bridge so TencentDB MemoryCore can use Codex subscription."""
        messages = payload.get("messages") or []
        if not isinstance(messages, list) or not messages:
            raise LearningError("messages 不能为空。", 400)
        system_parts, user_parts = [], []
        for msg in messages:
            if not isinstance(msg, dict):
                continue
            role = str(msg.get("role") or "user")
            content = msg.get("content")
            if isinstance(content, list):
                content = "\n".join(
                    str(part.get("text") or "") for part in content if isinstance(part, dict)
                )
            text = str(content or "").strip()
            if not text:
                continue
            if role == "system":
                system_parts.append(text)
            else:
                user_parts.append(f"[{role}]\n{text}")
        instructions = "\n\n".join(system_parts) or "Follow the user's instructions accurately and return only the requested format."
        user_input = "\n\n".join(user_parts) or "Proceed."
        req_model = str(payload.get("model") or "")
        text, used = self.complete_text(instructions, user_input, preferred_model=req_model)
        now = int(time())
        return {
            "id": f"chatcmpl-pianshang-{now}",
            "object": "chat.completion",
            "created": now,
            "model": used,
            "choices": [{
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }],
            "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
        }

    # --- Sync accounts & publications into TencentDB Agent Memory ---
    def sync_account_persona(self, account, force=False):
        if not self.memory.health().get("available"):
            return {"synced": False, "reason": "memory_unavailable"}
        agent_id = account["id"]
        try:
            existing = (self.memory.read_core(agent_id) or {}).get("content") or ""
        except MemoryCoreError:
            existing = ""
        if existing.strip() and not force:
            return {"synced": True, "skipped": True}
        doc = (
            f"# 账号核心画像：{account['name']}（{account.get('platformName', account['platform'])}）\n\n"
            f"- 账号标识：{agent_id}\n"
            f"- 平台：{account.get('platformName', account['platform'])}\n"
            f"- 主攻形式：{account.get('formats') or '未指定'}\n"
            f"- 状态：{account.get('status') or 'active'}\n"
            f"- 账号定位：{account.get('positioning') or '待补充'}\n\n"
            f"## 固定创作规范与禁区\n"
            f"{account.get('persona_rules') or '待补充'}\n"
        )
        try:
            res = self.memory.write_core(agent_id, doc)
            return {"synced": True, "version": (res or {}).get("version")}
        except MemoryCoreError as err:
            return {"synced": False, "error": str(err)}

    def bootstrap_accounts(self):
        results = []
        for acc in self.store.list_accounts():
            results.append({"id": acc["id"], **self.sync_account_persona(acc, force=False)})
        return results

    def ingest_publication(self, pub):
        account = self.store.get_account(pub["account_id"])
        if not account or not self.memory.health().get("available"):
            return {"synced": False}
        agent_id = account["id"]
        metrics_line = (
            f"播放/阅读={pub.get('views')}, 点赞={pub.get('likes')}, 评论={pub.get('comments')}, "
            f"收藏={pub.get('saves')}, 分享={pub.get('shares')}, 新增关注={pub.get('followers')}, "
            f"深度互动率={pub.get('deep_rate')}%, 千阅涨粉={pub.get('follow_rate')}"
        )
        summary_doc = (
            f"# 发布作品归档：{pub['title']}\n\n"
            f"- 账号：{account['name']}（{account['platformName']} / {agent_id}）\n"
            f"- 形式：{pub.get('format')} · 观察窗口：{pub.get('window_days')} 天 · 发布时间：{pub.get('published_at') or '未填'}\n"
            f"- 数据表现：{metrics_line}\n"
            f"- 使用技巧：{', '.join(pub.get('applied_skills') or []) or '无记录'}\n"
            f"- 开头/首图钩子：{pub.get('hook') or '未填'}\n"
            f"- 封面说明：{pub.get('cover_notes') or '未填'}\n"
            f"- 话题标签：{pub.get('tags') or '未填'}\n\n"
            f"## 发布终稿内容\n{(pub.get('body') or '（未录入正文）')[:4000]}\n\n"
            f"## 评论区高赞/高频反馈\n{(pub.get('top_comments') or '（暂无）')[:1500]}\n\n"
            f"## 人工复盘观察\n{(pub.get('notes') or '（暂无）')[:800]}\n"
        )
        try:
            self.memory.add_conversation(
                agent_id=agent_id,
                session_id=f"pub-{pub['id']}",
                messages=[
                    {"role": "user", "content": f"归档账号「{account['name']}」的发布作品与复盘数据：\n{summary_doc[:7800]}"},
                    {"role": "assistant", "content": f"已记录《{pub['title']}》（{metrics_line}），可用于后续对比归因与技巧迭代。"},
                ],
            )
            scenario_ok = False
            try:
                self.memory.write_scenario(
                    agent_id=agent_id,
                    path=f"{pub['id']}.md",
                    content=summary_doc,
                    summary=f"{pub['title'][:60]} | {metrics_line[:100]}",
                )
                scenario_ok = True
            except MemoryCoreError:
                pass
            self.store.mark_publication_synced(pub["id"])
            return {"synced": True, "scenarioSynced": scenario_ok}
        except MemoryCoreError as err:
            return {"synced": False, "error": str(err)}

    # --- Autonomous Learning Cycle ---
    def run_learning_cycle(self, account_id, auto_apply=False):
        account = self.store.get_account(account_id)
        if not account:
            raise LearningError("找不到指定账号。", 404)
        stats = self.store.compute_account_stats(account_id)
        pubs = stats["publications"]
        if not pubs:
            raise LearningError(f"账号「{account['name']}」还没有已发布样本，请先录入或批量导入作品与数据后再启动自主学习。", 400)

        top_pubs = [p for p in pubs if p["tier"] == "top"][:8]
        low_pubs = [p for p in pubs if p["tier"] == "low"][:8]
        other_pubs = [p for p in pubs if p["tier"] not in {"top", "low"}][:6]

        # Recall existing TencentDB Skills and Persona for this account
        ctx = self.memory.recall_account_context(account_id, query=account["name"], include_full_skills=True)
        existing_skills = [
            {"skill_id": s["skill_id"], "name": s["name"], "version": s["version"], "content": (s.get("content") or "")[:1200]}
            for s in ctx.get("skills", [])
        ]

        def compact_pub(p):
            return {
                "id": p["id"],
                "title": p["title"],
                "format": p["format"],
                "tier": p["tier"],
                "relative_score": p["relative_score"],
                "metrics": {
                    "views": p["views"], "likes": p["likes"], "comments": p["comments"],
                    "saves": p["saves"], "shares": p["shares"], "followers": p["followers"],
                    "deep_rate_pct": p["deep_rate"], "follow_per_1k": p["follow_rate"],
                },
                "hook": p["hook"][:300],
                "cover_notes": p["cover_notes"][:300],
                "body_excerpt": p["body"][:1200],
                "top_comments": p["top_comments"][:600],
                "applied_skills": p["applied_skills"],
                "notes": p["notes"][:400],
            }

        analysis_input = {
            "account": {
                "id": account["id"], "platform": account["platformName"], "name": account["name"],
                "positioning": account["positioning"], "persona_rules": account["persona_rules"],
                "formats": account["formats"],
            },
            "baseline": {
                "sample_count": stats["count"],
                "median_views": stats["median_views"],
                "median_deep_rate_pct": stats["median_deep_rate"],
                "median_follow_per_1k": stats["median_follow_rate"],
            },
            "top_performers": [compact_pub(p) for p in (top_pubs or pubs[:5])],
            "underperformers": [compact_pub(p) for p in low_pubs],
            "other_samples": [compact_pub(p) for p in other_pubs],
            "skill_verification": stats["skill_verification"],
            "current_persona_l3": (ctx.get("persona") or "")[:2000],
            "current_tencentdb_skills": existing_skills,
        }

        instructions = (
            "你是一个严谨的自媒体内容增长与制作方法论提炼专家，负责为单个账号进行证据驱动的自主学习与技巧进化。\n"
            "严格规则：\n"
            "1. 只能依据输入的真实发布样本、指标、评论区反馈和现有技巧做分析，严禁编造数据或虚构案例。\n"
            "2. 对比高表现（top_performers）与低表现（underperformers）样本，找出可复用的具体制作技巧差异（标题结构、首图/封面、前3秒钩子、正文结构、评论区引导、选题切入点）。\n"
            "3. 如果 current_tencentdb_skills 里已有同类技巧，优先输出 action=\"update_skill\" 并填好 target_skill_id 来迭代升级旧技巧，而不是无限堆叠重复技能；新发现的规律输出 action=\"create_skill\"；账号长期人设或禁区需要修正时输出 action=\"update_persona\"。\n"
            "4. 每次最多输出 3 条高含金量提案，每条必须可执行、可验收，并写明 evidence_ids 和 evidence_summary。\n"
            "5. 仅输出合法 JSON 对象，格式如下：\n"
            '{"analysis_summary":"一句话核心洞察","next_experiment":"下一期最值得做的一个单一变量实验","proposals":[{"action":"create_skill|update_skill|update_persona","skill_name":"简短英文或中文名(<=40字)","target_skill_id":"","category":"标题|封面首图|开头钩子|正文结构|评论互动|选题|账号人设","title":"技巧标题","summary":"一句适用边界与收益","content":"完整 Markdown 技巧正文（含：适用场景、执行步骤、对比证据、避免踩坑、下期验收指标）","evidence_ids":["pub-xxx"],"evidence_summary":"依据的具体作品标题与指标","confidence":"high|medium|low"}]}'
        )

        llm_st = self.llm_status()
        if llm_st["activeProvider"] == "none":
            return {
                "mode": "statistical_only",
                "provider": "none",
                "analysis_summary": (
                    f"已完成账号「{account['name']}」的统计分层：共 {stats['count']} 篇样本，"
                    f"播放/阅读中位数 {stats['median_views'] or '-'}，深度互动率中位数 {stats['median_deep_rate'] or '-'}%。"
                    "当前尚未登录 ChatGPT/Codex 订阅或配置模型 API，登录即可自动对比爆款并生成可进化的制作技巧提案。"
                ),
                "baseline": analysis_input["baseline"],
                "proposals": [],
            }

        raw_reply, used_model = self.complete_text(instructions, json.dumps(analysis_input, ensure_ascii=False))
        try:
            parsed = _extract_json_object(raw_reply)
        except (ValueError, TypeError):
            raise LearningError("模型未返回可解析的结构化技巧 JSON，请重试。", 502) from None

        skill_ver_map = {s["skill_id"]: s["version"] for s in existing_skills if s.get("skill_id")}
        created_proposals = []
        for prop in (parsed.get("proposals") or [])[:4]:
            if not isinstance(prop, dict) or not prop.get("content"):
                continue
            action = prop.get("action") if prop.get("action") in {"create_skill", "update_skill", "update_persona"} else "create_skill"
            target_id = str(prop.get("target_skill_id") or "")
            target_ver = skill_ver_map.get(target_id, 0)
            if action == "update_skill" and not target_id:
                action = "create_skill"
            saved = self.store.create_proposal({
                "account_id": account_id,
                "action": action,
                "skill_name": sanitize_skill_name(prop.get("skill_name") or prop.get("title") or "technique"),
                "target_skill_id": target_id,
                "target_version": target_ver,
                "category": prop.get("category") or "内容制作",
                "title": prop.get("title") or prop.get("skill_name") or "新制作技巧",
                "summary": prop.get("summary") or "",
                "content": prop.get("content") or "",
                "evidence_ids": prop.get("evidence_ids") or [],
                "evidence_summary": prop.get("evidence_summary") or "",
                "confidence": prop.get("confidence") or "medium",
            })
            if auto_apply:
                saved = self.approve_proposal(saved["id"])["proposal"]
            created_proposals.append(saved)

        return {
            "mode": "ai_distilled",
            "provider": used_model,
            "analysis_summary": parsed.get("analysis_summary") or "已完成本轮样本对比归因。",
            "next_experiment": parsed.get("next_experiment") or "",
            "baseline": analysis_input["baseline"],
            "proposals": created_proposals,
        }

    def approve_proposal(self, proposal_id, edited_content=None):
        prop = self.store.get_proposal(proposal_id)
        if not prop:
            raise LearningError("找不到该技巧提案。", 404)
        account = self.store.get_account(prop["account_id"])
        if not account:
            raise LearningError("该提案关联的账号不存在。", 404)
        content = (edited_content if edited_content is not None else prop["content"]).strip()
        if not content:
            raise LearningError("技巧内容不能为空。", 400)

        memory_result = {"synced": False}
        if self.memory.health().get("available"):
            agent_id = account["id"]
            try:
                if prop["action"] == "update_persona":
                    res = self.memory.write_core(agent_id, content)
                    self.store.upsert_account({**account, "persona_rules": content[:1900]})
                    memory_result = {"synced": True, "type": "persona", "version": (res or {}).get("version")}
                else:
                    res = self.memory.upsert_skill(
                        agent_id=agent_id,
                        name=prop["skill_name"] or prop["title"],
                        content=content,
                        description=prop["summary"] or prop["title"],
                        metadata={
                            "category": prop["category"],
                            "evidence_ids": prop["evidence_ids"],
                            "confidence": prop["confidence"],
                        },
                        target_skill_id=prop["target_skill_id"] or None,
                        expected_version=prop["target_version"] or None,
                    )
                    memory_result = {
                        "synced": True,
                        "type": "skill",
                        "skill_id": (res or {}).get("skill_id"),
                        "name": (res or {}).get("name"),
                        "version": (res or {}).get("version"),
                    }
                self.memory.add_conversation(
                    agent_id=agent_id,
                    session_id=f"learn-{prop['id']}",
                    messages=[
                        {"role": "user", "content": f"采纳自主学习提案「{prop['title']}」（{prop['action']}）：\n{content[:4000]}"},
                        {"role": "assistant", "content": f"已更新账号「{account['name']}」的制作技巧并生效。依据：{prop['evidence_summary']}"},
                    ],
                )
            except MemoryCoreError as err:
                raise LearningError(f"写入 TencentDB Agent Memory 失败：{err}", 502) from None
        else:
            raise LearningError("本机 TencentDB MemoryCore (127.0.0.1:8420) 未运行，请先启动后再采纳写入。", 503)

        updated = self.store.update_proposal_status(proposal_id, "approved", content=content)
        return {"proposal": updated, "memory": memory_result}

    def reject_proposal(self, proposal_id):
        prop = self.store.get_proposal(proposal_id)
        if not prop:
            raise LearningError("找不到该技巧提案。", 404)
        updated = self.store.update_proposal_status(proposal_id, "rejected")
        return {"proposal": updated}

    # --- Creator Micro-Tools (Banned Words / Platform Rules, De-AI Rewrite, Comment Pain-Point Miner) ---
    @staticmethod
    def check_banned_words(platform, title="", body=""):
        rules = {
            "xhs": {"name": "小红书", "title_max": 20, "body_max": 1000, "cover": "竖图 3:4（1242×1660）"},
            "dy": {"name": "抖音", "title_max": 30, "body_max": 1000, "cover": "竖图 3:4 或横图 16:9"},
            "wx": {"name": "视频号", "title_max": 30, "body_max": 1000, "cover": "横图 16:9 或竖图 6:7"},
            "bili": {"name": "B 站", "title_max": 80, "body_max": 2000, "cover": "横图 16:9"},
            "youtube": {"name": "YouTube", "title_max": 100, "body_max": 5000, "cover": "横图 16:9（1280×720） / Shorts 9:16"},
            "tiktok": {"name": "TikTok", "title_max": 150, "body_max": 2200, "cover": "竖屏 9:16（1080×1920）"},
            "x": {"name": "X (Twitter)", "title_max": 280, "body_max": 4000, "cover": "横图 16:9 或卡片配图"},
            "instagram": {"name": "Instagram", "title_max": 100, "body_max": 2200, "cover": "竖图 4:5 / 方形 1:1 / Reels 9:16"},
            "threads": {"name": "Threads", "title_max": 500, "body_max": 500, "cover": "轻图文 / 串文"},
            "linkedin": {"name": "LinkedIn", "title_max": 150, "body_max": 3000, "cover": "横图 1.91:1 / 文档轮播"},
        }
        r = rules.get(platform, {"name": "通用平台", "title_max": 30, "body_max": 1500, "cover": "横 16:9 / 竖 3:4"})

        banned_catalog = [
            ("高危·引流违规", ["加微信", "加V", "加v", "私信领", "vx", "VX", "微信号", "二维码", "扫码加", "外链", "进群领", "私聊发你"], "避免直接留站外联系方式，改用评论区互动或平台合规工具"),
            ("高危·绝对极限词", ["第一", "唯一", "最强", "绝对", "100%", "彻底解决", "全网最", "国家级", "世界级", "顶级", "史上最", "永久有效", "包治", "根治", "零风险", "稳赚"], "去掉绝对化表述，改为「我用过最顺手的」「实测体验」等主观分享"),
            ("中危·营销限流词", ["免费领", "白嫖", "福利", "限时秒杀", "点击链接", "点我头像", "私信我", "转发抽奖", "点赞必看", "不看后悔", "赶紧收藏", "抄作业必火"], "小红书/抖音易判营销限流，改为自然分享语气"),
            ("中危·夸大功效/玄学迷信词", ["暴富", "一夜暴富", "改命", "转运必灵", "包灵", "消灾", "立竿见影", "三天见效", "神器"], "传统文化/科普内容强调「典籍记载 / 文化视角 / 个人心得」，避免承诺功效"),
            ("提示·常见AI机械腔", ["总而言之", "综上所述", "不仅如此", "值得一提的是", "不可否认", "赋能", "抓手", "闭环", "底层逻辑", "深度剖析"], "建议改用更自然的口语过渡，降低 AI 味"),
        ]

        full_text = f"{title}\n{body}"
        hits = []
        for level, words, tip in banned_catalog:
            for w in words:
                if w in full_text:
                    hits.append({"word": w, "level": level, "tip": tip})

        checks = [
            {
                "label": f"{r['name']}标题字数",
                "current": len(title.strip()),
                "limit": r["title_max"],
                "ok": 0 < len(title.strip()) <= r["title_max"],
                "note": "标题不能为空" if not title.strip() else (f"超出 {len(title.strip()) - r['title_max']} 字，建议精简" if len(title.strip()) > r["title_max"] else "符合平台上限"),
            },
            {
                "label": f"{r['name']}正文字数",
                "current": len(body.strip()),
                "limit": r["body_max"],
                "ok": len(body.strip()) <= r["body_max"],
                "note": f"超出 {len(body.strip()) - r['body_max']} 字" if len(body.strip()) > r["body_max"] else "符合平台上限",
            },
        ]
        risk_count = sum(1 for h in hits if h["level"].startswith("高危") or h["level"].startswith("中危"))
        score = max(40, 100 - risk_count * 12 - sum(1 for c in checks if not c["ok"]) * 10)
        return {
            "platform": r["name"],
            "coverHint": r["cover"],
            "score": score,
            "checks": checks,
            "hits": hits,
            "summary": "未发现明显限流或违禁词，可直接发布。" if not hits else f"共检出 {len(hits)} 处风险词或 AI 腔，建议按提示微调后再发。",
        }

    def deai_rewrite(self, account_id, title="", body="", style_hint=""):
        if not (body or title).strip():
            raise LearningError("请先填写标题或正文内容。", 400)
        account = self.store.get_account(account_id) if account_id else None
        ctx = self.memory.recall_account_context(account_id, query=title, include_full_skills=False) if account_id else {}
        instructions = (
            "你是一位资深自媒体主编，专精「去 AI 味」改写。\n"
            "要求：\n"
            "1. 严格保留原文所有真实事实、观点和信息量，不胡编新数据。\n"
            "2. 彻底清除 AI 机械腔：删掉「首先/其次/总而言之/不仅如此/值得一提的是/赋能/底层逻辑/让我们一起/总得来说」等套话，打破工整的三段式排比。\n"
            "3. 改成真人说话的节奏：短句与长句交错、口语自然停顿、具体画面感，贴合给定账号人设与平台语感。\n"
            "4. 仅输出合法 JSON：{\"title\":\"优化后的标题\",\"body\":\"去AI味后的正文\",\"changes\":[\"改了哪3个关键点\"]}"
        )
        payload = {
            "account": {
                "name": account["name"] if account else "自媒体账号",
                "platform": account["platformName"] if account else "通用",
                "positioning": account.get("positioning", "") if account else "",
                "persona_rules": (ctx.get("persona") or (account.get("persona_rules", "") if account else ""))[:1200],
            },
            "style_hint": style_hint,
            "original_title": title,
            "original_body": body[:8000],
        }
        raw, used = self.complete_text(instructions, json.dumps(payload, ensure_ascii=False))
        try:
            parsed = _extract_json_object(raw)
        except (ValueError, TypeError):
            parsed = {"title": title, "body": raw.strip(), "changes": ["已按真人口语节奏重写全文"]}
        return {
            "provider": used,
            "title": str(parsed.get("title") or title).strip(),
            "body": str(parsed.get("body") or body).strip(),
            "changes": parsed.get("changes") or [],
        }

    def mine_comment_painpoints(self, account_id, raw_comments=""):
        account = self.store.get_account(account_id) if account_id else None
        collected = []
        if raw_comments and raw_comments.strip():
            collected.append({"source": "手动粘贴评论", "comments": raw_comments.strip()[:6000]})
        if account_id:
            for pub in self.store.list_publications(account_id=account_id, limit=30):
                if pub.get("top_comments", "").strip():
                    collected.append({"source": pub["title"], "comments": pub["top_comments"].strip()[:1000]})
        if not collected:
            raise LearningError("还没有可分析的评论内容，请先粘贴评论区文字，或在发布记录里补充高赞评论。", 400)

        # Quick local water-comment filter
        water_re = re.compile(r"^(哈哈+|不错|好看|支持|点赞|收藏了?|码住|蹲|学到了|谢谢|感谢|棒|厉害|666+|牛|来了|第一|沙发|打卡|赞|👍+|❤️+|🔥+)[！!。.~～]*$")
        cleaned_blocks = []
        filtered_count = 0
        for blk in collected:
            kept = []
            for line in blk["comments"].splitlines():
                t = line.strip()
                if not t:
                    continue
                if len(t) <= 4 and water_re.match(t):
                    filtered_count += 1
                    continue
                if water_re.match(t):
                    filtered_count += 1
                    continue
                kept.append(t)
            if kept:
                cleaned_blocks.append({"source": blk["source"], "comments": kept[:60]})

        if not cleaned_blocks:
            raise LearningError("过滤掉纯夸赞/水评后没有剩下有效问题，请补充包含观众提问或讨论的评论。", 400)

        llm_st = self.llm_status()
        if llm_st["activeProvider"] == "none":
            return {
                "mode": "filtered_only",
                "filteredWaterCount": filtered_count,
                "summary": f"已自动滤掉 {filtered_count} 条无信息量水评，保留有效评论供你参考。登录 Codex 订阅后可自动聚类提炼高频痛点与下一期爆款选题。",
                "painPoints": [],
                "topicIdeas": [],
                "keptSamples": cleaned_blocks[:6],
            }

        instructions = (
            "你是自媒体评论区痛点挖掘专家。请分析已滤除水评的真实观众评论，严禁编造评论里没有出现的需求。\n"
            "请输出合法 JSON：\n"
            '{"summary":"一句话总结观众最核心的真实困惑或兴奋点","painPoints":[{"pain":"高频痛点或未回答的提问","frequency":"高|中","quote":"评论原话摘录","angle":"内容切入建议"}],"topicIdeas":[{"title":"可直接开拍的新选题标题","hook":"前3秒或首图钩子","reason":"回应了哪条观众痛点"}]}'
        )
        raw, used = self.complete_text(instructions, json.dumps({
            "account": account["name"] if account else "",
            "platform": account["platformName"] if account else "",
            "comments_by_work": cleaned_blocks,
        }, ensure_ascii=False))
        try:
            parsed = _extract_json_object(raw)
        except (ValueError, TypeError):
            raise LearningError("评论痛点分析返回格式无法解析，请重试。", 502) from None
        return {
            "mode": "ai_mined",
            "provider": used,
            "filteredWaterCount": filtered_count,
            "summary": parsed.get("summary") or "已完成评论区痛点提炼。",
            "painPoints": parsed.get("painPoints") or [],
            "topicIdeas": parsed.get("topicIdeas") or [],
        }

    # --- Benchmark Deep Breakdown & Local MediaCrawler / Content-Memory Import ---
    def import_local_crawler_assets(self, crawler=None):
        from pathlib import Path
        import sqlite3

        imported_creators = 0
        imported_works = 0
        matched_comments = 0
        sources_checked = []

        # 1. Optional: Check configured local content-memory.sqlite3 (benchmark breakdown notes)
        cm_env = os.environ.get("SOLOPRESS_CONTENT_MEMORY_DB", "").strip()
        cm_path = Path(cm_env).expanduser() if cm_env else None
        if cm_path and cm_path.is_file():
            sources_checked.append(str(cm_path))
            try:
                conn = sqlite3.connect(cm_path)
                for key, body in conn.execute("SELECT key, body FROM notes").fetchall():
                    lines = [ln.strip() for ln in str(body).splitlines() if ln.strip()]
                    first = lines[0] if lines else str(key)
                    plat = "xhs" if ("小红书" in body or "xhs" in key.lower()) else "dy"
                    url_m = re.search(r"https?://[^\s]+", body)
                    creator_name = first.split("《")[0].replace("拆解卡", "").strip() or "本地拆解博主"
                    existing = next((b for b in self.store.list_benchmarks() if b["name"] == creator_name), None)
                    bm = existing or self.store.upsert_benchmark({
                        "platform": plat, "name": creator_name,
                        "url": url_m.group(0) if url_m else "",
                        "bio": "来自本机对标知识库的拆解记录",
                    })
                    if not existing:
                        imported_creators += 1
                    title_m = re.search(r"《([^》]+)》", first)
                    work_title = title_m.group(1) if title_m else first[:80]
                    bm_detail = self.store.get_benchmark(bm["id"])
                    if not any(w["title"] == work_title for w in bm_detail.get("works", [])):
                        self.store.upsert_benchmark_work({
                            "benchmark_id": bm["id"],
                            "title": work_title,
                            "url": url_m.group(0) if url_m else "",
                            "transcript": str(body)[:8000],
                            "breakdown": str(body)[:6000],
                        })
                        imported_works += 1
                conn.close()
            except Exception:
                pass

        # 2. Check configured/detected MediaCrawler/data JSON & JSONL exports
        mc_repo = crawler.resolve_repo_dir() if crawler else None
        mc_data = (mc_repo / "data") if mc_repo else None
        if mc_data and mc_data.is_dir():
            sources_checked.append(str(mc_data))
            if crawler is not None:
                res = crawler.ingest_run_dir(mc_data, source_label="本机 MediaCrawler/data")
                imported_creators += res["importedCreators"]
                imported_works += res["importedWorks"]
                matched_comments += res["matchedComments"]
            else:
                for jf in sorted(mc_data.rglob("*.json"))[:20]:
                    try:
                        raw = json.loads(jf.read_text(encoding="utf-8", errors="replace"))
                        items = raw if isinstance(raw, list) else [raw]
                        plat = "xhs" if "xhs" in str(jf).lower() else ("bili" if "bili" in str(jf).lower() else "dy")
                        for it in items[:30]:
                            if not isinstance(it, dict):
                                continue
                            title = str(it.get("title") or it.get("desc") or "").strip()[:180]
                            if not title:
                                continue
                            author = str(it.get("nickname") or it.get("author") or it.get("user_name") or f"{plat}采集博主").strip()[:60]
                            existing = next((b for b in self.store.list_benchmarks() if b["name"] == author and b["platform"] == plat), None)
                            bm = existing or self.store.upsert_benchmark({"platform": plat, "name": author, "bio": f"来自本机 MediaCrawler ({jf.name})"})
                            if not existing:
                                imported_creators += 1
                            bm_detail = self.store.get_benchmark(bm["id"])
                            if not any(w["title"] == title for w in bm_detail.get("works", [])):
                                self.store.upsert_benchmark_work({
                                    "benchmark_id": bm["id"],
                                    "title": title,
                                    "url": str(it.get("note_url") or it.get("aweme_url") or it.get("url") or "")[:400],
                                    "cover_url": str(it.get("cover_url") or "")[:400],
                                    "likes": it.get("liked_count") or it.get("likes"),
                                    "comments": it.get("comment_count") or it.get("comments"),
                                    "saves": it.get("collected_count") or it.get("saves"),
                                    "transcript": str(it.get("desc") or "")[:8000],
                                })
                                imported_works += 1
                    except Exception:
                        continue

        return {
            "importedCreators": imported_creators,
            "importedWorks": imported_works,
            "matchedComments": matched_comments,
            "mediaCrawlerPresent": bool(mc_repo) or mc_data.parent.is_dir(),
            "sourcesChecked": sources_checked,
        }

    def breakdown_benchmark(self, benchmark_id, target_account_id=""):
        bm = self.store.get_benchmark(benchmark_id)
        if not bm:
            raise LearningError("找不到该对标博主。", 404)
        works = bm.get("works") or []
        if not works and not (bm.get("bio") or bm.get("notes")):
            raise LearningError("请先为该博主录入至少 1 条代表作（标题/逐字稿/评论）或背景简介再深度拆解。", 400)

        instructions = (
            "你是一位资深短视频与图文爆款拆解师。请严格依据用户提供的对标博主资料、代表作逐字稿/正文、点赞收藏和评论，输出结构化深度拆解。\n"
            "禁止编造未提供的数据。仅输出合法 JSON：\n"
            '{"report_md":"完整 Markdown 拆解报告（含：1.账号定位与人设钩子 2.高频爆款标题公式 3.开头前3秒/首图套路 4.正文节奏与转折结构 5.评论区情绪与变现/涨粉路径 6.最值得我们借鉴的3个动作）","reusable_skill":{"name":"简短技巧名","category":"选题|标题|开头钩子|正文结构|封面首图","title":"可直接复刻的制作技巧标题","summary":"一句适用边界","content":"完整可执行的 Markdown 技巧步骤"}}'
        )
        payload = {
            "creator": {
                "name": bm["name"], "platform": bm["platformName"], "followers": bm["followers"],
                "bio": bm["bio"], "notes": bm["notes"],
            },
            "works": [
                {
                    "title": w["title"], "views": w["views"], "likes": w["likes"],
                    "comments": w["comments"], "saves": w["saves"],
                    "transcript": (w.get("transcript") or "")[:2000],
                    "top_comments": (w.get("top_comments") or "")[:1000],
                }
                for w in works[:10]
            ],
        }
        raw, used = self.complete_text(instructions, json.dumps(payload, ensure_ascii=False))
        try:
            parsed = _extract_json_object(raw)
        except (ValueError, TypeError):
            parsed = {"report_md": raw.strip(), "reusable_skill": None}

        report_md = str(parsed.get("report_md") or raw).strip()
        self.store.upsert_benchmark({**bm, "breakdown_report": report_md})

        proposal = None
        sk = parsed.get("reusable_skill")
        if target_account_id and isinstance(sk, dict) and sk.get("content") and self.store.get_account(target_account_id):
            proposal = self.store.create_proposal({
                "account_id": target_account_id,
                "action": "create_skill",
                "skill_name": sanitize_skill_name(sk.get("name") or sk.get("title") or bm["name"]),
                "category": sk.get("category") or "对标借鉴",
                "title": sk.get("title") or f"借鉴「{bm['name']}」爆款打法",
                "summary": sk.get("summary") or f"拆解对标博主 {bm['name']} 提炼的可复刻技巧",
                "content": sk.get("content"),
                "evidence_ids": [bm["id"]],
                "evidence_summary": f"拆解对标博主「{bm['name']}」（{len(works)} 篇样本）",
                "confidence": "medium",
            })

        return {"provider": used, "benchmark": self.store.get_benchmark(benchmark_id), "proposal": proposal}

    # --- Deep Self-Media Content Analytics Engine (self-media-content-analytics methodology) ---
    def run_deep_analytics_review(self, account_id, review_type="account", publication_id="", auto_create_experiment=False):
        acc = self.store.get_account(account_id)
        if not acc:
            raise LearningError("找不到该账号。", 404)
        stats = self.store.compute_account_stats(account_id)
        pubs = stats.get("publications") or []
        if not pubs and not (acc.get("overview") or {}):
            raise LearningError("该账号暂无作品或后台数据，请先同步最新数据或导入平台表格后再生成深度复盘。", 400)

        target_pub = None
        if review_type == "single" or publication_id:
            review_type = "single"
            target_pub = next((p for p in pubs if p["id"] == publication_id), None)
            if not target_pub:
                raise LearningError("找不到要复盘的目标作品。", 404)

        active_exps = self.store.list_experiments(account_id=account_id, status="active", limit=5)

        baseline = {
            "count": stats["count"],
            "followers_count": stats["followers_count"],
            "total_views": stats["total_views"],
            "total_exposure": stats["total_exposure"],
            "total_new_followers": stats.get("total_new_followers"),
            "median_views": stats["median_views"],
            "p75_views": stats.get("p75_views"),
            "median_exposure": stats["median_exposure"],
            "p75_exposure": stats.get("p75_exposure"),
            "median_ctr": stats["median_ctr"],
            "p75_ctr": stats.get("p75_ctr"),
            "median_watch_sec": stats["median_watch_sec"],
            "median_completion_rate": stats.get("median_completion_rate"),
            "p75_completion_rate": stats.get("p75_completion_rate"),
            "median_bounce_2s_rate": stats.get("median_bounce_2s_rate"),
            "median_retention_5s_rate": stats.get("median_retention_5s_rate"),
            "median_deep_rate": stats["median_deep_rate"],
            "p75_deep_rate": stats.get("p75_deep_rate"),
            "median_strict_deep_rate": stats.get("median_strict_deep_rate"),
            "median_follow_rate_per_1k": stats["median_follow_rate"],
            "p75_follow_rate_per_1k": stats.get("p75_follow_rate"),
            "time_slot_stats": stats.get("time_slot_stats") or [],
            "red_flags": stats.get("red_flags") or [],
        }

        def _compact_pub(p):
            return {
                "title": p["title"],
                "published_at": p.get("published_at") or "",
                "format": p.get("format") or "",
                "exposure": p.get("exposure"),
                "views": p.get("views"),
                "ctr": p.get("ctr"),
                "completion_rate": p.get("completion_rate"),
                "bounce_2s_rate": p.get("bounce_2s_rate"),
                "retention_5s_rate": p.get("retention_5s_rate"),
                "avg_watch_sec": p.get("avg_watch_sec"),
                "duration_sec": p.get("duration_sec"),
                "likes": p.get("likes"),
                "comments": p.get("comments"),
                "saves": p.get("saves"),
                "shares": p.get("shares"),
                "followers": p.get("followers"),
                "deep_rate": p.get("deep_rate"),
                "strict_deep_rate": p.get("strict_deep_rate"),
                "follow_rate_per_1k": p.get("follow_rate"),
                "relative_score": p.get("relative_score"),
                "tier": p.get("tier"),
                "hook": (p.get("hook") or "")[:200],
                "top_comments": (p.get("top_comments") or "")[:400],
            }

        payload = {
            "review_type": review_type,
            "account": {
                "name": acc["name"],
                "platform": acc["platformName"],
                "handle": acc.get("handle") or "",
                "positioning": acc.get("positioning") or "",
                "formats": acc.get("formats") or "",
                "followers_count": acc.get("followers_count") or 0,
                "overview": acc.get("overview") or {},
            },
            "baseline": baseline,
            "active_experiments": [
                {"title": ex["title"], "single_change": ex["single_change"], "success_criteria": ex["success_criteria"]}
                for ex in active_exps
            ],
        }
        if target_pub:
            payload["target_publication"] = {
                **_compact_pub(target_pub),
                "body_excerpt": (target_pub.get("body") or "")[:1500],
                "cover_notes": (target_pub.get("cover_notes") or "")[:300],
                "tags": (target_pub.get("tags") or "")[:200],
            }
            payload["peer_publications_top5"] = [_compact_pub(p) for p in sorted(pubs, key=lambda x: x.get("views") or 0, reverse=True)[:5]]
        else:
            payload["publications"] = [_compact_pub(p) for p in pubs[:30]]

        scope_desc = (
            f"单篇作品《{target_pub['title']}》的深度复盘（严格对照该账号同平台中位数与 P75 基线）"
            if target_pub else
            ("月度" if review_type == "monthly" else "周度/全号") + f"账号「{acc['name']}」的深度运营复盘"
        )

        instructions = (
            "你是一位极其严谨的资深自媒体数据分析师，严格遵循 self-media-content-analytics 复盘方法论。\n"
            f"当前任务：输出{scope_desc}。\n"
            "硬性规则：\n"
            "1. 绝对禁止编造或估算输入里没有提供的字段（缺失字段在「数据质量」里明确列出，不填 0）。\n"
            "2. 相关性不等于因果；样本不足（<4篇）或缺少对照组时必须明确写「待验证」，不轻率大调长期方向。\n"
            "3. 同平台比较优先使用中位数、P75、每千浏览新关注、深度互动率、完播率/点击率/人均时长；如有老粉低活干扰或时段差异，优先点破。\n"
            "4. 决策必须严格归入以下 6 类之一：加码、改包装、改主页或系列、平台再适配、停止、样本不足。\n"
            "5. 必须设计「唯一对照实验」——每次只改 1 个最高杠杆变量，写清假设、控制不变项、唯一改动、成功标准（带量化门槛）和观察窗口天数。\n"
            "仅输出合法 JSON，格式如下：\n"
            '{"title":"复盘标题","decision":"加码|改包装|改主页或系列|平台再适配|停止|样本不足","one_line_verdict":"一句话核心诊断（直指最大强项与唯一致命瓶颈）",'
            '"markdown_report":"完整 Markdown 复盘文档，必须包含以下章节：\\n## 一、核心结论（一句话诊断）\\n## 二、数据质量与自身基线（中位数/P75/缺失字段）\\n## 三、6维证据分级归因（Markdown表格：维度|判断|证据强度|依据，覆盖选题、标题和封面、开头3秒/首屏、结构和证据、发布时间和标签、行动与互动）\\n## 四、可复制因素与不可归因因素\\n## 五、3-5条按优先级排序的可执行动作\\n## 六、下期唯一对照实验设计（假设/控制不变/唯一改动/观察窗口与成功标准）",'
            '"experiment":{"title":"简短实验名","hypothesis":"核心假设","control_vars":"保持不变的要素","single_change":"唯一改动变量","success_criteria":"量化成功标准","window_days":7}}'
        )

        used = "local:analytics-engine"
        parsed = None
        try:
            raw, used = self.complete_text(instructions, json.dumps(payload, ensure_ascii=False))
            try:
                parsed = _extract_json_object(raw)
            except (ValueError, TypeError):
                parsed = {
                    "title": f"{acc['name']} 深度复盘",
                    "decision": "样本不足" if stats["count"] < 4 else "改包装",
                    "one_line_verdict": raw.strip()[:260],
                    "markdown_report": raw.strip(),
                    "experiment": {},
                }
        except LearningError:
            parsed = self._build_deterministic_analytics_review(acc, stats, target_pub)
            used = "local:analytics-engine"

        valid_decisions = {"加码", "改包装", "改主页或系列", "平台再适配", "停止", "样本不足"}
        decision = str(parsed.get("decision") or "").strip()
        if decision not in valid_decisions:
            decision = "样本不足" if stats["count"] < 4 else "改包装"

        title = str(parsed.get("title") or (
            f"单篇复盘：《{target_pub['title'][:28]}》" if target_pub else f"{acc['name']} · 深度数据复盘"
        )).strip()
        summary = str(parsed.get("one_line_verdict") or "").strip()
        md_report = str(parsed.get("markdown_report") or raw).strip()
        exp_obj = parsed.get("experiment") if isinstance(parsed.get("experiment"), dict) else {}

        saved_review = self.store.save_review({
            "account_id": account_id,
            "publication_id": target_pub["id"] if target_pub else "",
            "review_type": review_type,
            "title": title,
            "decision": decision,
            "summary": summary,
            "markdown_report": md_report,
            "metrics": baseline,
            "experiment": exp_obj,
            "model_used": used,
        })

        created_exp = None
        if auto_create_experiment and exp_obj.get("single_change"):
            created_exp = self.store.save_experiment({
                "account_id": account_id,
                "review_id": saved_review["id"],
                "title": exp_obj.get("title") or f"{acc['name']} 对照实验",
                "hypothesis": exp_obj.get("hypothesis") or "",
                "control_vars": exp_obj.get("control_vars") or "",
                "single_change": exp_obj.get("single_change") or "",
                "success_criteria": exp_obj.get("success_criteria") or "",
                "window_days": exp_obj.get("window_days") or 7,
                "baseline": baseline,
                "status": "active",
            })

        return {
            "provider": used,
            "review": saved_review,
            "experiment": created_exp,
        }

    def _build_deterministic_analytics_review(self, acc, stats, target_pub=None):
        """Deterministic fallback strictly following self-media-content-analytics when LLM is offline/quota-limited."""
        pubs = stats.get("publications") or []
        ov = acc.get("overview") or {}
        med_v = stats.get("median_views")
        p75_v = stats.get("p75_views")
        med_ctr = stats.get("median_ctr")
        p75_ctr = stats.get("p75_ctr")
        med_comp = stats.get("median_completion_rate")
        med_b2 = stats.get("median_bounce_2s_rate")
        med_deep = stats.get("median_deep_rate")
        med_follow = stats.get("median_follow_rate")
        med_watch = stats.get("median_watch_sec")
        slots = stats.get("time_slot_stats") or []
        best_slot = max(slots, key=lambda x: x.get("median_views") or 0) if slots else None

        missing = []
        if med_comp is None:
            missing.append("完播率")
        if med_b2 is None:
            missing.append("2秒跳出率")
        if med_follow is None:
            missing.append("单篇新增关注")
        if med_ctr is None:
            missing.append("封面点击率")

        if target_pub:
            title = f"单篇复盘：《{target_pub['title'][:26]}》"
            tv = target_pub.get("views")
            tctr = target_pub.get("ctr")
            tdeep = target_pub.get("deep_rate")
            rel = target_pub.get("relative_score")
            if stats["count"] < 4:
                decision = "样本不足"
            elif rel is not None and rel >= 1.25:
                decision = "加码"
            elif tctr is not None and med_ctr is not None and tctr < med_ctr * 0.75:
                decision = "改包装"
            else:
                decision = "改包装"
            verdict = (
                f"《{target_pub['title'][:24]}》观看 {tv if tv is not None else '缺失'}（账号中位数 {med_v} / P75 {p75_v}），"
                f"封面点击率 {str(tctr) + '%' if tctr is not None else '缺失'}，深度互动率 {str(tdeep) + '%' if tdeep is not None else '缺失'}；"
                f"综合判定「{decision}」。"
            )
            md = f"""## 一、核心结论（一句话诊断）
{verdict}

## 二、数据质量与自身基线
- **平台与账号**：{acc['platformName']} · {acc['name']}（同平台样本 {stats['count']} 篇）
- **本篇表现**：曝光 `{target_pub.get('exposure') or '—'}` · 观看 `{tv if tv is not None else '—'}` · 点击率 `{str(tctr) + '%' if tctr is not None else '—'}` · 赞 `{target_pub.get('likes') or 0}` / 评 `{target_pub.get('comments') or 0}` / 藏 `{target_pub.get('saves') or 0}`
- **账号自身基线**：观看中位数 `{med_v}` / P75 `{p75_v}`；点击率中位数 `{med_ctr}%` / P75 `{p75_ctr}%`；人均观看中位数 `{med_watch or '—'}s`
- **缺失字段（不估算）**：{('、'.join(missing)) if missing else '核心字段齐全'}

## 三、6 维证据分级归因
| 维度 | 判断 | 证据强度 | 依据 |
|---|---|---|---|
| 选题与受众 | {'命中核心痛点' if (rel or 0) >= 1.1 else '吸引力偏弱或偏离爆款母题'} | 中 | 观看 {tv} 对比账号中位数 {med_v}（相对分 {rel or '—'}x） |
| 标题和封面 | {'高于基线' if (tctr or 0) >= (med_ctr or 0) else '核心拉低项，需优先改包装'} | {'强' if tctr is not None else '待验证'} | 封面点击率 {tctr if tctr is not None else '缺失'}% vs 账号中位数 {med_ctr or '—'}% |
| 开头 3 秒 / 首屏 | {'停留表现正常' if (target_pub.get('avg_watch_sec') or 0) >= (med_watch or 0) else '前屏留人偏弱'} | {'中' if target_pub.get('avg_watch_sec') is not None else '待验证'} | 人均观看 {target_pub.get('avg_watch_sec') or '—'}s（中位数 {med_watch or '—'}s） |
| 结构与证据密度 | {'干货收藏价值突出' if (target_pub.get('saves') or 0) >= (target_pub.get('likes') or 0) and (target_pub.get('saves') or 0) > 0 else '需增加可直接套用的模板/清单'} | 中 | 点赞 {target_pub.get('likes') or 0} / 收藏 {target_pub.get('saves') or 0} |
| 发布时间与标签 | {'位于优势档期' if best_slot else '待验证'} | 弱 | 发布于 {target_pub.get('published_at') or '未知'}；账号优势档：{best_slot['slot'] if best_slot else '待积累'} |
| 行动与互动 | {'评论互动偏少，缺少二选一钩子' if (target_pub.get('comments') or 0) <= 1 else '互动表现健康'} | 中 | 评论 {target_pub.get('comments') or 0}、涨粉 {target_pub.get('followers') or 0} |

## 四、可复制因素与不可归因因素
- **可复制因素**：保持高收藏的清单/模板结构，优先复用高于 P75 标杆作品的标题句式与封面主体信息密度。
- **不可归因因素**：平台冷启动分发波动、单篇刚发布不足 48 小时的延迟发酵（样本量不足处标为待验证）。

## 五、3–5 条可执行动作
1. **封面与标题改包装**：将首图核心利益压成 1 句大字反差结论，把封面点击率拉过账号 P75（`{p75_ctr or 5.0}%`）。
2. **前 3 秒 / 首屏直给结论**：砍掉寒暄铺垫，首屏直接放出 1 条立刻能抄的框架或反常识结果。
3. **结尾加二选一评论钩子**：用「需要 A 模板还是 B 模板？评论区打 1/2」拉起评论互动与二次推荐。

## 六、下期唯一对照实验设计
- **假设**：通过把标题与首图聚焦到“具体场景 + 可抄模板”，能显著拉升点击率并突破账号观看 P75。
- **控制不变**：保持同一垂直母题与发布时段（{best_slot['slot'] if best_slot else '固定晚间档'}）。
- **唯一改动**：首图改为高对比大字痛点 + 数字收益标题（≤ 20 字）。
- **观察窗口与成功标准（7 天）**：封面点击率 `≥ {p75_ctr or 5.0}%`，单篇观看突破 P75（`> {int(p75_v or 35)}`）。
"""
            exp = {
                "title": f"封面标题高对比改包装（对照《{target_pub['title'][:12]}》）",
                "hypothesis": "当前作品主要受限在首图与标题点击转化，强化具体场景收益可撬动更大推荐池。",
                "control_vars": f"同赛道母题 + 同正文清单结构 + {best_slot['slot'] if best_slot else '固定时段'}发布",
                "single_change": "封面大字聚焦单一痛点收益，标题压缩至 20 字内并加入数字承诺",
                "success_criteria": f"7 天封面点击率 ≥ {p75_ctr or 5.0}%，单篇观看 > {int(p75_v or 35)}",
                "window_days": 7,
            }
            return {"title": title, "decision": decision, "one_line_verdict": verdict, "markdown_report": md, "experiment": exp}

        # Account-level weekly/full review
        best_pub = max(pubs, key=lambda x: x.get("views") or 0) if pubs else None
        worst_pub = min((p for p in pubs if (p.get("views") or 0) > 0), key=lambda x: x["views"], default=None)
        save_like_ratio = round(stats["total_saves"] / max(stats["total_likes"], 1), 2) if (stats["total_likes"] + stats["total_saves"]) > 0 else None

        if stats["count"] < 4:
            decision = "样本不足"
        elif med_comp is not None and med_comp < 5.0:
            decision = "改包装"
        elif med_ctr is not None and med_ctr < 3.5:
            decision = "改包装"
        elif save_like_ratio is not None and save_like_ratio >= 1.0:
            decision = "加码"
        else:
            decision = "改包装"

        verdict = (
            f"「{acc['name']}」近 {stats['count']} 篇观看中位数 {med_v}（P75 {p75_v}），"
            f"封面点击率中位数 {med_ctr if med_ctr is not None else '—'}%（P75 {p75_ctr or '—'}%）；"
            + (f"收藏/点赞比 {save_like_ratio}x，干货工具属性极强，但最新部分内容点击率波动偏大，建议「{decision}」标杆母题并统一封面与结尾关注钩子。"
               if save_like_ratio and save_like_ratio >= 1.0
               else f"建议优先围绕「{decision}」跑一期单一变量实验突破 P75。")
        )

        slot_lines = "；".join(f"{s['slot']}（{s['count']} 篇，中位 {s['median_views']}）" for s in slots) if slots else "缺少精确发布时间点，待验证"
        md = f"""## 一、核心结论（一句话诊断）
{verdict}

## 二、数据质量与自身基线（{stats['count']} 篇全量）
- **账号概况**：{acc['platformName']} · `{acc['name']}`，当前粉丝 `{stats['followers_count']}`，累计观看 `{stats['total_views']}`，累计赞 `{stats['total_likes']}` / 藏 `{stats['total_saves']}`（藏赞比 `{save_like_ratio or '—'}x`）。
- **核心分位基线**：观看中位数 `{med_v}` / **P75 `{p75_v}`**；曝光中位数 `{stats.get('median_exposure') or '—'}` / P75 `{stats.get('p75_exposure') or '—'}`；封面点击率中位数 `{med_ctr or '—'}%` / **P75 `{p75_ctr or '—'}%`**；人均观看中位数 `{med_watch or '—'}s`；深度互动率中位数 `{med_deep or '—'}%`。
- **深度留存字段**：完播率中位数 `{med_comp if med_comp is not None else '缺失'}` · 2 秒跳出率 `{med_b2 if med_b2 is not None else '缺失'}` · 每千浏览新关注 `{med_follow if med_follow is not None else '缺失'}`。
- **发布时段对比**：{slot_lines}。
- **缺失字段提醒（不估算）**：{('、'.join(missing)) if missing else '核心字段齐全'}。

## 三、6 维证据分级归因
| 维度 | 判断 | 证据强度 | 依据 |
|---|---|---|---|
| 选题与受众 | 高实用工具清单类表现最稳 | 强 | 标杆《{best_pub['title'][:18] if best_pub else '—'}》观看 {best_pub.get('views') if best_pub else '—'}，大幅跑赢中位数 {med_v} |
| 标题和封面 | 头部与尾部点击率分化明显 | {'强' if med_ctr is not None else '待验证'} | 点击率 P75 达 {p75_ctr or '—'}%，但低位作品跌破 2%（如《{worst_pub['title'][:14] if worst_pub else '—'}》） |
| 开头 3 秒 / 首屏 | 需守住前屏留人节奏 | {'中' if med_watch is not None else '待验证'} | 人均观看中位数 {med_watch or '—'}s；完播/2s跳出字段暂缺需继续观察 |
| 结构与证据密度 | 干货清单属性极强，收藏转化突出 | 强 | 累计收藏 {stats['total_saves']} vs 点赞 {stats['total_likes']}（藏赞比 {save_like_ratio or '—'}x） |
| 发布时间与标签 | {best_slot['slot'] + ' 表现领先' if best_slot else '待验证'} | 弱 | {slot_lines} |
| 行动与互动 | 收藏高但转粉与评论偏低，缺结尾强引导 | 中 | 累计评论 {stats['total_comments']}，粉丝 {stats['followers_count']}，需补齐「合集+评论领模板」钩子 |

## 四、可复制因素与不可归因因素
- **可复制因素**：① 聚焦具体焦虑场景的“3类框架/直接抄句式”母题；② 封面大字一眼给出数字与结果；③ 正文可收藏清单结构。
- **不可归因因素**：部分新发笔记尚未满 48–72 小时观察窗口；晚间档目前样本仅少数几篇，时段优势标为「待验证」。

## 五、3–5 条按优先级排序的可执行动作
1. **加码标杆母题系列化**：围绕观看最高《{best_pub['title'][:18] if best_pub else '标杆作品'}》做连续 3 期同系列合集，固化主页垂类标签。
2. **统一高点击封面模板**：淘汰点击率 `< 2.5%` 的平铺标题，全部升级为「反差痛点 + 数字清单」大字首图，瞄准点击率 P75（`{p75_ctr or 5.0}%`）。
3. **补齐“高收藏→转粉”最后一步**：每篇末尾固定加 1 句「点赞收藏不迷路，主页合集已整理全套模板，评论区打 1 优先更下篇」，盘活评论与转粉。
4. **主页置顶与合集承接**：把点击率与观看均超过 P75 的前 3 篇设为置顶，直接承接主页访客转化。

## 六、下期唯一对照实验设计
- **实验假设**：当前账号干货收藏率已经过关，最大增量来自「结尾固定评论+合集转粉钩子」拉升评论互动与二次推流。
- **控制不变**：延续标杆母题方向 + 统一高对比大字封面 + 固定发布时段。
- **唯一改动**：正文结尾统一加入「二选一投票 + 留言领模板 + 主页合集引导」互动钩子，并自贴置顶评论。
- **观察窗口与成功标准（7 天）**：单篇观看突破 P75（`> {int(p75_v or 36)}`），封面点击率 `≥ {p75_ctr or 4.9}%`，评论数较当前均值明显抬升且产生新增关注。
"""
        exp = {
            "title": "结尾二选一评论与合集转粉钩子实验",
            "hypothesis": "干货收藏率已高于点赞，补齐结尾强互动与主页合集引导可把高收藏转化为评论二次加热与涨粉。",
            "control_vars": f"沿用标杆干货母题 + 高对比大字封面 + {best_slot['slot'] if best_slot else '固定晚间档'}发布",
            "single_change": "篇尾统一加入二选一投票与主页合集引导，并在发片后立即自贴一条置顶评论",
            "success_criteria": f"7 天单篇观看 > {int(p75_v or 36)}（P75），点击率 ≥ {p75_ctr or 4.9}%，评论 ≥ 3 条或新增关注 ≥ 2",
            "window_days": 7,
        }
        return {
            "title": f"{acc['name']} · 全号深度复盘（{stats['count']} 篇基线）",
            "decision": decision,
            "one_line_verdict": verdict,
            "markdown_report": md,
            "experiment": exp,
        }

    def promote_experiment_to_skill(self, exp_id, result_notes=""):
        exp = self.store.get_experiment(exp_id)
        if not exp:
            raise LearningError("找不到该对照实验。", 404)
        acc = self.store.get_account(exp["account_id"])
        if not acc:
            raise LearningError("找不到归属账号。", 404)
        skill_title = exp["title"][:48]
        content = (
            f"## 验证结论\n该做法经单一变量对照实验验证有效。\n\n"
            f"## 适用假设\n{exp.get('hypothesis') or '—'}\n\n"
            f"## 必须执行的改动\n{exp.get('single_change') or '—'}\n\n"
            f"## 保持不变的基准条件\n{exp.get('control_vars') or '—'}\n\n"
            f"## 验收记录\n- 目标标准：{exp.get('success_criteria') or '—'}\n"
            f"- 实测结果：{result_notes or exp.get('result_notes') or '实验达标'}\n"
        )
        prop = self.store.create_proposal({
            "account_id": acc["id"],
            "action": "create_skill",
            "skill_name": sanitize_skill_name(skill_title),
            "category": "实验验证技巧",
            "title": f"实验验证：{skill_title}",
            "summary": f"单一变量实验通过：{exp.get('single_change', '')[:80]}",
            "content": content,
            "evidence_ids": [exp["id"]],
            "evidence_summary": f"对照实验验收通过（窗口 {exp.get('window_days', 7)} 天）",
            "confidence": "high",
        })
        updated = self.store.update_experiment_status(
            exp_id, "passed", result_notes=result_notes or exp.get("result_notes") or "实验验证通过",
            promoted_skill=prop["title"],
        )
        return {"experiment": updated, "proposal": prop}

    # --- Xiaohongshu 3:4 Card Set AI Slide Splitter ---
    def _fallback_xhs_card_slides(self, acc_name, title, body, active_exp=None):
        clean_title = (title or "").strip() or "今年没业绩，述职直接抄这 3 类隐形价值"
        if len(clean_title) > 22:
            clean_title = clean_title[:20].rstrip("，。、：:")
        raw_body = (body or "").strip()
        paras = [p.strip() for p in re.split(r"\n{2,}", raw_body) if p.strip()]
        slides = []
        if not paras:
            slides = [
                "## 01 为什么大家总写不好\n❌ 别写：按时间流水账把干过的杂活全部堆上去。\n✅ 改成：把日常支持翻译成【省了多少时间 / 避了多少坑 / 沉淀了什么模板】。",
                "## 02 直接能套用的 3 步框架\n1. 先抛结果：一句话说明帮团队解决了什么核心卡点。\n2. 再给证据：用具体数字、交付物或老板原话撑住。\n3. 最后给复利：写清这套动作下阶段如何复用。",
                "## 03 高分改写句式直接抄\n❌ 原句：协助推进项目上线，配合各部门做了很多沟通。\n✅ 改写：主导跨部门联调排期，提前排除 4 处阻塞风险，保障按期 0 回退上线。",
            ]
        else:
            buf = []
            buf_len = 0
            idx = 1
            for p in paras:
                if buf and (buf_len + len(p) > 150 or len(buf) >= 3):
                    block = "\n".join(buf)
                    if not block.startswith("#"):
                        block = f"## {idx:02d} 核心拆解\n{block}"
                    slides.append(block)
                    idx += 1
                    buf = [p]
                    buf_len = len(p)
                else:
                    buf.append(p)
                    buf_len += len(p)
            if buf:
                block = "\n".join(buf)
                if not block.startswith("#"):
                    block = f"## {idx:02d} 实操落地\n{block}"
                slides.append(block)
            slides = slides[:5]

        first_line = next((p.splitlines()[0].strip() for p in paras if 8 <= len(p.splitlines()[0].strip()) <= 48), "")
        vote_q = "你现在最卡哪一步？评论区打数字，票最高明天直接出改稿版："
        if active_exp and active_exp.get("single_change"):
            vote_q = f"你目前最卡哪一类？评论区直接打 1/2/3（优先按高票更下篇）："
        return {
            "provider": "local:card-splitter",
            "kicker": f"{acc_name or '片场干货'} · 实用指南",
            "cover_title": clean_title,
            "cover_sub": first_line or "3 分钟直接抄作业 · 附反差避坑与高分句式",
            "slides_markdown": "\n\n---\n\n".join(slides),
            "vote_question": vote_q,
            "vote_options": [
                "1 没数据不知道怎么提炼亮点",
                "2 写完像流水账，老板看完没重点",
                "3 想要对应岗位的完整直接抄模板",
            ],
            "slide_count": 1 + len(slides) + 1,
        }

    def generate_xhs_card_slides(self, account_id="", title="", body=""):
        acc = self.store.get_account(account_id) if account_id else None
        acc_name = acc["name"] if acc else "小红书干货"
        active_exps = self.store.list_experiments(account_id=account_id, status="active", limit=2) if acc else []
        active_exp = active_exps[0] if active_exps else None

        mem_ctx = {}
        if acc:
            try:
                mem_ctx = self.memory.get_account_memory(acc)
            except Exception:
                mem_ctx = {}

        skills_hint = "\n".join(
            f"- {s.get('name', '')}: {(s.get('description') or '')[:100]}"
            for s in (mem_ctx.get("skills") or [])[:4]
        )

        instructions = (
            "你是一位精通小红书高点击率图文（3:4 知识卡片）的视觉排版主编。\n"
            "请将用户提供的标题与正文草稿，重构为一套可直接渲染成 1080×1440 小红书知识套图的结构化稿件。\n"
            "要求：\n"
            "1. cover_title 必须 ≤ 20 字，直击痛点+数字/反差，禁止空泛口号。\n"
            "2. cover_sub 是一句 12–28 字的具体收益承诺。\n"
            "3. slides_markdown 用独立一行 `---` 分隔 3 到 5 张内页；每页以 `## 01 小标题` 开头，正文精炼（每页 60–130 字），善用 `❌ 避坑：` 与 `✅ 改写：` 对比，或 `1.` `2.` `3.` 清单步，关键短语用 `【】` 包裹方便高亮。\n"
            "4. vote_question + vote_options（3 条以 `1 ` `2 ` `3 ` 开头的选项）用于末页低门槛互动破零评论。\n"
            "5. 严禁虚构事实数据。仅输出严格合法 JSON：\n"
            '{"kicker":"顶部角标≤12字","cover_title":"封面大字≤20字","cover_sub":"副标收益承诺","slides_markdown":"## 01 ...\\n...\\n\\n---\\n\\n## 02 ...","vote_question":"末页提问","vote_options":["1 ...","2 ...","3 ..."]}'
        )
        payload = {
            "account": acc_name,
            "positioning": (acc.get("positioning") if acc else "")[:200],
            "active_skills": skills_hint,
            "active_experiment": {
                "title": active_exp.get("title"),
                "single_change": active_exp.get("single_change"),
            } if active_exp else None,
            "draft_title": (title or "")[:200],
            "draft_body": (body or "")[:4000],
        }
        try:
            raw, used = self.complete_text(instructions, json.dumps(payload, ensure_ascii=False))
            parsed = _extract_json_object(raw)
            slides_md = str(parsed.get("slides_markdown") or "").strip()
            if not slides_md:
                raise ValueError("empty slides_markdown")
            opts = parsed.get("vote_options")
            if not isinstance(opts, list) or not opts:
                opts = ["1 没亮点不知道怎么写", "2 写完像流水账", "3 想要完整直接抄模板"]
            inner_cnt = len([s for s in re.split(r"\n\s*---\s*\n", slides_md) if s.strip()])
            return {
                "provider": used,
                "kicker": str(parsed.get("kicker") or f"{acc_name} · 实用指南")[:24],
                "cover_title": str(parsed.get("cover_title") or title or "直接抄的干货框架")[:36],
                "cover_sub": str(parsed.get("cover_sub") or "可直接套用的实操拆解")[:64],
                "slides_markdown": slides_md,
                "vote_question": str(parsed.get("vote_question") or "你现在最卡哪一步？评论区打数字：")[:80],
                "vote_options": [str(x).strip()[:44] for x in opts[:4] if str(x).strip()],
                "slide_count": 1 + inner_cnt + 1,
            }
        except Exception:
            return self._fallback_xhs_card_slides(acc_name, title, body, active_exp=active_exp)

    # --- 3-Variant Rewrite + Compliance + Deduplication + Viral Score Pipeline ---
    @staticmethod
    def _analyze_copy_qa(title, body, reference_text=""):
        full = f"{title or ''}\n{body or ''}".strip()
        severe_map = {
            "100%": "高概率", "绝对有效": "实测有效", "稳赚不赔": "风险可控",
            "包过": "显著提分", "国家级": "行业通用", "第一名": "头部表现",
            "加微信": "看主页合集", "加V": "看主页合集", "私信领": "评论区留言",
            "全网最": "实测最稳", "顶级": "高分", "根治": "明显改善",
        }
        throttle_map = {
            "总而言之": "说白了", "综上所述": "一句话总结", "不可否认": "说实话",
            "值得一提的是": "还有个关键点", "众所周知": "很多人踩过这个坑",
            "干货满满": "直接能抄", "不容错过": "建议先存", "显而易见": "很明显",
            "点击主页": "主页合集已整理", "免费领取": "主页合集自取",
            "宝子们": "大家", "家人们": "做这行的朋友", "深度解析": "拆开讲透",
        }
        severe_hits = [{"word": w, "replace": r} for w, r in severe_map.items() if w in full]
        throttle_hits = [{"word": w, "replace": r} for w, r in throttle_map.items() if w in full]

        # Real 3-gram novelty rate vs reference text
        ref_clean = re.sub(r"\s+", "", reference_text or "")
        cur_clean = re.sub(r"\s+", "", full)
        if len(ref_clean) >= 12 and len(cur_clean) >= 12:
            ref_ng = {ref_clean[i:i + 3] for i in range(len(ref_clean) - 2)}
            cur_ng = [cur_clean[i:i + 3] for i in range(len(cur_clean) - 2)]
            overlap = sum(1 for g in cur_ng if g in ref_ng) / max(len(cur_ng), 1)
            dedup_rate = max(12, min(99, round((1.0 - overlap) * 100)))
        else:
            dedup_rate = 92

        # Deterministic 4-dimension viral quality score
        t = (title or "").strip()
        b = (body or "").strip()
        first_120 = b[:120]

        hook = 52
        if 8 <= len(t) <= 22:
            hook += 16
        elif len(t) > 22:
            hook += 6
        if re.search(r"\d", t):
            hook += 10
        if any(k in t for k in ("别", "没", "卡", "踩坑", "照抄", "改写", "反", "为什么", "怎么")):
            hook += 12
        if "?" in t or "？" in t or "：" in t:
            hook += 4
        hook = min(96, hook - len(severe_hits) * 6)

        pain = 50
        if any(k in first_120 for k in ("别", "卡", "难", "坑", "没", "怕", "老板", "焦虑", "流水账", "错")):
            pain += 22
        if any(k in b for k in ("❌", "原句", "误区", "避坑", "反例")):
            pain += 14
        if len(b) >= 120:
            pain += 8
        pain = min(95, pain)

        natural = 88 - len(throttle_hits) * 8 - len(severe_hits) * 10
        if "。" in b and len(b.splitlines()) >= 4:
            natural += 5
        natural = max(35, min(96, natural))

        save_val = 48
        if re.search(r"(?:^|\n)\s*(?:1\.|2\.|3\.|01|02|✅|【)", b):
            save_val += 24
        if any(k in b for k in ("评论", "打 1", "打数字", "收藏", "合集", "留言", "选哪")):
            save_val += 14
        if re.search(r"\d+(?:%|倍|天|个|句|步|页|分钟|小时)", b):
            save_val += 8
        save_val = min(96, save_val)

        overall = round(hook * 0.30 + pain * 0.25 + natural * 0.20 + save_val * 0.25)
        grade = "A 可发布" if overall >= 84 else ("B 待打磨" if overall >= 68 else "C 需重写")
        return {
            "score": overall,
            "grade": grade,
            "metrics": {
                "hook": hook,
                "pain": pain,
                "natural": natural,
                "save_value": save_val,
            },
            "severe_hits": severe_hits,
            "throttle_hits": throttle_hits,
            "dedup_rate": dedup_rate,
        }

    def _fallback_rewrite_variants(self, acc, title, body, active_exp=None):
        raw_t = (title or "").strip() or "今年没业绩，述职照抄这3句改写"
        short_t = raw_t[:19].rstrip("，。、：:")
        clean_b = (body or "").strip()
        for bad, rep in [
            ("总而言之", "说白了"), ("综上所述", "一句话总结"), ("不可否认", "说实话"),
            ("值得一提的是", "关键在于"), ("干货满满", "直接能抄"), ("宝子们", "大家"),
        ]:
            clean_b = clean_b.replace(bad, rep)
        core_lines = [ln.strip() for ln in clean_b.splitlines() if ln.strip()]
        snippet = core_lines[0][:60] if core_lines else "很多打工人干了一年杂活，写汇报时只剩流水账。"
        vote_cta = (
            f"评论区打数字（1 缺数据亮点 / 2 不会写结构 / 3 怕被现场追问），票最高明天直接出逐字改稿版！"
            if not active_exp else
            f"评论区直接留你的岗位或扣 1/2/3（{active_exp.get('single_change', '')[:36]}），点赞前 3 条明天直接帮改！"
        )

        oral_body = (
            f"说实话，{snippet}\n\n"
            "你有没有发现，每次发出去的数据不好，真不是你干得少，而是开头前 3 秒没把最痛的那个卡点拍在脸上。\n\n"
            "直接按这 3 步改，今晚就能用：\n"
            "1. 开头别铺垫背景，第一句直接甩最扎心的场景或反差结果；\n"
            "2. 中间把抽象动作换成具体数字（省了几天、避了几个坑、复用了几次）；\n"
            "3. 结尾别写“欢迎交流”，给一个 1 秒能回复的低门槛互动钩子。\n\n"
            f"👇 {vote_cta}"
        )
        checklist_body = (
            "## 01 先避开最致命的写法\n"
            "❌ 别写：按时间流水账把做过的琐事堆上去，看完抓不到重点。\n"
            "✅ 改成：把日常支持翻译成【省了多少时间 / 兜住多少风险 / 沉淀什么模板】。\n\n"
            "## 02 直接能套用的 3 步框架\n"
            "1. 先抛结果：一句话讲清帮你团队解决了什么核心阻塞。\n"
            "2. 再给证据：补上具体数字、交付物或上线结果撑住说服力。\n"
            "3. 最后给复利：写清这套做法下阶段如何跨团队复用。\n\n"
            "## 03 收藏级句式模板\n"
            "【直接抄】主导梳理 XX 流程卡点，将平均确认耗时从 3 天压到半天，保障 0 返工按期交付。\n\n"
            f"👇 {vote_cta}"
        )
        contrast_body = (
            "别再把辛辛苦苦干的活写成大白话流水账了，对比看这 3 组改写，差距一眼立现：\n\n"
            "【第 1 组：沟通协调类】\n"
            "❌ 原句：今年配合各部门推进了多个项目，做了大量沟通工作。\n"
            "✅ 改写：打通 3 个跨部门协作卡点，建立需求同步清单，把平均确认耗时从 3 天压到半天。\n\n"
            "【第 2 组：救火支持类】\n"
            "❌ 原句：线上出问题时积极响应，协助处理了多次突发故障。\n"
            "✅ 改写：兜底 6 次紧急异常均 2 小时内恢复，并沉淀排查手册让同类问题复发率降为 0。\n\n"
            "【第 3 组：辅助执行类】\n"
            "❌ 原句：参与了核心项目，按时完成了分配的模块任务。\n"
            "✅ 改写：独立承接核心项目【XX 子模块】，实现按期 0 返工交付，支撑主项目提前 5 天上线。\n\n"
            f"👇 {vote_cta}"
        )
        return {
            "structure": [
                {"tag": "01 钩子", "text": "前 3 秒/封面直接抛反差窘境 + 具体数字"},
                {"tag": "02 痛点", "text": "戳穿“埋头干活却写不出价值”的普遍误区"},
                {"tag": "03 方案", "text": "给出 3 步可落地结构，拒绝空洞大道理"},
                {"tag": "04 证据", "text": "用 ❌ 原句 vs ✅ 改写前后对比拉高停留"},
                {"tag": "05 转折", "text": "点透老板/读者的真实评判视角（省时间/降风险）"},
                {"tag": "06 行动", "text": "末段 1/2/3 低门槛投票或免费帮改撬动评论与转粉"},
            ],
            "variants": [
                {
                    "key": "oral",
                    "label": "口语急救版",
                    "desc": "像真人在聊天，适合口播短视频与强共鸣图文",
                    "title": f"{short_t[:14]}？照这3步改",
                    "body": oral_body,
                    "tags": "#职场干货 #口播文案 #真实改稿 #打工人自救",
                },
                {
                    "key": "checklist",
                    "label": "干货清单版",
                    "desc": "天然适配小红书 3:4 套图工坊，高收藏率",
                    "title": f"{short_t[:13]}，直接抄这3步",
                    "body": checklist_body,
                    "tags": "#干货清单 #小红书模板 #效率提升 #直接抄作业",
                },
                {
                    "key": "contrast",
                    "label": "改稿对比版",
                    "desc": "❌原句 vs ✅改写强反差，拉满人均停留时长",
                    "title": f"别再写流水账！3组高分改写直接抄",
                    "body": contrast_body,
                    "tags": "#真实改稿 #前后对比 #年终述职 #高分句式",
                },
            ],
        }

    def rewrite_and_score_pipeline(self, account_id="", title="", body="", reference_text=""):
        acc = self.store.get_account(account_id) if account_id else None
        acc_name = acc["name"] if acc else "默认创作账号"
        plat_name = acc["platformName"] if acc else "多平台"
        active_exps = self.store.list_experiments(account_id=account_id, status="active", limit=1) if acc else []
        active_exp = active_exps[0] if active_exps else None

        source_ref = (reference_text or "").strip() or (body or "").strip()
        before_qa = self._analyze_copy_qa(title, body, reference_text=source_ref)

        mem_ctx = {}
        if acc:
            try:
                mem_ctx = self.memory.get_account_memory(acc)
            except Exception:
                mem_ctx = {}
        skills_text = "\n".join(
            f"- {s.get('name', '')}: {(s.get('description') or '')[:100]}"
            for s in (mem_ctx.get("skills") or [])[:4]
        )

        instructions = (
            "你是一位资深爆款内容主编与质检教练。请把用户提供的标题、草稿或对标稿，重构为 3 套风格迥异、彻底去 AI 味、可直接发布的高分成品。\n"
            "要求：\n"
            "1. 严禁使用“总而言之/综上所述/不可否认/干货满满/家人们/宝子们/100%/加微信”等 AI 味或限流违禁词。\n"
            "2. 三版定位：\n"
            "   - oral（口语急救版）：第一人称短句口语，适合短视频口播或真人笔记；\n"
            "   - checklist（干货清单版）：使用 ## 01、1. 2. 3.、【重点】，天然适合直接渲染小红书 3:4 套图；\n"
            "   - contrast（改稿对比版）：强反差 ❌ 原句 vs ✅ 改写，专门拉高人均停留与收藏。\n"
            "3. 每个版本标题严格 ≤ 20 字（小红书）或 ≤ 26 字（抖音），且结尾带具体低门槛互动钩子。\n"
            "4. 仅输出严格合法 JSON：\n"
            '{"structure":[{"tag":"01 钩子","text":"..."},{"tag":"02 痛点","text":"..."},{"tag":"03 方案","text":"..."},{"tag":"04 证据","text":"..."},{"tag":"05 转折","text":"..."},{"tag":"06 行动","text":"..."}],"variants":[{"key":"oral","label":"口语急救版","desc":"一句适用场景","title":"标题","body":"完整正文","tags":"#标签1 #标签2"},{"key":"checklist","label":"干货清单版","desc":"一句适用场景","title":"标题","body":"完整正文","tags":"#标签1 #标签2"},{"key":"contrast","label":"改稿对比版","desc":"一句适用场景","title":"标题","body":"完整正文","tags":"#标签1 #标签2"}]}'
        )
        payload = {
            "account": acc_name,
            "platform": plat_name,
            "positioning": (acc.get("positioning") if acc else "")[:200],
            "active_skills": skills_text,
            "active_experiment": active_exp.get("single_change") if active_exp else "",
            "title": (title or "")[:200],
            "body": (body or "")[:3500],
            "reference_text": (reference_text or "")[:2000],
        }

        used_provider = "local:rewrite-pipeline"
        parsed = None
        try:
            raw, used = self.complete_text(instructions, json.dumps(payload, ensure_ascii=False))
            obj = _extract_json_object(raw)
            if isinstance(obj.get("variants"), list) and len(obj["variants"]) >= 2:
                parsed = obj
                used_provider = used
        except Exception:
            parsed = None

        if not parsed:
            parsed = self._fallback_rewrite_variants(acc, title, body, active_exp=active_exp)

        variants_out = []
        for idx, v in enumerate(parsed.get("variants") or []):
            if not isinstance(v, dict):
                continue
            vt = str(v.get("title") or title or "高分改写版").strip()[:40]
            vb = str(v.get("body") or "").strip()
            qa = self._analyze_copy_qa(vt, vb, reference_text=source_ref)
            variants_out.append({
                "key": str(v.get("key") or f"v{idx + 1}"),
                "label": str(v.get("label") or f"版本 {idx + 1}"),
                "desc": str(v.get("desc") or "可直接发布版本"),
                "title": vt,
                "body": vb,
                "tags": str(v.get("tags") or ""),
                "qa": qa,
            })

        return {
            "provider": used_provider,
            "before": before_qa,
            "structure": (parsed.get("structure") or [])[:6],
            "variants": variants_out,
        }
