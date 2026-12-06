"""Remote R2 private embedding cache sync via Next.js internal endpoint.

Stores ONLY SHA-1 digests -> float vectors (gzipped JSON) so cold starts on stateless
containers avoid re-embedding unchanged documents while keeping private content off the wire.
"""

from __future__ import annotations

import gzip
import json
from typing import Optional

import httpx

from rag_service.config import settings


def _remote_cache_enabled() -> bool:
    return (
        settings.rag_adapter_mode == "http"
        and bool(settings.nextjs_api_base_url.strip())
        and bool(settings.admin_api_key.strip())
    )


async def fetch_remote_embedding_cache() -> dict[str, list[float]]:
    if not _remote_cache_enabled():
        return {}
    url = f"{settings.nextjs_api_base_url.rstrip('/')}/api/v1/roadmaps/embedding-cache"
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(url, headers={"x-admin-key": settings.admin_api_key})
            if resp.status_code != 200:
                return {}
            data = resp.json()
            vectors = data.get("vectors") if isinstance(data, dict) else None
            return vectors if isinstance(vectors, dict) else {}
    except Exception as exc:
        print(f"[RemoteEmbeddingCache] fetch skipped ({type(exc).__name__}): {exc}")
        return {}


async def push_remote_embedding_cache(vectors: dict[str, list[float]]) -> Optional[int]:
    if not _remote_cache_enabled() or not vectors:
        return None
    url = f"{settings.nextjs_api_base_url.rstrip('/')}/api/v1/roadmaps/embedding-cache"
    try:
        compressed = gzip.compress(json.dumps({"vectors": vectors}).encode("utf-8"))
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.put(
                url,
                content=compressed,
                headers={
                    "x-admin-key": settings.admin_api_key,
                    "content-encoding": "gzip",
                    "content-type": "application/json",
                },
            )
            if resp.status_code != 200:
                return None
            body = resp.json()
            return int(body.get("count", 0)) if isinstance(body, dict) else None
    except Exception as exc:
        print(f"[RemoteEmbeddingCache] push skipped ({type(exc).__name__}): {exc}")
        return None
