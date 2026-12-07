"""Router policy — the one file a person edits to change how messages are read, routed and allowed to write.

Everything here is data; the code that applies it is understanding.py (reads cues), intent_router.py (applies the
decision table) and write_gate.py (applies the write policy). Recheck any change with:

    .venv/bin/python -m evals router-check      # stress + held-out sets, ratchet baseline, decision diff

Sections:
1. Vocabulary: speech acts and targets, the two axes a message is read on
2. Cues: words and patterns behind each axis
3. Decision table: act × target → intent, first matching row wins
4. Write policy: what may reach the database
5. LLM router examples and clause split
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import Enum
from typing import Optional

from rag_service.domains.roadmap.retrieval.relevance import fold
from rag_service.domains.roadmap.router.schemas import IntentType, KnowledgeSubIntent
from rag_service.domains.roadmap.router.vietnamese import normalize_vietnamese

# ── 1. Vocabulary ───────────────────────────────────────────────────────────

class SpeechAct(str, Enum):
    PLAN = "plan"            # "/plan", "lập kế hoạch ..."
    RECALL = "recall"        # about the user or earlier turns: "tôi tên gì", "tôi là Huy"
    GREETING = "greeting"    # a greeting and nothing else
    REQUEST = "request"      # a change asked politely or on a condition: confirmed before it runs
    QUESTION = "question"
    COMMAND = "command"      # a change verb in the imperative
    STATEMENT = "statement"  # none of the above


class Target(str, Enum):
    OFF_TOPIC = "off_topic"  # weather, prices, poems...
    ASSISTANT = "assistant"  # the assistant or the project: "bạn là ai", "làm được gì", prompt suggestions
    ROADMAP = "roadmap"      # names a topic / layer / group / lesson
    NONE = "none"


# ── 2. Cues ─────────────────────────────────────────────────────────────────

# Target cues

# Subjects clearly outside the roadmap domain. Matched only when no roadmap entity word is present.
OFF_TOPIC_HINTS = [
    "thời tiết", "dự báo thời tiết", "giá vàng", "giá xăng", "giá điện", "giá dầu",
    "tỷ giá", "tỉ giá", "chứng khoán", "bitcoin", "crypto",
    "bóng đá", "tỷ số", "tỉ số", "phim", "bài hát", "nấu ăn", "công thức nấu", "du lịch",
    "weather", "stock price", "football score", "recipe",
    # Sports fixtures and TV schedules
    "arsenal", "man city", "man utd", "liverpool", "chelsea", "world cup", "đá với", "chiếu trên", "lịch chiếu",
    # Shopping, food, lottery, vehicles, health: everyday questions with no roadmap content
    "giá rẻ", "uy tín tại", "mua iphone", "ăn gì", "quán ăn", "món ngon", "xổ số", "vé số",
    "xe honda", "ô tô", "xe máy", "review giúp", "trị mụn", "thuốc", "thủ đô", "capital of",
    # Business and household finance records live outside the roadmap database
    "hợp đồng", "hóa đơn", "công nợ", "doanh thu", "bảng lương", "chấm công", "chi tiêu",
]

# Creative writing and news cues ("bài thơ") use "bài", a roadmap word too, so they skip the entity check
OFF_TOPIC_STRONG_HINTS = [
    "bài thơ", "viết thơ", "truyện", "tin tức", "poem", "romantic", "joke", "câu chuyện cười",
    "kể chuyện", "dịch giúp", "dịch đoạn", "translate",
]

# Roadmap objects, folded (typo-tolerant): a topic, a lesson, a section (ADR-0009)
ENTITY_PATTERNS = [
    r"topics?c*", r"chu\s+de", r"lo\s+trinh", r"roadmaps?",
    r"items?m*", r"bai(?:\s+hoc)?", r"muc", r"lessons?"
]

# Everyday or technical phrases holding an entity word that names no roadmap object: "mục tiêu", "mạng nơ-ron",
# "bài toán", "Kafka topic", "layer normalization", "xóa item khỏi list". Removed (on the folded text) before
# looking for an object, so "tạo mạng neural bằng PyTorch" is not a create and "cách tạo topic trong Kafka" is
# not a question about using the assistant.
_TECH = r"(?:kafka|mqtt|pub\s?sub|rabbitmq|sns|python|js|javascript|typescript|java|list|array|mang(?!\s+kien\s+thuc)|dict|set|tuple|pytorch|keras|tensorflow|react|redux)"
FALSE_OBJECT = re.compile(
    r"\bmuc\s+(?:tieu|dich|do|luc|chi\s+tieu)\b|\bhang\s+muc\b"
    r"|\bmang\s+(?:no-?\s?ron|neural|neuron|may\s+tinh|xa\s+hoi|luoi|lan|internet|wifi|di\s+dong|than\s+kinh)\b"
    r"|\bbai\s+(?:toan|tho|hat|van|bao|phat\s+bieu|thuyet\s+trinh|(?:kiem\s+tra|thi|tap)\s+cho\s+(?:hoc\s+sinh|sinh\s+vien|lop))\b"
    r"|\b(?:kafka|mqtt|pub\s?sub|rabbitmq|sns)\s+topics?\b"
    r"|\b(?:topics?|items?|layers?|groups?)\s+(?:trong|cua|khoi|tren|in|of|from)\s+(?:(?:mot|cai|the|a|an)\s+)?" + _TECH + r"\b"
    r"|\blayers?\s+(?:normalization|norm|an|dense|tich\s+chap)\b|\b(?:hidden|dense|conv|attention|osi|batch)\s+layers?\b"
    r"|\blist\s+items?\b|\bgroup\s+by\b"
)

# A follow-up may take its object from earlier turns only when it points back to one ("xóa nó đi", "sửa bài đó");
# "tạo mạng neural" in the middle of a conversation names no earlier object.
ANAPHORA_REF = re.compile(
    r"\b(?:no|cai\s+(?:do|nay|kia)|bai\s+(?:do|nay|kia)|topic\s+(?:do|nay)|layer\s+(?:do|nay)|nhom\s+(?:do|nay)"
    r"|muc\s+(?:do|nay)|chung|tat\s+ca\s+(?:chung|cac\s+bai\s+do))\b"
)
# English pointers, matched on the accented text: folded, "thêm" reads as "them" and "ít" as "it"
ANAPHORA_REF_EN = re.compile(r"\b(?:it|that|this|them|those)\b")

# Prompt suggestions ("gợi ý", "prompt mẫu") are help, not a search; "gợi ý bài về X" still searches
SUGGESTION = re.compile(r"\b(?:gợi\s*ý|goi\s*y|prompt\s+mẫu|vài\s+prompt|ví\s+dụ\s+prompt)\b")

# Questions about what the assistant or the project can do. Matched on folded text, so unaccented input works.
CAPABILITY_QUESTION = re.compile(
    r"\b(?:co\s+the|lam\s+duoc|dung\s+duoc|giup\s+duoc|ho\s+tro)\b.*\b(?:gi|nao)\b"
    r"|\b(?:thao\s+tac|chuc\s+nang|tinh\s+nang)\s+(?:gi|nao)\b"
    r"|\b(?:ban|cbot|abot|bot|tro\s+ly)\b.*\b(?:thao\s+tac|chuc\s+nang|tinh\s+nang)\b"
)

# A request for help that names no subject: the whole message is the request ("tôi cần hỗ trợ học tập",
# "giúp mình với", "hướng dẫn tôi"). Matched on folded text. "tôi cần hỗ trợ về RAG" names one and stays a search.
# 2026-11-04, live: "tôi cần hỗ trợ học tập" was read as a missing topic and offered as a lesson title.
HELP_REQUEST = re.compile(
    r"^\s*(?:(?:toi|minh|em|tui|to)\s+)?(?:(?:can|muon|xin|dang\s+can)\s+)?(?:duoc\s+)?"
    r"(?:ho\s+tro|giup\s+do|giup|tro\s+giup|huong\s+dan|tu\s+van)"
    r"(?:\s+(?:toi|minh|em|tui|voi))?(?:\s+(?:hoc\s+tap|viec\s+hoc|hoc|on\s+tap))?"
    r"(?:\s+(?:voi|nhe|nha|a|di|duoc\s+khong|khong))*\s*[.!?…]*\s*$"
)

# What visitors call a Topic: "topic", "lộ trình", "roadmap" (GLOSSARY: Topic is a lộ trình, _Also_ Roadmap)
TOPIC_NOUN = r"(?:topics?|lộ\s+trình|roadmaps?)"
# "liệt kê topic", "danh sách các lộ trình", "list all topics", "xem danh sách topic",
# and the questions "có những lộ trình nào", "website có roadmap gì", "có bao nhiêu topic"
LIST_TOPICS = re.compile(
    rf"\b(?:liệt\s+kê|danh\s+sách|list|xem|các|cho\s+(?:tôi|mình)\s+xem)\s+(?:(?:all|tất\s+cả|các|hiện\s+có)\s+)*"
    rf"(?:danh\s+sách\s+)?{TOPIC_NOUN}\b|\b{TOPIC_NOUN}\s+hiện\s+có\b|\bcác\s+{TOPIC_NOUN}\b"
    rf"|\bcó\s+(?:những\s+|các\s+)?{TOPIC_NOUN}\s+(?:nào|gì)\b|\bnhững\s+{TOPIC_NOUN}\s+nào\b"
    rf"|\bcó\s+bao\s+nhiêu\s+{TOPIC_NOUN}\b",
    re.IGNORECASE,
)
# Filler that may follow a plain listing request: "liệt kê topic đi được không", "list all topics được không",
# "có những lộ trình nào trên website vậy", "hiện tại website đang có lộ trình gì"
LIST_FILLER = re.compile(
    r"\b(?:đi|được\s+không|được|giúp|với|nhé|ạ|hiện\s+có|cho\s+tôi|cho\s+mình|xem|hiện\s+(?:tại|nay)|đang|"
    r"vậy|thế|trên\s+(?:website|web|trang\s+web|trang|site|hệ\s+thống)|website|trang\s+web|hệ\s+thống|ở\s+đây)\b",
    re.IGNORECASE,
)


# How-to wording. With a change verb and a roadmap object ("cách thêm bài vào layer", "muốn xóa topic thì làm sao")
# it asks how to use the assistant: the knowledge base holds lessons, not usage docs, so a search finds nothing.
HOW_TO = re.compile(
    r"^(?:cho\s+(?:tôi|mình)\s+hỏi\s+)?(?:cách|các\s+bước|quy\s+trình|hướng\s+dẫn)\s"
    r"|\b(?:cách\s+(?:để|nào)|làm\s+thế\s+nào|như\s+thế\s+nào|thế\s+nào|làm\s+sao|ra\s+sao)\b"
    r"|\bhow\s+(?:do|can|should)\s+(?:i|we|you)\b|\bhow\s+to\b",
    re.IGNORECASE,
)

# "cho mình xem lại cấu trúc các layer", "show me the layers": a request to see roadmap content, answered by search
SHOW_REQUEST = re.compile(r"^(?:cho\s+(?:tôi|mình|em|anh|chị)\s+(?:xem|coi)|show\s+me|hiển\s+thị)\b")

ABOUT_ASSISTANT = re.compile(
    r"^\s*(?:(?:bạn|cbot|abot)\s+là\s+(?:ai|gì)|(?:bạn|cbot|abot)\s+tên\s+gì|bạn\s+là\s+bot|who\s+are\s+you"
    r"|(?:bạn|cbot|abot)\s+có\s+phải\s+(?:là\s+)?(?:ai|bot|người|chatgpt)|(?:bạn|cbot|abot)\s+do\s+ai\s+(?:tạo|làm|phát\s+triển)"
    r"|ai\s+(?:tạo|làm)\s+ra\s+(?:bạn|cbot|abot)|(?:bạn|cbot|abot)\s+có\s+khỏe\s+không|are\s+you\s+(?:an?\s+)?(?:ai|bot|human|chatgpt))\b"
)

# Thanks, alone or with praise: "dạ em cảm ơn anh bot nhiều ạ", "cảm ơn bạn, giải thích nhiệt tình ghê".
# "cảm ơn, giờ giải thích RAG giúp mình" still searches: a search word counts only next to praise.
THANKS = re.compile(r"^\s*(?:dạ\s+)?(?:(?:em|mình|tôi|tui)\s+)?(?:cảm\s+ơn|cám\s+ơn|thanks?|thank\s+you|tks)\b")
PRAISE = re.compile(r"\b(?:nhiệt\s+tình|ghê|đỉnh|tuyệt|hay\s+quá|dễ\s+hiểu|great|awesome)\b")

# Speech-act cues

# Matched against the normalized message, so each phrase goes through the same normalization.
# "lập kế hoạch" alone is not one: "agent lập kế hoạch nhiều bước hoạt động thế nào" is a lesson question.
PLAN_PHRASES = [
    normalize_vietnamese(p).lower()
    for p in ["lập kế hoạch học", "lên kế hoạch học", "xem trước roadmap", "preview plan", "generate roadmap"]
]


# A learning plan asked in plain words: a goal ("muốn học", "trở thành", "prepare for", "trong 6 tháng") and a
# plan noun ("lộ trình", "study plan"). Matched on the folded message. "tạo lộ trình X" is a create, not a plan.
LEARNING_PLAN_GOAL = re.compile(
    r"\b(?:muon\s+(?:hoc|tu\s+hoc|di\s+lam|chuyen|tro\s+thanh)|tu\s+hoc|tro\s+thanh|become|master(?:ing)?"
    r"|prepare\s+for|from\s+scratch|step-by-step|certification|chi\s+tiet\s+tung\s+tuan"
    r"|tu\s+(?:can\s+ban|co\s+ban|nhap\s+mon|con\s+so\s+0)"
    r"|trong\s+\d+\s+(?:thang|tuan)|in\s+\d+\s+(?:weeks?|months?))\b"
)
LEARNING_PLAN_NOUN = re.compile(
    r"\b(?:lo\s+trinh|roadmap|ke\s+hoach\s+hoc|khung\s+chuong\s+trinh|study\s+plan|learning\s+(?:path|plan)|plan)\b"
)

# Leading greeting, stripped before checking what follows it ("xin chào bạn, ...", "hi Cbot!", "hi Abot!")
GREETING_PREFIX = re.compile(
    r"^\s*(?:xin\s+)?(?:chào|hi|hello|hey|alo)(?:\s+(?:bạn|cbot|abot|bot|em|anh|chị))?\b[\s,!.]*"
)

# A message opening with a greeting or thanks; chitchat only when nothing else in it was understood
GREETING_WORDS = [
    "chào", "hi", "hello", "hey", "alo", "bạn là ai", "bạn giúp được gì", "bạn làm được gì",
    "who are you", "help", "trợ giúp",
    "cảm ơn", "thank", "thanks", "ok", "oke", "tuyệt", "good"
]

# Questions about the user or the conversation so far ("tôi tên gì?", "nãy tôi nói gì?").
# Answered from conversation history in chitchat, never by searching the knowledge base.
_ME = r"(?:tôi|mình|tớ|tao|em|tui)"
CONVERSATION_RECALL = re.compile(
    rf"\b{_ME}\s+tên\s+(?:là\s+)?gì\b"
    rf"|\btên\s+(?:của\s+)?{_ME}\s+(?:là\s+)?gì\b"
    rf"|\b{_ME}\s+là\s+ai\b"
    # The user's own details: "email của tôi là gì?", "sđt mình là bao nhiêu"
    # normalize_vietnamese writes "thọai" (old tone placement), so both spellings are accepted
    rf"|\b(?:e-?mail|mail|sđt|số\s+đt|(?:số\s+)?điện\s+th(?:oạ|ọa)i|địa\s+chỉ|tên|tuổi|nghề|công\s+việc)"
    rf"\s+(?:của\s+)?{_ME}\s+(?:là\s+)?(?:gì|bao\s+nhiêu|ở\s+đâu)\b"
    r"|\bwhat(?:'s|\s+is)\s+my\s+(?:e-?mail|phone(?:\s+number)?|address|job|age)\b"
    rf"|\b(?:có\s+)?nhớ\s+(?:tên\s+)?{_ME}\b"
    rf"|\b(?:lúc\s+nãy|vừa\s+nãy|ban\s+nãy|hồi\s+nãy|nãy\s+giờ|nãy|vừa\s+rồi|trước\s+đó)\s+{_ME}\s+(?:đã\s+|vừa\s+)?(?:nói|hỏi|kể|bảo)\b"
    rf"|\b{_ME}\s+(?:vừa|đã|mới)\s+(?:nói|hỏi|kể|bảo)\s+(?:những\s+)?(?:gì|cái\s+gì)\b"
    # "tôi vừa bảo tôi muốn học công nghệ gì nhỉ": the asked detail sits between the verb and "gì"
    rf"|\b{_ME}\s+(?:vừa|đã|mới)\s+(?:nói|kể|bảo)\s+{_ME}\s+[^?.!]{{0,40}}?\bgì\b"
    r"|\bwhat(?:'s|\s+is)\s+my\s+name\b|\bwho\s+am\s+i\b|\bwhat\s+did\s+i\s+(?:say|ask|tell)\b",
    re.IGNORECASE,
)

# The user giving a personal detail: "email của tôi là cris@example.com", "tên tôi là Taro". Stored in history
# and answered from it, so it is chitchat; without this the LLM router calls it out of scope.
SELF_DISCLOSURE = re.compile(
    rf"^(?:(?:e-?mail|mail|sđt|số\s+đt|(?:số\s+)?điện\s+th(?:oạ|ọa)i|địa\s+chỉ|tên|tuổi|nghề|công\s+việc)"
    rf"\s+(?:của\s+)?{_ME}|{_ME}\s+tên)\s+là\s+\S+",
    re.IGNORECASE,
)

# A self-introduction or a check of it: "tôi là Huy", "tôi là Huy đúng k?". Only a short name, no roadmap word.
IDENTITY_STATEMENT = re.compile(
    rf"^{_ME}\s+(?:tên\s+)?là\s+[\w]+(?:\s+[\w]+){{0,2}}?(?:\s+(?:đúng|phải)(?:\s+(?:k|ko|không|chưa))?)?\s*[?!.]*$",
    re.IGNORECASE,
)

# Search words: a question by themselves ("tìm bài Docker"). "nội dung" is not one: it is the content
# field of a create ("Nội dung: ...")
SEARCH_WORDS = [
    "tìm", "kiếm", "tra cứu", "có bài nào", "danh sách", "liệt kê", "list",
    "giải thích", "hướng dẫn", "là gì", "thế nào", "làm sao", "search", "what is", "how to", "show me", "which",
    "tại sao", "như thế nào", "để làm gì", "dùng để", "khác nhau", "so sánh",
    "what are", "difference", "differences",
]

COMPARISON_SEARCH = re.compile(r"\b\w+\s+vs\.?\s+\w+\b[^,.;!?]*\b(?:hon|khac)\b")

# Questions without "?" or a search word: "topic này có mấy bài", "bài Docker nằm ở đâu", "... làm được gì".
# Accented forms run on the normalized text, so "tạo topic về não" (não, not nào) stays a create.
# How-to questions open with "cách" / "các bước" ("cách thêm bài vào layer"); "cách" elsewhere may be a name
# ("tạo topic Cách mạng 4.0"), so mid-sentence only "cách để / cách nào / làm thế nào" counts.
QUESTION_MARKERS = re.compile(
    r"\b(?:có\s+mấy|bao\s+nhiêu|ở\s+đâu|những\s+gì|cái\s+gì|khi\s+nào)\b|\b(?:gì|nào|đâu)(?:\s+(?:thế|vậy|nhỉ|đó|nhé))?\s*[?!.]*$"
    r"|^(?:cho\s+(?:tôi|mình)\s+hỏi\s+)?(?:cách|các\s+bước|quy\s+trình)\s"
    r"|\b(?:cách\s+(?:để|nào)|làm\s+thế\s+nào)\b",
    re.IGNORECASE,
)
QUESTION_MARKERS_FOLDED = re.compile(
    r"\b(?:bao\s+nhieu|nhung\s+gi|cai\s+gi)\b|\bgi(?:\s+(?:the|vay|nhi|do))?\s*[?!.]*$|^(?:cach|cac\s+buoc|quy\s+trinh)\s"
    r"|\b(?:topic|layer|section|bai(?:\s+hoc)?|nhom|muc|lo\s+trinh|phan|vi\s+tri)\s+nao\b"
    r"|\bnam\s+o\s+dau\b|\bco\s+may\s+(?:bai|topic|muc|section|phan)\b"
)

# P1: a question needs no question word at its end. Vietnamese question words "gì" and "nào" ask wherever they
# stand ("có playlist nào hay", "người ta dùng gì để …"), except as indefinites or in an emphatic negation:
# "gì đó", "nào đó", "gì cũng", "nào cũng", "bất kỳ … nào", "không cần gì", "chẳng … nào". Folded "nao" is left
# out (não, "tạo topic về não"). Asking and comparing frames are questions too.
MID_QUESTION_WORD = re.compile(r"\b(?:gì|nào)\b(?!\s+(?:đó|cũng|hết)\b)")
MID_QUESTION_WORD_FOLDED = re.compile(r"\bgi\b(?!\s+(?:do|cung|het)\b)")
NOT_A_QUESTION_BEFORE = re.compile(r"\b(?:không|chẳng|chả|bất\s+kỳ|bất\s+cứ|khong|chang|bat\s+ky|bat\s+cu)\b[^,.;!?]*$")
ASK_FRAME = re.compile(
    r"\b(?:cho\s+(?:(?:mình|tôi|em|tui|tớ|anh|chị|minh|toi|tui|to|anh|chi)\s+)?hỏi|muốn\s+hỏi|xin\s+hỏi|hỏi\s+(?:chút|xíu|về))\b"
    r"|\bso\s+sánh\b|\bhay\b[^,.;!?]*\bhơn\b|\bvs\b[^,.;!?]*\bhơn\b"
)
ASK_FRAME_FOLDED = re.compile(
    r"\b(?:cho\s+(?:(?:minh|toi|em|tui|to|anh|chi)\s+)?hoi|muon\s+hoi|xin\s+hoi|hoi\s+(?:chut|xiu|ve))\b"
    r"|\bso\s+sanh\b|\bvs\b[^,.;!?]*\bhon\b"
)
# An advice question asks which to choose, not where a lesson is: the LLM router answers it
ADVICE = re.compile(r"\b(?:phu\s+hop|nen\s+(?:chon|hoc|bat\s+dau)|recommend(?:ed)?|suitable)\b")
# P1: asking for a learning plan. "kế hoạch học" / "study plan" anywhere, or a plan-making verb (not a change
# verb: "tạo lộ trình Docker" creates a topic) before "lộ trình" / "roadmap".
PLAN_REQUEST = re.compile(
    r"\b(?:ke\s+hoach\s+hoc|study\s+plan|learning\s+(?:plan|path))\b"
    r"|\b(?:len|lap|xay\s+dung|thiet\s+ke|vach|goi\s+y|de\s+xuat|design|build)\s+(?:(?:cho|giup)\s+\w+\s+)?(?:mot\s+)?(?:lo\s+trinh|roadmap)\b"
)

# Lesson Status questions (ADR-0010), on folded text. The Owner asks what they know, what to learn next, what to review.
# Their pattern lists replace the ones lesson_status.py had; the router (lesson_status_cue) and the handler share them.
# "tiến độ" alone is not here: "tiến độ giải ngân vốn đầu tư công" is not about lessons.
NEXT_CUE = re.compile(
    r"\b(?:"
    r"(?:nen|can|se|muon)\s+hoc\s+(?:(?:bai(?:\s+hoc)?|phan|chu\s+de|muc|cai|item)\s+)?(?:gi|nao)(?:\s+tiep(?:\s+theo)?)?"
    r"|hoc\s+(?:(?:bai(?:\s+hoc)?|phan|chu\s+de|muc|cai|item)\s+)?gi(?:\s+tiep(?:\s+theo)?|\s+bay\s+gio)"
    r"|tiep\s+theo(?:\s+thi)?\s+(?:nen|can|se)?\s*hoc(?:\s+(?:bai(?:\s+hoc)?|phan|chu\s+de|muc|cai|item))?(?:\s+(?:gi|nao))?"
    r"|(?:bai(?:\s+hoc)?|phan|muc)\s+tiep\s+theo\s+(?:la\s+gi|nen\s+hoc|can\s+hoc)"
    r"|goi\s+y\s+(?:(?:cho\s+\w+\s+)?(?:bai(?:\s+hoc)?|phan|lo\s+trinh|topic)\s+tiep(?:\s+theo)?(?:\s+can\s+hoc)?|hoc(?:\s+tiep(?:\s+theo)?)?)"
    r"|dang\s+hoc\s+do|bai\s+(?:nao\s+)?dang\s+hoc\s+do"
    r"|sau\s+bai\s+.*?\s+(?:thi\s+)?(?:nen\s+)?hoc\s+(?:bai\s+)?(?:gi|nao)"
    r")\b"
)
KNOWN_CUE = re.compile(
    r"\b(?:"
    r"(?:dang|da)\s+(?:biet|nam|hoc)(?:\s+duoc)?\s+(?:(?:nhung\s+)?(?:gi|bai\s+nao|bai\s+hoc\s+nao)|nhung\s+bai)"
    r"|da\s+(?:hoan\s+thanh|xong)\s+(?:(?:nhung\s+)?(?:gi|bai\s+nao)|nhung\s+bai)"
    r"|(?:nam|biet|hoc)\s+nhung\s+(?:gi|bai\s+nao|bai\s+hoc\s+nao)"
    r"|da\s+(?:nam|hoc(?:\s+xong)?|hoan\s+thanh)\s+chua"
    r"|tien\s+do\s+(?:hoc(?:\s+tap)?|roadmap|lo\s+trinh|cua\s+(?:toi|minh)|den\s+dau)"
    r")\b"
)
REVIEW_CUE = re.compile(
    r"\b(?:"
    r"on\s+(?:lai|tap|bai)|can\s+on|bai\s+can\s+on|can\s+review|review\s+bai|can\s+nhac\s+on"
    r"|(?:lau\s+(?:roi\s+)?|chua\s+)(?:xem|on|hoc)\s+lai"
    r"|can\s+xem\s+lai|bai\s+can\s+xem\s+lai|nhac\s+bai\s+can\s+on"
    r")\b"
)
# "học gì tiếp theo sau khi tốt nghiệp cấp 3" asks for life advice, not the next lesson: a next-lesson cue counts
# only when the message names a lesson or topic, or has nothing else besides these filler words
LESSON_NOUN = re.compile(r"\b(?:bai|lesson|topic|lo\s+trinh|roadmap|muc|phan|section)\b")
NEXT_FILLER = re.compile(r"\b(?:toi|minh|em|tui|hom\s+nay|bay\s+gio|thi|nhi|vay|a|nhe|nha|di|ban|oi|cho|la)\b|[?.!,]")
# Asking what a lesson says or is, not about the Owner's status: "bài tiếp theo của series này nói về gì"
CONTENT_ASK = re.compile(r"\b(?:noi\s+(?:ve\s+)?gi|noi\s+dung|giai\s+thich|la\s+gi)\b")


def asks_next_lesson(flat: str) -> bool:
    """A "what to learn next" question about the roadmap's lessons (query b), on folded text."""
    m = NEXT_CUE.search(flat)
    if m is None:
        return False
    return bool(LESSON_NOUN.search(flat)) or not NEXT_FILLER.sub(" ", flat[:m.start()] + " " + flat[m.end():]).strip()


