"""Hybrid Vector & Full-Text Search Store.

Uses SQLite FTS5 for BM25 keyword retrieval combined with vector embeddings
(Google gemini-embedding-001 or TF-IDF/cosine similarity) via Reciprocal Rank Fusion (RRF).
"""

from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path

import math
import os
import re
import sqlite3
import threading
import time
import unicodedata
from collections import OrderedDict
from typing import Any, Callable, List, Optional, Sequence, Tuple

from rag_service.config import settings


EMBEDDING_CACHE_PATH = Path(__file__).resolve().parents[2] / "data" / "embedding_cache.json"
EMBEDDING_MODEL = "models/gemini-embedding-001"
# Seconds between embed requests (~90/min, under the 100/min free-tier limit)
EMBEDDING_REQUEST_INTERVAL = 0.67
# Query embeddings kept in memory (one embed request saved per repeated question)
QUERY_CACHE_SIZE = 512
# Hybrid results below this cosine similarity are dropped. On tests/eval_retrieval.py the lowest
# relevant match scored 0.688 and the highest unrelated query 0.654. Re-check with the eval
# when changing the embedding model.
VECTOR_MIN_SIMILARITY = 0.665
# Text columns of the FTS table when a domain does not name its own
DEFAULT_TEXT_FIELDS = ("title", "searchable_text")

# Question words and fillers that match nearly every document under BM25 OR-queries.
# words such as "bài", "website", "trang" describe the site itself; a domain's searchable_text may repeat them.
FTS_STOPWORDS = {
    "là", "gì", "của", "và", "các", "những", "cho", "có", "không", "được", "trong", "về", "với",
    "này", "đó", "thế", "nào", "sao", "làm", "như", "một", "bao", "nhiêu", "hãy", "giúp", "tôi",
    "mình", "bạn", "hỏi", "xin", "ạ", "nhé", "the", "a", "an", "is", "what", "how", "of", "to", "in", "for",
    "hay", "hoặc", "bài", "website", "web", "trang", "any", "or", "and", "are", "there",
}


# Docs whose own words (title + description + content) are fewer than this are "thin".
# Documents this short are matched by name only (see the domain's thin rule)


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text) if text else ""


def _embedding_key(text: str) -> str:
    """Cache key covers the full normalized text and model so edits past char 1,000 invalidate old vectors."""
    return hashlib.sha1(f"{EMBEDDING_MODEL}\n{_nfc(text)}".encode("utf-8"), usedforsecurity=False).hexdigest()


def embedding_cache_path() -> Path:
    """EMBEDDING_CACHE_PATH from the environment (a persistent disk on the host keeps vectors across deploys,
    ADR-0006), else the file inside the image, which a deploy wipes."""
    configured = os.environ.get("EMBEDDING_CACHE_PATH", "").strip()
    return Path(configured) if configured else EMBEDDING_CACHE_PATH


# The cache file as last read or written: parsing several MB of JSON on every sync is skipped while it is unchanged
_cache_state: dict[str, Any] = {"path": None, "mtime": None, "data": {}}


def _cache_mtime(path: Path) -> Optional[int]:
    try:
        return path.stat().st_mtime_ns
    except OSError:
        return None


def _load_embedding_cache() -> dict:
    path = embedding_cache_path()
    mtime = _cache_mtime(path)
    if _cache_state["path"] == path and _cache_state["mtime"] == mtime:
        return _cache_state["data"]
    try:
        data = json.loads(path.read_text(encoding="utf-8")) if mtime is not None else {}
    except (OSError, ValueError):
        data = {}
    _cache_state.update(path=path, mtime=mtime, data=data)
    return data


def _save_embedding_cache(cache: dict) -> None:
    """Atomic: a crash mid-write leaves the previous file, never a truncated one on the persistent disk."""
    path = embedding_cache_path()
    tmp = path.with_name(f"{path.name}.tmp")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps(cache), encoding="utf-8")
        os.replace(tmp, path)
        _cache_state.update(path=path, mtime=_cache_mtime(path), data=cache)
    except OSError as exc:
        print(f"[VectorStore] Could not write embedding cache: {exc}")



def _embed_with_quota_retry(embedder, text: str, attempts: int = 8) -> list[float]:
    """Embed one text; on a 429 quota error wait for the window to reset and retry."""
    for attempt in range(1, attempts + 1):
        try:
            return embedder.embed_documents([text])[0]
        except Exception as exc:
            if "RESOURCE_EXHAUSTED" not in str(exc) or attempt == attempts:
                raise
            time.sleep(40)
    raise RuntimeError("unreachable")

