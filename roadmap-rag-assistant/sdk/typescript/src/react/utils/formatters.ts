import React from 'react';
import type { AssistantStepEvent } from '../../types';
import type { StepItem } from '../ToolStepRow';
import { ChatMarkdown, renderInline } from '../ChatMarkdown';

/** Inline Markdown (**bold**, *italic*, `code`, [links](url)) as React nodes. */
export function renderInlineStyles(text: string): React.ReactNode {
  return renderInline(text);
}

/**
 * Block Markdown for a chat message. Kept for SDK consumers; new code can use
 * `<ChatMarkdown>` directly (it also supports a streaming caret).
 */
export function formatMarkdownText(content: string): React.ReactNode {
  return React.createElement(ChatMarkdown, { content });
}

import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);

export function formatTime(date?: Date | string | number): string {
  if (!date) return '';
  const d = dayjs(date);
  if (!d.isValid()) return '';
  return d.fromNow();
}

export function formatToolDisplayName(name: string): string {
  switch (name) {
    case 'search_live_knowledge':
      return 'Tra cứu cơ sở tri thức Live';
    case 'create_topic':
    case 'create_topics_batch':
      return 'Tạo Topic Roadmap';
    case 'create_layer':
    case 'create_layers_batch':
      return 'Tạo Layer mảng kiến thức';
    case 'create_group':
      return 'Tạo Nhóm phân loại (Group)';
    case 'create_item':
    case 'create_items_batch':
      return 'Thêm Bài học (Item)';
    case 'update_item':
      return 'Cập nhật Bài học';
    case 'update_item_content':
      return 'Cập nhật Nội dung bài học';
    case 'rename_section':
      return 'Đổi tên Mục';
    case 'delete_topic':
    case 'delete_layer':
    case 'delete_group':
    case 'delete_item':
      return 'Xóa thực thể Roadmap';
    case 'list_topics':
      return 'Liệt kê danh sách Topic';
    case 'list_owner_memories':
      return 'Xem bộ nhớ Owner';
    case 'save_owner_memory':
      return 'Lưu bộ nhớ Owner';
    case 'archive_owner_memory':
      return 'Gỡ bộ nhớ Owner';
    case 'start_lesson_quiz':
      return 'Tạo câu hỏi ôn tập';
    case 'grade_lesson_quiz':
      return 'Chấm câu trả lời ôn tập';
    case 'mark_lesson_reviewed':
      return 'Đánh dấu đã ôn bài';
    case 'query_gmail_connector':
      return 'Tra cứu Gmail đã kết nối';
    default:
      return name;
  }
}

const INTENT_LABELS: Record<string, string> = {
  knowledge_query: 'Tra cứu tri thức',
  roadmap_cud: 'Thao tác roadmap',
  plan_goal: 'Lập kế hoạch',
  chitchat: 'Trò chuyện',
  out_of_scope: 'Ngoài phạm vi',
};

/** Row title for a step; the server sends data only (contract: rag_service/steps.py). */
export function formatStepLabel(step: AssistantStepEvent): string {
  const running = step.status === 'running';
  switch (step.kind) {
    case 'routing':
      return running ? 'Đang phân loại câu hỏi…' : 'Phân loại câu hỏi';
    case 'retrieval':
      return running ? 'Đang tra cứu cơ sở tri thức…' : 'Tra cứu cơ sở tri thức';
    case 'tool':
      return formatToolDisplayName(step.name ?? 'tool');
    case 'generation':
      return running ? 'Đang soạn câu trả lời…' : 'Soạn câu trả lời';
    case 'guard':
      return 'Kiểm tra câu trả lời';
    default:
      return step.kind;
  }
}