# Roadmap structure questions: counts, positions, topic and section lists (CATALOG). Folded.
COUNTING_CUE = re.compile(
    r"\b(?:co\s+bao\s+nhieu|bao\s+nhieu\s+bai|may\s+bai|co\s+may|tong\s+so\s+bai|dem\s+so\s+bai|may\s+topic"
    r"|bao\s+nhieu\s+topic|may\s+muc|bao\s+nhieu\s+muc)\b"
)
POSITION_CUE = re.compile(
    r"\b(?:nam\s+o\s+dau|o\s+dau|thuoc\s+topic\s+nao|thuoc\s+section\s+nao|o\s+vi\s+tri\s+nao|nam\s+o\s+muc\s+nao"
    r"|nam\s+o\s+phan\s+nao|nam\s+o\s+topic\s+nao|nam\s+o\s+section\s+nao)\b"
)
HIERARCHY_CUE = re.compile(
    r"\b(?:co\s+nhung\s+topic\s+nao|gom\s+nhung\s+gi|nhung\s+topic\s+nao|gom\s+nhung\s+phan\s+nao"
    r"|gom\s+nhung\s+muc\s+nao|cau\s+truc\s+(?:lo\s+trinh|cac\s+section)"
    r"|which\s+(?:sections?|topics?|lessons?)\s+(?:are|is)\s+(?:in|included|under|there))\b"
)
# "tìm giúp mấy bài về JWT" counts nothing: the search row decides it
SEARCH_VERB = re.compile(r"\b(?:tim|kiem|tra\s+cuu|cho\s+xin)\b")
CATALOG_CONTAINER = re.compile(r"\b(?:topics?|sections?|muc|layers?|lo\s+trinh|roadmaps?)\b")
# No bare "xem": "xem bài Docker trong topic DevOps nói gì" is a content question
LIST_VERBS = re.compile(r"\b(?:danh\s+sach|liet\s+ke|list|show\s+me|cho\s+(?:\w+\s+)?xem|hien\s+thi)\b")
# "topic X có những mục nào", "các mục của topic X", "liệt kê mục". "mục RAG có những bài gì" is a search.
LIST_SECTIONS = re.compile(
    r"\bco\s+(?:nhung\s+|cac\s+)?(?:muc|section)s?\s+(?:nao|gi)\b"
    r"|\b(?:liet\s+ke|danh\s+sach|xem)\s+(?:cac\s+|nhung\s+)?(?:muc|section)s?\b"
    r"|\b(?:cac|nhung)\s+(?:muc|section)s?\s+(?:cua|trong)\b"
)