class RotatingEmbeddings:
    """Several embedding keys: a rate-limited key hands the call to the next (as llm_keys does for chat).

    Without it one exhausted free-tier key turned every search into FTS5 only (embedding_degraded).
    """

    def __init__(self, embedders: List[Any]) -> None:
        self._embedders = embedders
        self._current = 0

    def _call(self, method: str, arg: Any) -> Any:
        from rag_service.llm_keys import is_rate_limited

        last: Optional[BaseException] = None
        for step in range(len(self._embedders)):
            i = (self._current + step) % len(self._embedders)
            try:
                result = getattr(self._embedders[i], method)(arg)
                self._current = i
                return result
            except Exception as exc:
                if not is_rate_limited(exc):
                    raise
                last = exc
        raise last  # type: ignore[misc]

    def embed_query(self, text: str) -> List[float]:
        return self._call("embed_query", text)

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        return self._call("embed_documents", texts)


class _QueryVectorCache:
    """Recent query embeddings in memory, so a repeated question costs no embed request.

    Kept apart from the document cache: a query is embedded with embed_query, a document with
    embed_documents, and the two give different vectors for the same text.
    """

    def __init__(self, size: int = QUERY_CACHE_SIZE) -> None:
        self._size = size
        self._items: "OrderedDict[str, List[float]]" = OrderedDict()
        self._lock = threading.Lock()  # filled from worker threads too (query_embedding)

    def get(self, query: str) -> Optional[List[float]]:
        key = _embedding_key(query)
        with self._lock:
            vec = self._items.get(key)
            if vec is not None:
                self._items.move_to_end(key)
        return vec

    def put(self, query: str, vec: List[float]) -> None:
        key = _embedding_key(query)
        with self._lock:
            self._items[key] = vec
            self._items.move_to_end(key)
            while len(self._items) > self._size:
                self._items.popitem(last=False)

    def clear(self) -> None:
        self._items.clear()


_QUERY_VECTORS = _QueryVectorCache()
# Default of `q_emb`: embed the query here. None means it was already tried and is unavailable.
_EMBED_QUERY: Any = object()


# The warning is printed at most this often; every degraded turn is still flagged in its trace
DEGRADED_LOG_INTERVAL = 60.0
_last_degraded_log = [0.0]


def _flag_degraded(reason: str) -> None:
    from rag_service.observability import current_trace

    now = time.monotonic()
    if now - _last_degraded_log[0] > DEGRADED_LOG_INTERVAL:
        _last_degraded_log[0] = now
        print(f"[VectorStore] Query embedding unavailable ({reason}); searching with FTS5 only.")
    if (trace := current_trace()) is not None:
        trace.flags["embedding_degraded"] = True


def _cosine_similarity(v1: List[float], v2: List[float]) -> float:
    dot = sum(a * b for a, b in zip(v1, v2, strict=True))
    norm1 = math.sqrt(sum(a * a for a in v1))
    norm2 = math.sqrt(sum(b * b for b in v2))
    if norm1 == 0 or norm2 == 0:
        return 0.0
    return dot / (norm1 * norm2)


