from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

from news_worker import summarizer
from news_worker.config import Settings
from news_worker.schemas import ClaimedJob, NewsSummaryOutput


def make_job() -> ClaimedJob:
    return ClaimedJob(
        jobId="job-sum-1",
        newsItemId="news-sum-1",
        sourceUrl="https://github.com/vercel/next.js",
        canonicalUrl="https://github.com/vercel/next.js",
        domain="github.com",
        platform="article",
        origin="manual",
        forceDeep=False,
        attempts=1,
    )


async def test_gemini_summarizer_returns_validated_json_without_tools(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    expected = NewsSummaryOutput(
        title="Next.js cập nhật mới",
        tldr="Bản phát hành cải thiện hiệu năng build và trải nghiệm phát triển ứng dụng React.",
        takeaways=["Build nhanh hơn với Turbopack.", "Ổn định App Router."],
        tags=["NextJS", "React"],
        language="en",
    )

    generate_mock = MagicMock(return_value=SimpleNamespace(parsed=expected, text=""))
    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=generate_mock))
    monkeypatch.setattr(summarizer.genai, "Client", lambda api_key: fake_client)

    settings = Settings(gemini_api_key="test-gemini", groq_api_key="")
    result = await summarizer.summarize_content(make_job(), "Some long article text.", settings)

    assert result.title == "Next.js cập nhật mới"
    assert result.tags == ["nextjs", "react"]

    call_kwargs = generate_mock.call_args.kwargs
    config = call_kwargs["config"]
    assert config.response_mime_type == "application/json"
    assert getattr(config, "tools", None) in (None, [])


async def test_falls_back_to_groq_without_tools_when_gemini_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    failing_client = SimpleNamespace(
        models=SimpleNamespace(
            generate_content=MagicMock(side_effect=RuntimeError("Gemini 429 quota"))
        )
    )
    monkeypatch.setattr(summarizer.genai, "Client", lambda api_key: failing_client)

    groq_json = (
        '{"title": "Tóm tắt từ Groq", '
        '"tldr": "Groq fallback xử lý JSON có cấu trúc khi Gemini hết quota tạm thời.", '
        '"takeaways": ["Không dùng agent hay tool gọi ngoài."], '
        '"tags": ["ai", "groq"], '
        '"language": "vi"}'
    )
    groq_create = MagicMock(
        return_value=SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=groq_json))]
        )
    )
    fake_groq = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=groq_create)))
    monkeypatch.setattr(summarizer, "Groq", lambda api_key: fake_groq)

    settings = Settings(gemini_api_key="test-gemini", groq_api_key="test-groq")
    result = await summarizer.summarize_content(make_job(), "Fallback text", settings)

    assert result.title == "Tóm tắt từ Groq"
    assert result.language == "vi"
    assert "tools" not in groq_create.call_args.kwargs
    assert groq_create.call_args.kwargs["response_format"] == {"type": "json_object"}


async def test_rejects_invalid_json_schema_from_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    invalid_json = '{"title": "No", "tldr": "short", "takeaways": [], "tags": [], "language": "fr"}'
    groq_create = MagicMock(
        return_value=SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=invalid_json))]
        )
    )
    fake_groq = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=groq_create)))
    monkeypatch.setattr(summarizer, "Groq", lambda api_key: fake_groq)

    settings = Settings(gemini_api_key="", groq_api_key="test-groq")
    with pytest.raises(ValidationError):
        await summarizer.summarize_content(make_job(), "Some text", settings)