# Change verbs, folded. "gỡ" is left out: folded it becomes "go", an English word
CUD_VERB_WORDS = [
    "tạo", "thêm", "xóa", "xoá", "bỏ bớt", "gỡ bỏ", "sửa", "đổi tên", "cập nhật", "hủy", "huỷ", "chuyển", "di chuyển",
    "create", "add", "delete", "remove", "update", "rename", "make", "new", "move",
    # D1: "điều chỉnh" only when paired with a roadmap noun to avoid trapping questions like "điều chỉnh learning rate là gì"
    "điều chỉnh topic", "điều chỉnh bài", "điều chỉnh bài học", "điều chỉnh mục",
    "điều chỉnh layer", "điều chỉnh section", "điều chỉnh lộ trình", "điều chỉnh chủ đề",
]
CUD_VERBS = [fold(v) for v in CUD_VERB_WORDS]
# P8: a change whose content is a vague noun ("tạo thông tin cho topic", "thêm nội dung", "bổ sung info") names no
# kind of entity: a layer, a lesson or a group must be named. Asked back, never guessed.
# "dữ liệu" and "data" are left out: "chuyển dữ liệu từ Pinecone sang pgvector" is a question about a system.
_VAGUE_VERBS = "|".join(re.escape(v) for v in CUD_VERB_WORDS + ["bổ sung"])
_VAGUE_VERBS_FOLDED = "|".join(re.escape(fold(v)) for v in CUD_VERB_WORDS + ["bổ sung"])
VAGUE_CONTENT = re.compile(
    rf"\b(?:{_VAGUE_VERBS})\s+(?:một\s+|vài\s+|thêm\s+)?(?:thông\s+tin|nội\s+dung|info|content)\b",
    re.IGNORECASE,
)
VAGUE_CONTENT_FOLDED = re.compile(
    rf"\b(?:{_VAGUE_VERBS_FOLDED})\s+(?:mot\s+|vai\s+|them\s+)?(?:thong\s+tin|noi\s+dung|info|content)\b"
)
# P8 (session): "topic vừa tạo", "topic đó" name a topic from the conversation; with no topic open, ask which one
TOPIC_REFERENCE = re.compile(r"\btopic\s+(?:vừa\s+tạo|mới\s+tạo|vừa\s+thêm|đó|này|mới)\b")
TOPIC_REFERENCE_FOLDED = re.compile(r"\btopic\s+(?:vua\s+tao|moi\s+tao|vua\s+them|do|nay|moi)\b")
# P8: a topic's description cannot be changed after it is created (only at create); the update is not offered
DESCRIPTION_UPDATE = re.compile(r"\b(?:sửa|cập\s+nhật|đổi|thay\s+đổi|bổ\s+sung|thêm)\s+(?:mô\s+tả|description)\b", re.IGNORECASE)
DESCRIPTION_UPDATE_FOLDED = re.compile(r"\b(?:sua|cap\s+nhat|doi|thay\s+doi|bo\s+sung|them)\s+(?:mo\s+ta|description)\b")

