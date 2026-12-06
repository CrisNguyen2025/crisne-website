declare global {
  interface Window {
    __cbotPendingPrompt?: string | null;
  }
}

export const CBOT_SEND_PROMPT_EVENT = "cbot:send-prompt";

export interface CbotSendPromptDetail {
  prompt: string;
}

/**
 * Opens Cbot and sends `prompt` immediately (with mobile keyboard suppressed).
 * Buffers `prompt` on `window.__cbotPendingPrompt` until Cbot consumes it so taps
 * during `next/dynamic` chunk hydration never get dropped.
 */
export function triggerAbotPrompt(prompt: string): void {
  const trimmed = prompt.trim();
  if (!trimmed || typeof window === "undefined") return;
  window.__cbotPendingPrompt = trimmed;
  window.dispatchEvent(
    new CustomEvent<CbotSendPromptDetail>(CBOT_SEND_PROMPT_EVENT, {
      detail: { prompt: trimmed },
    })
  );
}
