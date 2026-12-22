"""Hybrid RAG Engine — knowledge retrieval over the live roadmap: Roadmaps, Layers, Groups and Items
(including rich-text content)."""

from __future__ import annotations

import asyncio
import re
import time
from typing import Any, List, Optional, Tuple

from rag_service.domains.roadmap.retrieval.ingestion import (
    ITEM_CONTEXT_CHARS,
    DatabaseIngestionWorker,
    KnowledgeDocument,
)
from rag_service.core.retrieval.hybrid import HybridVectorStore

# Next.js reports its roadmap writes (POST /internal/reindex → request_reindex). Edits that skip its API
# (scripts, direct DB edits) never do, so the index is also rebuilt in the background once it is this old.
INDEX_TTL_SECONDS = 30.0
# A chat turn waits at most this long for the first index. Under quota the re-index can take minutes (each
# document retries its embedding); past this the turn answers from what is indexed and the sync keeps running.
SYNC_WAIT_SECONDS = 3.0


THIN_DOC_MIN_WORDS = 4


def is_thin(doc: KnowledgeDocument) -> bool:
    """A doc with almost no text of its own (e.g. a lesson titled "2").

    Its embedding is mostly ingestion boilerplate ("Bài học Mục Item…", "Lộ trình…"), so it sits
    close to every roadmap question and its cosine score means nothing; match it by name only.
    """
    own = f"{doc.title} {doc.description or ''} {doc.content_text or ''}"
    return len(re.findall(r"\w+", own)) < THIN_DOC_MIN_WORDS


# FTS5 columns of the roadmap index (the order is the table's column order). The type column reads `fts_kind`,
# which is the doc type for topics and lessons and empty for chunks.
ROADMAP_TEXT_FIELDS = (
    "fts_kind", "title", "topic_slug", "topic_title", "section", "description", "content_text", "searchable_text",
)


def roadmap_store(db_path: str = ":memory:") -> HybridVectorStore:
    """The hybrid index configured with the roadmap's thin-document rule and columns."""
    return HybridVectorStore(db_path, thin=is_thin, text_fields=ROADMAP_TEXT_FIELDS)


def knowledge_href(doc: KnowledgeDocument, anchor: Optional[str] = None) -> str:
    """Page link for a retrieved document (ADR-0014): a lesson is /[topic_slug]/[item_slug], a topic /[topic_slug].

    Like lessonPath in lib/roadmap/paths.ts, a lesson without a topic slug falls back to /lessons/[item_slug],
    which 308s to the canonical path. `anchor` (a heading id from full-export's chunks) links one section.
    """
    if doc.doc_type == "item" and (doc.item_slug or doc.id):
        item_slug = doc.item_slug or doc.id
        href = f"/{doc.topic_slug}/{item_slug}" if doc.topic_slug else f"/lessons/{item_slug}"
        return f"{href}#{anchor}" if anchor else href
    return f"/{doc.topic_slug}"


# Characters of a matched chunk, and of a lesson without chunks, that reach the model's context
PASSAGE_CONTEXT_CHARS = 900  # a whole chunk (CHUNK_MAX_CHARS in lib/roadmap/content-utils.ts)
# Chunks of one lesson quoted per answer, and how many hits to fetch before folding chunks into lessons
MAX_PASSAGES_PER_LESSON = 2
SEARCH_POOL_FACTOR = 3


def _clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


def lesson_context_lines(doc: KnowledgeDocument) -> List[str]:
    """What the model reads of a lesson's content: its matched chunks, or the content itself
    (shared by format_knowledge_context and profile._roadmap_document)."""
    if doc.passages:
        return [
            f"Đoạn \"{passage.get('heading') or 'Mở đầu'}\": {_clip(passage.get('text') or '', PASSAGE_CONTEXT_CHARS)}"
            for passage in doc.passages
        ]
    if doc.content_text:
        return [f"Nội dung: {_clip(doc.content_text, ITEM_CONTEXT_CHARS)}"]
    return []


