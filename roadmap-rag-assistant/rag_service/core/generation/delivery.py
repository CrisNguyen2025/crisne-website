"""Section 5 — Post-processing, Streaming & State.

Shapes SSE events (tokens, then one closing metadata event with sources, usage and the
grounding verdict) and writes each finished turn into conversation memory (PII masked)
so the next turn's prompt can see it.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence

from rag_service.core.augmentation.documents import ContextDocument
from rag_service.core.augmentation import history as history_mod
from rag_service.core.augmentation.history import HistoryStore
from rag_service.pii import mask_pii

history_store = history_mod.history_store
_DEFAULT_HISTORY_STORE = history_store


def _resolve_history(store: Optional[HistoryStore]) -> HistoryStore:
    if store is not None:
        return store
    if history_store is not _DEFAULT_HISTORY_STORE:
        return history_store
    return history_mod.history_store


def token_event(delta: str) -> dict:
    return {"type": "token", "delta": delta}


def thinking_event(delta: str) -> dict:
    """A piece of the model's reasoning while it answers (owner only); never part of the answer."""
    return {"type": "thinking", "delta": delta}


MAX_SOURCES = 3


def metadata_event(
    mode: str,
    answer: str,
    documents: List[ContextDocument],
    usage: Optional[dict],
    grounding: Optional[str],
    show_scores: bool,
    cited_ids: Optional[List[str]] = None,
    citations: Optional[List[dict]] = None,
    lesson_provenances: Optional[Dict[str, Sequence[Any]]] = None,
) -> dict:
    """Closing event of an LLM answer.

    `sources` are the documents the model cited inline (`[[id]]`, see cite_channel) or named in its
    <sources> line (see sources_channel), in the order it named them. Nothing else is a source:
    retrieved but unused documents and names that merely appear in the text are not.
    `citations` map claims in the answer to their sources; every source they use is kept, and only
    the rest is capped at MAX_SOURCES. `cited` marks a source used by a citation or linked inline.
    """
    by_id = {d.id: d for d in documents}
    used = {i for c in citations or [] for i in c["source_ids"]}
    sources: List[dict] = []
    for doc_id in cited_ids or []:
        d = by_id.get(doc_id)
        if d is None or (doc_id not in used and len(sources) >= MAX_SOURCES):
            continue
        prov_list = (lesson_provenances or {}).get(doc_id) if show_scores else None
        ext_sources = (
            [p.to_dict() if hasattr(p, "to_dict") else dict(p) for p in prov_list]
            if prov_list
            else None
        )
        sources.append(
            {
                "id": d.id,
                "title": d.title,
                "href": d.href,
                "cited": doc_id in used or (bool(d.href) and f"({d.href})" in answer),
                **({"score": round(d.score, 4)} if show_scores else {}),
                **({"external_sources": ext_sources} if ext_sources else {}),
            }
        )
    ev: dict = {"type": "metadata", "mode": mode, "sources": sources}
    if citations is not None:
        ev["citations"] = citations
    if usage:
        ev["usage"] = usage
    if grounding:
        ev["grounding"] = grounding
    return ev


def record_turn(
    thread_id: str,
    user: str,
    assistant: str,
    store: Optional[HistoryStore] = None,
    *,
    user_context_meta: Optional[Dict[str, Any]] = None,
) -> None:
    """Store one user/assistant exchange; empty sides are skipped."""
    active_store = _resolve_history(store)
    active_store.append(thread_id, "user", mask_pii(user.strip()), context_meta=user_context_meta)
    active_store.append(thread_id, "assistant", mask_pii(assistant.strip()))