# The verbs that ask for each kind of change, folded. An extracted change must be asked for by one of its
# own verbs: a preview never shows a delete for "khỏi tạo topic X" (write_gate.gate_action).
ACTION_VERBS = {
    "create": ("tao", "them", "add", "create", "make", "new", "lap"),
    "update": ("sua", "doi", "cap nhat", "update", "rename", "chuyen", "di chuyen", "move", "edit", "dieu chinh"),
    "delete": ("xoa", "bo bot", "go bo", "huy", "delete", "remove"),
}
# A change verb right before a roadmap noun: "tạo lộ trình Docker từ đầu" creates a topic, it is not a plan request
CREATE_ROADMAP = re.compile(
    rf"\b(?:{'|'.join(re.escape(v) for v in CUD_VERBS)})\s+(?:(?:a|an|new|mot|cai)\s+)?(?:lo\s+trinh|roadmap|topic|chu\s+de)\b"
)
_VERBS_OR = "|".join(re.escape(v) for v in CUD_VERBS)
# A command opens with its verb, optionally after a polite opener ("bạn ơi xóa ...")
IMPERATIVE_START = re.compile(rf"^(?:(?:ban\s+oi|vui\s+long|nho\s+ban|ho\s+minh|giup\s+minh)\s+)?(?:{_VERBS_OR})\b")