async def test_rotates_multiple_gemini_keys_and_strips_json_fences(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_keys: list[str] = []
    fenced_json = (
        "```json\n"
        '{"title": "Tổng hợp bản cập nhật mới", '
        '"tldr": "Xoay vòng key Gemini giúp tránh 429 và vẫn parse được JSON.", '
        '"takeaways": ["Giữ nội dung đầu và cuối bài dài."], '
        '"tags": ["ai"], "contentType": "tip", "language": "vi"}\n'
        "```"
    )

    def client_factory(api_key: str):
        seen_keys.append(api_key)
        if api_key == "key-1":
            return SimpleNamespace(
                models=SimpleNamespace(
                    generate_content=MagicMock(side_effect=RuntimeError("429 Resource Exhausted"))
                )
            )
        return SimpleNamespace(
            models=SimpleNamespace(
                generate_content=MagicMock(return_value=SimpleNamespace(parsed=None, text=fenced_json))
            )
        )

    monkeypatch.setattr(summarizer.genai, "Client", client_factory)
    settings = Settings(gemini_api_keys="key-1, key-2", gemini_api_key="", groq_api_key="")
    long_text = ("HEAD " * 3000) + ("MIDDLE " * 2000) + ("TAIL_CONCLUSION " * 300)

    result = await summarizer.summarize_content(make_job(), long_text, settings)

    assert seen_keys == ["key-1", "key-2"]
    assert result.tags == ["tip", "ai"]
    prompt = summarizer._build_user_prompt(make_job(), long_text)
    assert "HEAD" in prompt and "TAIL_CONCLUSION" in prompt


def test_build_user_prompt_cleans_noise_and_adds_platform_hint() -> None:
    yt_job = make_job().model_copy(update={"platform": "youtube", "domain": "youtube.com"})
    raw = (
        "[Music] Prompt caching keeps prefix KV states warm across turns.\n"
        "Sponsored by SponsorCo — use code SAVE20 for 20% off\n"
        "Like and subscribe for more!\n"
    )
    prompt = summarizer._build_user_prompt(yt_job, raw, extraction_method="captions")
    assert "[Music]" not in prompt
    assert "SponsorCo" not in prompt
    assert "Like and subscribe" not in prompt
    assert "Prompt caching keeps prefix KV states warm" in prompt
    assert "Lưu ý nguồn video/short" in prompt


def test_system_prompt_has_no_hard_takeaway_count_cap() -> None:
    prompt_lower = summarizer.SYSTEM_PROMPT.lower()
    assert "tối đa 10" not in prompt_lower
    assert "tối đa 20" not in prompt_lower
    assert "1-3 ý" not in prompt_lower


def test_recruitment_post_keeps_job_details() -> None:
    assert '"tuyen-dung"' in summarizer.SYSTEM_PROMPT
    assert "tin tuyển dụng chèn trong bài về chủ đề khác" in summarizer.SYSTEM_PROMPT
    fb = make_job().model_copy(
        update={
            "platform": "facebook",
            "domain": "facebook.com",
            "canonicalUrl": "https://facebook.com/groups/1/permalink/2",
        }
    )
    name, hint = summarizer.resolve_source_profile(fb, "article")
    assert name == "facebook_post"
    assert "Bài tuyển dụng thì liệt kê đủ mọi kỹ năng" in hint

    summary = NewsSummaryOutput(
        title="Tuyển Senior AI Engineer",
        tldr="Công ty tại Texas tuyển Senior AI Engineer làm remote tại Việt Nam.",
        takeaways=["Kỹ năng bắt buộc: **Python**, **RAG**, **AI Agents**."],
        tags=["ai-engineer", "tin-moi", "rag"],
        language="vi",
        contentType="tuyen-dung",
    )
    assert summary.tags == ["tuyen-dung", "ai-engineer", "rag"]


def test_source_profile_and_preset_instructions() -> None:
    gh_rel = make_job().model_copy(update={"canonicalUrl": "https://github.com/vercel/next.js/releases/tag/v16.0.0"})
    assert summarizer.resolve_source_profile(gh_rel, "article")[0] == "github_release"
    arxiv = make_job().model_copy(update={"domain": "arxiv.org", "canonicalUrl": "https://arxiv.org/abs/2501.00001"})
    assert summarizer.resolve_source_profile(arxiv, "article")[0] == "arxiv_pdf"
    yt = make_job().model_copy(update={"platform": "youtube", "domain": "youtube.com"})
    assert summarizer.resolve_source_profile(yt, "captions")[0] == "short_video"

    deep_job = make_job().model_copy(update={"preset": "deep_technical"})
    prompt = summarizer._build_user_prompt(deep_job, "Technical content about KV cache.")
    assert "Đào sâu kỹ thuật" in prompt


async def test_post_validator_triggers_one_repair_retry_on_ai_slop(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    summarizer.clear_rate_limit_cooldowns()
    slop_output = NewsSummaryOutput(
        title="Next.js cập nhật mới",
        tldr="Bài viết này giới thiệu về Next.js 16 và Turbopack mới.",
        takeaways=["Bài viết này giới thiệu về Next.js 16 và Turbopack mới."],
        tags=["nextjs"],
        language="en",
    )
    clean_output = NewsSummaryOutput(
        title="Next.js 16 bật Turbopack mặc định",
        tldr="Next.js 16 chuyển Turbopack thành bundler mặc định cho cả dev và build.",
        takeaways=["Turbopack giảm 45% thời gian build trên dự án lớn."],
        tags=["nextjs"],
        language="en",
        signalLevel="high",
    )

    calls = 0

    def fake_generate(**kwargs):
        nonlocal calls
        calls += 1
        return SimpleNamespace(parsed=slop_output if calls == 1 else clean_output, text="")

    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate))
    monkeypatch.setattr(summarizer.genai, "Client", lambda api_key: fake_client)

    settings = Settings(gemini_api_key="test-gemini", groq_api_key="")
    result = await summarizer.summarize_content(make_job(), "Next.js 16 release details.", settings)

    assert calls == 2
    assert result.tldr.startswith("Next.js 16 chuyển Turbopack")
    assert result.signalLevel == "high"


