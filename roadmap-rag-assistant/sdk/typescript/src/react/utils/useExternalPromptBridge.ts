import {
  type CSSProperties,
  type MouseEvent,
  type MutableRefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { copyText } from "./clipboard";

export function useCopyIndicators(
  conversationId: string,
  setIsOptionsOpen: (open: boolean) => void
) {
  const [copiedConvId, setCopiedConvId] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!copiedId) return;
    const timer = setTimeout(() => setCopiedId(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedId]);

  const handleCopyConversationId = useCallback(
    (e: MouseEvent) => {
      e.stopPropagation();
      if (!conversationId) return;
      void copyText(conversationId).then((ok) => {
        if (!ok) return;
        setCopiedConvId(true);
        setTimeout(() => {
          setCopiedConvId(false);
          setIsOptionsOpen(false);
        }, 1200);
      });
    },
    [conversationId, setIsOptionsOpen]
  );

  const copyMessage = useCallback((id: string, text: string) => {
    void copyText(text).then((ok) => {
      if (ok) setCopiedId(id);
    });
  }, []);

  return { copiedConvId, copiedId, handleCopyConversationId, copyMessage };
}

export function computeWidgetPositionStyles(
  isSidebarActive: boolean,
  position: string,
  offsetX: number,
  offsetY: number,
  zIndex: number
): CSSProperties {
  if (isSidebarActive) {
    return { position: "fixed", zIndex, top: 0, right: 0, bottom: 0 };
  }
  const styles: CSSProperties = { position: "fixed", zIndex };
  const vertical = position.startsWith("top") ? "top" : "bottom";
  const horizontal = position.endsWith("left") ? "left" : "right";
  styles[vertical] = `${offsetY}px`;
  styles[horizontal] = `${offsetX}px`;
  return styles;
}

export function useHistoryThreadActions(params: {
  conversationId: string;
  switchToThread: (id: string) => Promise<boolean>;
  removeHistoryThread: (id: string) => Promise<boolean>;
  handleThreadDeleted: (id: string) => void;
  setIsSwitchingThread: (switching: boolean) => void;
  isAtBottomRef: MutableRefObject<boolean>;
  autoFollowRef: MutableRefObject<boolean>;
  notify: (message: string, type?: "success" | "error") => void;
}) {
  const {
    conversationId,
    switchToThread,
    removeHistoryThread,
    handleThreadDeleted,
    setIsSwitchingThread,
    isAtBottomRef,
    autoFollowRef,
    notify,
  } = params;

  const handleSelectHistoryThread = useCallback(
    async (selectedId: string): Promise<boolean> => {
      if (selectedId === conversationId) {
        return true;
      }
      setIsSwitchingThread(true);
      try {
        const ok = await switchToThread(selectedId);
        if (!ok) {
          notify("Chưa mở được cuộc trò chuyện.", "error");
          return false;
        }
        isAtBottomRef.current = true;
        autoFollowRef.current = true;
        return true;
      } catch (err: unknown) {
        notify(
          err instanceof Error ? err.message : "Chưa mở được cuộc trò chuyện.",
          "error"
        );
        return false;
      } finally {
        setIsSwitchingThread(false);
      }
    },
    [
      conversationId,
      switchToThread,
      setIsSwitchingThread,
      isAtBottomRef,
      autoFollowRef,
      notify,
    ]
  );

  const handleDeleteHistoryThread = useCallback(
    async (deletedId: string): Promise<boolean> => {
      const ok = await removeHistoryThread(deletedId);
      if (ok) {
        handleThreadDeleted(deletedId);
        notify("Đã xoá cuộc trò chuyện", "success");
      } else {
        notify("Chưa xoá được cuộc trò chuyện.", "error");
      }
      return ok;
    },
    [removeHistoryThread, handleThreadDeleted, notify]
  );

  return { handleSelectHistoryThread, handleDeleteHistoryThread };
}

export function useExternalPromptBridge(
  setIsOpen: (open: boolean) => void,
  onSend: (text: string, options?: { skipFocus?: boolean }) => void
): void {
  const onSendRef = useRef(onSend);
  useEffect(() => {
    onSendRef.current = onSend;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as Window & { __cbotPendingPrompt?: string | null };
    const dispatchExternalPrompt = (rawPrompt: unknown) => {
      const prompt = typeof rawPrompt === "string" ? rawPrompt.trim() : "";
      if (!prompt) return;
      win.__cbotPendingPrompt = null;
      setIsOpen(true);
      setTimeout(() => {
        onSendRef.current(prompt, { skipFocus: true });
      }, 0);
    };

    if (win.__cbotPendingPrompt) {
      dispatchExternalPrompt(win.__cbotPendingPrompt);
    }

    const onSendEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string }>).detail;
      dispatchExternalPrompt(detail?.prompt);
    };
    window.addEventListener("cbot:send-prompt", onSendEvent);
    return () => window.removeEventListener("cbot:send-prompt", onSendEvent);
  }, [setIsOpen]);
}