def lesson_href(doc: KnowledgeDocument) -> str:
    """Link of a retrieved lesson: the section of its best matched chunk when it has one (ADR-0014 anchor)."""
    anchor = doc.passages[0].get("anchor") if doc.passages else None
    return knowledge_href(doc, anchor)


_OPEN_LESSON_FILLER_WORDS = {
    "tom", "tat", "giai", "thich", "noi", "dung", "phan", "tich", "chi", "tiet",
    "chinh", "diem", "tong", "quan", "xem", "doc", "lai", "giup", "hien", "tai",
    "dang", "nay", "trang", "page", "day", "con", "vay", "nhung", "khong", "phai",
    "ma", "thi", "nhe", "nha", "voi", "nhi", "chut", "xiu", "ve", "muc", "section",
    "luu", "y", "trong", "gioi", "han", "rui", "ro", "uu", "nhuoc",
}
_OPEN_TOPIC_SCOPE_RE = re.compile(
    r"\b(?:topic|lo\s+trinh)\s+(?:nay|hien\s+tai|dang\s+(?:xem|mo))\b"
    r"|\b(?:tim|kiem|tra\s+cuu|danh\s+sach|liet\s+ke|cac\s+bai|bai\s+nao|khac\s+gi|so\s+sanh)\b"
)


def _is_exclusive_open_lesson_query(query: str, page_doc: KnowledgeDocument) -> bool:
    """True when a query on an open Lesson asks only about that lesson itself, not comparing or searching others."""
    if page_doc.doc_type != "item":
        return False
    from rag_service.core.retrieval.transform import COMPARE_SIGNAL, has_history_backref
    from rag_service.domains.roadmap.retrieval.relevance import _doc_text, asks_about_current_page, content_words, fold

    if not asks_about_current_page(query) or bool(COMPARE_SIGNAL.search(query)) or has_history_backref(query):
        return False
    if _OPEN_TOPIC_SCOPE_RE.search(fold(query)):
        return False
    doc_text = _doc_text(page_doc)
    query_nums = set(re.findall(r"\b\d+\b", query))
    if query_nums and not (query_nums <= set(re.findall(r"\b\d+\b", doc_text))):
        return False
    extra_words = content_words(query) - _OPEN_LESSON_FILLER_WORDS
    return extra_words <= content_words(doc_text)


def _is_index_meta(doc: KnowledgeDocument) -> bool:
    """Topics and lessons; chunks only serve passage search and stay out of catalogs, vocabularies and centroids."""
    return doc.doc_type != "chunk"


