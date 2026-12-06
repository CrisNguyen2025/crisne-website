"""A leading greeting must not turn a chitchat message into a knowledge search."""

from __future__ import annotations

import pytest

from rag_service.domains.roadmap.router.intent_router import IntentRouter
from rag_service.domains.roadmap.router.schemas import IntentType

router = IntentRouter(None)


@pytest.mark.parametrize(
    "text,intent",
    [
        ("Xin chào, bạn là ai?", IntentType.CHITCHAT),
        ("bạn là ai?", IntentType.CHITCHAT),
        ("Cbot là ai?", IntentType.CHITCHAT),
        ("xin chào", IntentType.CHITCHAT),
        ("chào Cbot", IntentType.CHITCHAT),
        ("hi Cbot!", IntentType.CHITCHAT),
        ("hi Abot!", IntentType.CHITCHAT),
        ("hello, bạn tên gì?", IntentType.CHITCHAT),
        # A greeting in front of a real request keeps the request's intent
        ("Xin chào, Hybrid Search là gì?", IntentType.KNOWLEDGE_QUERY),
        ("Chào Cbot, Hybrid Search là gì?", IntentType.KNOWLEDGE_QUERY),
        ("Chào, tạo topic Docker", IntentType.ROADMAP_CUD),
        ("Chào Cbot, tạo topic Docker", IntentType.ROADMAP_CUD),
        # Bilingual how-to questions about OwnerMemory route to KNOWLEDGE_QUERY
        ("bộ nhớ Abot hoạt động như thế nào?", IntentType.KNOWLEDGE_QUERY),
        ("bộ nhớ Cbot hoạt động như thế nào?", IntentType.KNOWLEDGE_QUERY),
    ],
)
def test_greeting_prefix(text, intent):
    assert router.classify_heuristics(text).intent == intent


def test_cbot_persona_and_user_visible_replies_updated_while_keeping_langfuse_ids():
    import asyncio

    from rag_service.agent import NextGenRoadmapAgent
    from rag_service.domains.roadmap.profile import PROFILE
    from rag_service.domains.roadmap.router.focus import focus_of
    from rag_service.domains.roadmap.router.grounding import UPDATE_NOT_SUPPORTED_REPLY
    from rag_service.domains.roadmap.router.vietnamese import clean_conversational_fillers
    from rag_service.webmcp_planner import WEBMCP_WRITE_REDIRECT_REPLY

    assert "Cbot" in PROFILE.persona_chitchat and "Abot" not in PROFILE.persona_chitchat
    assert "Cbot" in PROFILE.rules_chitchat and "Abot" not in PROFILE.rules_chitchat
    assert PROFILE.prompt_ids == {"rag": "abot-rag", "chitchat": "abot-chitchat"}

    greeting = asyncio.run(NextGenRoadmapAgent._greeting_reply(None))
    assert "Xin chào! Tôi là **Cbot**" in greeting and "Abot" not in greeting
    assert "Cbot chưa sửa được topic" in UPDATE_NOT_SUPPORTED_REPLY and "Abot" not in UPDATE_NOT_SUPPORTED_REPLY
    assert "Cbot" in WEBMCP_WRITE_REDIRECT_REPLY and "Abot" not in WEBMCP_WRITE_REDIRECT_REPLY

    assert focus_of("ê Cbot ơi, cho mình hỏi về Hybrid Search") == "hybrid search"
    assert clean_conversational_fillers("Cbot ơi tạo topic Docker giúp mình") == "tạo topic Docker"
