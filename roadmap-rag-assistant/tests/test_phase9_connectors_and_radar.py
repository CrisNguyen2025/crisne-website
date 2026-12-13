"""Phase 9 tests (CB-4): multilingual Gmail search term normalization and SemVer Radar version_drift."""

from __future__ import annotations

from rag_service.domains.roadmap.gmail_connector import extract_gmail_search_terms
from rag_service.domains.roadmap.techstack_radar import (
    analyze_techstack_radar,
    format_techstack_radar_reply,
)


def test_extract_gmail_search_terms_handles_vietnamese_time_and_filler():
    assert extract_gmail_search_terms("tìm email gần đây") == ""
    assert extract_gmail_search_terms("kiểm tra hộp thư của tôi") == ""

    nextjs_query = extract_gmail_search_terms("tìm email về Next.js tuần này")
    assert "Next.js" in nextjs_query
    assert "newer_than:7d" in nextjs_query
    assert "email" not in nextjs_query.lower()

    vercel_query = extract_gmail_search_terms("mail từ Vercel về invoice tháng này")
    assert "Vercel" in vercel_query
    assert "invoice" in vercel_query
    assert "newer_than:30d" in vercel_query

    op_query = extract_gmail_search_terms("xem gmail from:dan@tldrnewsletter.com newer_than:2d")
    assert "from:dan@tldrnewsletter.com" in op_query
    assert "newer_than:2d" in op_query


def test_analyze_techstack_radar_detects_semver_major_version_drift():
    roadmap_items = [
        {
            "id": "l-next",
            "title": "Next.js 14 App Router",
            "section": "Framework",
            "topic_title": "Frontend",
            "status": "known",
        },
        {
            "id": "l-react",
            "title": "React 19 Compiler",
            "section": "Core",
            "topic_title": "Frontend",
            "status": "learning",
        },
    ]

    analysis = analyze_techstack_radar(
        detected_tech=["Next.js", "React", "FastAPI"],
        roadmap_items=roadmap_items,
        source_summary="GitHub @owner (1 repo)",
        tech_versions={"Next.js": 16, "React": 19, "FastAPI": 0},
    )

    assert "Next.js" in analysis.known_tech
    assert "React" in analysis.in_progress_tech
    assert "FastAPI" in analysis.missing_gaps

    assert len(analysis.version_drift) == 1
    drift = analysis.version_drift[0]
    assert drift.tech == "Next.js"
    assert drift.repo_major == 16
    assert drift.lesson_major == 14
    assert drift.lesson_title == "Next.js 14 App Router"

    reply, _ = format_techstack_radar_reply(analysis)
    assert "Lệch phiên bản major" in reply
    assert "Next.js" in reply
    assert "v16" in reply
    assert "v14" in reply
