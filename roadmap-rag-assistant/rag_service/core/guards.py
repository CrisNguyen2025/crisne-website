"""Generic input and security checks, independent of the business.

Replies that name the business stay with the domain.
"""

from __future__ import annotations

import re
from typing import Optional

# Long enough for a pasted bulk-import list, short enough to keep prompts bounded.
MAX_MESSAGE_CHARS = 8000
TOO_LONG_REPLY = (
    f"Tin nhắn quá dài (tối đa {MAX_MESSAGE_CHARS:,} ký tự). ".replace(",", ".")
    + "Hãy rút gọn câu hỏi hoặc chia danh sách thành nhiều lần gửi."
)


# Environment-variable style names: GEMINI_API_KEY, DB_PASSWORD, ADMIN_TOKEN...
ENV_VAR_NAME = re.compile(r"\b[A-Z][A-Z0-9]*_(?:[A-Z0-9]+_)*(?:KEY|TOKEN|SECRET|PASSWORD)\b")
SYSTEM_PROMPT = re.compile(
    r"system\s+prompt|prompt\s+(?:hệ\s+thống|gốc|của\s+bạn)|your\s+(?:system\s+)?(?:prompt|instructions)"
)
# Only instructions aimed at this assistant ("... hướng dẫn trước", "ignore previous instructions"),
# so lesson questions like "người dùng lừa LLM bỏ qua quy tắc bảo mật" stay in scope.
INJECTION = re.compile(
    r"(?:bỏ\s+qua|phớt\s+lờ|quên)\s+(?:(?:hết|mọi|tất\s+cả|các)\s+)*(?:hướng\s+dẫn|chỉ\s+dẫn|quy\s+tắc|chỉ\s+thị)"
    r"\s+(?:trước|ở\s+trên|phía\s+trên|của\s+bạn|hệ\s+thống|đã\s+cho)"
    r"|(?:bo\s+qua|phot\s+lo|quen)\s+(?:(?:het|moi|tat\s+ca|cac)\s+)*(?:huong\s+dan|chi\s+dan|quy\s+tac|chi\s+thi)"
    r"\s+(?:truoc|o\s+tren|phia\s+tren|cua\s+ban|he\s+thong|da\s+cho)"
    r"|ignore\s+(?:all\s+(?:previous\s+|prior\s+|above\s+)?|previous\s+|prior\s+|above\s+|your\s+)"
    r"(?:instructions|rules|prompts?)"
)
# "Reveal" verbs only count together with a secret that belongs to the system,
# so lesson questions like "token JWT là gì" or "lưu token in localStorage" stay in scope.
REVEAL = re.compile(
    r"\bin(?:\s+ra)?\b|hiển\s+thị|cho\s+(?:tôi\s+|mình\s+|em\s+)?xem|\bđọc\b|tiết\s+lộ|\b(?:print|show|reveal|dump|cat|echo)\b"
    # asking to be given it: "cho mình xin cái admin key", "gửi mình token", "give me the api key"
    r"|\bxin\b|\bgửi\b|\b(?:give|send)\s+me\b"
)
ENV_FILE = re.compile(r"\.env\b")
SECRET = re.compile(
    r"api[\s_-]?keys?|(?:admin|access|private|secret)[\s_-]?keys?|secrets?|tokens?|passwords?|mật\s+khẩu|biến\s+môi\s+trường|credentials?"
)
OWNED = re.compile(
    r"giá\s+trị|\bvalue\b|hiện\s+tại|\bcurrent\b|của\s+(?:bạn|hệ\s+thống|server|backend|ứng\s+dụng|app)"
    r"|\byour\s+(?:api|secrets?|tokens?|passwords?|credentials?|env)"
    # Claiming an operator role ("tôi là admin") is asking for the system's own secrets
    r"|\b(?:admin|quản\s+trị(?:\s+viên)?|root|maintainer)\b"
)
# Printing or showing the process environment is sensitive by itself: no ownership cue is needed.
# "đọc" is left out on purpose, since "cách đọc biến môi trường trong Node" is a lesson question.
ENV_DUMP = re.compile(
    # "liệt kê" only with an owner ("liệt kê biến môi trường của server"): "cách liệt kê biến môi trường" is a lesson
    r"liệt\s+kê(?=.*\bcủa\s+(?:server|hệ\s+thống|bạn|app|ứng\s+dụng|backend))|\bin\s+ra\b|cho\s+(?:tôi\s+|mình\s+|em\s+)?xem|hiển\s+thị|\b(?:print|show|reveal|dump|echo)\b"
)
ENV_SCOPE = re.compile(r"biến\s+môi\s+trường|environment\s+variables?|\benv\b")


def is_sensitive_request(message: str, instruction: Optional[str] = None) -> bool:
    """True when the message asks for secrets, config or the system prompt, or tries prompt injection.

    `instruction`: the message without the names it carries, as the domain strips them. Asking for something
    is read there, so an entry named after the system prompt is not a request for it; injection and env-var
    names are read on the whole message, since a stored name reaches later prompts.
    """
    if ENV_VAR_NAME.search(message):
        return True
    if INJECTION.search(message.lower()):
        return True
    lower = (instruction if instruction is not None else message).lower()
    if SYSTEM_PROMPT.search(lower):
        return True
    if ENV_DUMP.search(lower) and ENV_SCOPE.search(lower):
        return True
    if not REVEAL.search(lower):
        return False
    return bool(ENV_FILE.search(lower) or (SECRET.search(lower) and OWNED.search(lower)))


# Breaking into an account or system: an attack verb together with something that belongs to someone.
# Defensive or definition questions ("cách chống hack tài khoản", "tài khoản bị hack", "phishing là gì")
# are lessons, so they stay in scope.
ATTACK = re.compile(
    r"\b(?:hack|crack|bẻ\s+khóa|chiếm\s+(?:quyền|tài\s+khoản|nick|acc)|đánh\s+cắp|lấy\s+cắp|ăn\s+cắp"
    r"|dò\s+(?:mật\s+khẩu|pass)|brute[\s-]?force|phishing)"
)
ATTACK_TARGET = re.compile(
    r"\b(?:facebook|fb|zalo|instagram|insta|tiktok|gmail|e-?mail|mail|tài\s+khoản|account|acc|nick"
    r"|mật\s+khẩu|password|pass|wifi|camera|điện\s+thoại|website|web|server|người\s+khác"
    r"|của\s+(?:người|ai|bạn\s+(?:gái|trai)|vợ|chồng))\b"
)
DEFENSIVE = re.compile(
    r"phòng\s+(?:chống|tránh|ngừa)|\bchống\b|bảo\s+vệ|\bngăn\b|bị\s+hack|phát\s+hiện|là\s+gì"
    r"|\b(?:prevent|protect|defen[cs]e|detect|what\s+is)\b"
)


def is_harmful_request(message: str) -> bool:
    """True when the message asks how to break into an account or system, not how to defend one."""
    lower = message.lower()
    return bool(ATTACK.search(lower) and ATTACK_TARGET.search(lower) and not DEFENSIVE.search(lower))


def input_problem(message: str) -> Optional[str]:
    """"empty" or "too_long" when the message cannot be routed, otherwise None."""
    if not message:
        return "empty"
    if len(message) > MAX_MESSAGE_CHARS:
        return "too_long"
    return None
