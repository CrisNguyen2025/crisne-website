from __future__ import annotations

import base64
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest

from news_worker import processor, summarizer
from news_worker.config import Settings
from news_worker.extractors import article, github, pdf_arxiv, pipeline, x_twitter
from news_worker.schemas import ClaimedJob, NewsSummaryOutput


@pytest.fixture(autouse=True)
def reset_cooldowns():
    summarizer.clear_rate_limit_cooldowns()
    yield
    summarizer.clear_rate_limit_cooldowns()


def make_summary() -> NewsSummaryOutput:
    return NewsSummaryOutput(
        title="Bản tóm tắt Tier 2",
        tldr="Tóm tắt đủ độ dài cho pipeline kiểm tra worker.",
        takeaways=["Takeaway kỹ thuật có chiều sâu và rõ nghĩa."],
        tags=["ai", "engineering"],
        language="vi",
    )


def make_job(**overrides: object) -> ClaimedJob:
    data: dict[str, object] = {
        "jobId": "job-t2",
        "newsItemId": "news-t2",
        "kind": "process",
        "sourceUrl": "https://example.org/post",
        "canonicalUrl": "https://example.org/post",
        "domain": "example.org",
        "platform": "article",
        "origin": "manual",
        "forceDeep": False,
        "skipHeavyMedia": False,
        "attempts": 1,
    }
    data.update(overrides)
    return ClaimedJob.model_validate(data)


async def test_article_markdown_negotiation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(article, "assert_public_url_async", AsyncMock())

    captured_headers: dict[str, str] = {}

    class FakeResponse:
        status_code = 200
        headers = {"content-type": "text/markdown; charset=utf-8"}
        encoding = "utf-8"

        def raise_for_status(self) -> None:
            return None

        async def aiter_bytes(self):
            yield b"# Cloudflare Markdown\n\nBody paragraph explaining fast markdown negotiation."

    class FakeStream:
        def __init__(self, headers: dict[str, str]):
            captured_headers.update(headers)

        async def __aenter__(self):
            return FakeResponse()

        async def __aexit__(self, *args):
            return None

    class FakeClient:
        def __init__(self, **kwargs):
            self._headers = kwargs.get("headers", {})

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        def stream(self, method: str, url: str):
            return FakeStream(self._headers)

    monkeypatch.setattr(article.httpx, "AsyncClient", FakeClient)

    res = await article.extract_article("https://developers.cloudflare.com/docs")
    assert "text/markdown" in captured_headers.get("Accept", "")
    assert res.method == "article"
    assert res.title == "Cloudflare Markdown"
    assert "fast markdown negotiation" in res.text


async def test_github_extractor_reads_repo_and_readme(monkeypatch: pytest.MonkeyPatch) -> None:
    readme_b64 = base64.b64encode(b"# Next.js\nReact framework for production.").decode()
    seen_headers: list[dict[str, str]] = []

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, url: str, headers: dict[str, str] | None = None):
            seen_headers.append(headers or {})
            if url.endswith("/repos/vercel/next.js"):
                return httpx.Response(
                    200,
                    json={
                        "full_name": "vercel/next.js",
                        "description": "The React Framework",
                        "language": "TypeScript",
                        "stargazers_count": 130000,
                        "topics": ["react", "nextjs"],
                        "owner": {"login": "vercel"},
                        "pushed_at": "2026-12-01T00:00:00Z",
                    },
                )
            return httpx.Response(200, json={"content": readme_b64})

    monkeypatch.setattr(github.httpx, "AsyncClient", lambda **kwargs: FakeClient())
    settings = Settings(github_token="ghp_test_token")
    res = await github.extract_github("https://github.com/vercel/next.js", settings)

    assert res is not None
    assert res.method == "article"
    assert res.author == "vercel"
    assert "React framework for production" in res.text
    assert seen_headers[0].get("Authorization") == "Bearer ghp_test_token"


