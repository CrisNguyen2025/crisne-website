import type { PageContext } from '../types';
import type { ChatMessage } from './types';

export const WELCOME_MESSAGE_ID = 'welcome-msg';

export interface WelcomeSuggestion {
  label: string;
  prompt: string;
}

/**
 * One example per thing the assistant does. Each prompt is sent verbatim when tapped,
 * so it must read as a complete request the server can act on.
 */
export function getWelcomeSuggestions(context?: PageContext, canWrite = false): WelcomeSuggestion[] {
  // Read-only and safe for everyone: no chip writes or names a hardcoded subject.
  // A topic page names the topic by "này": the server resolves it from the page context, so no slug shows in the chat
  const hasTopic = Boolean(context?.roadmapSlug);
  const base: WelcomeSuggestion[] = [
    {
      label: 'Xem lộ trình',
      prompt: hasTopic ? 'Topic này có những mục nào?' : 'Có những lộ trình nào trên website?',
    },
    { label: 'Cbot làm được gì?', prompt: 'Bạn làm được gì?' },
  ];
  if (canWrite) {
    base.push({ label: 'Bản tin ôn tập (/digest)', prompt: '/digest' });
  }
  return base;
}

export function buildWelcomeMessage(context?: PageContext, canWrite = false): ChatMessage {
  return {
    id: WELCOME_MESSAGE_ID,
    role: 'assistant',
    content:
      'Xin chào! Tôi là **Cbot** ⚡\n' +
      'Trợ lý hỗ trợ quản trị lộ trình học tập và tra cứu kiến thức.\n\n' +
      '_Bạn có thể hỏi bằng tiếng Việt hoặc tiếng Anh, hoặc chọn một gợi ý bên dưới._',
    suggestions: getWelcomeSuggestions(context, canWrite),
    timestamp: new Date(),
  };
}
