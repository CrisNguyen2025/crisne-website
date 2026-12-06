from __future__ import annotations

from dataclasses import dataclass

import pytest

from rag_service.domains.roadmap.linking_advisor import match_concept_to_lessons


@dataclass
class _FakeDoc:
    id: str
    doc_type: str
    title: str
    item_slug: str
    topic_slug: str
    topic_title: str
    section: str
    description: str = ""


class _FakeEngine:
    async def search_live_knowledge(self, query: str, limit: int = 8) -> list[tuple[_FakeDoc, float]]:
        return [
            (
                _FakeDoc(
                    id="lesson-old",
                    doc_type="item",
                    title="Next.js Middleware Auth Pattern",
                    item_slug="middleware-auth",
                    topic_slug="nextjs",
                    topic_title="Next.js",
                    section="Security",
                ),
                0.78,
            ),
            (
                _FakeDoc(
                    id="lesson-unrelated",
                    doc_type="item",
                    title="Tailwind Spacing Tokens",
                    item_slug="tailwind-spacing",
                    topic_slug="nextjs",
                    topic_title="Next.js",
                    section="Styling",
                ),
                0.35,
            ),
        ]


@pytest.mark.asyncio
async def test_match_concept_surfaces_stale_or_contradicts_candidates() -> None:
    result = await match_concept_to_lessons(
        title="Next.js v16.2 Breaking Change: Middleware Auth Pattern Deprecated",
        summary="Middleware auth check is deprecated instead of DAL session verification.",
        tags=["nextjs", "security"],
        engine=_FakeEngine(),
    )
    stale = result["stale_or_contradicts"]
    assert len(stale) == 1
    assert stale[0]["lesson_id"] == "lesson-old"
    assert stale[0]["contradiction_warning"] is True