/** Short result shown next to the title once the step has finished. */
export function formatStepSummary(step: AssistantStepEvent): string | undefined {
  if (step.status === 'error') return 'Lỗi';
  if (step.status === 'running') return undefined;
  switch (step.kind) {
    case 'routing':
      return step.intent ? INTENT_LABELS[step.intent] ?? step.intent : undefined;
    case 'retrieval':
      return step.count ? `${step.count} tài liệu` : 'Không có tài liệu phù hợp';
    case 'generation':
      if (step.mode === 'llm') return 'AI tổng hợp';
      if (step.mode === 'no_match') return 'Không có dữ liệu để trả lời';
      if (step.mode === 'template') return step.fallback_reason ? 'Câu trả lời mẫu · AI lỗi' : 'Câu trả lời mẫu';
      if (step.mode === 'context') return step.fallback_reason ? 'Dữ liệu gốc · AI lỗi' : 'Dữ liệu gốc';
      return undefined;
    case 'guard':
      return step.grounding === 'issues' ? 'Cần xem lại' : 'Ổn';
    default:
      return undefined;
  }
}

/** Expanded body of a step (retrieval items are rendered separately as links). */
export function formatStepDetail(step: AssistantStepEvent): string | undefined {
  if (step.kind === 'tool') return step.result || undefined;
  if (step.kind === 'guard' && step.grounding === 'issues') {
    const lines = [
      step.ungrounded_terms?.length && `Tên không có trong dữ liệu: ${step.ungrounded_terms.join(', ')}`,
      step.invalid_links?.length && `Đã gỡ link tới topic không tồn tại: ${step.invalid_links.join(', ')}`,
      step.future_promise?.length && `Hứa hẹn ngoài dữ liệu: ${step.future_promise.join('; ')}`,
    ];
    return lines.filter(Boolean).join('\n') || undefined;
  }
  return undefined;
}

/** Timeline rows for a message's step events; `thinking` (the model's reasoning) belongs to the generation step. */
export function toStepItems(
  msgId: string,
  steps: AssistantStepEvent[],
  isLive: boolean,
  thinking?: string
): StepItem[] {
  return steps.map((st) => {
    // A step left running after the stream stopped (stop button, dropped connection)
    const interrupted = !isLive && st.status === 'running';
    return {
      id: `${msgId}-${st.id}`,
      label: formatStepLabel(interrupted ? { ...st, status: 'done' } : st),
      summary: interrupted ? 'Đã dừng' : formatStepSummary(st),
      tone:
        st.status === 'error'
          ? 'error'
          : interrupted || st.grounding === 'issues'
            ? 'warning'
            : 'default',
      startedAt: st.startedAt,
      endedAt: st.endedAt,
      running: isLive && st.status === 'running',
      interrupted,
      detail: (st.kind === 'generation' && thinking?.trim()) || formatStepDetail(st),
      items: st.items,
    };
  });
}

/** What a turn did, in one line: documents found, then each tool once. */
export function formatStepsDigest(steps: AssistantStepEvent[]): string | undefined {
  const parts: string[] = [];
  const docs = steps
    .filter((st) => st.kind === 'retrieval' && st.status === 'done')
    .reduce((sum, st) => sum + (st.count ?? 0), 0);
  if (docs) parts.push(`Tra cứu ${docs} tài liệu`);
  for (const st of steps) {
    if (st.kind !== 'tool') continue;
    const name = formatToolDisplayName(st.name ?? 'tool');
    if (!parts.includes(name)) parts.push(name);
  }
  return parts.length ? parts.join(', ') : undefined;
}

/** Token counts as "842", "12.4k" or "1M". */
export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) return `${+(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${+(tokens / 1_000).toFixed(1)}k`;
  return String(Math.round(tokens));
}

/** A share of the whole as "24.2%", or "<0.1%" when it would round to zero. */
export function formatPercent(part: number, whole: number): string {
  if (whole <= 0 || part <= 0) return '0%';
  const pct = (part / whole) * 100;
  return pct < 0.1 ? '<0.1%' : `${pct.toFixed(pct < 10 ? 1 : 0)}%`;
}

/** Change in tokens since the previous answer, signed: "+320", "−1.2k", "±0". */
export function formatTokenDelta(delta: number): string {
  if (delta === 0) return '±0';
  return `${delta > 0 ? '+' : '−'}${formatTokenCount(Math.abs(delta))}`;
}
