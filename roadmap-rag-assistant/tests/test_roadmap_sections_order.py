"""Tests for ADR-0024 ordered RoadmapSection chapter counts in Cbot."""

from __future__ import annotations

from rag_service.domains.roadmap.sections import section_counts, section_list_reply


def test_section_counts_respects_explicit_chapter_order_and_empty_chapters():
    topic = {
        "title": "AI Architecture",
        "sections": ["Chương 1: Nền tảng", "Chương 2: RAG nâng cao", "Chương 3: Evals"],
        "items": [
            {"id": "1", "title": "Hybrid Search", "section": "Chương 2: RAG nâng cao"},
            {"id": "2", "title": "Embeddings", "section": "Chương 1: Nền tảng"},
        ],
    }
    counts = section_counts(topic)
    assert counts == [
        ("Chương 1: Nền tảng", 1),
        ("Chương 2: RAG nâng cao", 1),
        ("Chương 3: Evals", 0),
    ]
    reply = section_list_reply(topic)
    assert "Chương 3: Evals (0 bài)" in reply
