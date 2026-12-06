from __future__ import annotations

import time
from fastapi.testclient import TestClient

from news_worker.config import Settings
from news_worker.server import create_app
from news_worker import summarizer


def test_internal_stats_requires_valid_internal_key():
    cfg = Settings(
        internal_api_key="secret-internal",
        admin_api_key="admin-k",
        gemini_api_keys="gem-1,gem-2",
        groq_api_keys="groq-1",
        worker_concurrency=4,
    )
    summarizer.clear_rate_limit_cooldowns()
    summarizer._KEY_COOLDOWN_UNTIL["gem-1"] = time.monotonic() + 30.0

    app = create_app(custom_settings=cfg, enable_worker_loop=False)
    with TestClient(app) as client:
        unauth = client.get("/internal/stats")
        assert unauth.status_code == 401

        ok = client.get("/internal/stats", headers={"x-internal-key": "secret-internal"})
        assert ok.status_code == 200
        assert ok.json() == {
            "inFlightJobs": 0,
            "maxConcurrency": 4,
            "geminiKeysCoolingDown": 1,
            "groqKeysCoolingDown": 0,
        }
    summarizer.clear_rate_limit_cooldowns()
