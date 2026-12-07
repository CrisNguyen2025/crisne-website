from __future__ import annotations

import uuid
import pytest

from rag_service.auth import OWNER_ONLY_MESSAGE, set_actor
from rag_service.core.augmentation import history as history_mod
from rag_service.core.augmentation.context import GenerationRequest, build_prompt
from rag_service.core.augmentation.documents import ContextDocument
from rag_service.core.generation.delivery import record_turn
from rag_service.core.generation.grounding import FAIL_PATTERNS, check_grounding
from rag_service.core.generation.guardrails import ClaimStreamFilter
from rag_service.core.generation.pipeline import GenerationPipeline, _filter_stream_delta, _flush_stream_tail
from rag_service.core.retrieval.transform import split_compound_parts
from rag_service.domains.roadmap.agent import NextGenRoadmapAgent
from rag_service.domains.roadmap.profile import PROFILE
from rag_service.domains.roadmap.quiz_commands import parse_quiz_request
from rag_service.domains.roadmap.retrieval.engine import MiniRagEngine, _is_exclusive_open_lesson_query
from rag_service.domains.roadmap.retrieval.ingestion import KnowledgeDocument
from rag_service.domains.roadmap.retrieval.relevance import names_unknown_topic
from rag_service.domains.roadmap.router.focus import focus_written
from rag_service.domains.roadmap.router.grounding import looks_like_title
from rag_service.domains.roadmap.router.intent_router import IntentRouter
from rag_service.domains.roadmap.router.schemas import IntentType
from rag_service.domains.roadmap.router.understanding import understand
from rag_service.domains.roadmap.sections import asks_current_section


def test_dynamic_history_store_rebinding_propagates_to_record_turn_and_build_prompt(monkeypatch):
    ram = history_mod.InMemoryHistoryStore()
    monkeypatch.setattr(history_mod, "history_store", ram)
    tid = f"t-{uuid.uuid4()}"
    record_turn(tid, " proxy.ts là gì ", " Là tầng chặn request ở Next.js 16. ")
    prompt = build_prompt(GenerationRequest(mode="rag", query="còn DAL thì sao?", thread_id=tid), PROFILE)
    assert "<conversation_history>" in prompt
    assert "proxy.ts là gì" in prompt


def test_claim_stream_filter_preserves_dotted_tech_names_and_passive_facts_across_chunks():
    flt = ClaimStreamFilter(FAIL_PATTERNS)
    tech_text = (
        "Next.js 16 đã cập nhật hành vi cacheLife theo quy tắc ngắn nhất thắng. "
        "Sau khi dự án đã thêm tệp proxy.ts ở thư mục gốc, dữ liệu use cache: remote đã được lưu trên Redis."
    )
    pieces = [flt.feed(tech_text[i : i + 7]) for i in range(0, len(tech_text), 7)]
    pieces.append(flt.flush())
    assert "".join(pieces) == tech_text
    assert flt.dropped == []

    flt2 = ClaimStreamFilter(FAIL_PATTERNS)
    out2 = flt2.feed("Mình vừa thêm bài mới cho bạn. Giải thích hợp lệ ở câu sau. ") + flt2.flush()
    assert "Mình vừa thêm" not in out2
    assert "Giải thích hợp lệ ở câu sau." in out2
    assert len(flt2.dropped) == 1


def test_roadmap_profile_strips_external_markdown_links_and_ignores_numbered_or_colon_bold_headers():
    doc = ContextDocument(id="d1", title="Proxy", body="Nội dung proxy.ts", score=1.0, href="/nextjs/proxy-ts")
    req = GenerationRequest(mode="rag", query="proxy", thread_id="t-link", sources=[(doc, 1.0)])
    setup = GenerationPipeline._build_stream_setup(PROFILE, req)
    clean: list[str] = []
    raw = "Xem chi tiết tại [Proxy Docs](https://nextjs.org/docs/proxy) và [Bài học](/nextjs/proxy-ts). [[d1]]\n<sources>d1</sources>"
    emitted = "".join(_filter_stream_delta(raw[i : i + 12], setup, clean) for i in range(0, len(raw), 12))
    emitted += _flush_stream_tail(
        setup["channel"], setup["cite"], setup["links"], setup["pii"], setup["claims"], setup["tracker"], clean
    )
    assert "https://nextjs.org/docs/proxy" not in emitted
    assert "https://nextjs.org/docs/proxy" in setup["links"].removed

    grounded = check_grounding(
        "**1. Vòng lặp ReAct (Reason + Act)**\n- **Cập nhật phía client**: dùng router.",
        "ReAct router",
        "ReAct là gì",
    )
    assert grounded["ungrounded_terms"] == []


