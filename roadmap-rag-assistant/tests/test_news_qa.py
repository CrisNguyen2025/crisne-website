from __future__ import annotations

from types import SimpleNamespace

import pytest

from rag_service.api.schemas import AskNewsContextRequest
from rag_service.domains.roadmap import news_qa


class _FakeDoc:
    def __init__(self, doc_type: str, doc_id: str, title: str, topic_slug: str, content: str):
        self.doc_type = doc_type
        self.id = doc_id
        self.item_slug = doc_id
        self.title = title
        self.topic_slug = topic_slug
        self.topic_title = "AI Systems"
        self.section = "Agents"
        self.content = content


class _FakeEngine:
    def __init__(self, matches):
        self._matches = matches

    async def search_live_knowledge(self, query: str, limit: int = 8):
        return self._matches


async def test_answer_news_question_grounds_answer_and_returns_related_lessons(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    captured = {}

    async def fake_ainvoke(llm, prompt):
        captured["system"] = prompt.system_text
        captured["prompt_id"] = prompt.prompt_id
        captured["user"] = prompt.user_text
        return SimpleNamespace(content="Bài tin bổ sung cơ chế prompt caching mới cho Next.js RAG.", usage_metadata={})

    monkeypatch.setattr(news_qa, "ainvoke_prompt", fake_ainvoke)
    engine = _FakeEngine(
        [
            (_FakeDoc("item", "lesson-1", "Prompt Caching Basics", "ai-systems", "Caching reduces token latency."), 0.91),
            (_FakeDoc("topic", "ai-systems", "AI Systems", "ai-systems", "Topic doc"), 0.8),
        ]
    )

    req = AskNewsContextRequest(
        title="Anthropic Prompt Caching Update",
        domain="anthropic.com",
        tldr="New 1-hour cache TTL option.",
        takeaways=["Reduces cost by 90% on repeated system prompts."],
        question="Tin này liên quan gì tới roadmap của tôi?",
    )
    res = await news_qa.answer_news_question(req, llm=object(), engine=engine)

    assert "Bạn là Cbot, trợ lý học tập kỹ thuật cá nhân trên hệ thống CGent." in captured["system"]
    assert captured["prompt_id"] == "abot-news-qa"
    assert "Prompt Caching Basics" in captured["user"]
    assert "prompt caching" in res.answer.lower()
    assert len(res.related_lessons) == 1
    assert res.related_lessons[0].lesson_id == "lesson-1"


async def test_answer_news_question_handles_empty_store(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_ainvoke(llm, prompt):
        return SimpleNamespace(content="Chưa có bài học trùng chủ đề trong K-Hub.", usage_metadata={})

    class _FailingEngine:
        async def search_live_knowledge(self, query: str, limit: int = 8):
            raise RuntimeError("index unavailable")

    monkeypatch.setattr(news_qa, "ainvoke_prompt", fake_ainvoke)
    req = AskNewsContextRequest(title="New SDK", question="Tóm gọn ý nghĩa?")
    res = await news_qa.answer_news_question(req, llm=object(), engine=_FailingEngine())

    assert res.related_lessons == []
    assert "Chưa có bài học" in res.answer


async def test_answer_news_question_empty_llm_fallback_names_cbot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_ainvoke(llm, prompt):
        return SimpleNamespace(content="   ", usage_metadata={})

    monkeypatch.setattr(news_qa, "ainvoke_prompt", fake_ainvoke)
    req = AskNewsContextRequest(title="New SDK", question="Tóm gọn ý nghĩa?")
    res = await news_qa.answer_news_question(req, llm=object(), engine=_FakeEngine([]))

    assert res.answer == "Chưa tổng hợp được câu trả lời từ Cbot."
