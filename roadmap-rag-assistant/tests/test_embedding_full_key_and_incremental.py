"""Tests for Phase 3 RAG full-text SHA-1 cache keys, incremental FTS diffing, and remote cache merge."""

from __future__ import annotations

from dataclasses import dataclass

from rag_service.core.retrieval import hybrid as hybrid_mod
from rag_service.core.retrieval.hybrid import HybridVectorStore, _embedding_key


@dataclass
class _Doc:
    id: str
    title: str
    searchable_text: str


def test_embedding_key_changes_when_tail_beyond_1000_chars_changes():
    prefix = "A" * 1200
    k1 = _embedding_key(prefix + " version 1")
    k2 = _embedding_key(prefix + " version 2")
    assert k1 != k2


def test_incremental_index_preserves_unchanged_vectors_and_updates_changed_fts(tmp_path, monkeypatch):
    cache_file = tmp_path / "embedding_cache.json"
    monkeypatch.setattr(hybrid_mod, "EMBEDDING_CACHE_PATH", cache_file)
    monkeypatch.setenv("EMBEDDING_CACHE_PATH", str(cache_file))
    hybrid_mod._cache_state.update(path=None, mtime=None, data={})

    store = HybridVectorStore()
    d1 = _Doc(id="1", title="Docker Compose", searchable_text="Docker Compose networking guide")
    d2 = _Doc(id="2", title="Redis Streams", searchable_text="Redis Streams consumer groups")

    store.merge_embedding_cache({
        _embedding_key(d1.searchable_text): [1.0, 0.0],
        _embedding_key(d2.searchable_text): [0.0, 1.0],
    })
    store.index_documents([d1, d2])
    assert store.vectors_cached == 2
    assert store.cache_hit_rate == 1.0

    # Update d2 and remove nothing; d1 stays hot, d2 invalidates its old vector
    d2_updated = _Doc(id="2", title="Redis Streams v2", searchable_text="Redis Streams consumer lag monitoring")
    store.index_documents([d1, d2_updated])
    assert store.vectors_cached == 1
    fts_hits = store.search_fts("monitoring", limit=5)
    assert [doc.id for doc, _ in fts_hits] == ["2"]

    # Remove d1 completely
    store.index_documents([d2_updated])
    assert [doc.id for doc, _ in store.search_fts("Docker", limit=5)] == []