# In a command, the object's name: everything after "tên là" and anything quoted
NAMED_PART = re.compile(r"\b(?:tên\s+là|có\s+tên|với\s+tên|named|called)\s+.*$|[\"“'‘`][^\"”'’`]*[\"”'’`]")
# A question word that ends a command: "tạo topic như thế nào", "thêm bài được không"
END_QUESTION = re.compile(
    r"\b(?:gì|nào|đâu|sao|thế\s+nào|bao\s+nhiêu|không|ko|k|chưa)\s*[?!.]*$", re.IGNORECASE
)
END_YES_NO = re.compile(r"\b(?:không|ko|k|chứ)\s*[?!.]*$", re.IGNORECASE)
# English requests asked as a question ("can you add…", "could you please delete…"), on the folded text
EN_POLITE_REQUEST = re.compile(
    r"^(?:(?:hi|hey|hello)[\s,!]+)?(?:can|could|would|will)\s+you\s+(?:please\s+)?(?:add|create|delete|remove|update|rename|move|make)\b"
    r"|^please\s+(?:add|create|delete|remove|update|rename|move|make)\b"
)
REQUEST_CUE = re.compile(r"\b(?:có\s+thể|giúp|nhờ|làm\s+ơn|được)\b", re.IGNORECASE)
# "chưa thì thêm vào", "nếu chưa có ... thì tạo", "chưa có bài X thì thêm": a change that depends on a check (folded)
CONDITIONAL_REQUEST = re.compile(
    r"\b(?:chua|khong)\s+(?:co\s+)?thi\b|\bneu\s+(?:chua|khong)\b|\b(?:chua|khong)\s+co\b.*\bthi\b"
)

