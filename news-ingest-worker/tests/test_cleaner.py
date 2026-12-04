from __future__ import annotations

from news_worker.extractors.cleaner import (
    clean_extracted_text,
    clip_content_smart,
    clip_content_structured,
    dedupe_consecutive_lines,
    is_substantive_description,
    split_content_chunks,
    strip_transcript_noise,
)


def test_strip_transcript_noise_removes_acoustic_tags_and_music_notes() -> None:
    raw = "[Music] Welcome back [Applause] to the channel ♪ intro beat ♪\n[Âm nhạc] RAG uses **BM25** [Tiếng cười]."
    cleaned = strip_transcript_noise(raw)
    assert "[Music]" not in cleaned
    assert "[Applause]" not in cleaned
    assert "[Âm nhạc]" not in cleaned
    assert "[Tiếng cười]" not in cleaned
    assert "♪" not in cleaned
    assert "Welcome back to the channel" in cleaned
    assert "RAG uses **BM25**" in cleaned


def test_clean_extracted_text_strips_promos_and_late_footer_but_keeps_early_related_work() -> None:
    early_paper = "\n".join(
        [
            "Title: Hybrid Retrieval Optimization",
            "Related work",
            "BM25 and dense vector fusion improves recall across multi-hop queries.",
            "Method: Reciprocal Rank Fusion combines ranked lists without calibration.",
            "Evaluation shows 18% MRR improvement on domain benchmarks.",
            "Sponsored by CloudHost — use code CLOUD20 for 20% off!",
            "Subscribe to our newsletter for weekly updates.",
            "Related posts",
            "10 Best Mechanical Keyboards in 2026",
            "About the author: Jane writes about coffee and productivity.",
        ]
    )
    cleaned = clean_extracted_text(early_paper, platform="article", method="article")
    assert "Related work" in cleaned
    assert "BM25 and dense vector fusion" in cleaned
    assert "Sponsored by CloudHost" not in cleaned
    assert "Subscribe to our newsletter" not in cleaned
    assert "10 Best Mechanical Keyboards" not in cleaned
    assert "About the author" not in cleaned


def test_dedupe_consecutive_lines_collapses_ocr_repeats() -> None:
    lines = [
        "Slide 1: Prompt Caching",
        "Slide 1: Prompt Caching!",
        "Prompt caching saves 90% cost on repeated prefixes.",
        "Prompt caching saves 90% cost on repeated prefixes.",
    ]
    assert dedupe_consecutive_lines(lines) == [
        "Slide 1: Prompt Caching",
        "Prompt caching saves 90% cost on repeated prefixes.",
    ]


def test_is_substantive_description_rejects_youtube_gear_and_timestamp_noise() -> None:
    gear_desc = "\n".join(
        [
            "00:00 Intro",
            "01:15 Setup",
            "04:20 Benchmark",
            "My camera: https://amzn.to/cam1",
            "My mic: https://amzn.to/mic2",
            "Follow me on X: https://x.com/example",
            "Join our Discord: https://discord.gg/example",
            "#ai #coding #tech #nextjs",
        ]
    )
    assert is_substantive_description(gear_desc, min_chars=120) is False

    single_line_substantive = " ".join(
        ["METR 2025 measured experienced developers using AI tools and found surprising latency tradeoffs."] * 5
    )
    assert is_substantive_description(single_line_substantive, min_chars=300) is True


def test_clip_content_smart_preserves_head_mid_and_tail_on_clean_boundaries() -> None:
    head = "HEAD_ANCHOR " * 350
    mid = "MID_INSIGHT " * 350
    tail = "TAIL_CONCLUSION " * 300
    full = f"{head}\n{mid}\n{tail}"

    clipped = clip_content_smart(full, max_chars=5000, head_chars=2500, mid_chars=900, tail_chars=1200)
    assert len(clipped) <= 5000
    assert "HEAD_ANCHOR" in clipped
    assert "MID_INSIGHT" in clipped
    assert "TAIL_CONCLUSION" in clipped
    assert "\n...\n" in clipped


def test_clip_content_structured_keeps_headings_code_and_benchmarks_and_splits_chunks() -> None:
    intro = "Giới thiệu ngắn về cập nhật runtime."
    filler = "\n\n".join(f"Đoạn văn phụ dài số {i} " + ("filler text " * 40) for i in range(12))
    heading = "## Breaking Changes & Benchmark\nLatency p95 giảm 35% khi bật cache."
    code_blk = "```bash\nnpx next@16 upgrade --turbopack\n```"
    tail = "Kết luận: luôn kiểm tra migration guide trước khi deploy."

    full = f"{intro}\n\n{filler}\n\n{heading}\n\n{code_blk}\n\n{tail}"
    clipped = clip_content_structured(full, max_chars=2400)
    assert len(clipped) <= 2400
    assert "## Breaking Changes & Benchmark" in clipped
    assert "npx next@16 upgrade --turbopack" in clipped
    assert "Kết luận:" in clipped

    chunks = split_content_chunks(full, chunk_chars=2200, max_chunks=3)
    assert 1 <= len(chunks) <= 3
    assert all(len(c) <= 2200 for c in chunks)
