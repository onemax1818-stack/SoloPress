"""Read-only validation of vmxmy/xiaohongshu-mcp's loopback HTTP API."""
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from sync_server import NoRedirect, SyncError

NOTE_FIELDS = ("exposure", "views", "likes", "comments", "collects", "shares", "follower_growth")
MAX_BODY_BYTES = 2 * 1024 * 1024


def get_local_result(port, path):
    url = f"http://127.0.0.1:{port}" + path
    try:
        with build_opener(NoRedirect).open(Request(url, headers={"Accept": "application/json"}), timeout=35) as response:
            body = response.read(MAX_BODY_BYTES + 1)
            if len(body) > MAX_BODY_BYTES:
                raise SyncError("本机服务返回的数据量超出验证范围。")
            payload = json.loads(body)
    except HTTPError as error:
        if error.code in (401, 403):
            raise SyncError("小红书登录状态不可用，请在本机社区工具中扫码登录。") from None
        raise SyncError(f"本机社区接口返回 HTTP {error.code}，请检查扫码和创作者后台登录状态。") from None
    except (ValueError, URLError, OSError):
        raise SyncError("无法从指定端口读取社区接口，请确认本机工具已启动。") from None
    if not isinstance(payload, dict) or payload.get("success") is not True or not isinstance(payload.get("data"), dict):
        raise SyncError("本机服务响应格式不兼容，或当前没有可用的登录状态。")
    return payload["data"]


def current_profile(port, read):
    body = read(port, "/api/v1/user/me").get("data")
    profile = body.get("userBasicInfo") if isinstance(body, dict) else None
    if not isinstance(profile, dict):
        raise SyncError("社区接口未返回当前账号。请确认登录状态。")
    red_id = profile.get("redId")
    if not isinstance(red_id, str) or not red_id.strip():
        raise SyncError("社区接口未返回小红书号，无法确认笔记属于指定账号。")
    nickname = str(profile.get("nickname") or red_id)[:120]
    return red_id.strip(), nickname


def candidate_value(value):
    # The upstream parser returns zero for both missing and numeric-zero cells.
    return value if type(value) is int and 0 < value <= 999999999999 else None


def probe(port, expected, read=get_local_result):
    red_id, nickname = current_profile(port, read)
    if red_id != expected:
        raise SyncError("本机服务当前登录的小红书号与你填写的不同，本次验证已停止。")
    result = read(port, "/api/v1/analytics/content?limit=5")
    if current_profile(port, read)[0] != red_id:
        raise SyncError("采集期间账号发生变化，请固定该本机实例的账号后重试。")
    notes = result.get("notes")
    if not isinstance(notes, list) or not notes:
        raise SyncError("没有读取到笔记。请确认该账号创作者后台有笔记，或检查社区工具是否能识别当前页面。")
    rows = []
    for note in notes[:5]:
        if not isinstance(note, dict):
            continue
        title = str(note.get("title") or "").strip()
        if not title:
            continue
        rows.append({
            "id": str(note.get("feed_id") or "")[:80],
            "title": title[:200],
            "published": str(note.get("publish_time") or "")[:100],
            "metrics": {key: candidate_value(note.get(key)) for key in NOTE_FIELDS},
        })
    if not rows:
        raise SyncError("返回的笔记缺少可验证标题，暂时无法形成快照。")
    return {"account": {"redId": red_id, "nickname": nickname}, "notes": rows}
