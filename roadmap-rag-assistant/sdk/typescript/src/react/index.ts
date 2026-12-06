export { RoadmapChatbotWidget } from './RoadmapChatbotWidget';
export { useRoadmapAssistantChat } from './useRoadmapAssistantChat';
export type {
  UseRoadmapAssistantChatOptions,
  UseRoadmapAssistantChatReturn,
} from './useRoadmapAssistantChat';
export type {
  ChatbotConfig,
  ChatbotPosition,
  ChatbotViewMode,
  ChatMessage,
  ChatActionChip,
  ToolCall,
  FeedbackDetail,
} from './types';

// Rich Markdown Engine & Components
export {
  ChatMarkdown,
  markdownToPlainText,
  parseBlocks,
  renderInline,
  StreamingCaret,
  stripInlineMarkdown,
} from './ChatMarkdown';
export type { ChatMarkdownProps, Block, ListItem } from './ChatMarkdown';
export { CodeBlock } from './components/CodeBlock';
export type { CodeBlockProps } from './components/CodeBlock';
export { MarkdownTable } from './components/MarkdownTable';
export type { MarkdownTableProps } from './components/MarkdownTable';
export { CalloutAlert } from './components/CalloutAlert';
export type { CalloutAlertProps, CalloutType } from './components/CalloutAlert';

// Thinking Process & Tool Execution UX
export { ToolExecutionCard } from './components/ToolExecutionCard';
export type { ToolExecutionCardProps } from './components/ToolExecutionCard';
export { ChangeReviewCard } from './components/ChangeReviewCard';
export type { ChangeReviewCardProps } from './components/ChangeReviewCard';

// Icons & Presentation Assets
export * from './icons';
export { AbotMascot, AbotMascot as CbotMascot } from './components/AbotMascot';
export type { AbotMascotProps, MascotState } from './components/AbotMascot';

// Utility & Formatters
export * from './utils/formatters';