# Unaccented input ("tao topic nhu the nao") is read with folded twins of the accented cues. They apply only when
# the whole message has no diacritics: folded, "đầu" (front) reads as "đâu" (where) and "não" as "nào" (which).
HOW_TO_FOLDED = re.compile(
    r"^(?:cho\s+(?:toi|minh)\s+hoi\s+)?(?:cach|cac\s+buoc|quy\s+trinh|huong\s+dan)\s"
    r"|\b(?:cach\s+de|lam\s+the\s+nao|nhu\s+the\s+nao|the\s+nao|lam\s+sao|ra\s+sao)\b"
    r"|\bhow\s+(?:do|can|should)\s+(?:i|we|you)\b|\bhow\s+to\b"
)
END_QUESTION_FOLDED = re.compile(r"\b(?:gi|sao|the\s+nao|bao\s+nhieu|khong|ko|k|chua)\s*[?!.]*$")
END_YES_NO_FOLDED = re.compile(r"\b(?:khong|ko|k|chu)\s*[?!.]*$")
REQUEST_CUE_FOLDED = re.compile(r"\b(?:co\s+the|giup|nho|lam\s+on|duoc)\b")

# Normalization: removed before the message is read. A greeting or thanks still counts (read on the original),
# and a message made only of these is kept as it is.
LEADING_GREETING = re.compile(
    r"^\s*(?:(?:hi|hello|hey|alo|xin\s+chào|xin\s+chao)(?:\s+(?:cbot|abot))?|chào(?:\s+(?:bạn|cbot|abot))?|chao(?:\s+(?:ban|cbot|abot))?)\b[\s,!.]*"
)
LEADING_FILLER = re.compile(r"^\s*(?:ê\s+bạn\s+ơi|e\s+ban\s+oi|pls|please|plz)\b[\s,]*")
# Trailing particles, thanks and emoji. "a" is left out of the unaccented list: it is also a name ("topic A").
# Only emoji are stripped as symbols, so names like "C++" or "C#" keep their ending.
_EMOJI = "[☀-➿\U0001f000-\U0001faff️‍]"
TRAILING_FILLER = re.compile(rf"(?:[\s,]+(?:nhé|nha|ạ|nhỉ|thanks|thank\s+you|thx|pls|please)\b|\s*{_EMOJI}+)+[\s.!]*$")
TRAILING_FILLER_FOLDED = re.compile(rf"(?:[\s,]+(?:nhe|nha|nhi|thanks|thank\s+you|thx|pls|please)\b|\s*{_EMOJI}+)+[\s.!]*$")
# "Việc cần làm: …", "Câu hỏi: …": a short label without a roadmap object, before the request itself
LABEL = re.compile(r"^\s*([^:\n]{1,30}):\s*(?=\S)")