@pytest.mark.asyncio
async def test_capability_question_and_quiz_pre_route_do_not_hijack_technical_queries():
    q = "cho tôi hỏi khi xây dựng tính năng mới trên stack Next.js hiện tại thì quy ước Data Access Layer thế nào?"
    u = understand(q)
    assert not u.asks_usage
    res = await IntentRouter().aclassify(q)
    assert res.intent == IntentType.KNOWLEDGE_QUERY

    assert (
        parse_quiz_request(
            "kiểm tra xem lộ trình Next.js hiện có bài riêng về WebSockets hay Socket.IO chưa"
        )
        is None
    )
    assert parse_quiz_request("quiz 3 câu bài proxy.ts") is not None


@pytest.mark.asyncio
async def test_current_section_lists_lessons_and_visitor_mixed_intent_never_suggests_write(monkeypatch, mock_adapter):
    import rag_service.domains.roadmap.agent as agent_module
    import rag_service.domains.roadmap.retrieval.engine as engine_module

    l1 = KnowledgeDocument(
        id="i1", doc_type="item", title="Dynamic Segments", topic_slug="nextjs",
        topic_title="Next.js", item_slug="dynamic", section="Routing & Proxy", searchable_text="Dynamic",
    )
    l2 = KnowledgeDocument(
        id="i2", doc_type="item", title="Tầng Chặn Request với proxy.ts", topic_slug="nextjs",
        topic_title="Next.js", item_slug="proxy-ts", section="Routing & Proxy", searchable_text="Proxy",
    )
    engine = MiniRagEngine()

    async def fake_ingest():
        return [l1, l2]

    engine._ingestion_worker.ingest_all = fake_ingest
    await engine.sync_live_database()

    q_sec = "section hiện tại gồm những bài nào và bài mình đang mở nằm ở mục nào?"
    assert asks_current_section(q_sec)

    with monkeypatch.context() as m:
        m.setattr(agent_module, "rag_engine", engine)
        m.setattr(engine_module, "rag_engine", engine)
        mock_adapter.get_topic.return_value = None
        set_actor("owner")
        bot = NextGenRoadmapAgent(llm_model=None)
        sec_events = [
            ev
            async for ev in bot.astream_events(
                {"messages": [{"role": "user", "content": q_sec}], "context": {"roadmapSlug": "nextjs", "itemId": "i2"}, "fast": True},
                config={"configurable": {"thread_id": f"sec-{uuid.uuid4()}"}},
            )
        ]
        sec_reply = "".join(e.get("delta", "") for e in sec_events if e.get("type") == "token")
        assert "Routing & Proxy" in sec_reply
        assert "Dynamic Segments" in sec_reply
        assert "Tầng Chặn Request với proxy.ts" in sec_reply

        set_actor("visitor")
        mix_events = [
            ev
            async for ev in bot.astream_events(
                {
                    "messages": [{"role": "user", "content": "giải thích proxy.ts, rồi thêm bài Pages Router vào topic Next.js"}],
                    "fast": True,
                },
                config={"configurable": {"thread_id": f"vis-{uuid.uuid4()}"}},
            )
        ]
        mix_reply = "".join(e.get("delta", "") for e in mix_events if e.get("type") == "token")
        assert OWNER_ONLY_MESSAGE in mix_reply
        assert "```text\nthêm bài" not in mix_reply
        help_text = await bot._help_reply()
        assert "Thêm mới" not in help_text and "Xóa" not in help_text


def test_unknown_topic_umbrella_terms_focus_trimming_open_lesson_fast_path_and_list_split():
    assert names_unknown_topic(
        "cơ chế Islands Architecture trong Astro hoạt động như thế nào?",
        {"astra", "architecture", "nextjs", "proxy"},
    )
    focus = focus_written("cơ chế Islands Architecture trong Astro hoạt động như thế nào?")
    assert focus == "Islands Architecture trong Astro"
    assert looks_like_title(focus)

    assert names_unknown_topic(
        "hướng dẫn fine-tuning LLM bằng QLoRA và lượng tử hóa AWQ trên GPU đơn",
        {"llm", "fine", "tuning", "gpu", "agent", "evaluation"},
    )

    parts = split_compound_parts(
        "cho mình hỏi các bài proxy.ts, Cache Components ('use cache') và Route Handlers (after()) trong lộ trình Next.js được tổng hợp từ nguồn nào?"
    )
    assert parts == ("proxy.ts", "Cache Components ('use cache')", "Route Handlers (after())")

    proxy_doc = KnowledgeDocument(
        id="i-proxy", doc_type="item", title="Tầng Chặn Request với proxy.ts",
        topic_slug="nextjs", topic_title="Next.js", item_slug="proxy-ts",
        description="Bảo mật proxy.ts", content_text="Lưu ý bảo mật và giới hạn runtime của proxy.ts.",
        searchable_text="proxy.ts bảo mật",
    )
    assert _is_exclusive_open_lesson_query(
        "tóm tắt các lưu ý bảo mật và giới hạn quan trọng của bài này",
        proxy_doc,
    )
