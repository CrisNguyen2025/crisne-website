# Docs index

Khi có mâu thuẫn, thứ tự ưu tiên là: **Core → Runbook → Working**. Một ADR `accepted` thắng mọi plan hay context cũ.

## Core: nguồn sự thật

| File                                                                   | Nội dung                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------- |
| [`../GLOSSARY.md`](../GLOSSARY.md)                                     | Thuật ngữ domain (chỉ thuật ngữ)                   |
| [`adr/`](adr/)                                                         | Quyết định kiến trúc                               |
| [`code-intel/CRIS_WORKSPACE_MAP.md`](code-intel/CRIS_WORKSPACE_MAP.md) | Bản đồ kiến trúc & luồng xử lý logic của workspace |
| [`DEPLOY_ENV.md`](DEPLOY_ENV.md)                                       | ENV của Vercel và Render                           |
| [`PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md)                         | Cấu trúc thư mục                                   |

Core docs được ghi trong buổi `/grill-with-docs` hoặc khi Owner yêu cầu (xem section "Core docs" trong `CLAUDE.md` / `AGENTS.md`).

### ADR

| #                                                                          | Quyết định                                                                                                                                 | Status                 |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| [0001](adr/0001-roadmap-assistant-separate-python-service.md)              | Roadmap Assistant là service Python riêng                                                                                                  | accepted               |
| [0002](adr/0002-roadmap-assistant-access-via-proxy.md)                     | Chỉ nhận request qua proxy Next.js, quyền ghi theo Actor                                                                                   | accepted               |
| [0003](adr/0003-langfuse-owns-feedback.md)                                 | Langfuse là nơi duy nhất giữ Feedback và Golden Set                                                                                        | superseded by ADR-0011 |
| [0004](adr/0004-embeddings-always-gemini.md)                               | Embeddings luôn dùng Gemini                                                                                                                | accepted               |
| [0005](adr/0005-turso-for-production-database.md)                          | Turso cho database production                                                                                                              | accepted               |
| [0006](adr/0006-in-memory-vector-search.md)                                | Tìm kiếm vector trong bộ nhớ                                                                                                               | accepted               |
| [0007](adr/0007-glossary-accepts-synonyms.md)                              | Glossary chấp nhận tên đồng nghĩa qua `_Also_`                                                                                             | accepted               |
| [0008](adr/0008-drop-level-group-by-name.md)                               | Bỏ Level, Group là nhóm Lesson có tên                                                                                                      | superseded by ADR-0009 |
| [0009](adr/0009-topic-holds-lessons-by-section.md)                         | Topic chứa Lesson trực tiếp, Section thay cho Layer và Group                                                                               | superseded by ADR-0024 |
| [0010](adr/0010-lesson-status-known-learning-target.md)                    | Lesson có trạng thái: target, learning, known                                                                                              | accepted               |
| [0011](adr/0011-drop-knowledge-triage.md)                                  | Bỏ Knowledge Triage, Langfuse vẫn giữ Feedback và Golden Set                                                                               | accepted               |
| [0012](adr/0012-owner-thread-state-in-turso.md)                            | Thread Owner lưu ở Turso, Thread Visitor chỉ trong RAM                                                                                     | accepted               |
| [0013](adr/0013-flat-lesson-urls-and-global-slugs.md)                      | URL bài học phẳng /lessons/[lessonSlug] và slug duy nhất toàn cục                                                                          | superseded by ADR-0014 |
| [0014](adr/0014-topic-scoped-urls-and-heading-anchors.md)                  | URL theo Topic /[topicSlug]/[lessonSlug], anchor heading theo slug                                                                         | accepted               |
| [0015](adr/0015-abot-owner-memory.md)                                      | Owner Memory xuyên Thread lưu ở Turso, cách ly hoàn toàn với Visitor                                                                       | superseded by ADR-0020 |
| [0016](adr/0016-news-ingest-worker-separate-service.md)                    | News Ingest Worker là service Python riêng, chỉ xử lý từng News Item                                                                       | accepted               |
| [0017](adr/0017-owner-only-statement-provenance.md)                        | Provenance gắn theo từng câu trong Lesson, chỉ Owner thấy                                                                                  | accepted               |
| [0018](adr/0018-owner-only-site-except-public-news.md)                     | Site chỉ dành cho Owner, trừ Public News                                                                                                   | superseded by ADR-0019 |
| [0019](adr/0019-owner-only-site-no-public-news.md)                         | Site chỉ dành cho Owner, bỏ Public News                                                                                                    | superseded by ADR-0022 |
| [0020](adr/0020-rovo-owner-memory-and-observations.md)                     | Rovo-style Owner Memory (Explicit + Observation), Kill-switch & Activity Event                                                             | accepted               |
| [0021](adr/0021-abot-add-context-slash-actions-and-gmail-connector.md)     | Nút thêm ngữ cảnh, lệnh Slash trước định tuyến và Gmail Connector một tài khoản                                                            | accepted               |
| [0022](adr/0022-owner-only-site-except-publication-link.md)                | Site chỉ dành cho Owner, trừ Publication link `/p/<token>`                                                                                 | accepted               |
| [0023](adr/0023-worker-source-discovery-jobs.md)                           | Mở rộng News Ingest Worker nhận job dò danh sách URL mới của News Source                                                                   | accepted               |
| [0024](adr/0024-ordered-roadmap-sections.md)                               | Nâng cấp Section thành thực thể riêng có thứ tự và mô tả cho Topic                                                                         | accepted               |
| [0025](adr/0025-spaced-repetition-and-weekly-digest.md)                    | Lịch ôn tập ngắt quãng thích ứng (FSRS-lite) và bản tóm tắt học tập tuần (`/digest`)                                                       | accepted               |
| [0026](adr/0026-github-connector-and-techstack-radar.md)                   | GitHub Repo Connector và Techstack Radar theo dõi phụ thuộc thực tế của Owner                                                              | accepted               |
| [0027](adr/0027-cgent-stdio-mcp-server.md)                                 | Cầu nối MCP cục bộ (`stdio`) cho phép Coding Agent của Owner tra cứu và cập nhật CGent qua Gateway                                         | superseded by ADR-0028 |
| [0028](adr/0028-cgent-mcp-topic-management-and-confirmed-delete.md)        | Mở rộng CGent MCP Server hỗ trợ quản trị Topic và xoá có cờ xác nhận (`confirmDelete`)                                                     | superseded by ADR-0029 |
| [0029](adr/0029-cgent-mcp-full-domain-sync.md)                             | Đồng bộ toàn diện 4 trụ cột Domain CGent trên MCP Server (`Section`, `KnowledgeRelation`, vòng đời `Owner Memory`, `/news` & `Provenance`) | superseded by ADR-0030 |
| [0030](adr/0030-cgent-mcp-editorial-resource-and-cbot-draft-delegation.md) | Hợp đồng Biên tập CGent qua MCP Resource (`cgent://contracts/editorial`), Runtime Guard và Ủy quyền Cbot Draft | superseded by ADR-0031 |
| [0031](adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md) | Tách Mặt phẳng Đọc / Ghi (Agent CQRS): Cbot Read-Only RAG, Coding Agent + `cgent-mcp` phụ trách Ghi & `replace_h2` | accepted |
| [0032](adr/0032-tiktok-source-crawl-since-and-opt-in-auto-summary.md) | Mốc `crawlSince` và tuỳ chọn tự động tóm tắt đầy đủ (`autoDeepSummarize`) cho News Source TikTok | accepted |
| [0033](adr/0033-directed-prerequisite-dag-and-mobile-ide-distill-queue.md) | Đồ thị `prerequisite` Có hướng (DAG) và Hàng đợi Staging Mobile-to-IDE (`ideStage`) | accepted |
| [0034](adr/0034-gmail-newsletter-news-sync-and-techstack-watch.md) | Đồng bộ Gmail Newsletter vào `/news` (Opt-in) và Giám sát Techstack (`Techstack Watch` & `SemVer Radar`) | accepted |
| [0035](adr/0035-agent-authored-news-capture-extract-only-job.md) | Capture `/news` do Coding Agent tự tóm tắt và job `extract` không gọi LLM | accepted |
| [0036](adr/0036-digest-writes-review-schedule-by-lesson-facet.md) | `/digest` ghi lịch ôn và hỏi theo từng mục của Lesson | accepted |
| [0037](adr/0037-publication-for-topic-and-section.md) | Publication cho Topic và Section, link mở mọi Lesson đang thuộc phạm vi | accepted |

## Sơ đồ Mermaid

Dùng cho sơ đồ commit trong file `.md` của repo (skill `design-doc-mermaid`).

- Sơ đồ chỉ để xem trong chat, không commit: không dùng skill này. Claude Code dùng `generative-ui`; agent khác trả fence `mermaid` ngay trong câu trả lời.
- Fence `mermaid` đặt ngay trong file đích. Không tạo `docs/design/`, `./diagrams/` hay ảnh PNG/SVG để commit. Không dùng template trong `assets/` của skill; vị trí docs theo `docs/README.md`, spec theo `.handoff/specs/TEMPLATE-TASK.md`.
- Style theo `docs/code-intel/CRIS_WORKSPACE_MAP.md`: nhãn tiếng Việt kèm tên trong code, tên domain đúng `GLOSSARY.md`. Không bắt buộc emoji hay `classDef`; nếu dùng `classDef` thì phải có `color:`.
- Validate bằng `python3 .agents/skills/design-doc-mermaid/scripts/extract_mermaid.py <file.md> --validate` khi máy có `mmdc`. Không có `mmdc` (hoặc sandbox chặn) thì ghi rõ sơ đồ chưa validate.

## Runbook: cách setup / vận hành

- [`TURSO_SETUP.md`](TURSO_SETUP.md)
- [`R2_SETUP.md`](R2_SETUP.md)
- [`NGINX_CACHE_STRATEGY.md`](NGINX_CACHE_STRATEGY.md)
- [`DYNAMIC_IMPORTS_GUIDE.md`](DYNAMIC_IMPORTS_GUIDE.md)
- [`LANGFUSE_COST_TRACING.md`](LANGFUSE_COST_TRACING.md): Langfuse tính token/cost theo turn và session thế nào, các chỗ Abot đang thiếu

## Working: plan, context, fix log

Có thể đã cũ. Chỉ đọc khi cần lịch sử; quyết định còn hiệu lực sẽ được chuyển dần thành ADR.

- Backlog: [`RAG_PRODUCTION_READINESS.md`](RAG_PRODUCTION_READINESS.md)
- JD và mã kỹ năng: [`jd/skills.md`](jd/skills.md), dùng để đối chiếu yêu cầu tuyển dụng với Lesson

## Archive: đã xong, chỉ giữ làm lịch sử

[`archive/`](archive/):

- Roadmap Assistant: `abot-ux-plan.md`, `abot-followup-plan.md`
- Workflow Builder: `workflow-builder-plan.md`, `workflow-builder-handoff.md`, `workflow-builder-context.md`, `workflow-builder-context-v2.md`, `workflow-builder-design.md`, `workflow-builder-context-v3.md`
- Fix log: `CACHE_BUSTING_FIX.md`, `FAVORITES_*.md`, `IMPLEMENTATION_SUMMARY.md`
- Checklist deploy auth giai đoạn 0: `Misc-context.md` (ENV đã chuyển sang [`DEPLOY_ENV.md`](DEPLOY_ENV.md))