# Write blockers: the message names a change but does not ask for one. Written accented; folded twins are built
# below for unaccented input. A blocked change is never written (write policy: deny). A declined change
# ("đừng xóa bài X", "bỏ ý định xóa bài X") is read by clause in polarity.py, not by a pattern here.
_VERBS_ACC = "|".join(re.escape(v) for v in CUD_VERB_WORDS)
WRITE_BLOCKER_PATTERNS = {
    # "nếu xóa topic X thì …", "lỡ xóa nhầm bài Y thì …": the change sits inside the "if" part
    "hypothetical": rf"\b(?:nếu|lỡ|giả\s+sử|khi)\b(?:\s+\w+){{0,3}}\s+(?:{_VERBS_ACC})\b.*\bthì\b",
    # "hôm qua tôi đã tạo topic X", "tôi vừa thêm bài Y rồi", "ai đã xóa bài Z"
    "past_report": rf"\b(?:đã|vừa|mới|hôm\s+qua)\b(?:\s+\w+){{0,2}}\s+(?:{_VERBS_ACC})\b|\bai\s+đã\b"
                   rf"|(?:{_VERBS_ACC})\b.*\brồi\s*$",
}
# Capability questions without a specific entity ("có thể edit được k", "có thể xóa được không",
# "có thể edit bài học được không"): answered with the help card / capability reply.
CAPABILITY_NO_OBJECT = (
    r"(?<!\bbạn\s)(?<!\bban\s)\b(?:có\s+thể|được\s+phép)\s+"
    r"(?:sửa|xoá|xóa|thêm|tạo|đổi\s+tên|điều\s+chỉnh|edit)\b"
    r"(?:\s+(?:một\s+|các\s+)?(?:bài(?:\s+học)?|topic|mục|layer|section|lộ\s+trình|chủ\s+đề)(?:\s+(?:mới|khác))?)?"
    r"(?:\s+được)?\s+(?:không|ko|k)\s*[?!.]*$"
)
CAPABILITY_NO_OBJECT_FOLDED = (
    r"(?<!\bban\s)\b(?:co\s+the|duoc\s+phep)\s+"
    r"(?:sua|xoa|them|tao|doi\s+ten|dieu\s+chinh|edit)\b"
    r"(?:\s+(?:mot\s+|cac\s+)?(?:bai(?:\s+hoc)?|topic|muc|layer|section|lo\s+trinh|chu\s+de)(?:\s+(?:moi|khac))?)?"
    r"(?:\s+duoc)?\s+(?:khong|ko|k)\s*[?!.]*$"
)

# Questions about command syntax ("cú pháp tạo topic", "lệnh xóa bài là gì") or assistant capability:
SYNTAX_QUESTION = re.compile(
    rf"\b(?:cú\s+pháp|lệnh\s+\w+(?:\s+\w+)?\s+là\s+gì|có\s+giới\s+hạn)\b|{CAPABILITY_NO_OBJECT}",
    re.IGNORECASE,
)
SYNTAX_QUESTION_FOLDED = re.compile(
    rf"\b(?:cu\s+phap|lenh\s+\w+(?:\s+\w+)?\s+la\s+gi|co\s+gioi\s+han)\b|{CAPABILITY_NO_OBJECT_FOLDED}",
    re.IGNORECASE,
)
WRITE_BLOCKERS = {name: re.compile(p, re.IGNORECASE) for name, p in WRITE_BLOCKER_PATTERNS.items()}
# Folded twins. fold() lowercases, so these patterns use only lowercase escapes (\b \s \w), never \S or \W
WRITE_BLOCKERS_FOLDED = {name: re.compile(fold(p)) for name, p in WRITE_BLOCKER_PATTERNS.items()}

# ── 3. Decision table ───────────────────────────────────────────────────────


@dataclass(frozen=True)
class Row:
    """One routing rule. Empty act / target / needs match anything; the first matching row decides.

    intent None leaves the message undecided: the LLM router reads it, and `write` still binds the result.
    """

    name: str
    intent: Optional[IntentType]
    confidence: float
    act: Optional[SpeechAct | tuple[SpeechAct, ...]] = None
    target: Optional[Target] = None
    # a cue the message must also have: search_word | known_title | opens_with_greeting | write_blocker |
    # lesson_status_cue | catalog_list | catalog_cue (read in intent_router._matches)
    needs: Optional[str] = None
    write: str = "none"          # see section 4
    # Which downstream answers a KNOWLEDGE_QUERY row; empty for every other intent
    sub_intent: Optional[KnowledgeSubIntent] = None