class HybridVectorStore:
    """In-memory or persistent SQLite FTS5 + Vector hybrid index."""

    def __init__(
        self,
        db_path: str = ":memory:",
        thin: Optional[Callable[[Any], bool]] = None,
        min_similarity: float = VECTOR_MIN_SIMILARITY,
        text_fields: Sequence[str] = DEFAULT_TEXT_FIELDS,
    ) -> None:
        """`thin(doc)` marks documents to match by name only; the domain supplies it (None = none are thin).

        `text_fields` are the document attributes stored and searched by FTS5, in that order. A domain
        passes its own list; `searchable_text` must be one of them (it is embedded).
        """
        if "searchable_text" not in text_fields:
            raise ValueError("text_fields must include 'searchable_text'")
        self._db_path = db_path
        self._thin = thin or (lambda doc: False)
        self._min_similarity = min_similarity
        self._fields = tuple(text_fields)
        self._embedder = None
        self._docs_map: dict[str, Any] = {}
        self._doc_hashes: dict[str, str] = {}
        self._vectors: dict[str, List[float]] = {}
        self._cache_hits: int = 0
        self._cache_lookups: int = 0
        self._generation: int = 0
        self.conn = self._connect()

    @property
    def generation(self) -> int:
        return self._generation

    @property
    def vectors_pending(self) -> int:
        if self._get_embedder() is None:
            return 0
        return sum(1 for doc_id in self._docs_map if doc_id not in self._vectors)

    @property
    def vectors_cached(self) -> int:
        return len(self._vectors)

    @property
    def cache_hit_rate(self) -> Optional[float]:
        if self._cache_lookups == 0:
            return None
        return round(self._cache_hits / self._cache_lookups, 4)

    def export_embedding_cache(self) -> dict[str, list[float]]:
        """Return a shallow copy of the persisted SHA-1 -> vector dictionary."""
        return dict(_load_embedding_cache())

    def merge_embedding_cache(self, incoming: dict[str, list[float]]) -> int:
        """Merge validated SHA-1 -> vector entries into the local cache without overwriting newer vectors."""
        if not incoming:
            return 0
        cache = dict(_load_embedding_cache())
        added = 0
        for key, vec in incoming.items():
            if isinstance(key, str) and len(key) == 40 and isinstance(vec, list) and vec and key not in cache:
                cache[key] = vec
                added += 1
        if added > 0:
            _save_embedding_cache(cache)
        return added

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self._db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        with conn:
            conn.execute(
                """
                CREATE VIRTUAL TABLE IF NOT EXISTS fts_docs USING fts5(
                    id UNINDEXED,
                    {columns},
                    tokenize = 'unicode61'
                )
                """.format(columns=",\n                    ".join(self._fields))
            )
        return conn

    def _get_embedder(self):
        if self._embedder is not None:
            return self._embedder
        from rag_service.llm_keys import parse_keys

        keys = parse_keys(
            settings.gemini_api_key or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "",
            settings.gemini_api_keys or os.environ.get("GEMINI_API_KEYS", ""),
        )
        if keys:
            try:
                from langchain_google_genai import GoogleGenerativeAIEmbeddings

                embedders = [GoogleGenerativeAIEmbeddings(model=EMBEDDING_MODEL, google_api_key=k) for k in keys]
                self._embedder = embedders[0] if len(embedders) == 1 else RotatingEmbeddings(embedders)
            except Exception as exc:
                print(f"[VectorStore] Embeddings init warning: {exc}")
        return self._embedder

    def _doc_row_values(self, doc: Any) -> tuple[str, ...]:
        return tuple(_nfc(str(getattr(doc, f) or "")) for f in self._fields)

    def index_documents(self, docs: List[Any]) -> int:
        """Phase 1: Atomically swap an updated FTS5 connection while incrementally diffing rows and vectors."""
        docs_map: dict[str, Any] = {}
        new_hashes: dict[str, str] = {}
        vectors: dict[str, List[float]] = {}
        placeholders = ", ".join("?" * (len(self._fields) + 1))
        insert_sql = f"INSERT INTO fts_docs (id, {', '.join(self._fields)}) VALUES ({placeholders})"  # noqa: S608 -- internal validated field tuple; values parameterized

        prev_hashes = self._doc_hashes
        removed_ids = set(prev_hashes) - {d.id for d in docs}

        if prev_hashes and self._db_path == ":memory:":
            conn = sqlite3.connect(":memory:", check_same_thread=False)
            conn.row_factory = sqlite3.Row
            self.conn.backup(conn)
        else:
            conn = self._connect()
            prev_hashes = {}

        with conn:
            if not prev_hashes and self._db_path != ":memory:":
                conn.execute("DELETE FROM fts_docs")
            for doc_id in removed_ids:
                conn.execute("DELETE FROM fts_docs WHERE id = ?", (doc_id,))

            for d in docs:
                docs_map[d.id] = d
                row_vals = self._doc_row_values(d)
                digest = hashlib.sha1("\x1f".join(row_vals).encode("utf-8"), usedforsecurity=False).hexdigest()
                new_hashes[d.id] = digest
                if prev_hashes.get(d.id) == digest:
                    continue
                if d.id in prev_hashes:
                    conn.execute("DELETE FROM fts_docs WHERE id = ?", (d.id,))
                conn.execute(insert_sql, (d.id, *row_vals))

        old_hashes = self._doc_hashes
        cache = _load_embedding_cache()
        hits = 0
        for d in docs:
            if old_hashes.get(d.id) == new_hashes[d.id] and d.id in self._vectors:
                vectors[d.id] = self._vectors[d.id]
                hits += 1
                continue
            key = _embedding_key(d.searchable_text)
            if key in cache:
                vectors[d.id] = cache[key]
                hits += 1

        self._cache_lookups += len(docs)
        self._cache_hits += hits
        self._generation += 1
        self.conn, self._docs_map, self._doc_hashes, self._vectors = conn, docs_map, new_hashes, vectors
        return self._generation

    def _apply_cached_vector_if_current(
        self,
        doc_id: str,
        key: str,
        vec: list[float],
        generation: Optional[int],
    ) -> bool:
        if generation is not None and self._generation != generation:
            return False
        cur_doc = self._docs_map.get(doc_id)
        if cur_doc is None or _embedding_key(cur_doc.searchable_text) != key:
            return False
        self._vectors[doc_id] = vec
        return True

    def _hydrate_vectors_from_cache(
        self,
        cache: dict[str, list[float]],
        generation: Optional[int],
    ) -> list[tuple[str, str, str]]:
        missing: list[tuple[str, str, str]] = []
        for doc_id, doc in list(self._docs_map.items()):
            if doc_id in self._vectors:
                continue
            key = _embedding_key(doc.searchable_text)
            if key in cache and self._apply_cached_vector_if_current(
                doc_id, key, cache[key], generation
            ):
                continue
            missing.append((doc_id, key, _nfc(doc.searchable_text)[:3000]))
        return missing

    def embed_missing_documents(self, generation: Optional[int] = None) -> int:
        """Phase 2: Embed documents whose vectors are missing from cache."""
        embedder = self._get_embedder()
        if embedder is None or (generation is not None and self._generation != generation):
            return 0

        cache = _load_embedding_cache()
        missing = self._hydrate_vectors_from_cache(cache, generation)
        if not missing:
            return 0

        embedded_count = 0
        try:
            for n, (doc_id, key, text) in enumerate(missing, start=1):
                if generation is not None and self._generation != generation:
                    break
                vec = cache.get(key)
                if vec is None:
                    vec = _embed_with_quota_retry(embedder, text)
                    cache[key] = vec
                    if n % 20 == 0:
                        _save_embedding_cache(cache)
                    if n < len(missing):
                        time.sleep(EMBEDDING_REQUEST_INTERVAL)
                if self._apply_cached_vector_if_current(doc_id, key, vec, generation):
                    embedded_count += 1
            _save_embedding_cache(cache)
        except Exception:
            _save_embedding_cache(cache)
            raise

        return embedded_count

    def _normalize_filters(self, where: Optional[dict[str, str]]) -> list[tuple[str, str]]:
        if not where:
            return []
        return [
            (k, str(v).strip().lower())
            for k, v in where.items()
            if k in self._fields and str(v or "").strip()
        ]

    @staticmethod
    def _matches_filters(doc: Any, filters: list[tuple[str, str]]) -> bool:
        return all(str(getattr(doc, k, "") or "").lower() == val for k, val in filters)

    def _execute_fts_rows(
        self, query: str, match_query: str, filters: list[tuple[str, str]], limit: int
    ) -> list[tuple[Any, float]]:
        cur = self.conn.cursor()
        extra_sql = "".join(f" AND lower({k}) = ?" for k, _ in filters)
        filter_vals = [val for _, val in filters]
        try:
            sql = (
                f"SELECT id, rank FROM fts_docs WHERE fts_docs MATCH ?{extra_sql} "  # noqa: S608 -- validated fields
                "ORDER BY rank LIMIT ?"
            )
            cur.execute(sql, (match_query, *filter_vals, limit))
            return [
                (self._docs_map[r["id"]], abs(float(r["rank"])))
                for r in cur.fetchall()
                if r["id"] in self._docs_map
            ]
        except sqlite3.OperationalError:
            like_arg = f"%{query}%"
            sql = (
                f"SELECT id FROM fts_docs WHERE (title LIKE ? OR searchable_text LIKE ?){extra_sql} LIMIT ?"  # noqa: S608 -- validated fields
            )
            cur.execute(sql, (like_arg, like_arg, *filter_vals, limit))
            return [
                (self._docs_map[r["id"]], 1.0)
                for r in cur.fetchall()
                if r["id"] in self._docs_map
            ]

    def search_fts(
        self, query: str, limit: int = 10, where: Optional[dict[str, str]] = None
    ) -> List[Tuple[Any, float]]:
        """Search via SQLite FTS5 BM25 ranking with optional field equality pre-filter."""
        query = _nfc(query)
        all_tokens = re.findall(r"\w+", query.lower())
        # Keep stopwords only when the query has nothing else (e.g. a one-word query).
        tokens = [t for t in all_tokens if t not in FTS_STOPWORDS] or all_tokens
        if not tokens:
            return []

        filters = self._normalize_filters(where)
        match_query = " OR ".join([f'"{t}"' for t in tokens])
        results = self._execute_fts_rows(query, match_query, filters, limit)
        if not filters:
            return results
        return [(doc, score) for doc, score in results if self._matches_filters(doc, filters)]

    def _query_embedding(self, query: str) -> Optional[List[float]]:
        """Vector of the query, from the cache or the embedding API; None when vectors are unavailable.

        With an embedder configured, None means the search runs on FTS5 alone: the trace is flagged
        `embedding_degraded` so those turns can be found.
        """
        embedder = self._get_embedder()
        if not embedder:
            return None
        if not self._vectors:
            _flag_degraded("no document vectors")
            return None
        query = _nfc(query)
        q_emb = _QUERY_VECTORS.get(query)
        hit = q_emb is not None
        if q_emb is None:
            try:
                q_emb = embedder.embed_query(query)
            except Exception as exc:
                _flag_degraded(f"{type(exc).__name__}: {str(exc)[:120]}")
                return None
            _QUERY_VECTORS.put(query, q_emb)
        from rag_service.observability import current_trace

        if (trace := current_trace()) is not None:
            trace.flags["embedding_cache_hit"] = hit
        return q_emb

    async def query_embedding(self, query: str) -> Optional[List[float]]:
        """_query_embedding in a worker thread: the API call must not block the event loop."""
        return await asyncio.to_thread(self._query_embedding, query)

    def _similarities(
        self, query: str, where: Optional[dict[str, str]] = None, q_emb: Optional[List[float]] = _EMBED_QUERY
    ) -> dict[str, float] | None:
        """Cosine similarity of the query to every embedded doc; None when vectors are unavailable."""
        if q_emb is _EMBED_QUERY:
            q_emb = self._query_embedding(query)
        if q_emb is None:
            return None
        filters = self._normalize_filters(where)
        return {
            doc_id: _cosine_similarity(q_emb, emb)
            for doc_id, emb in self._vectors.items()
            if doc_id in self._docs_map
            and (not filters or self._matches_filters(self._docs_map[doc_id], filters))
        }

    def search_vector(
        self, query: str, limit: int = 10, where: Optional[dict[str, str]] = None
    ) -> List[Tuple[Any, float]]:
        """Search via dense vector cosine similarity."""
        sims = self._similarities(query, where=where)
        if not sims:
            return []
        scored = sorted(sims.items(), key=lambda x: x[1], reverse=True)[:limit]
        return [(self._docs_map[doc_id], sim) for doc_id, sim in scored]

    def hybrid_search(
        self,
        query: str,
        limit: int = 5,
        where: Optional[dict[str, str]] = None,
        q_emb: Optional[List[float]] = _EMBED_QUERY,
    ) -> List[Tuple[Any, float]]:
        """Combine FTS5 BM25 and Vector Search using Reciprocal Rank Fusion (RRF).

        With embeddings, docs below the similarity threshold are dropped, so an unrelated query
        returns nothing instead of the closest unrelated docs. Without them it is FTS only.
        Async callers pass `q_emb` from query_embedding(), so nothing here waits for the network.
        """
        docs = self._docs_map  # snapshot: a background re-index may swap the maps mid-search
        fts_res = self.search_fts(query, limit=limit * 2, where=where)
        sims = self._similarities(query, where=where, q_emb=q_emb)
        if not sims:
            return fts_res[:limit]

        def relevant(doc: Any) -> bool:
            # Docs left unembedded (e.g. quota ran out mid-index) cannot be judged, so keep them.
            return doc.id not in sims or sims[doc.id] >= self._min_similarity

        fts_res = [(d, s) for d, s in fts_res if relevant(d)]
        # Thin documents only count when the query names them (FTS); never on cosine alone.
        top = sorted(
            ((i, s) for i, s in sims.items() if i in docs and not self._thin(docs[i])),
            key=lambda x: x[1],
            reverse=True,
        )[: limit * 2]
        vec_res = [(docs[i], s) for i, s in top if s >= self._min_similarity]

        if not vec_res:
            return fts_res[:limit]
        if not fts_res:
            return vec_res[:limit]

        best_fts = max((s for _, s in fts_res), default=0.0)
        rrf_scores: dict[str, float] = {}
        for rank, (doc, fts_score) in enumerate(fts_res):
            weight = 1.0 + (fts_score / best_fts) if doc.id not in sims and best_fts > 0 else 1.0
            rrf_scores[doc.id] = rrf_scores.get(doc.id, 0.0) + (weight / (60.0 + rank + 1.0))
        for rank, (doc, _) in enumerate(vec_res):
            rrf_scores[doc.id] = rrf_scores.get(doc.id, 0.0) + (1.0 / (60.0 + rank + 1.0))

        sorted_ids = sorted(rrf_scores.items(), key=lambda x: x[1], reverse=True)
        by_id = {d.id: d for d, _ in fts_res + vec_res}
        return [(by_id[doc_id], score) for doc_id, score in sorted_ids[:limit]]