class HybridRagEngine:
    """Search over the live roadmap, kept in step with its source."""

    def __init__(self) -> None:
        self._ingestion_worker = DatabaseIngestionWorker()
        self._vector_store = roadmap_store()
        self._is_synced = False
        self._synced_at = 0.0
        self._last_error: Optional[str] = None
        # Bumped by request_reindex; the index is current once _indexed_generation catches up
        self._change_generation = 0
        self._indexed_generation = 0
        self._sync_lock = asyncio.Lock()
        self._sync_task: Optional[asyncio.Task] = None
        self._embed_lock = asyncio.Lock()
        self._embed_task: Optional[asyncio.Task] = None
        # Source fingerprint read before the last successful sync; None when the source cannot give one
        self._indexed_version: Optional[str] = None
        self._sync_count = 0
        self._last_sync_ms: Optional[float] = None
        self._version_checks_skipped = 0
        self._check_task: Optional[asyncio.Task] = None
        self._remote_cache_hydrated = False

    async def _source_version(self) -> Optional[str]:
        read = getattr(self._ingestion_worker, "index_version", None)
        if read is None:
            return None
        try:
            return await read()
        except Exception:
            return None

    async def sync_live_database(self) -> int:
        """Sync and re-index all live Roadmaps, Layers, Groups, and Items.

        Phase 1: Ingests documents and swaps FTS5 index and cached vectors immediately.
        Phase 2: Missing embeddings run in the background.

        An empty roadmap empties the index. A source that cannot be read keeps the previous index:
        dropping it would make the assistant deny lessons that still exist.
        """
        async with self._sync_lock:
            generation = self._change_generation
            started = time.monotonic()
            self._sync_count += 1
            # Read before the export: a write landing mid-sync changes the version, so the next check re-syncs
            version = await self._source_version()
            if not self._remote_cache_hydrated:
                self._remote_cache_hydrated = True
                from rag_service.domains.roadmap.retrieval.remote_cache import fetch_remote_embedding_cache

                remote_vectors = await fetch_remote_embedding_cache()
                if remote_vectors:
                    await asyncio.to_thread(self._vector_store.merge_embedding_cache, remote_vectors)
            try:
                docs = await self._ingestion_worker.ingest_all()
                await asyncio.to_thread(self._vector_store.index_documents, docs)
            except Exception as exc:
                self._last_error = type(exc).__name__
                print(f"[HybridRagEngine] Error syncing live database, keeping the previous index: {exc}")
                return 0
            self._is_synced = True
            self._synced_at = time.monotonic()
            self._last_sync_ms = round((self._synced_at - started) * 1000, 1)
            self._indexed_version = version
            self._indexed_generation = generation
            self._last_error = None
            print(f"[HybridRagEngine] Successfully indexed {len(docs)} live database documents!")
            self._start_background_embedding()
            return len(docs)

    def _start_background_embedding(self) -> None:
        if self._vector_store.vectors_pending == 0:
            return
        if self._embed_task is None or self._embed_task.done():
            self._embed_task = asyncio.create_task(self._run_embed_worker())

    async def _run_embed_worker(self) -> None:
        async with self._embed_lock:
            while True:
                current_gen = self._vector_store.generation
                if self._vector_store.vectors_pending == 0:
                    break
                try:
                    embedded = await asyncio.to_thread(self._vector_store.embed_missing_documents, current_gen)
                    if self._last_error and self._last_error.startswith("embedding:"):
                        self._last_error = None
                    if embedded > 0:
                        from rag_service.domains.roadmap.retrieval.remote_cache import push_remote_embedding_cache

                        exported = await asyncio.to_thread(self._vector_store.export_embedding_cache)
                        await push_remote_embedding_cache(exported)
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    self._last_error = f"embedding:{type(exc).__name__}"
                    print(f"[HybridRagEngine] Background embedding warning ({exc}). Partial vectors kept; rest uses FTS5.")
                    break

                if self._vector_store.generation == current_gen or self._vector_store.vectors_pending == 0:
                    break

    async def wait_for_embedding(self) -> None:
        task = self._embed_task
        if task and not task.done():
            await task

    def request_reindex(self) -> None:
        """The source changed: rebuild now, and let the next turn wait briefly for the new index."""
        from rag_service.domains.roadmap.retrieval.graph_context import owner_graph_context_store

        owner_graph_context_store.invalidate()
        self._change_generation += 1
        self._start_sync()

    def is_current(self) -> bool:
        return self._is_synced and self._indexed_generation >= self._change_generation

    def index_status(self) -> dict:
        """Freshness and metrics for GET /health."""
        return {
            "synced": self._is_synced,
            "current": self.is_current(),
            "documents": len(getattr(self._vector_store, "_docs_map", {})),
            "age_seconds": (
                round(max(0.0, time.monotonic() - self._synced_at), 2)
                if self._is_synced and self._synced_at > 0
                else None
            ),
            "last_error": self._last_error,
            "vectors_pending": getattr(self._vector_store, "vectors_pending", 0),
            "vectors_cached": getattr(self._vector_store, "vectors_cached", 0),
            "cache_hit_rate": getattr(self._vector_store, "cache_hit_rate", None),
            "chunks": sum(1 for d in getattr(self._vector_store, "_docs_map", {}).values() if d.doc_type == "chunk"),
            "last_sync_ms": self._last_sync_ms,
            "version_checks_skipped": self._version_checks_skipped,
            "sync_count": self._sync_count,
            "change_generation": self._change_generation,
            "indexed_generation": self._indexed_generation,
            "sync_task_active": bool(self._sync_task and not self._sync_task.done()),
        }

    def is_empty(self) -> bool:
        """The roadmap was read and holds nothing. False while the first index is still unknown."""
        return self._is_synced and not self._vector_store._docs_map

    async def ensure_fresh(self) -> None:
        """Gate for every read of the index (search, catalog, link targets).

        First index or a reported change: wait up to SYNC_WAIT_SECONDS for the rebuild.
        Older than INDEX_TTL_SECONDS: answer from the current index and, in the background, re-read the source
        only if its version changed since the last sync (or it cannot say).
        """
        if not self.is_current():
            self._start_sync()
            if self._sync_task is not None:
                await asyncio.wait({self._sync_task}, timeout=SYNC_WAIT_SECONDS)
        elif time.monotonic() - self._synced_at > INDEX_TTL_SECONDS:
            self._start_freshness_check()

    def _start_freshness_check(self) -> None:
        def _is_busy(task: Optional[asyncio.Task[Any]]) -> bool:
            return task is not None and not task.done()

        if _is_busy(self._sync_task) or _is_busy(self._check_task):
            return
        if self._indexed_version is None:
            # The source gave no version at the last sync (none to compare): re-read it, as before versions
            self._start_sync()
            return
        self._check_task = asyncio.create_task(self._check_source_version())

    async def _check_source_version(self) -> None:
        """TTL refresh: a source whose version is unchanged needs no full export; anything else re-syncs."""
        version = await self._source_version()
        if version is not None and version == self._indexed_version and self.is_current():
            self._synced_at = time.monotonic()
            self._version_checks_skipped += 1
            return
        self._start_sync()

    def _start_sync(self) -> None:
        """One sync task at a time; a change reported while it runs is picked up by the same task."""
        if not (self._sync_task and not self._sync_task.done()):
            self._sync_task = asyncio.create_task(self._sync_until_current())

    async def _sync_until_current(self) -> None:
        while True:
            before = self._indexed_generation
            await self.sync_live_database()
            # Stop once current, or when this attempt failed (the next turn or the TTL retries)
            if self._indexed_generation >= self._change_generation or self._indexed_generation == before:
                return

    async def search_live_knowledge(
        self, query: str, limit: int = 5, topic_slug: Optional[str] = None
    ) -> List[Tuple[KnowledgeDocument, float]]:
        """Search topics and lessons, every section of a lesson included.

        Chunk hits are folded into their lesson: the result holds topics and lessons only, as before, and a lesson
        found through its chunks carries them in `passages` (best first) so the answer can quote and link them.
        A lesson ranks at its best hit, whether that was the lesson itself or one of its chunks.
        """
        await self.ensure_fresh()
        q_emb = await self._vector_store.query_embedding(query)
        docs = self._vector_store._docs_map  # snapshot: a background re-index may swap the maps mid-search
        where = {"topic_slug": topic_slug} if topic_slug and topic_slug.strip() else None
        if not self._has_chunks(docs):
            # Same call as before chunks existed: a wider pool would re-weigh the RRF fusion for no gain
            return self._vector_store.hybrid_search(query, limit=limit, where=where, q_emb=q_emb)
        hits = self._vector_store.hybrid_search(
            query, limit=limit * SEARCH_POOL_FACTOR, where=where, q_emb=q_emb
        )
        return fold_chunks(hits, docs, limit)

    def _has_chunks(self, docs: dict) -> bool:
        if getattr(self, "_chunks_of", None) is not docs:
            self._chunks_present = any(d.doc_type == "chunk" for d in docs.values())
            self._chunks_of = docs
        return self._chunks_present

    @staticmethod
    def _find_item_document(
        docs: dict[str, KnowledgeDocument],
        item_ref: str,
        topic_slug: str,
    ) -> Optional[KnowledgeDocument]:
        matches = [d for d in docs.values() if d.doc_type == "item" and item_ref in (d.id, d.item_slug)]
        if topic_slug:
            for d in matches:
                if d.topic_slug == topic_slug:
                    return d
        return matches[0] if matches else None

    def find_page_document(self, page_context: Optional[dict]) -> Optional[KnowledgeDocument]:
        """Look up the indexed Lesson or Topic matching `page_context` (trusted DB document, or None)."""
        if not page_context:
            return None
        item_ref = str(page_context.get("itemId") or "").strip()
        topic_slug = str(page_context.get("roadmapSlug") or "").strip()
        docs = getattr(self._vector_store, "_docs_map", {})
        if item_ref:
            return self._find_item_document(docs, item_ref, topic_slug)
        if topic_slug:
            return next((d for d in docs.values() if d.doc_type == "topic" and d.topic_slug == topic_slug), None)
        return None

    def _select_page_passages(self, page_doc: KnowledgeDocument, query: str) -> List[dict]:
        """Pick up to MAX_PASSAGES_PER_LESSON chunks of `page_doc`, preferring chunks sharing words with `query`."""
        if page_doc.doc_type != "item":
            return []
        from rag_service.domains.roadmap.retrieval.relevance import content_words

        docs = getattr(self._vector_store, "_docs_map", {})
        chunks = [d for d in docs.values() if d.doc_type == "chunk" and d.parent_id == page_doc.id]
        if not chunks:
            return []

        def _chunk_order(doc: KnowledgeDocument) -> int:
            suffix = doc.id.rsplit("::", 1)[-1]
            return int(suffix) if suffix.isdigit() else 0

        ordered = sorted(chunks, key=_chunk_order)
        q_words = content_words(query)
        if q_words:
            ranked = sorted(
                enumerate(ordered),
                key=lambda pair: (-len(q_words & content_words(f"{pair[1].heading or ''} {pair[1].content_text or ''}")), pair[0]),
            )
            chosen = [doc for _, doc in ranked[:MAX_PASSAGES_PER_LESSON]]
        else:
            chosen = ordered[:MAX_PASSAGES_PER_LESSON]
        return [{"anchor": c.anchor, "heading": c.heading, "text": c.content_text or ""} for c in chosen]

    def _boost_open_topic_lessons(
        self,
        matches: List[Tuple[KnowledgeDocument, float]],
        topic_slug: str,
        q_words: set[str],
        limit: int,
    ) -> List[Tuple[KnowledgeDocument, float]]:
        from rag_service.domains.roadmap.retrieval.relevance import _doc_text, content_words

        if not topic_slug or not q_words or not matches:
            return matches[:limit]
        other_topics = {
            d.topic_slug: content_words(f"{d.topic_slug} {d.topic_title or ''}")
            for d, _ in matches
            if d.topic_slug and d.topic_slug != topic_slug
        }
        top_doc, _ = matches[0]
        if top_doc.topic_slug != topic_slug and any(words and words <= q_words for words in other_topics.values()):
            return matches[:limit]
        boosted: List[Tuple[KnowledgeDocument, float]] = []
        for doc, score in matches:
            in_open_topic = doc.doc_type == "item" and doc.topic_slug == topic_slug
            if in_open_topic and (q_words & content_words(_doc_text(doc))):
                boosted.append((doc, score * 1.15))
            else:
                boosted.append((doc, score))
        boosted.sort(key=lambda pair: (-pair[1], 0 if pair[0].doc_type == "item" else 1))
        return boosted[:limit]

    def _merge_page_document(
        self,
        matches: List[Tuple[KnowledgeDocument, float]],
        page_doc: KnowledgeDocument,
        query: str,
        q_words: set[str],
        is_deictic: bool,
        limit: int,
    ) -> List[Tuple[KnowledgeDocument, float]]:
        from rag_service.domains.roadmap.retrieval.relevance import _doc_text, content_words

        existing_idx = next((i for i, (doc, _) in enumerate(matches) if doc.id == page_doc.id), None)
        if page_doc.doc_type == "topic" and not is_deictic:
            if existing_idx is not None:
                matched_doc, matched_score = matches[existing_idx]
                updated = list(matches)
                updated[existing_idx] = (matched_doc.model_copy(update={"is_current_page": True}), matched_score)
                return updated
            if len(matches) < limit and q_words and (q_words & content_words(_doc_text(page_doc))):
                low_score = min((s for _, s in matches), default=1.0) * 0.9
                return [*matches, (page_doc.model_copy(update={"is_current_page": True}), low_score)][:limit]
            return matches

        if existing_idx is not None:
            matched_doc, matched_score = matches[existing_idx]
            top_score = max((s for _, s in matches), default=matched_score)
            marked = matched_doc.model_copy(update={"is_current_page": True})
            rest = [pair for i, pair in enumerate(matches) if i != existing_idx]
            return [(marked, top_score), *rest][:limit]

        passages = self._select_page_passages(page_doc, query)
        passage_text = " ".join(f"{p.get('heading') or ''} {p.get('text') or ''}" for p in passages)
        shares_page_words = bool(q_words and (q_words & content_words(f"{_doc_text(page_doc)} {passage_text}")))
        cross_topic_hit = bool(matches and matches[0][0].topic_slug and matches[0][0].topic_slug != page_doc.topic_slug)
        if not is_deictic and (not shares_page_words or cross_topic_hit):
            return matches

        pinned_doc = page_doc.model_copy(
            update={
                "is_current_page": True,
                **({"passages": passages} if passages else {}),
            }
        )
        top_score = max((s for _, s in matches), default=1.0)
        return [(pinned_doc, top_score), *matches][:limit]

    async def search_with_page_context(
        self, query: str, page_context: Optional[dict], limit: int = 5
    ) -> List[Tuple[KnowledgeDocument, float]]:
        """Run hybrid search and pin/mark the open Lesson or Topic when the question refers to or matches it."""
        from rag_service.domains.roadmap.retrieval.relevance import asks_about_current_page, content_words

        if page_context:
            await self.ensure_fresh()
        page_doc = self.find_page_document(page_context) if page_context else None
        if page_doc is not None and _is_exclusive_open_lesson_query(query, page_doc):
            passages = self._select_page_passages(page_doc, query)
            pinned_doc = page_doc.model_copy(
                update={
                    "is_current_page": True,
                    **({"passages": passages} if passages else {}),
                }
            )
            return [(pinned_doc, 1.0)]

        topic_slug = str((page_context or {}).get("roadmapSlug") or "").strip()
        is_deictic = asks_about_current_page(query)
        q_words = content_words(query)
        pool_limit = max(limit * 2, 8) if topic_slug and not is_deictic else limit
        raw_matches = await self.search_live_knowledge(query, limit=pool_limit)
        matches = (
            self._boost_open_topic_lessons(raw_matches, topic_slug, q_words, limit)
            if topic_slug and not is_deictic
            else raw_matches[:limit]
        )
        if not page_context:
            return matches
        if page_doc is None:
            page_doc = self.find_page_document(page_context)
        if page_doc is None:
            return matches
        return self._merge_page_document(matches, page_doc, query, q_words, is_deictic, limit)

    def known_item_ids(self) -> set[str]:
        """Ids of every item in the current index (valid targets for `&item=` links)."""
        return {d.id for d in self._vector_store._docs_map.values() if d.doc_type == "item"}

    def known_item_slugs(self) -> set[str]:
        """Slugs of every item in the current index (valid lesson targets: `/<topic>/<lesson>`, `/lessons/<lesson>`)."""
        return {d.item_slug for d in self._vector_store._docs_map.values() if d.doc_type == "item" and d.item_slug}

    def title_vocabulary(self) -> set[str]:
        """Technical terms in indexed titles, for routing statements that name a lesson ("LLM", "chunking").

        Only ASCII words of 3+ letters: Vietnamese syllables in titles ("giá" in "Đánh giá") are too common
        to say a message is about a lesson.
        """
        from rag_service.domains.roadmap.retrieval.relevance import title_terms

        words: set[str] = set()
        for doc in self._vector_store._docs_map.values():
            if _is_index_meta(doc):
                words |= title_terms(doc.title)
        return words

    def start_background_sync(self) -> None:
        """Index at startup, in the background: the first chat turn does not have to wait for it."""
        if not self._is_synced:
            self._start_sync()

    async def _wait_for_index(self) -> None:
        """Wait for the first index, for SYNC_WAIT_SECONDS at most. The sync itself keeps running after that."""
        if self._is_synced:
            return
        self.start_background_sync()
        if self._sync_task is not None:
            await asyncio.wait({self._sync_task}, timeout=SYNC_WAIT_SECONDS)

    async def catalog(self):
        """Names of the roadmap's topics and lessons, for grounding a change (target_grounding.py)."""
        from rag_service.domains.roadmap.router.target_grounding import Catalog

        await self.ensure_fresh()
        docs = self._vector_store._docs_map
        if getattr(self, "_catalog_of", None) is not docs:
            self._catalog = Catalog.from_documents(docs.values())
            self._catalog_of = docs
        return self._catalog

    async def query_vector(self, text: str):
        """The query embedding the search will use (cached, so the search does not embed it again); None offline."""
        from rag_service.core.retrieval.hybrid import _QUERY_VECTORS

        cached = _QUERY_VECTORS.get(text)
        if cached is not None:
            return cached
        embedder = self._vector_store._get_embedder()
        if embedder is None:
            return None
        try:
            vec = await asyncio.to_thread(embedder.embed_query, text)
        except Exception as exc:
            print(f"[HybridRagEngine] Query embedding failed ({type(exc).__name__}: {str(exc)[:120]})")
            return None
        _QUERY_VECTORS.put(text, vec)
        return vec

    def centroids(self):
        """Domain signals from the indexed vectors (scope_centroid.py); None without embeddings. Rebuilt after a sync."""
        from rag_service.domains.roadmap.retrieval.scope_centroid import DomainCentroids

        docs = self._vector_store._docs_map
        if getattr(self, "_centroids_of", None) is not docs:
            self._centroids = DomainCentroids.from_store(self._vector_store)
            self._centroids_of = docs
        return self._centroids

    def corpus_vocabulary(self) -> set[str]:
        """Content words of the current index, for the on-topic gate; rebuilt after each sync."""
        from rag_service.domains.roadmap.retrieval.relevance import corpus_vocabulary

        docs = self._vector_store._docs_map
        if getattr(self, "_vocabulary_of", None) is not docs:
            self._vocabulary = corpus_vocabulary(d for d in docs.values() if _is_index_meta(d))
            self._vocabulary_of = docs
        return self._vocabulary

    def known_topic_slugs(self) -> set[str]:
        """Slugs of every roadmap in the current index (valid topic targets: `/<topic>`, `/topic/<topic>`)."""
        return {d.topic_slug for d in self._vector_store._docs_map.values() if d.topic_slug}

    def meta_documents(self) -> List[KnowledgeDocument]:
        """Topic and Lesson documents currently indexed (excludes chunks)."""
        return [d for d in self._vector_store._docs_map.values() if _is_index_meta(d)]

    async def document_similarities(self, query: str) -> Optional[dict[str, float]]:
        """Cosine similarity of `query` against every embedded document (None when embeddings are unavailable)."""
        await self.ensure_fresh()
        q_emb = await self._vector_store.query_embedding(query)
        return self._vector_store._similarities(query, q_emb=q_emb)

    def topic_centroids(self) -> dict[str, List[float]]:
        """Mean embedding vector per Topic slug across its indexed Topic and Lesson documents."""
        from rag_service.domains.roadmap.retrieval.scope_centroid import _mean

        docs = self._vector_store._docs_map
        if getattr(self, "_topic_centroids_of", None) is not docs:
            vectors = self._vector_store._vectors
            by_topic: dict[str, List[List[float]]] = {}
            for doc_id, doc in docs.items():
                if not _is_index_meta(doc) or not doc.topic_slug:
                    continue
                vec = vectors.get(doc_id)
                if vec is not None:
                    by_topic.setdefault(doc.topic_slug, []).append(vec)
            self._topic_centroids = {slug: _mean(vecs) for slug, vecs in by_topic.items() if vecs}
            self._topic_centroids_of = docs
        return self._topic_centroids

    def format_knowledge_context(self, matches: List[Tuple[KnowledgeDocument, float]]) -> str:
        """Format retrieved live knowledge into structured markdown context for the LLM."""
        if not matches:
            return "Không tìm thấy tài liệu phù hợp trong cơ sở dữ liệu hệ thống."

        lines = ["### 📚 Thông Tin Tìm Thấy Trong Hệ Thống:"]
        for doc, _score in matches:
            if doc.doc_type == "item":
                lines.append(
                    f"\n#### 📖 Bài học: [{doc.title}]({lesson_href(doc)})\n"
                    f"- **Lộ trình:** {doc.topic_title} (`{doc.topic_slug}`)\n"
                    f"- **Mục:** {doc.section or 'Chung'}\n"
                    f"- **Mô tả:** {doc.description or 'Chưa có mô tả'}\n"
                )
                lines.extend(f"- {line}" for line in lesson_context_lines(doc))
            elif doc.doc_type == "topic":
                lines.append(
                    f"\n#### 🗺️ Lộ trình (Topic): [{doc.title}]({knowledge_href(doc)})\n"
                    + (f"- **Mô tả:** {doc.description}\n" if doc.description else "")
                    + (f"- **Cấu trúc lộ trình:** {doc.content_text}\n" if doc.content_text else "")
                )

        return "\n".join(lines)

    def format_fallback_answer(self, matches: List[Tuple[KnowledgeDocument, float]]) -> str:
        if not matches:
            return "Không tìm thấy tài liệu phù hợp trong cơ sở dữ liệu hệ thống."

        item_docs = [doc for doc, _ in matches if doc.doc_type == "item"]
        primary_items = item_docs[:1]
        extra_items = item_docs[1:3]
        lines: list[str] = []

        for doc in primary_items:
            lines.append(f"### 📖 [{doc.title}]({lesson_href(doc)})")
            lines.append(f"*{doc.topic_title} · {doc.section or 'Chung'}*")
            if doc.description:
                lines.append(doc.description.strip())
            snippet = self._compact_lesson_snippet(doc)
            if snippet:
                lines.append(f"> {snippet}")
            lines.append("")

        if not primary_items:
            for doc, _ in matches[:2]:
                lines.append(f"### 🗺️ [{doc.title}]({knowledge_href(doc)})")
                if doc.description:
                    lines.append(doc.description.strip())
                elif doc.content_text:
                    lines.append(doc.content_text.strip())
                lines.append("")

        if extra_items:
            related = ", ".join(f"[{d.title}]({lesson_href(d)})" for d in extra_items)
            lines.append(f"**Xem thêm:** {related}")

        return "\n".join(lines).strip()

    @staticmethod
    def _compact_lesson_snippet(doc: KnowledgeDocument, max_chars: int = 220) -> str:
        raw = ""
        if doc.passages:
            top = doc.passages[0]
            heading = str(top.get("heading") or "").strip()
            body = " ".join(str(top.get("text") or "").split())
            raw = f"**{heading}:** {body}" if heading and body else body
        elif doc.content_text:
            raw = " ".join(doc.content_text.split())
        if len(raw) <= max_chars:
            return raw
        clipped = raw[:max_chars].rsplit(" ", 1)[0]
        return f"{clipped}…"


def fold_chunks(
    hits: List[Tuple[KnowledgeDocument, float]], docs: dict, limit: int
) -> List[Tuple[KnowledgeDocument, float]]:
    """Ranked hits → topics and lessons only, each once, at its best rank; chunks become their lesson's passages."""
    order: List[str] = []
    scores: dict = {}
    passages: dict = {}
    for doc, score in hits:
        key = doc.parent_id if doc.doc_type == "chunk" else doc.id
        if not key or key not in docs:
            continue  # a chunk whose lesson left the index in a swap
        if key not in scores:
            order.append(key)
            scores[key] = score
        if doc.doc_type == "chunk" and len(passages.setdefault(key, [])) < MAX_PASSAGES_PER_LESSON:
            passages[key].append({"anchor": doc.anchor, "heading": doc.heading, "text": doc.content_text or ""})

    results = []
    for key in order[:limit]:
        doc = docs[key]
        if passages.get(key):
            doc = doc.model_copy(update={"passages": passages[key]})
        results.append((doc, scores[key]))
    return results


# Global singleton instance
rag_engine = HybridRagEngine()
MiniRagEngine = HybridRagEngine