DECISION_TABLE: tuple[Row, ...] = (
    Row("plan", IntentType.PLAN_GOAL, 0.98, act=SpeechAct.PLAN),
    Row("off_topic", IntentType.OUT_OF_SCOPE, 0.90, target=Target.OFF_TOPIC),
    # Greetings, the user's own details and questions about the assistant are answered from the conversation
    Row("greeting", IntentType.CHITCHAT, 0.95, act=SpeechAct.GREETING),
    Row("recall", IntentType.CHITCHAT, 0.90, act=SpeechAct.RECALL),
    # The Owner's lesson status (ADR-0010), before about_assistant: "gợi ý bài tiếp theo trong topic Docker" reads as
    # a question about the assistant. No act: "tiến độ học tập của tôi đến đâu rồi" reads as a statement.
    Row("lesson_status_query", IntentType.KNOWLEDGE_QUERY, 0.92, needs="lesson_status_cue",
        sub_intent=KnowledgeSubIntent.LESSON_STATUS),
    Row("about_assistant", IntentType.CHITCHAT, 0.90, target=Target.ASSISTANT),
    # Names a change without asking for one ("đừng xóa…", "lỡ xóa nhầm… thì…", "đã tạo…"): never written,
    # whatever the LLM router later says
    Row("blocked_change", None, 0.0, act=(SpeechAct.COMMAND, SpeechAct.REQUEST), needs="write_blocker", write="deny"),
    # A change asked politely or on a condition runs only after the user confirms the preview
    Row("change_request", IntentType.ROADMAP_CUD, 0.85, act=SpeechAct.REQUEST, write="confirm"),
    # A verb needs an object from the roadmap: "xóa nó đi" or "Xóa." alone is not a change request
    Row("change_command", IntentType.ROADMAP_CUD, 0.95, act=SpeechAct.COMMAND, target=Target.ROADMAP, write="allow"),
    # Roadmap structure, ahead of search_word: "danh sách bài trong layer Docker" holds the search word "danh sách"
    Row("catalog_list_query", IntentType.KNOWLEDGE_QUERY, 0.92, act=(SpeechAct.QUESTION, SpeechAct.REQUEST),
        needs="catalog_list", sub_intent=KnowledgeSubIntent.CATALOG),
    # "topic này có mấy bài", "bài Docker nằm ở đâu": counts and positions, answered from the catalog
    Row("roadmap_catalog_query", IntentType.KNOWLEDGE_QUERY, 0.90, act=SpeechAct.QUESTION, target=Target.ROADMAP,
        needs="catalog_cue", sub_intent=KnowledgeSubIntent.CATALOG),
    # A search word ("là gì", "tìm") is a search by itself; a weak question marker ("?", trailing "k") also
    # needs roadmap content or a known lesson title, else the message goes to the LLM router
    Row("search_word", IntentType.KNOWLEDGE_QUERY, 0.90, act=SpeechAct.QUESTION, needs="search_word",
        sub_intent=KnowledgeSubIntent.SEARCH),
    # "lộ trình nào phù hợp cho người mới", "nên học FE hay BE trước": which to choose is advice, not a lookup
    Row("advice_question", None, 0.0, act=SpeechAct.QUESTION, needs="advice"),
    # What is left of a question about the roadmap: lesson content, "nếu xóa topic AI thì có mất bài không", "ai đã xóa bài X"
    Row("roadmap_content_query", IntentType.KNOWLEDGE_QUERY, 0.90, act=SpeechAct.QUESTION, target=Target.ROADMAP,
        sub_intent=KnowledgeSubIntent.SEARCH),
    Row("known_title_question", IntentType.KNOWLEDGE_QUERY, 0.90, act=SpeechAct.QUESTION, needs="known_title",
        sub_intent=KnowledgeSubIntent.SEARCH),
    # "cách tạo topic trong Kafka", "mạng nơ-ron dùng thế nào": a how-to about no roadmap object is a lesson question
    Row("how_to_question", IntentType.KNOWLEDGE_QUERY, 0.85, act=SpeechAct.QUESTION, target=Target.NONE, needs="how_to",
        sub_intent=KnowledgeSubIntent.SEARCH),
    # "cho mình xem lại toàn bộ cấu trúc các layer": seeing roadmap content, not changing it
    Row("show_request", IntentType.KNOWLEDGE_QUERY, 0.85, target=Target.ROADMAP, needs="show_request",
        sub_intent=KnowledgeSubIntent.CATALOG),
    Row("greeting_opener", IntentType.CHITCHAT, 0.95, needs="opens_with_greeting"),
)

# ── 4. Write policy ─────────────────────────────────────────────────────────
# Every path to the database goes through write_gate.py, which returns one of:
WRITE_NONE = "none"        # not a change
WRITE_ALLOW = "allow"      # the change runs
WRITE_CONFIRM = "confirm"  # a preview card first; runs on "ok"
WRITE_DENY = "deny"        # never runs; the user gets a reply saying why

# A change only the LLM router chose (no heuristic row) needs this confidence, plus a change verb and an object
CUD_MIN_CONFIDENCE = 0.8

# ── 5. LLM router examples and clause split ────────────────────────────────

# Messages the LLM router gets wrong without an example: questions without "?" are never changes.
ROUTER_EXAMPLES = [
    ("có thể thao tác gì ở dự án này", "CHITCHAT"),
    ("topic AI có mấy bài", "KNOWLEDGE_QUERY"),
    ("Docker Compose dùng để làm gì", "KNOWLEDGE_QUERY"),
    ("Kafka", "KNOWLEDGE_QUERY"),
    ("Redis Streams", "KNOWLEDGE_QUERY"),
    ("tạo topic Machine Learning", "ROADMAP_CUD"),
    ("xóa nó đi (sau khi vừa nói về bài Kafka)", "ROADMAP_CUD"),
    ("lập kế hoạch học backend trong 3 tháng", "PLAN_GOAL"),
    ("giá vàng hôm nay", "OUT_OF_SCOPE"),
    ("abc xyz", "UNCLEAR"),
    # The topic decides, not the question frame (router/scope.py). None of these is in the scope eval set.
    ("bạn có biết thông tin về embedding model không", "KNOWLEDGE_QUERY"),
    ("bạn có biết thông tin về Stable Diffusion không", "KNOWLEDGE_QUERY"),
    ("bạn có biết thông tin về Zoom k", "OUT_OF_SCOPE"),
    ("cho mình hỏi về thủ tục làm hộ chiếu", "OUT_OF_SCOPE"),
    ("text-to-speech hoạt động thế nào", "KNOWLEDGE_QUERY"),
    ("cách dùng Google Maps", "OUT_OF_SCOPE"),
]

# Clause joiners used to spot several requests in one message ("tìm bài A rồi tạo topic B").
# - A continuation ("…, nếu không thì tạo …", "…, chưa thì thêm vào") stays with the clause before it: the change
#   depends on that check, so it is one conditional request, not two steps.
# - "và" / "and" / "rồi" split only before a verb: "bài về Docker và Kafka" is one search, "tôi đã thêm bài X rồi"
#   ends a sentence.
_CLAUSE_VERBS = "|".join(
    re.escape(v) for v in sorted({*CUD_VERB_WORDS, *CUD_VERBS, "tìm", "tim", "liệt kê", "liet ke", "tra cứu",
                                  "tra cuu", "xem", "giải thích", "giai thich", "list", "find", "search"}, key=len, reverse=True)
)
MIXED_INTENT_SPLIT = re.compile(
    rf"\s*(?:[;\n]|,(?!\s*(?:chưa|chua|không|khong|nếu\s+(?:chưa|không)|neu\s+(?:chua|khong))\b)"
    rf"|\b(?:rồi|roi|và|va|and|then)\s+(?=(?:{_CLAUSE_VERBS})\b)|\bsau\s+(?:đó|do)\b|\bà\s+mà\b)\s*",
    re.IGNORECASE,
)
# Rows whose clause is not a request of its own: a greeting or thanks around another request does not make two
COMMENTARY_ROWS = frozenset({"greeting", "greeting_opener", "recall"})