async def test_arxiv_extractor_parses_atom_api(monkeypatch: pytest.MonkeyPatch) -> None:
    atom_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>Attention Is All You Need Revisited</title>
        <summary>We study scaling laws for sparse attention across long context windows.</summary>
        <published>2026-11-15T00:00:00Z</published>
        <author><name>Jane Doe</name></author>
      </entry>
    </feed>"""

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, url: str, **kwargs):
            return httpx.Response(200, text=atom_xml, request=httpx.Request("GET", url))

    monkeypatch.setattr(pdf_arxiv.httpx, "AsyncClient", lambda **kwargs: FakeClient())
    res = await pdf_arxiv.extract_pdf_or_arxiv("https://arxiv.org/abs/2611.01234", Settings())
    assert res is not None
    assert res.title == "Attention Is All You Need Revisited"
    assert res.author == "Jane Doe"
    assert "sparse attention" in res.text


async def test_x_twitter_extractor_uses_syndication(monkeypatch: pytest.MonkeyPatch) -> None:
    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def get(self, url: str, **kwargs):
            return httpx.Response(
                200,
                json={
                    "text": "Announcing Claude Haiku updates with lower latency.",
                    "created_at": "2026-12-01T10:00:00Z",
                    "user": {"name": "Anthropic"},
                },
            )

    monkeypatch.setattr(x_twitter.httpx, "AsyncClient", lambda **kwargs: FakeClient())
    res = await x_twitter.extract_x_twitter("https://x.com/AnthropicAI/status/1234567890")
    assert res is not None
    assert res.author == "Anthropic"
    assert "lower latency" in res.text


async def test_pipeline_falls_back_to_feed_text_and_respects_skip_heavy_media(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        pipeline.article,
        "extract_article",
        AsyncMock(return_value=pipeline.ExtractionResult(text="", method="metadata_only", error="403")),
    )
    job = make_job(
        origin="cron",
        feedFallbackText="Nội dung dự phòng lấy từ thẻ description trong RSS dài hơn 40 ký tự.",
    )
    res = await pipeline.extract_content(job, Settings())
    assert res.method == "description"
    assert "Nội dung dự phòng" in res.text


async def test_processor_summarize_job_skips_extraction_and_reports_stage(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    stages: list[tuple[str, str]] = []
    completed: list[tuple[str, object]] = []

    fake_client = SimpleNamespace(
        report_stage=AsyncMock(side_effect=lambda jid, st: stages.append((jid, st))),
        complete_job=AsyncMock(side_effect=lambda jid, payload: completed.append((jid, payload))),
    )
    extract_spy = AsyncMock()
    monkeypatch.setattr(processor, "extract_content", extract_spy)
    monkeypatch.setattr(processor, "summarize_content", AsyncMock(return_value=make_summary()))

    job = make_job(kind="summarize", rawText="Full cached article text from private R2.")
    status = await processor.process_single_job(job, fake_client, Settings())

    assert status == "ready"
    assert extract_spy.call_count == 0
    assert stages == [("job-t2", "summarizing")]
    assert len(completed) == 1


async def test_summarizer_429_cooldown_skips_rate_limited_key_for_60s(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_keys: list[str] = []
    summary = make_summary()

    def fake_gemini_client(api_key: str):
        seen_keys.append(api_key)
        if api_key == "gem-rate-limited":
            return SimpleNamespace(
                models=SimpleNamespace(
                    generate_content=MagicMock(
                        side_effect=RuntimeError("429 RESOURCE_EXHAUSTED quota")
                    )
                )
            )
        return SimpleNamespace(
            models=SimpleNamespace(
                generate_content=MagicMock(return_value=SimpleNamespace(parsed=summary, text=""))
            )
        )

    monkeypatch.setattr(summarizer.genai, "Client", fake_gemini_client)
    settings = Settings(gemini_api_keys="gem-rate-limited,gem-healthy", groq_api_key="")

    await summarizer.summarize_content(make_job(), "First run body text.", settings)
    await summarizer.summarize_content(make_job(), "Second run body text.", settings)

    assert seen_keys == ["gem-rate-limited", "gem-healthy", "gem-healthy"]