async def test_map_reduce_summarizes_multi_section_long_article(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    summarizer.clear_rate_limit_cooldowns()
    final_output = NewsSummaryOutput(
        title="Tổng hợp kiến trúc RAG dài kỳ",
        tldr="Hệ thống dùng hybrid retrieval kết hợp BM25 và embedding để nâng độ chính xác.",
        takeaways=["Hybrid search giảm miss rate trên truy vấn thuật ngữ chuyên ngành."],
        tags=["rag"],
        language="vi",
    )
    prompts_seen: list[str] = []

    def fake_generate(**kwargs):
        prompts_seen.append(str(kwargs.get("contents", "")))
        config = kwargs.get("config")
        if getattr(config, "response_mime_type", None) == "application/json":
            return SimpleNamespace(parsed=final_output, text="")
        return SimpleNamespace(parsed=None, text="- Điểm chính kỹ thuật từ phần này.")

    fake_client = SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate))
    monkeypatch.setattr(summarizer.genai, "Client", lambda api_key: fake_client)

    long_multi = "\n\n".join(
        f"## Section {i}\n" + ("Benchmark latency p95 đạt 42ms với BM25 + vector index. " * 120)
        for i in range(6)
    )
    assert len(long_multi) > summarizer.MAX_INPUT_CHARS
    settings = Settings(gemini_api_key="test-gemini-mr", gemini_api_keys="", groq_api_key="", groq_api_keys="")
    result = await summarizer.summarize_content(make_job(), long_multi, settings)

    assert result.title == "Tổng hợp kiến trúc RAG dài kỳ"
    assert len(prompts_seen) == 4


def _shared_video(**overrides: object) -> ClaimedJob:
    fields: dict[str, object] = {"platform": "tiktok", "origin": "share", "domain": "tiktok.com"}
    return make_job().model_copy(update={**fields, **overrides})


@pytest.mark.parametrize(
    ("overrides", "method", "expected"),
    [
        ({}, "description", True),
        ({"platform": "youtube", "analysisPass": "default"}, "captions", True),
        ({"platform": "facebook"}, "whisper", True),
        ({"platform": "facebook"}, "article", False),
        ({"platform": "article"}, "article", False),
        ({"origin": "manual"}, "captions", False),
        ({"analysisPass": "whisper"}, "whisper", False),
        ({"kind": "summarize", "preset": "balanced", "analysisPass": "preset"}, "captions", False),
    ],
)
def test_only_the_first_pass_of_a_shared_video_is_brief(
    overrides: dict[str, object], method: str, expected: bool
) -> None:
    job = _shared_video(**overrides)
    assert summarizer.is_brief_summary(job, method) is expected
    prompt = summarizer._build_user_prompt(job, "Nội dung video", extraction_method=method)
    assert ("Chế độ Lướt nhanh" in prompt) is expected


@pytest.mark.parametrize(("tag", "kept"), [("rag", 3), ("tuyen-dung", 5)])
async def test_brief_summary_is_trimmed_except_for_job_posts(
    monkeypatch: pytest.MonkeyPatch, tag: str, kept: int
) -> None:
    summary = NewsSummaryOutput(
        title="Video mẫu",
        tldr="Video giải thích cách chia chunk cho RAG.",
        takeaways=[
            "**Chunking** theo heading giữ ngữ cảnh của từng mục.",
            "**BM25** bắt đúng tên hàm và mã lỗi.",
            "**Reranker** tốn thêm khoảng 200 ms mỗi truy vấn.",
            "**pgvector** lưu embedding ngay trong PostgreSQL.",
            "**Langfuse** ghi lại từng bước truy xuất.",
        ],
        tags=[tag],
        language="vi",
        whyItMatters="Giảm số lần truy xuất sai đoạn.",
        caveats=["Chỉ thử trên tài liệu tiếng Anh."],
    )

    async def fake_call(*_args: object) -> object:
        return summary

    monkeypatch.setattr(summarizer, "_call_llm_with_rotation", fake_call)
    result = await summarizer.summarize_content(
        _shared_video(), "Nội dung video", Settings(), extraction_method="captions"
    )
    assert result.takeaways == summary.takeaways[:kept]
    assert len(result.caveats) == (0 if kept == 3 else 1)
    assert result.whyItMatters == summary.whyItMatters
