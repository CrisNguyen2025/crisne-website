import React, {
  useState,
  useRef,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import type { ConnectorId } from "../types";
import type { ChatbotConfig } from "./types";
import { useGmailConnector } from "./useGmailConnector";
import { useRoadmapAssistantChat } from "./useRoadmapAssistantChat";
import { SparklesIcon } from "./icons";
import { formatTime } from "./utils/formatters";
import { WidgetBanners } from "./components/WidgetBanners";
import { WidgetModals } from "./components/WidgetModals";
import { usePendingMemoryCount } from "./useOwnerMemories";
import { useThreadHistory } from "./useThreadHistory";
import { ChatComposer } from "./components/ChatComposer";
import { ChatHeader } from "./components/ChatHeader";
import { AbotMascot, type MascotState } from "./components/AbotMascot";
import { useVisualViewportBox } from "./utils/useVisualViewportBox";
import { useDrawerMotion } from "./utils/useDrawerMotion";
import { useHeaderFlip } from "./utils/useHeaderFlip";
import { useDesktopPanelHeight } from "./utils/useDesktopPanelHeight";
import { useSidebarLayout } from "./utils/useSidebarLayout";
import { useSidebarWidth } from "./utils/useSidebarWidth";
import { useWidgetDismiss } from "./utils/useWidgetDismiss";
import { useChatAutoScroll } from "./utils/useChatAutoScroll";
import {
  computeWidgetPositionStyles,
  useCopyIndicators,
  useExternalPromptBridge,
  useHistoryThreadActions,
} from "./utils/useExternalPromptBridge";
import { DesktopResizeHandle } from "./components/DesktopResizeHandle";
import { WELCOME_MESSAGE_ID } from "./welcome";
import { MessageList } from "./components/MessageList";
import { useFeedback, type VoteDetail } from "./useFeedback";
import {
  feedbackKey,
  loadOpenState,
  openStateKey,
  saveOpenState,
} from "./storage";
import { getWidgetThemeVars, useHostDarkMode } from "./tokens";
import { ChatNavigationContext } from "./utils/navigation";
import { useActiveContextRef } from "./utils/pageContextRef";

export function RoadmapChatbotWidget({
  position = "bottom-right",
  offsetX = 24,
  offsetY = 24,
  zIndex = 9999,
  title = "Cbot",
  subtitle = "Trợ lý kiến thức cá nhân",
  baseUrl = "http://localhost:8000",
  initialOpen = false,
  defaultViewMode = "floating",
  initialMessages,
  onToolExecuted,
  onNotify,
  onNavigate,
  onFeedback,
  getContext,
  routeKey,
  onWebMcpMessage,
  className = "",
  conversationId: customConversationId,
  threadId,
  canWrite = false,
  restoreLatestThread = false,
}: ChatbotConfig) {
  const openStorageKey = openStateKey(baseUrl);
  const isHostDark = useHostDarkMode();
  const widgetThemeVars = useMemo(
    () => getWidgetThemeVars(isHostDark),
    [isHostDark]
  );
  const [isOpen, setIsOpenState] = useState<boolean>(
    () => loadOpenState(openStorageKey) ?? initialOpen
  );
  const setIsOpen = useCallback(
    (open: boolean) => {
      setIsOpenState(open);
      saveOpenState(openStorageKey, open);
    },
    [openStorageKey]
  );
  const [isHovered, setIsHovered] = useState(false);
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [isSwitchMenuOpen, setIsSwitchMenuOpen] = useState(false);
  const [activeModal, setActiveModal] = useState<
    "context" | "memory" | "history" | "gmail" | null
  >(null);
  const [modalSeq, setModalSeq] = useState(0);
  const isModalOpen = activeModal !== null;
  const openModal = useCallback(
    (modal: "context" | "memory" | "history" | "gmail") => {
      setModalSeq((s) => s + 1);
      setActiveModal(modal);
    },
    []
  );
  const [isSwitchingThread, setIsSwitchingThread] = useState(false);
  const optionsRef = useRef<HTMLDivElement>(null);
  const switchMenuRef = useRef<HTMLDivElement>(null);
  const { viewMode, setViewMode, isSidebarActive } = useSidebarLayout(
    baseUrl,
    defaultViewMode,
    isOpen
  );
  const { pageContext: activePageContext, contextRef: activeContextRef } =
    useActiveContextRef(getContext, isOpen, routeKey);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>(
    {}
  );
  const [activeFeedbackMsgId, setActiveFeedbackMsgId] = useState<string | null>(
    null
  );

  // What the open reason sheet holds so far
  const [sheetDraft, setSheetDraft] = useState<VoteDetail>({});
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!feedbackNotice) return;
    const timer = setTimeout(() => setFeedbackNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [feedbackNotice]);

  // Votes show at once; the host only gets the last one (see useFeedback)
  const {
    votes: feedback,
    vote,
    commit,
  } = useFeedback({
    storageKey: feedbackKey(baseUrl),
    send: async (msgId, value, detail) => {
      const traceId = messages.find((m) => m.id === msgId)?.traceId;
      await onFeedback?.(msgId, value, { traceId, ...detail });
    },
    onFailed: () =>
      setFeedbackNotice("Chưa gửi được đánh giá, vui lòng thử lại."),
  });

  const handleFeedback = (msgId: string, val: 1 | 0) => {
    const isRemoving = feedback[msgId] === val;
    if (activeFeedbackMsgId === msgId) setActiveFeedbackMsgId(null);
    if (val === 1 || isRemoving) {
      vote(msgId, isRemoving ? null : val);
      return;
    }
    // 👎 is sent once the reason sheet closes, with the reason if one was given.
    // Another reply's open sheet is closed first: its 👎 is sent with what was picked or typed so far.
    if (activeFeedbackMsgId && activeFeedbackMsgId !== msgId)
      void commit(activeFeedbackMsgId, sheetDraft);
    setSheetDraft({});
    vote(msgId, 0, { defer: true });
    setActiveFeedbackMsgId(msgId);
  };

  const {
    messages,
    input,
    setInput,
    isLoading,
    isStreaming,
    activeTool,
    conversationId,
    sendMessage,
    client,
    stopStreaming,
    conversationContext,
    refreshContext,
    switchToThread,
    handleThreadDeleted,
    clearMessages,
    retry,
  } = useRoadmapAssistantChat({
    baseUrl,
    threadId,
    conversationId: customConversationId,
    initialMessages,
    onToolExecuted,
    getContext,
    onWebMcpMessage,
    canWrite,
    restoreLatestThread,
  });
  const {
    gmailStatus,
    setGmailStatus,
    isGmailAttached,
    setIsGmailAttached,
    toggleGmailAttached,
    openGmailConfig,
    refreshGmailStatus,
    resolveTurnConnectors,
  } = useGmailConnector({
    client,
    canWrite,
    onOpenModal: () => openModal("gmail"),
  });

  const [memorySuggestionBanner, setMemorySuggestionBanner] = useState<
    number | null
  >(null);
  const isMemoryOpenRef = useRef(activeModal === "memory");
  useEffect(() => {
    isMemoryOpenRef.current = activeModal === "memory";
  }, [activeModal]);
  const [pendingMemoryCount, setPendingMemoryCount] = usePendingMemoryCount(
    baseUrl,
    canWrite && restoreLatestThread && isOpen,
    isStreaming,
    {
      onPendingIncrease: (nextCount) => {
        if (!isMemoryOpenRef.current) {
          setMemorySuggestionBanner(nextCount);
        }
      },
    }
  );
  const {
    threads: historyThreads,
    query: historyQuery,
    setQuery: setHistoryQuery,
    isLoading: isHistoryLoading,
    isSearching: isHistorySearching,
    error: historyError,
    deletingId: deletingHistoryId,
    refresh: refreshHistory,
    removeThread: removeHistoryThread,
  } = useThreadHistory({
    baseUrl,
    isOpen: isOpen && activeModal === "history",
    enabled: canWrite,
  });

  // Follows the on-screen keyboard on phones so the composer stays visible
  const keyboardBox = useVisualViewportBox(isOpen);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);

  // Phones: the panel slides in from the right and closes by swiping right. A feedback sheet
  // open at the bottom keeps the gesture off, so a swipe can't dismiss a half-written reason.
  const dismiss = useCallback(() => {
    setIsOpen(false);
    setIsOptionsOpen(false);
    setIsSwitchMenuOpen(false);
    setActiveModal(null);
  }, [setIsOpen]);
  const { close: animateClose } = useDrawerMotion(
    containerRef,
    scrimRef,
    isOpen && !activeFeedbackMsgId && !isModalOpen,
    dismiss,
    { animateEnter: true, isOpen }
  );

  // Lock background page scroll while the full-screen mobile drawer is open so
  // overscroll inside Cbot never rubber-bands or scrolls the article underneath.
  useEffect(() => {
    if (
      !isOpen ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      !window.matchMedia("(max-width: 767px)").matches
    ) {
      return;
    }
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    const prevOverscroll = html.style.overscrollBehavior;
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    return () => {
      html.style.overflow = prevOverflow;
      html.style.overscrollBehavior = prevOverscroll;
    };
  }, [isOpen]);
  const closeDrawer = useCallback(
    () => animateClose(dismiss),
    [animateClose, dismiss]
  );
  const isSendingRef = useRef(false);
  const skipAutoFocusRef = useRef(false);

  // Snippet tapped to run; only that snippet's run button spins while the reply is loading
  const [runningCode, setRunningCode] = useState<string | null>(null);
  useEffect(() => {
    if (!isLoading) {
      const timer = setTimeout(() => setRunningCode(null), 0);
      return () => clearTimeout(timer);
    }
  }, [isLoading]);
  const handleRunCode = useCallback(
    (code: string) => {
      if (isLoading) return;
      setRunningCode(code.trim());
      sendMessage(code);
    },
    [isLoading, sendMessage]
  );

  useWidgetDismiss({
    isOpen,
    isOptionsOpen,
    isSwitchMenuOpen,
    isModalOpen,
    viewMode,
    containerRef,
    scrimRef,
    optionsRef,
    switchMenuRef,
    closeDrawer,
    setIsOptionsOpen,
    setIsSwitchMenuOpen,
  });

  const { copiedConvId, copiedId, handleCopyConversationId, copyMessage } =
    useCopyIndicators(conversationId, setIsOptionsOpen);

  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const isResizingRef = useRef(false);

  const isInitStage =
    messages.length === 1 && messages[0]?.id === WELCOME_MESSAGE_ID;
  const canNewChat = messages.length > 0 && !isInitStage;

  const { isAtBottomRef, autoFollowRef, scrollToBottom, disengageFollow } =
    useChatAutoScroll({
      isOpen,
      isStreaming,
      activeTool,
      messages,
      scrollRef,
      bottomSentinelRef,
      isResizingRef,
    });

  const handlePanelResize = useCallback(() => {
    if (isAtBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [isAtBottomRef]);

  const resizeHandleProps = useDesktopPanelHeight({
    isOpen: isOpen && viewMode === "floating",
    offsetY,
    position,
    containerRef,
    onResize: handlePanelResize,
  });

  const sidebarWidthProps = useSidebarWidth({
    isSidebarActive,
    baseUrl,
    containerRef,
    onResize: handlePanelResize,
  });

  useEffect(() => {
    isResizingRef.current =
      resizeHandleProps.isDragging || sidebarWidthProps.isDragging;
  }, [resizeHandleProps.isDragging, sidebarWidthProps.isDragging]);

  useEffect(() => {
    if (!isOpen) return;
    if (typeof window.requestAnimationFrame !== "function") {
      handlePanelResize();
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      handlePanelResize();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, viewMode, handlePanelResize]);

  // Auto-focus on open or when generation completes (Desktop only >= 768px, avoid aggressive mobile keyboard jump)
  useEffect(() => {
    if (!isOpen) {
      skipAutoFocusRef.current = false;
      return;
    }
    if (skipAutoFocusRef.current) {
      return;
    }
    if (
      !isModalOpen &&
      typeof window !== "undefined" &&
      window.innerWidth >= 768
    ) {
      const timer = setTimeout(() => {
        if (!skipAutoFocusRef.current) {
          inputRef.current?.focus();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, isLoading, isModalOpen]);

  const positionStyles = useMemo(
    () =>
      computeWidgetPositionStyles(
        isSidebarActive,
        position,
        offsetX,
        offsetY,
        zIndex
      ),
    [isSidebarActive, position, offsetX, offsetY, zIndex]
  );

  const {
    headerMascotRef,
    headerTextRef,
    heroMascotRef,
    heroTextRef,
    heroChipsRef,
    captureBeforeSend,
    captureBeforeReset,
  } = useHeaderFlip(isInitStage, scrollRef);

  const handleNewChat = useCallback(() => {
    captureBeforeReset();
    setIsGmailAttached(false);
    clearMessages();
  }, [captureBeforeReset, clearMessages]);

  const closeHistorySheet = useCallback(() => {
    setActiveModal((prev) => (prev === "history" ? null : prev));
    setHistoryQuery("");
  }, [setHistoryQuery]);

  const notify = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      if (onNotify) {
        onNotify(message, type);
      } else if (type === "error") {
        setFeedbackNotice(message);
      }
    },
    [onNotify]
  );

  const { handleSelectHistoryThread, handleDeleteHistoryThread } =
    useHistoryThreadActions({
      conversationId,
      switchToThread,
      removeHistoryThread,
      handleThreadDeleted,
      setIsSwitchingThread,
      isAtBottomRef,
      autoFollowRef,
      notify,
    });

  const toggleToolExpand = (id: string) => {
    setExpandedTools((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSend = (
    textToSend?: string,
    options?: {
      titles?: string[];
      target?: { topic?: string; section?: string };
      connectors?: ConnectorId[];
      skipFocus?: boolean;
    }
  ) => {
    if (isSendingRef.current) return;
    const val = (textToSend ?? input).trim();
    if (!val) return;
    isSendingRef.current = true;
    setTimeout(() => {
      isSendingRef.current = false;
    }, 400);
    captureBeforeSend();
    setInput("");
    if (inputRef.current) inputRef.current.value = "";
    if (options?.skipFocus) {
      skipAutoFocusRef.current = true;
      inputRef.current?.blur();
    } else {
      skipAutoFocusRef.current = false;
      inputRef.current?.focus();
    }
    isAtBottomRef.current = true;
    autoFollowRef.current = true;
    if (scrollRef.current)
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    const connectors = resolveTurnConnectors(val, options?.connectors);
    const forwardOpts: {
      titles?: string[];
      target?: { topic?: string; section?: string };
      connectors?: ConnectorId[];
    } = {};
    if (options?.titles) forwardOpts.titles = options.titles;
    if (options?.target) forwardOpts.target = options.target;
    if (connectors) forwardOpts.connectors = connectors;
    sendMessage(
      val,
      Object.keys(forwardOpts).length > 0 ? forwardOpts : undefined
    );
    if (!options?.skipFocus) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  useExternalPromptBridge(setIsOpen, handleSend);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // The header line stays the fixed subtitle while answering; the streaming state shows in the
  // message itself, not in the header.
  const status = subtitle;
  const modalZIndex = zIndex >= 120 ? zIndex + 10 : 120;
  const showStop = isStreaming && !input.trim();
  const lastMsg = messages[messages.length - 1];
  const activityState: MascotState = isStreaming
    ? "speaking"
    : isLoading || Boolean(activeTool)
      ? "thinking"
      : lastMsg?.status === "error"
        ? "error"
        : "idle";

  return (
    <ChatNavigationContext.Provider value={onNavigate}>
      <div
        style={positionStyles}
        className={`pointer-events-none flex flex-col font-sans ${
          position.endsWith("left") ? "items-start" : "items-end"
        } ${className}`}
      >
        {isOpen && (
          <div
            ref={scrimRef}
            aria-hidden="true"
            onClick={closeDrawer}
            className="pointer-events-auto fixed inset-0 z-40 bg-black/40 opacity-100 backdrop-blur-[2px] md:hidden"
          />
        )}
        {isOpen && (
          <div
            ref={containerRef}
            data-abot-overlay-root=""
            data-abot-view-mode={viewMode}
            style={{ ...widgetThemeVars, ...keyboardBox }}
            className={`pointer-events-auto fixed inset-0 z-50 flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[var(--abot-bg)] text-[var(--abot-text)] max-md:touch-pan-y max-md:overscroll-contain max-md:will-change-transform max-md:[contain:layout_style] max-md:shadow-[-8px_0_28px_rgba(0,0,0,0.18)] rounded-none border-0 md:relative md:inset-auto md:z-auto md:w-[25rem] md:animate-in md:fade-in md:duration-200 motion-reduce:animate-none ${
              viewMode === "sidebar"
                ? "md:h-dvh md:max-h-dvh md:max-w-none md:rounded-none md:border-l md:border-[var(--abot-border)] md:shadow-none"
                : "md:h-[40.625rem] md:max-h-[calc(100dvh-3rem)] md:max-w-[calc(100vw-2rem)] md:rounded-2xl md:border md:border-[var(--abot-border)] md:shadow-[0_1px_2px_rgb(0_0_0_/_0.06)] md:zoom-in-95"
            }`}
          >
            {viewMode === "floating" && !position.startsWith("top") && (
              <DesktopResizeHandle edge="top" {...resizeHandleProps} />
            )}
            {viewMode === "sidebar" && (
              <DesktopResizeHandle edge="left" {...sidebarWidthProps} />
            )}

            <ChatHeader
              activityState={activityState}
              canNewChat={canNewChat}
              canWrite={canWrite}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              clearMessages={handleNewChat}
              copiedConvId={copiedConvId}
              hideBrand={isInitStage}
              mascotRef={headerMascotRef}
              textRef={headerTextRef}
              openContext={() => {
                openModal("context");
                void refreshContext();
              }}
              openMemory={canWrite ? () => openModal("memory") : undefined}
              openHistory={canWrite ? () => openModal("history") : undefined}
              pendingMemoryCount={canWrite ? pendingMemoryCount : 0}
              handleCopyConversationId={handleCopyConversationId}
              isOptionsOpen={isOptionsOpen}
              isSwitchMenuOpen={isSwitchMenuOpen}
              optionsRef={optionsRef}
              switchMenuRef={switchMenuRef}
              setIsOpen={closeDrawer}
              setIsOptionsOpen={setIsOptionsOpen}
              setIsSwitchMenuOpen={setIsSwitchMenuOpen}
              status={status}
              title={title}
            />

            <MessageList
              activityState={activityState}
              title={title}
              viewMode={viewMode}
              heroMascotRef={heroMascotRef}
              heroTextRef={heroTextRef}
              heroChipsRef={heroChipsRef}
              messages={messages}
              isLoading={isLoading}
              isStreaming={isStreaming}
              runningCode={runningCode}
              expandedTools={expandedTools}
              feedback={feedback}
              copiedId={copiedId}
              canWrite={canWrite}
              showFeedback={Boolean(onFeedback)}
              sendMessage={handleSend}
              retry={retry}
              copyMessage={copyMessage}
              handleFeedback={handleFeedback}
              handleRunCode={handleRunCode}
              toggleToolExpand={toggleToolExpand}
              scrollRef={scrollRef}
              bottomSentinelRef={bottomSentinelRef}
              autoFollowRef={autoFollowRef}
              scrollToBottom={scrollToBottom}
              onBeforeJump={disengageFollow}
              conversationKey={conversationId}
              isTransitioning={isSwitchingThread}
            />

            <WidgetBanners
              feedbackNotice={feedbackNotice}
              showMemoryBanner={
                canWrite &&
                memorySuggestionBanner !== null &&
                pendingMemoryCount > 0 &&
                activeModal !== "memory"
              }
              memorySuggestionCount={memorySuggestionBanner}
              onReviewMemory={() => {
                setMemorySuggestionBanner(null);
                openModal("memory");
              }}
              onDismissMemory={() => setMemorySuggestionBanner(null)}
            />

            <ChatComposer
              inputRef={inputRef}
              input={input}
              setInput={setInput}
              isLoading={isLoading}
              showStop={showStop}
              stopStreaming={stopStreaming}
              handleSend={handleSend}
              handleKeyDown={handleKeyDown}
              contextRef={activeContextRef}
              currentTopicSlug={
                activePageContext?.roadmapSlug ?? getContext?.()?.roadmapSlug
              }
              canWrite={canWrite}
              hasWebMcp={Boolean(onWebMcpMessage)}
              gmailStatus={gmailStatus}
              isGmailAttached={isGmailAttached}
              onToggleGmailAttached={toggleGmailAttached}
              onOpenGmailConfig={openGmailConfig}
              onOpenAddMenu={refreshGmailStatus}
              loadTopics={() => client.listRoadmaps()}
              isKeyboardOpen={
                typeof keyboardBox?.height === "number" &&
                typeof window !== "undefined" &&
                window.innerHeight - keyboardBox.height > 100
              }
            />

            {viewMode === "floating" && position.startsWith("top") && (
              <DesktopResizeHandle edge="bottom" {...resizeHandleProps} />
            )}

            <WidgetModals
              activeModal={activeModal}
              modalSeq={modalSeq}
              modalZIndex={modalZIndex}
              canWrite={canWrite}
              baseUrl={baseUrl}
              currentTopicSlug={
                activePageContext?.roadmapSlug ?? getContext?.()?.roadmapSlug
              }
              conversationContext={conversationContext}
              activeContextRef={activeContextRef}
              refreshContext={refreshContext}
              setPendingMemoryCount={setPendingMemoryCount}
              historyThreads={historyThreads}
              historyQuery={historyQuery}
              setHistoryQuery={setHistoryQuery}
              isHistoryLoading={isHistoryLoading}
              isHistorySearching={isHistorySearching}
              historyError={historyError}
              deletingHistoryId={deletingHistoryId}
              conversationId={conversationId}
              refreshHistory={refreshHistory}
              onSelectHistoryThread={handleSelectHistoryThread}
              onDeleteHistoryThread={handleDeleteHistoryThread}
              closeHistorySheet={closeHistorySheet}
              client={client}
              gmailStatus={gmailStatus}
              isGmailAttached={isGmailAttached}
              setGmailStatus={setGmailStatus}
              setIsGmailAttached={setIsGmailAttached}
              onCloseModal={() => setActiveModal(null)}
              activeFeedbackMsgId={activeFeedbackMsgId}
              setSheetDraft={setSheetDraft}
              commitFeedback={commit}
              onCloseFeedback={() => {
                if (activeFeedbackMsgId) void commit(activeFeedbackMsgId);
                setActiveFeedbackMsgId(null);
              }}
            />
          </div>
        )}

        {!isOpen && (
          <button
            type="button"
            onClick={() => {
              setIsHovered(false);
              setIsOpen(true);
            }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            aria-label="Mở Cbot"
            className="cbot-launcher-lens pointer-events-auto group flex h-11.5 items-center gap-2 rounded-full pl-2.5 pr-4 text-sm font-semibold tracking-tight select-none cursor-pointer"
          >
            <span className="relative z-10 inline-flex items-center gap-2">
              <AbotMascot size={30} state={isHovered ? "happy" : activityState} />
              <span>Cbot</span>
              <SparklesIcon className="transition-transform duration-300 group-hover:rotate-12" />
            </span>
          </button>
        )}
      </div>
    </ChatNavigationContext.Provider>
  );
}

export { formatTime };
