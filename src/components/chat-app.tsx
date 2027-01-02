"use client";

import Link from "next/link";
import { Textarea } from "@ui-sdk/react/textarea";
import {
  ComposerAttachments,
  ComposerSendButton,
} from "@/components/composer-attachments";
import { FormError } from "@/components/form-error";
import { MarkdownMessage } from "@/components/markdown-message";
import { SharedCreditCapNotice } from "@/components/shared-credit-cap-notice";
import { GatewayCreditNotice } from "@/components/gateway-credit-notice";
import { isGatewayInsufficientFundsText } from "@/lib/format-error";
import { MessageAttachments } from "@/components/message-attachments";
import { MemoryView, type MemoryRow } from "@/components/memory-view";
import { ProjectDetail, type ProjectDetailModel } from "@/components/project-detail";
import { CapabilitiesView } from "@/components/capabilities-view";
import { ChangePasswordView } from "@/components/change-password-view";
import { GatewayKeyView } from "@/components/gateway-key-view";
import { SettingsView } from "@/components/settings-view";
import { TaskDetail, type TaskDetailModel } from "@/components/task-detail";
import {
  taskContractChecks,
  taskContractSteps,
  type TaskContractSource,
} from "@/lib/task-contract-view";
import { CheckEvidence } from "@/components/check-evidence";
import { StepSessionScreen } from "@/components/step-session-view";
import { BottomNav } from "@/components/bottom-nav";
import { ScrollArea } from "@/ui/scroll-area";
import { AppShell, PageHeader, SettingsAction } from "@/ui/shell";
import { ChatBubble } from "@/components/chat-bubble";
import { DecisionCard } from "@/components/decision-card";
import {
  cardOptionAction,
  resolveCardOptions,
  type CardOption,
} from "@/lib/card-options";
import { Icon } from "@/components/icons/icon";
import { SkipUndoToast } from "@/components/skip-undo-toast";
import { ReplyChip } from "@/components/reply-quote-block";
import { StatusLine } from "@/components/status-line";
import { ReplyStatusRow } from "@/components/reply-status-row";
import { TasksList, type NeedsYouItem, type ProjectListItem } from "@/components/tasks-list";
import { TasksPageList } from "@/components/tasks-page-list";
import type { NeedsYouRow } from "@/lib/tasks-list-data";
import { UsagePanel, type UsageSummaryView } from "@/components/usage-panel";
import {
  MemoriesView,
  type MemoryView as RetroMemoryView,
  type RetroView,
} from "@/components/memories-view";
import { matchTaskRouteId, parseAppPath, taskHref } from "@/lib/app-routes";
import {
  isExhaustedRecoveryMessage,
  isRecoveringStatusMessage,
  recoveryReason,
  recoveryTitle,
} from "@/lib/recovery-chat";
import { safeChatHref } from "@/lib/public-http-url";
import { uniquePendingTaskCards } from "@/lib/open-task-card";
import { planCardTitle } from "@/lib/plan-card-summary";
import { listNeedsYouCount, parseTasksView } from "@/lib/tasks-view";
import { parseGithubPullUrl } from "@/lib/task-result";
import { plainTextFromMarkdown } from "@/lib/plain-text";
import {
  CLIENT_GET_TIMEOUT_MS,
  CLIENT_LIST_TIMEOUT_MS,
  clientFetch,
  friendlyClientError,
  isRetryableClientError,
} from "@/lib/client-api";
import {
  confirmationDecision,
  isConfirmationDecision,
  isOpenConfirmationDecision,
  shouldShowConfirmationActions,
  type ConfirmationDecision,
} from "@/lib/confirmation-card";
import {
  applyTaskEvent,
  mergeTask,
  taskFromConfirmation,
} from "@/lib/live-tasks";
import {
  type TaskPriority,
  type TaskStatus,
} from "@/lib/task-model";
import { mergeLoadedMessages } from "@/lib/chat-messages";
import {
  CLIENT_FALLBACK_POLL_MS,
  CLIENT_OPEN_TURN_POLL_MS,
  SSE_HEARTBEAT_EVENT,
  clientOpenTurnNeedsCatchUp,
  clientSseIsStale,
  clientSseNeedsFallback,
  sseStartSeq,
} from "@/lib/sse-poll";
import {
  isReplyProgressMessage,
  openReplyTurns,
} from "@/lib/reply-progress";
import { attachmentsFromPayload } from "@/lib/attachments/public";
import {
  quoteFromMessage,
  replyQuoteFromPayload,
  type ReplyQuote,
} from "@/lib/reply-quote";
import {
  clientAttachmentError,
  uploadAttachment,
  type ComposerAttachment,
} from "@/lib/attachments/client";
import {
  ATTACHMENT_STILL_UPLOADING,
  type PublicAttachment,
} from "@/lib/attachments/limits";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type ChatMessage = {
  id: string;
  seq?: number;
  role: string;
  kind: string;
  content: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
  attachments?: PublicAttachment[];
  pending?: boolean;
};

function messageAttachments(message: ChatMessage): PublicAttachment[] {
  if (message.attachments?.length) return message.attachments;
  return attachmentsFromPayload(message.payload);
}

type TaskRow = TaskDetailModel & {
  editRequested?: boolean;
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  projectId?: string | null;
  shortTitle?: string | null;
  listSection?: "needs_you" | "stalled" | "running" | "queued" | "done";
  needsYouKind?: "retry" | "review" | "approve" | "answer" | null;
  actionHref?: string;
  stalled?: boolean;
  prState?: string | null;
  recovering?: { attempt: number; description: string } | null;
};

function isPlanCard(message: { payload?: Record<string, unknown> | null }) {
  const payload = message.payload;
  return Boolean(
    payload &&
      (typeof payload.intention === "string" || Array.isArray(payload.steps)),
  );
}

function isUserMessage(message: ChatMessage) {
  return message.role === "user" || message.kind === "user";
}

function decidedFromMessages(
  rows: ChatMessage[],
): Record<string, ConfirmationDecision> {
  const decided: Record<string, ConfirmationDecision> = {};
  for (const row of rows) {
    if (row.kind !== "confirmation") continue;
    const decision = row.payload?.decision;
    if (isConfirmationDecision(decision)) decided[row.id] = decision;
  }
  return decided;
}

export function ChatApp({
  testAuth,
  testUserId,
  userId = null,
}: {
  testAuth: boolean;
  testUserId?: string;
  userId?: string | null;
}) {
  const resolvedTestUserId = testUserId?.trim() || "tester";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const route = parseAppPath(pathname);
  const view = route.view;
  const tasksView = parseTasksView(searchParams.get("view"));
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesReady, setMessagesReady] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [needsYouItems, setNeedsYouItems] = useState<NeedsYouItem[]>([]);
  const [taskNeedsYou, setTaskNeedsYou] = useState<NeedsYouRow[]>([]);
  const [projectStats, setProjectStats] = useState<{
    activeProjects: number;
    working: number;
    needsYou: number;
  } | null>(null);
  const [tasksReady, setTasksReady] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [streamReady, setStreamReady] = useState(false);
  const [projectDetail, setProjectDetail] = useState<ProjectDetailModel | null>(null);
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [projectSettledFor, setProjectSettledFor] = useState<string | null>(null);
  const projectRequest = useRef(0);
  const projectSettledRef = useRef<string | null>(null);
  const [memories, setMemories] = useState<MemoryRow[]>([]);
  const [memoryProjects, setMemoryProjects] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [memoryLoading, setMemoryLoading] = useState(false);
  const memoryRequest = useRef(0);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailSettledFor, setDetailSettledFor] = useState<string | null>(null);
  const [detailNonce, setDetailNonce] = useState(0);
  const [draft, setDraft] = useState("");
  const [projectDraft, setProjectDraft] = useState("");
  const [projectSending, setProjectSending] = useState(false);
  const [composerAttachments, setComposerAttachments] = useState<ComposerAttachment[]>(
    [],
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [copiedRef, setCopiedRef] = useState<number | null>(null);
  const [usage, setUsage] = useState<UsageSummaryView | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [retroMemories, setRetroMemories] = useState<RetroMemoryView[]>([]);
  const [retros, setRetros] = useState<RetroView[]>([]);
  const [memoriesLoading, setMemoriesLoading] = useState(false);
  const [memoriesError, setMemoriesError] = useState<string | null>(null);
  const [pendingDecisions, setPendingDecisions] = useState<
    Record<string, ConfirmationDecision>
  >({});
  const [decidedMessages, setDecidedMessages] = useState<
    Record<string, ConfirmationDecision>
  >({});
  const [retryingTaskId, setRetryingTaskId] = useState<string | null>(null);
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const [taskActivity, setTaskActivity] = useState<
    Record<string, { type?: string | null; loopPhase?: string | null }>
  >({});
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ReplyQuote | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [highlightedCardId] = useState<string | null>(null);
  const [skipUndoId, setSkipUndoId] = useState<string | null>(null);
  const skipUndoTimer = useRef<number | undefined>(undefined);
  const lastSeq = useRef(0);
  const messagesRef = useRef(messages);
  const tasksRef = useRef(tasks);
  const refreshMessagesRef = useRef<
    (opts?: { afterSeq?: number; beforeSeq?: number; background?: boolean }) => Promise<void>
  >(async () => undefined);
  const refreshLiveTaskRef = useRef<(taskId: string) => Promise<void>>(
    async () => undefined,
  );
  const liveTaskRefreshInFlight = useRef(new Map<string, Promise<void>>());
  const liveTaskRefreshQueued = useRef(new Set<string>());
  const messagesRefreshInFlight = useRef<Promise<void> | null>(null);
  const messagesRefreshQueued = useRef<{
    afterSeq?: number;
    beforeSeq?: number;
    background?: boolean;
  } | null>(null);
  const tasksEpoch = useRef(0);
  const tasksRefreshInFlight = useRef<Promise<boolean> | null>(null);
  const tasksRefreshQueued = useRef(false);
  const refreshTasksRef = useRef<() => Promise<boolean>>(async () => false);
  const streamRef = useRef<HTMLDivElement>(null);
  const streamContentRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(false);
  const landedOnOpen = useRef(false);
  const releasedReplyId = useRef<string | null>(null);
  const followChatStreamRef = useRef<() => void>(() => {});
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);
  const focusedCard = useRef(false);

  const scrollStreamToBottom = (behavior: ScrollBehavior) => {
    const stream = streamRef.current;
    if (!stream) return;
    stream.scrollTo({ top: stream.scrollHeight, behavior });
  };

  const scrollMessageToStart = (messageId: string) => {
    const stream = streamRef.current;
    if (!stream) return;
    const node = stream.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(messageId)}"]`,
    );
    if (!node) return;
    const streamRect = stream.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    stream.scrollTop += nodeRect.top - streamRect.top;
  };

  const syncPinnedState = () => {
    const stream = streamRef.current;
    if (!stream) return;
    const distance =
      stream.scrollHeight - stream.scrollTop - stream.clientHeight;
    const atEnd = distance < 96;
    pinnedToBottom.current = atEnd;
    setAwayFromEnd(!atEnd && stream.scrollHeight > stream.clientHeight + 1);
  };

  const jumpToLatest = () => {
    const last = [...messagesRef.current]
      .reverse()
      .find((message) => !isReplyProgressMessage(message));
    // Keep the released long reply from snapping back to its top after Jump.
    releasedReplyId.current = last && !isUserMessage(last) ? last.id : null;
    pinnedToBottom.current = true;
    scrollStreamToBottom("smooth");
    setAwayFromEnd(false);
  };

  const headers = useMemo(() => {
    const next: Record<string, string> = { "Content-Type": "application/json" };
    if (testAuth) next["x-test-user-id"] = resolvedTestUserId;
    return next;
  }, [resolvedTestUserId, testAuth]);

  const openTurns = openReplyTurns(messages);
  const openTurnByUserId = new Map(
    openTurns.map((turn) => [turn.userMessageId, turn]),
  );
  const recoveringTask = tasks.find((task) => task.recovering);
  const latestRecoveringMessageId = [...messages]
    .reverse()
    .find((message) => isRecoveringStatusMessage(message))?.id;
  const hasRecoveringMessage = Boolean(latestRecoveringMessageId);
  const selectedTask = route.taskRouteId
    ? matchTaskRouteId(tasks, route.taskRouteId)
    : null;
  const parentTask =
    selectedTask?.parentTaskId
      ? (tasks.find((task) => task.id === selectedTask.parentTaskId) ?? null)
      : null;
  const childTasks = selectedTask
    ? tasks.filter((task) => task.parentTaskId === selectedTask.id)
    : [];

  const readApiError = async (response: Response, fallback: string) => {
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error?.trim()) return body.error.trim();
    } catch {
      // Keep the fallback when the body is not JSON.
    }
    return `${fallback} (${response.status})`;
  };

  const refreshTasks = useCallback(async () => {
    if (tasksRefreshInFlight.current) {
      tasksRefreshQueued.current = true;
      return tasksRefreshInFlight.current;
    }
    const run = (async () => {
      const epoch = ++tasksEpoch.current;
      const loadOnce = async () => {
        const [taskRes, projectRes] = await Promise.all([
          clientFetch("/api/tasks", {
            headers,
            timeoutMs: CLIENT_LIST_TIMEOUT_MS,
          }),
          clientFetch("/api/projects", {
            headers,
            timeoutMs: CLIENT_LIST_TIMEOUT_MS,
          }),
        ]);
        if (epoch !== tasksEpoch.current) return false;
        if (!taskRes.ok) {
          setTasksError(await readApiError(taskRes, "Could not load tasks."));
          setTasksReady(true);
          return false;
        }
        const data = (await taskRes.json()) as {
          tasks?: TaskRow[];
          needsYou?: NeedsYouRow[];
        };
        if (epoch !== tasksEpoch.current) return false;
        if (!projectRes.ok) {
          setTasksError(await readApiError(projectRes, "Could not load projects."));
          setTasksReady(true);
          return false;
        }
        const projectData = (await projectRes.json()) as {
          projects?: ProjectListItem[];
          needsYou?: NeedsYouItem[];
          stats?: { activeProjects: number; working: number; needsYou: number };
        };
        if (epoch !== tasksEpoch.current) return false;
        setTasks((current) => {
          const incoming = Array.isArray(data.tasks) ? data.tasks : [];
          return incoming.map((task) => {
            const prev = current.find((row) => row.id === task.id);
            if (!prev) return task;
            return {
              ...prev,
              ...task,
              stepProgress: task.stepProgress ?? prev.stepProgress,
              checks: task.checks ?? prev.checks,
              needsYouAction: task.needsYouAction ?? prev.needsYouAction,
              recovering: task.recovering ?? prev.recovering,
            };
          });
        });
        setTaskNeedsYou(Array.isArray(data.needsYou) ? data.needsYou : []);
        setProjects(Array.isArray(projectData.projects) ? projectData.projects : []);
        setNeedsYouItems(projectData.needsYou ?? []);
        setProjectStats(projectData.stats ?? null);
        setTasksError(null);
        setTasksReady(true);
        if (pathname.startsWith("/tasks/") && pathname !== "/tasks") {
          setDetailNonce((value) => value + 1);
        }
        return true;
      };
      try {
        try {
          return await loadOnce();
        } catch (error) {
          if (!isRetryableClientError(error) || epoch !== tasksEpoch.current) {
            throw error;
          }
          return await loadOnce();
        }
      } catch (error) {
        if (epoch !== tasksEpoch.current) return false;
        setTasksError(friendlyClientError(error, "Could not load tasks."));
        setTasksReady(true);
        return false;
      }
    })();
    tasksRefreshInFlight.current = run.finally(() => {
      tasksRefreshInFlight.current = null;
      if (tasksRefreshQueued.current) {
        tasksRefreshQueued.current = false;
        void refreshTasksRef.current();
      }
    });
    return tasksRefreshInFlight.current;
  }, [headers, pathname, setNeedsYouItems, setProjectStats, setProjects, setTasks, setTasksError, setTasksReady]);

  useEffect(() => {
    refreshTasksRef.current = refreshTasks;
  }, [refreshTasks]);

  const refreshMessages = useCallback(async (opts?: { afterSeq?: number; beforeSeq?: number; background?: boolean }) => {
    if (messagesRefreshInFlight.current) {
      messagesRefreshQueued.current = opts ?? {};
      return messagesRefreshInFlight.current;
    }
    const run = (async () => {
      const background = opts?.background === true;
      try {
        const afterSeq = opts?.afterSeq ?? 0;
        const beforeSeq = opts?.beforeSeq ?? 0;
        const path =
          afterSeq > 0
            ? `/api/messages?afterSeq=${afterSeq}`
            : beforeSeq > 0
              ? `/api/messages?beforeSeq=${beforeSeq}`
              : "/api/messages";
        const messageRes = await clientFetch(path, {
          headers,
          timeoutMs: CLIENT_GET_TIMEOUT_MS,
        });
        if (!messageRes.ok) {
          if (!background) {
            setMessagesError("Could not load chat. Try again.");
            setMessagesReady(true);
          }
          return;
        }
        const data = (await messageRes.json()) as {
          messages: ChatMessage[];
          latestSeq?: number;
          hasMore?: boolean;
        };
        setMessages((current) => mergeLoadedMessages(data.messages, current));
        setDecidedMessages((current) => {
          const next = { ...current, ...decidedFromMessages(data.messages) };
          for (const row of data.messages) {
            if (row.kind !== "confirmation") continue;
            if (!isConfirmationDecision(row.payload?.decision)) {
              delete next[row.id];
            }
          }
          return next;
        });
        // Incremental polls must not jump lastSeq to maxUserStreamSeq: that
        // cursor includes task events the client may not have applied yet.
        if (afterSeq <= 0) {
          lastSeq.current = Math.max(
            lastSeq.current,
            sseStartSeq({ latestSeq: data.latestSeq, messages: data.messages }),
          );
        }
        if (beforeSeq <= 0 && afterSeq <= 0) {
          setHasOlderMessages(data.hasMore === true);
        } else if (beforeSeq > 0) {
          setHasOlderMessages(data.hasMore === true);
        }
        setMessagesError(null);
        setMessagesReady(true);
      } catch (error) {
        if (!background) {
          setMessagesError(friendlyClientError(error, "Could not load chat."));
          setMessagesReady(true);
        }
      }
    })();
    messagesRefreshInFlight.current = run;
    try {
      await run;
    } finally {
      messagesRefreshInFlight.current = null;
      const queued = messagesRefreshQueued.current;
      messagesRefreshQueued.current = null;
      if (queued) void refreshMessagesRef.current(queued);
    }
  }, [headers, setDecidedMessages, setMessages]);

  messagesRef.current = messages;
  tasksRef.current = tasks;
  refreshMessagesRef.current = refreshMessages;

  const refreshLiveTask = useCallback(
    async (taskId: string) => {
      const id = taskId.trim();
      if (!id) return;
      const inFlight = liveTaskRefreshInFlight.current.get(id);
      if (inFlight) {
        liveTaskRefreshQueued.current.add(id);
        return inFlight;
      }
      const run = (async () => {
        try {
          const response = await clientFetch(
            `/api/tasks/${encodeURIComponent(id)}?live=1`,
            {
              headers,
              timeoutMs: CLIENT_GET_TIMEOUT_MS,
            },
          );
          if (!response.ok) return;
          const data = (await response.json()) as { task?: TaskRow };
          if (!data.task?.id) return;
          setTasks((current) => mergeTask(current, data.task as TaskRow));
        } catch {
          // The next SSE event or disconnected fallback can retry.
        }
      })();
      const tracked = run.finally(() => {
        liveTaskRefreshInFlight.current.delete(id);
        if (liveTaskRefreshQueued.current.has(id)) {
          liveTaskRefreshQueued.current.delete(id);
          void refreshLiveTaskRef.current(id);
        }
      });
      liveTaskRefreshInFlight.current.set(id, tracked);
      return tracked;
    },
    [headers, setTasks],
  );
  refreshLiveTaskRef.current = refreshLiveTask;

  useEffect(() => {
    if (testAuth) {
      document.cookie = `busyboy_test_user=${encodeURIComponent(resolvedTestUserId)}; path=/`;
    }
  }, [resolvedTestUserId, testAuth]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const sync = () => {
      setKeyboardOpen(window.innerHeight - viewport.height > 120);
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadMessages() {
      try {
        const messageRes = await clientFetch("/api/messages", {
          headers,
          timeoutMs: CLIENT_GET_TIMEOUT_MS,
        });
        if (cancelled) return;
        if (!messageRes.ok) {
          setMessagesError("Could not load chat. Try again.");
          setMessagesReady(true);
          return;
        }
        const data = (await messageRes.json()) as {
          messages: ChatMessage[];
          latestSeq?: number;
          hasMore?: boolean;
        };
        if (cancelled) return;
        setMessages((current) => mergeLoadedMessages(data.messages, current));
        setDecidedMessages((current) => ({
          ...current,
          ...decidedFromMessages(data.messages),
        }));
        lastSeq.current = Math.max(
          lastSeq.current,
          sseStartSeq({ latestSeq: data.latestSeq, messages: data.messages }),
        );
        setHasOlderMessages(data.hasMore === true);
        setMessagesError(null);
        setMessagesReady(true);
      } catch (error) {
        if (!cancelled) {
          setMessagesError(friendlyClientError(error, "Could not load chat."));
          setMessagesReady(true);
        }
      }
    }
    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  useEffect(() => {
    if (view !== "chat") {
      void refreshTasks();
      return;
    }
    if (!messagesReady || tasksReady) return;
    if (streamReady) {
      void refreshTasks();
      return;
    }
    const fallback = window.setTimeout(() => {
      void refreshTasks();
    }, CLIENT_FALLBACK_POLL_MS);
    return () => window.clearTimeout(fallback);
  }, [headers, messagesReady, refreshTasks, streamReady, tasksReady, view]);

  useEffect(() => {
    // Wait for the history snapshot so Last-Event-ID is the presented cursor.
    // Connecting earlier replays skipped cards that mergeLoadedMessages keeps.
    if (!messagesReady) return;
    let source: EventSource | null = null;
    let stopped = false;
    let retry: number | undefined;
    let lastSseAt = Date.now();
    const markSseAlive = () => {
      lastSseAt = Date.now();
    };

    const mergeIncomingMessage = (data: ChatMessage) => {
      setMessages((current) => {
        const existing = current.findIndex((row) => row.id === data.id);
        if (existing >= 0) {
          const next = current.slice();
          next[existing] = { ...current[existing], ...data };
          return next;
        }
        const withoutPending = current.filter(
          (row) =>
            !(
              row.pending &&
              row.content === data.content &&
              data.role === "user" &&
              messageAttachments(row)
                .map((item) => item.id)
                .join(",") ===
                messageAttachments(data)
                  .map((item) => item.id)
                  .join(",")
            ),
        );
        return [...withoutPending, data];
      });
      setMessagesError(null);
      setMessagesReady(true);
    };

    const refreshNamedLiveTasks = () => {
      const ids = new Set<string>();
      for (const task of tasksRef.current) {
        if (task.status === "in_progress" || task.status === "needs_you") {
          ids.add(task.id);
        }
      }
      for (const message of messagesRef.current) {
        if (message.taskId) ids.add(message.taskId);
      }
      for (const id of ids) void refreshLiveTaskRef.current(id);
    };

    const catchUpMessages = () => {
      const afterSeq = lastSeq.current;
      void refreshMessagesRef.current({
        afterSeq: afterSeq > 0 ? afterSeq : undefined,
        background: true,
      });
    };

    const connect = () => {
      if (stopped || document.hidden) return;
      if (source && source.readyState !== EventSource.CLOSED) return;
      const startSeq = lastSeq.current;
      const url = `/api/events?lastEventId=${startSeq}`;
      source = new EventSource(url);
      source.addEventListener(SSE_HEARTBEAT_EVENT, markSseAlive);
      source.addEventListener("message", (event) => {
        markSseAlive();
        const data = JSON.parse((event as MessageEvent).data) as ChatMessage;
        lastSeq.current = Math.max(lastSeq.current, Number(event.lastEventId || data.seq || 0));
        mergeIncomingMessage(data);
        const liveTask = taskFromConfirmation(data);
        const decided = isConfirmationDecision(data.payload?.decision);
        if (liveTask && !decided) {
          setTasks((current) =>
            current.some((task) => task.id === liveTask.id)
              ? current
              : mergeTask(current, liveTask as TaskRow),
          );
        }
        if (data.taskId) void refreshLiveTaskRef.current(data.taskId);
      });
      source.addEventListener("task_event", (event) => {
        markSseAlive();
        lastSeq.current = Math.max(lastSeq.current, Number(event.lastEventId || 0));
        try {
          const payload = JSON.parse((event as MessageEvent).data) as {
            taskId?: string;
            type?: string;
            payload?: Record<string, unknown> | null;
          };
          if (payload.type === "message_updated") {
            const updated = payload.payload?.message;
            if (updated && typeof updated === "object") {
              mergeIncomingMessage(updated as ChatMessage);
            }
            return;
          }
          setTasks((current) => applyTaskEvent(current, payload));
          if (payload.taskId) {
            const loopPhase =
              typeof payload.payload?.loopPhase === "string"
                ? payload.payload.loopPhase
                : null;
            setTaskActivity((current) => ({
              ...current,
              [payload.taskId!]: { type: payload.type ?? null, loopPhase },
            }));
            void refreshLiveTaskRef.current(payload.taskId);
          }
        } catch {
          // The named-task refresh below still runs when the event named a task.
        }
      });
      source.onopen = () => {
        markSseAlive();
        setStreamReady(true);
        catchUpMessages();
      };
      source.onerror = () => {
        source?.close();
        source = null;
        setStreamReady(false);
        if (!stopped && !document.hidden) {
          retry = window.setTimeout(connect, 800);
        }
      };
    };

    const reconnectIfNeeded = () => {
      if (stopped || document.hidden) return;
      if (!clientSseNeedsFallback(source?.readyState)) return;
      connect();
    };

    const onVisibility = () => {
      if (document.hidden) {
        source?.close();
        source = null;
        if (retry) window.clearTimeout(retry);
        return;
      }
      connect();
      catchUpMessages();
    };

    connect();
    document.addEventListener("visibilitychange", onVisibility);
    const fallback = window.setInterval(() => {
      if (stopped || document.hidden) return;
      if (!clientSseNeedsFallback(source?.readyState)) return;
      reconnectIfNeeded();
      catchUpMessages();
      refreshNamedLiveTasks();
    }, CLIENT_FALLBACK_POLL_MS);
    const openTurnPoll = window.setInterval(() => {
      if (stopped || document.hidden) return;
      if (
        source &&
        source.readyState === EventSource.OPEN &&
        clientSseIsStale(lastSseAt, Date.now())
      ) {
        source.close();
        source = null;
        setStreamReady(false);
        connect();
        catchUpMessages();
        return;
      }
      if (
        !clientOpenTurnNeedsCatchUp(
          source?.readyState,
          openReplyTurns(messagesRef.current).length > 0,
        )
      ) {
        return;
      }
      reconnectIfNeeded();
      catchUpMessages();
    }, CLIENT_OPEN_TURN_POLL_MS);
    return () => {
      stopped = true;
      source?.close();
      if (retry) window.clearTimeout(retry);
      window.clearInterval(fallback);
      window.clearInterval(openTurnPoll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [headers, messagesReady]);

  followChatStreamRef.current = () => {
    if (view !== "chat" || !messagesReady || focusedCard.current) return;
    const stream = streamRef.current;
    if (!stream) return;

    if (!landedOnOpen.current) {
      if (messages.length === 0) {
        landedOnOpen.current = true;
        syncPinnedState();
        return;
      }
      const lastUser = [...messages].reverse().find(isUserMessage);
      if (lastUser) {
        const node = stream.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(lastUser.id)}"]`,
        );
        if (!node) return;
        scrollMessageToStart(lastUser.id);
      } else scrollStreamToBottom("auto");
      landedOnOpen.current = true;
      const last = [...messages]
        .reverse()
        .find((message) => !isReplyProgressMessage(message));
      if (last && !isUserMessage(last)) {
        pinnedToBottom.current = false;
        // The open chat already landed above this reply; do not treat it as a
        // newly arrived long reply if the user later jumps to the end.
        releasedReplyId.current = last.id;
        const distance =
          stream.scrollHeight - stream.scrollTop - stream.clientHeight;
        setAwayFromEnd(distance > 8 && stream.scrollHeight > stream.clientHeight + 1);
        return;
      }
      syncPinnedState();
      return;
    }

    const last = [...messages]
      .reverse()
      .find((message) => !isReplyProgressMessage(message));
    if (
      last &&
      !isUserMessage(last) &&
      pinnedToBottom.current &&
      releasedReplyId.current !== last.id
    ) {
      const node = stream.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(last.id)}"]`,
      );
      if (node && node.getBoundingClientRect().height > stream.clientHeight + 8) {
        pinnedToBottom.current = false;
        releasedReplyId.current = last.id;
        scrollMessageToStart(last.id);
        syncPinnedState();
        return;
      }
    }
    if (releasedReplyId.current && last?.id === releasedReplyId.current) {
      syncPinnedState();
      return;
    }
    if (pinnedToBottom.current) scrollStreamToBottom("auto");
    else syncPinnedState();
  };

  useLayoutEffect(() => {
    if (view !== "chat") {
      landedOnOpen.current = false;
      releasedReplyId.current = null;
      return;
    }
    followChatStreamRef.current();
  }, [messages, messagesReady, sendErrors, taskActivity, tasks, view]);

  const focusCardId = searchParams.get("card");
  const focusReplyReady = searchParams.get("reply") === "1";

  useEffect(() => {
    focusedCard.current = false;
  }, [focusCardId, focusReplyReady]);


  useEffect(() => {
    if (view !== "chat" || focusedCard.current) return;
    if (!focusCardId && !focusReplyReady) return;
    if (focusCardId) {
      const node = document.querySelector(`[data-message-id="${CSS.escape(focusCardId)}"]`);
      if (!node) return;
      node.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    focusedCard.current = true;
    pinnedToBottom.current = false;
    if (focusReplyReady) {
      const composer = document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Message"]',
      );
      composer?.focus();
    }
  }, [messages, view, focusCardId, focusReplyReady]);

  useEffect(() => {
    if (view !== "chat") return;
    const stream = streamRef.current;
    const content = streamContentRef.current;
    if (!stream || !content) return;

    const stickIfPinned = () => {
      followChatStreamRef.current();
    };

    stream.addEventListener("scroll", syncPinnedState, { passive: true });
    const observer = new ResizeObserver(stickIfPinned);
    observer.observe(content);
    observer.observe(stream);
    stickIfPinned();
    return () => {
      stream.removeEventListener("scroll", syncPinnedState);
      observer.disconnect();
    };
  }, [view]);

  const uploadHeaders = useMemo(() => {
    const next: Record<string, string> = {};
    if (testAuth) next["x-test-user-id"] = resolvedTestUserId;
    return next;
  }, [resolvedTestUserId, testAuth]);

  function addComposerFiles(files: File[]) {
    setAttachmentError(null);
    setComposerAttachments((current) => {
      const next = [...current];
      for (const file of files) {
        if (next.some((item) => item.file === file)) continue;
        const error = clientAttachmentError(file, next.length);
        if (error) {
          setAttachmentError(error);
          continue;
        }
        const localId = crypto.randomUUID();
        const previewUrl = file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null;
        next.push({
          localId,
          file,
          previewUrl,
          progress: 0,
          status: "uploading",
        });
        void uploadAttachment(file, uploadHeaders, (progress) => {
          setComposerAttachments((rows) =>
            rows.map((row) =>
              row.localId === localId ? { ...row, progress } : row,
            ),
          );
        })
          .then((uploaded) => {
            setComposerAttachments((rows) =>
              rows.map((row) =>
                row.localId === localId
                  ? { ...row, status: "ready", progress: 100, uploaded }
                  : row,
              ),
            );
          })
          .catch((uploadError: unknown) => {
            const message =
              uploadError instanceof Error
                ? uploadError.message
                : "Upload failed. Try again.";
            setAttachmentError(message);
            setComposerAttachments((rows) =>
              rows.map((row) =>
                row.localId === localId
                  ? { ...row, status: "error", error: message }
                  : row,
              ),
            );
          });
      }
      return next;
    });
  }

  function removeComposerAttachment(localId: string) {
    setComposerAttachments((current) => {
      const target = current.find((item) => item.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return current.filter((item) => item.localId !== localId);
    });
  }

  async function send(content: string) {
    const text = content.trim();
    if (composerAttachments.some((item) => item.status === "uploading")) {
      setAttachmentError(ATTACHMENT_STILL_UPLOADING);
      return;
    }
    if (composerAttachments.some((item) => item.status === "error")) {
      setAttachmentError(
        composerAttachments.find((item) => item.status === "error")?.error ??
          "Upload failed. Try again.",
      );
      return;
    }
    const ready = composerAttachments.filter(
      (item) => item.status === "ready" && item.uploaded,
    );
    if (!text && ready.length === 0) return;
    const attachments = ready.map((item) => item.uploaded!);
    const quote = replyTarget;
    const optimistic: ChatMessage = {
      id: `optimistic-${crypto.randomUUID()}`,
      role: "user",
      kind: "user",
      content: text,
      attachments,
      payload:
        attachments.length > 0 || quote
          ? {
              ...(attachments.length > 0 ? { attachments } : {}),
              ...(quote ? { replyTo: quote } : {}),
            }
          : null,
      pending: true,
    };
    pinnedToBottom.current = true;
    releasedReplyId.current = null;
    setMessages((current) => [...current, optimistic]);
    setDraft("");
    setReplyTarget(null);
    setAttachmentError(null);
    for (const item of composerAttachments) {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    }
    setComposerAttachments([]);
    try {
      const response = await clientFetch("/api/messages", {
        method: "POST",
        headers,
        body: JSON.stringify({
          content: text,
          attachmentIds: attachments.map((item) => item.id),
          ...(quote ? { replyToMessageId: quote.messageId } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setSendErrors((current) => ({
          ...current,
          [optimistic.id]: body?.error ?? "Could not send that message.",
        }));
        return;
      }
      const afterSeq = lastSeq.current;
      void refreshMessagesRef.current({
        afterSeq: afterSeq > 0 ? afterSeq : undefined,
        background: true,
      });
    } catch (error) {
      setSendErrors((current) => ({
        ...current,
        [optimistic.id]:
          error instanceof Error ? error.message : "Could not send that message.",
      }));
    }
  }

  async function confirmConnector(actionId: string, action: "approve" | "hold" | "edit") {
    setDecisionError(null);
    setPendingDecisions((current) => ({ ...current, [actionId]: action }));
    setMessages((current) => {
      const latestId = [...current]
        .reverse()
        .find(
          (row) =>
            row.kind === "confirmation" && row.payload?.connectorActionId === actionId,
        )?.id;
      if (!latestId) return current;
      setDecidedMessages((decided) => ({ ...decided, [latestId]: action }));
      return current.map((row) =>
        row.id === latestId
          ? { ...row, payload: { ...(row.payload ?? {}), decision: action } }
          : row,
      );
    });
    try {
      const response = await fetch(`/api/connectors/actions/${actionId}/confirm`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setDecisionError(body?.error ?? "Could not update that decision.");
        setMessages((current) => {
          const latestId = [...current]
            .reverse()
            .find(
              (row) =>
                row.kind === "confirmation" && row.payload?.connectorActionId === actionId,
            )?.id;
          if (!latestId) return current;
          setDecidedMessages((decided) => {
            const next = { ...decided };
            delete next[latestId];
            return next;
          });
          return current.map((row) => {
            if (row.id !== latestId) return row;
            const payload = { ...(row.payload ?? {}) };
            delete payload.decision;
            return { ...row, payload };
          });
        });
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } finally {
      setPendingDecisions((current) => {
        const next = { ...current };
        delete next[actionId];
        return next;
      });
    }
  }

  async function confirmIrreversible(messageId: string, action: "approve" | "hold" | "edit") {
    setDecisionError(null);
    setPendingDecisions((current) => ({ ...current, [messageId]: action }));
    setDecidedMessages((decided) => ({ ...decided, [messageId]: action }));
    setMessages((current) =>
      current.map((row) =>
        row.id === messageId
          ? { ...row, payload: { ...(row.payload ?? {}), decision: action } }
          : row,
      ),
    );
    try {
      const response = await fetch(`/api/irreversible/${messageId}/confirm`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setDecisionError(body?.error ?? "Could not update that decision.");
        setDecidedMessages((decided) => {
          const next = { ...decided };
          delete next[messageId];
          return next;
        });
        setPendingDecisions((current) => {
          const next = { ...current };
          delete next[messageId];
          return next;
        });
      }
    } catch (error) {
      setDecisionError(
        error instanceof Error ? error.message : "Could not update that decision.",
      );
      setDecidedMessages((decided) => {
        const next = { ...decided };
        delete next[messageId];
        return next;
      });
    }
  }

  async function confirm(taskId: string, action: ConfirmationDecision) {
    setDecisionError(null);
    setPendingDecisions((current) => ({ ...current, [taskId]: action }));
    tasksEpoch.current += 1;
    setTasks((current) =>
      current.map((task) => {
        if (task.id !== taskId) return task;
        if (action === "approve") {
          return { ...task, status: "in_progress", editRequested: false };
        }
        if (action === "hold") {
          return { ...task, status: "todo", editRequested: false };
        }
        return { ...task, status: "needs_you", editRequested: true };
      }),
    );
    setMessages((current) => {
      const latestId = [...current]
        .reverse()
        .find((row) => row.kind === "confirmation" && row.taskId === taskId)?.id;
      if (!latestId) return current;
      setDecidedMessages((decided) => ({ ...decided, [latestId]: action }));
      return current.map((row) =>
        row.id === latestId
          ? { ...row, payload: { ...(row.payload ?? {}), decision: action } }
          : row,
      );
    });
    try {
      const response = await clientFetch(`/api/tasks/${taskId}/confirm`, {
        method: "POST",
        headers,
        body: JSON.stringify({ action }),
      });
      if (response.ok) {
        const data = (await response.json().catch(() => null)) as {
          task?: TaskRow | null;
        } | null;
        if (data?.task) {
          setTasks((current) =>
            current.map((task) =>
              task.id === data.task!.id ? { ...task, ...data.task } : task,
            ),
          );
        }
      } else {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setDecisionError(body?.error ?? "Could not update that decision.");
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } finally {
      setPendingDecisions((current) => {
        const next = { ...current };
        delete next[taskId];
        return next;
      });
    }
  }

  async function answerCardOption(message: ChatMessage, option: CardOption) {
    setDecisionError(null);
    tasksEpoch.current += 1;
    setDecidedMessages((current) => ({ ...current, [message.id]: "approve" }));
    setMessages((current) =>
      current.map((row) =>
        row.id === message.id
          ? {
              ...row,
              payload: {
                ...(row.payload ?? {}),
                decision: "approve",
                answer: { label: option.label, value: option.value ?? option.label },
              },
            }
          : row,
      ),
    );
    setTaskNeedsYou((current) =>
      current.filter(
        (row) =>
          row.id !== message.id &&
          row.taskId !== message.taskId &&
          !row.actionHref.includes(message.id),
      ),
    );
    try {
      const response = await clientFetch("/api/action-cards/choose", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          messageId: message.id,
          label: option.label,
          ...(option.value ? { value: option.value } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setDecisionError(body?.error ?? "Could not save that choice.");
        await Promise.all([refreshTasks(), refreshMessages()]);
        return;
      }
      const sent = await clientFetch("/api/messages", {
        method: "POST",
        headers,
        body: JSON.stringify({
          content: option.label,
          replyToMessageId: message.id,
        }),
      });
      if (!sent.ok) {
        const body = (await sent.json().catch(() => null)) as { error?: string } | null;
        setDecisionError(body?.error ?? "Could not send that choice.");
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } catch (error) {
      setDecisionError(friendlyClientError(error, "Could not save that choice."));
      await Promise.all([refreshTasks(), refreshMessages()]);
    }
  }

  function beginReply(message: ChatMessage) {
    setReplyTarget(quoteFromMessage(message));
    if (view !== "chat") router.push("/");
    window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
        ?.focus();
    });
  }

  async function retryTask(taskId: string, storedAction = false) {
    setRetryingTaskId(taskId);
    tasksEpoch.current += 1;
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? { ...task, status: "in_progress", editRequested: false }
          : task,
      ),
    );
    try {
      const response = await clientFetch(
        storedAction
          ? `/api/tasks/${taskId}/needs-you-action`
          : `/api/tasks/${taskId}/retry`,
        {
          method: "POST",
          headers,
        },
      );
      if (response.ok) {
        const data = (await response.json().catch(() => null)) as {
          task?: TaskRow | null;
        } | null;
        if (data?.task) {
          setTasks((current) =>
            current.map((task) =>
              task.id === data.task!.id ? { ...task, ...data.task } : task,
            ),
          );
        }
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } finally {
      setRetryingTaskId(null);
    }
  }

  async function patchTask(
    taskId: string,
    patch: { status?: TaskStatus; priority?: TaskPriority },
  ) {
    tasksEpoch.current += 1;
    setTasks((current) =>
      current.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
    );
    await clientFetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(patch),
    });
    await refreshTasks();
  }

  async function cancelSelectedTask(taskId: string) {
    await clientFetch(`/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: "POST",
      headers,
    });
    await Promise.all([refreshTasks(), refreshMessages()]);
    setDetailNonce((current) => current + 1);
  }

  async function deleteSelectedTask(taskId: string) {
    await clientFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: "DELETE",
      headers,
    });
    await Promise.all([refreshTasks(), refreshMessages()]);
    router.push("/tasks");
  }

  function openDetail(taskId: string) {
    const task = tasks.find((row) => row.id === taskId);
    setCopiedRef(null);
    router.push(task ? taskHref(task) : `/tasks/${taskId}`);
    void refreshTasks();
  }

  function openProject(projectId: string) {
    router.push(`/projects/${projectId}`);
  }

  function jumpToPendingDecision() {
    const card = [...messages]
      .reverse()
      .find(
        (row) =>
          row.kind === "confirmation" &&
          !isConfirmationDecision(row.payload?.decision) &&
          !decidedMessages[row.id],
      );
    focusedCard.current = false;
    pinnedToBottom.current = false;
    router.push(card ? `/?card=${encodeURIComponent(card.id)}` : "/");
  }

  async function skipActionCard(input: { messageId?: string; taskId?: string | null }) {
    setDecisionError(null);
    tasksEpoch.current += 1;
    if (input.messageId) {
      setDecidedMessages((current) => ({ ...current, [input.messageId!]: "hold" }));
      setMessages((current) =>
        current.map((row) =>
          row.kind === "confirmation" &&
          (row.id === input.messageId || (input.taskId && row.taskId === input.taskId))
            ? {
                ...row,
                payload: { ...(row.payload ?? {}), decision: "hold", skipped: true },
              }
            : row,
        ),
      );
    }
    if (input.taskId) {
      setTaskNeedsYou((current) => current.filter((row) => row.taskId !== input.taskId));
      setTasks((current) =>
        current.map((task) =>
          task.id === input.taskId ? { ...task, status: "canceled" } : task,
        ),
      );
    } else if (input.messageId) {
      setTaskNeedsYou((current) =>
        current.filter(
          (row) => row.id !== input.messageId && !row.actionHref.includes(input.messageId!),
        ),
      );
    }
    try {
      const response = await clientFetch("/api/action-cards/skip", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify(input),
        keepalive: true,
      });
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        undoId?: string;
      } | null;
      if (!response.ok || !body?.undoId) {
        setDecisionError(body?.error ?? "Could not skip that card.");
        await Promise.all([refreshTasks(), refreshMessages()]);
        return;
      }
      setSkipUndoId(body.undoId);
      if (skipUndoTimer.current) window.clearTimeout(skipUndoTimer.current);
      skipUndoTimer.current = window.setTimeout(() => {
        setSkipUndoId((current) => (current === body.undoId ? null : current));
      }, 5000);
      await Promise.all([refreshTasks(), refreshMessages()]);
    } catch (error) {
      setDecisionError(friendlyClientError(error, "Could not skip that card."));
    }
  }

  async function undoSkipActionCard() {
    if (!skipUndoId) return;
    const undoId = skipUndoId;
    setSkipUndoId(null);
    try {
      const response = await clientFetch("/api/action-cards/undo", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ undoId }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setDecisionError(body?.error ?? "Could not undo skip.");
        return;
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } catch (error) {
      setDecisionError(friendlyClientError(error, "Could not undo skip."));
    }
  }

  async function confirmNeedsYou(messageId: string, taskId: string | null) {
    if (!taskId) {
      setDecisionError("This card has no task.");
      return;
    }
    setDecisionError(null);
    setPendingDecisions((current) => ({ ...current, [messageId]: "approve" }));
    setDecidedMessages((current) => ({ ...current, [messageId]: "approve" }));
    setMessages((current) =>
      current.map((row) =>
        row.id === messageId
          ? { ...row, payload: { ...(row.payload ?? {}), decision: "approve" } }
          : row,
      ),
    );
    try {
      const response = await clientFetch(
        `/api/tasks/${encodeURIComponent(taskId)}/needs-you-action`,
        {
          method: "POST",
          headers,
        },
      );
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        task?: TaskRow | null;
      } | null;
      if (!response.ok) {
        const message = body?.error ?? "Could not update that decision.";
        setDecisionError(message);
        setDecidedMessages((current) => {
          const next = { ...current };
          delete next[messageId];
          return next;
        });
        setMessages((current) =>
          current.map((row) => {
            if (row.id !== messageId) return row;
            const payload = { ...(row.payload ?? {}) };
            delete payload.decision;
            return { ...row, payload };
          }),
        );
      } else if (body?.task) {
        setTasks((current) =>
          current.map((task) =>
            task.id === body.task!.id ? { ...task, ...body.task } : task,
          ),
        );
      }
      await Promise.all([refreshTasks(), refreshMessages()]);
    } finally {
      setPendingDecisions((current) => {
        const next = { ...current };
        delete next[messageId];
        return next;
      });
    }
  }

  const refreshProject = useCallback(async () => {
    const projectId = route.projectRouteId;
    if (!projectId) return;
    const requestId = ++projectRequest.current;
    if (projectSettledRef.current !== projectId) setProjectLoading(true);
    try {
      const response = await clientFetch(`/api/projects/${encodeURIComponent(projectId)}`, {
        headers,
        timeoutMs: CLIENT_GET_TIMEOUT_MS,
      });
      if (requestId !== projectRequest.current) return;
      if (!response.ok) {
        setProjectDetail(null);
        setProjectError(
          response.status === 404 ? "Project not found." : "Could not load project.",
        );
        return;
      }
      const detail = (await response.json()) as ProjectDetailModel;
      if (requestId !== projectRequest.current) return;
      setProjectDetail(detail);
      setProjectError(null);
    } catch {
      if (requestId !== projectRequest.current) return;
      setProjectError("Could not load project.");
    } finally {
      if (requestId === projectRequest.current) {
        setProjectLoading(false);
        projectSettledRef.current = projectId;
        setProjectSettledFor(projectId);
      }
    }
  }, [
    headers,
    route.projectRouteId,
    setProjectDetail,
    setProjectError,
    setProjectLoading,
    setProjectSettledFor,
  ]);

  const refreshMemories = useCallback(async () => {
    const requestId = ++memoryRequest.current;
    setMemoryLoading(true);
    try {
      const response = await clientFetch("/api/memories", {
        headers,
        timeoutMs: CLIENT_GET_TIMEOUT_MS,
      });
      if (requestId !== memoryRequest.current) return;
      if (!response.ok) {
        setMemoryError("Could not load memories.");
        return;
      }
      const data = (await response.json()) as {
        memories: MemoryRow[];
        projects: Array<{ id: string; name: string }>;
        retros?: RetroView[];
      };
      if (requestId !== memoryRequest.current) return;
      setMemories(data.memories);
      setMemoryProjects(data.projects);
      setRetros(data.retros ?? []);
      setMemoryError(null);
    } catch {
      if (requestId !== memoryRequest.current) return;
      setMemoryError("Could not load memories.");
    } finally {
      if (requestId === memoryRequest.current) {
        setMemoryLoading(false);
      }
    }
  }, [
    headers,
    setMemories,
    setMemoryError,
    setMemoryLoading,
    setMemoryProjects,
  ]);

  useEffect(() => {
    if (view !== "project" || !route.projectRouteId) return;
    let cancelled = false;
    projectSettledRef.current = null;
    async function loadProject() {
      if (cancelled) return;
      await refreshProject();
    }
    void loadProject();
    return () => {
      cancelled = true;
    };
  }, [refreshProject, route.projectRouteId, view]);

  useEffect(() => {
    if (view !== "memory") return;
    let cancelled = false;
    async function loadMemories() {
      if (cancelled) return;
      await refreshMemories();
    }
    void loadMemories();
    return () => {
      cancelled = true;
    };
  }, [refreshMemories, view]);

  async function sendProjectMessage(content: string) {
    const projectId = route.projectRouteId;
    if (!projectId) return;
    const response = await clientFetch(
      `/api/projects/${encodeURIComponent(projectId)}/messages`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ content }),
      },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      setProjectError(body?.error ?? "Could not send that project message.");
      return;
    }
    await refreshProject();
  }

  async function confirmProjectPlan(planId: string, action: ConfirmationDecision) {
    setDecisionError(null);
    setPendingDecisions((current) => ({ ...current, [planId]: action }));
    setMessages((current) => {
      const latestId = [...current]
        .reverse()
        .find(
          (row) =>
            row.kind === "confirmation" && row.payload?.projectPlanId === planId,
        )?.id;
      if (!latestId) return current;
      setDecidedMessages((decided) => ({ ...decided, [latestId]: action }));
      return current.map((row) =>
        row.id === latestId
          ? { ...row, payload: { ...(row.payload ?? {}), decision: action } }
          : row,
      );
    });
    try {
      const reviewHash = [...messages]
        .reverse()
        .find((row) => row.kind === "confirmation" && row.payload?.projectPlanId === planId)
        ?.payload?.reviewHash;
      const response = await clientFetch(`/api/projects/plans/${planId}/confirm`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          action,
          ...(typeof reviewHash === "string" ? { reviewHash } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        const message = body?.error ?? "Could not confirm the project plan.";
        setProjectError(message);
        setDecisionError(message);
      }
      await Promise.all([refreshTasks(), refreshMessages(), refreshProject()]);
    } finally {
      setPendingDecisions((current) => {
        const next = { ...current };
        delete next[planId];
        return next;
      });
    }
  }

  async function deleteMemory(memoryId: string) {
    const response = await clientFetch(`/api/memories/${memoryId}`, {
      method: "DELETE",
      headers,
    });
    if (!response.ok) {
      setMemoryError("Could not delete memory.");
      return;
    }
    await refreshMemories();
  }

  useEffect(() => {
    if (
      (view !== "detail" && view !== "check" && view !== "session") ||
      !route.taskRouteId
    )
      return;
    let cancelled = false;
    const routeId = route.taskRouteId;
    async function loadDetail() {
      try {
        const response = await clientFetch(
          `/api/tasks/${encodeURIComponent(routeId)}`,
          { headers, timeoutMs: CLIENT_GET_TIMEOUT_MS },
        );
        if (cancelled) return;
        if (response.status === 404) {
          setDetailError(null);
          setDetailSettledFor(routeId);
          return;
        }
        if (!response.ok) {
          setDetailError("Could not load task.");
          setDetailSettledFor(routeId);
          return;
        }
        const data = (await response.json()) as {
          task: TaskRow;
          parent?: TaskRow | null;
          children?: TaskRow[];
        };
        if (cancelled) return;
        setTasks((current) => {
          let next = mergeTask(current, data.task);
          if (data.parent) next = mergeTask(next, data.parent);
          for (const child of data.children ?? []) {
            next = mergeTask(next, child);
          }
          return next;
        });
        setTasksReady(true);
        setDetailError(null);
        setDetailSettledFor(routeId);
      } catch {
        if (cancelled) return;
        setDetailError("Could not load task.");
        setDetailSettledFor(routeId);
      }
    }
    void loadDetail();
    return () => {
      cancelled = true;
    };
  }, [headers, route.taskRouteId, view, detailNonce]);

  useEffect(() => {
    if (view !== "usage") return;
    let cancelled = false;
    async function loadUsage() {
      setUsageLoading(true);
      const response = await clientFetch("/api/usage", {
        headers,
        timeoutMs: CLIENT_GET_TIMEOUT_MS,
      }).catch(() => null);
      if (cancelled) return;
      if (response?.ok) {
        setUsage((await response.json()) as UsageSummaryView);
      }
      setUsageLoading(false);
    }
    void loadUsage();
    return () => {
      cancelled = true;
    };
  }, [headers, view]);

  useEffect(() => {
    if (view !== "memories") return;
    let cancelled = false;
    async function loadMemories() {
      setMemoriesLoading(true);
      setMemoriesError(null);
      const response = await clientFetch("/api/memories", {
        headers,
        timeoutMs: CLIENT_GET_TIMEOUT_MS,
      }).catch(() => null);
      if (cancelled) return;
      if (!response?.ok) {
        setMemoriesError("Could not load memory.");
        setMemoriesLoading(false);
        return;
      }
      const data = (await response.json()) as {
        memories?: RetroMemoryView[];
        retros?: RetroView[];
      };
      setRetroMemories(data.memories ?? []);
      setRetros(data.retros ?? []);
      setMemoriesLoading(false);
    }
    void loadMemories();
    return () => {
      cancelled = true;
    };
  }, [headers, view]);

  async function referenceTask(task: TaskRow) {
    const token = `#${task.refNumber} `;
    setDraft((current) => `${current}${token}`);
    router.push("/");
    setCopiedRef(task.refNumber);
    try {
      await navigator.clipboard.writeText(`#${task.refNumber}`);
    } catch {
      // Clipboard is best-effort.
    }
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopiedRef(null), 1600);
  }

  const pendingCards = uniquePendingTaskCards(
    messages.filter((row) => {
      if (decidedMessages[row.id]) return false;
      const task = row.taskId ? tasks.find((item) => item.id === row.taskId) : null;
      const planId =
        typeof row.payload?.projectPlanId === "string" ? row.payload.projectPlanId : null;
      const planStatus = planId
        ? needsYouItems.some((item) => item.id === planId)
          ? "needs_you"
          : tasksReady
            ? "approved"
            : null
        : null;
      return isOpenConfirmationDecision({
        kind: row.kind,
        payload: row.payload,
        taskId: row.taskId,
        task,
        planStatus,
      });
    }),
  );
  const queuedCards = pendingCards.filter((card) => Boolean(card.taskId) && !isPlanCard(card));
  const queuedCardIds = new Set(queuedCards.map((card) => card.id));
  const decisionsReady = tasksReady && messagesReady;
  const pendingCount = tasksReady
    ? taskNeedsYou.length
    : decisionsReady
      ? pendingCards.length
      : 0;
  const listNeedsYou = tasksReady ? taskNeedsYou.length : listNeedsYouCount(tasks);
  const composerPlaceholder =
    view === "project"
      ? `Message ${projectDetail?.agent?.name ?? "the project agent"}…`
      : view === "memory"
        ? "Ask BusyBoy about memory…"
        : view === "detail" && selectedTask
          ? `Message BusyBoy about #${selectedTask.refNumber}…`
          : "Message BusyBoy…";

  return (
    <AppShell
      screen={view}
      nav={
        <BottomNav
          view={view}
          needsYou={
            listNeedsYou > 0 || pendingCount > 0 || pendingCards.length > 0
          }
          hidden={keyboardOpen && view === "chat"}
        />
      }
    >
        {copiedRef ? (
          <span
            data-testid="ref-copied"
            className="px-3 pt-1 text-ui-body text-muted-foreground"
          >
            #{copiedRef} Referenced ✓
          </span>
        ) : null}

        <div
          className={
            view === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"
          }
          hidden={view !== "chat"}
        >
          {view === "chat" ? <PageHeader barLabel="BusyBoy" action={<SettingsAction />} /> : null}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <ScrollArea
            ref={streamRef}
            testId="chat-stream"
            scrollContainer="chat"
            viewportClassName="chat-stream"
            role="log"
            ariaLabel="Chat"
          >
            <div
              ref={streamContentRef}
              className="column chat-scroll"
            >
              {!messagesReady ? (
                <div
                  data-testid="chat-history-skeleton"
                  className="flex flex-col gap-3 px-1 py-2"
                  aria-busy="true"
                  aria-label="Loading chat"
                >
                  <div className="h-8 w-2/3 animate-pulse rounded-ui-lg bg-muted" />
                  <div className="ml-auto h-8 w-1/2 animate-pulse rounded-ui-lg bg-muted" />
                  <div className="h-header w-5/6 animate-pulse rounded-ui-lg bg-muted" />
                </div>
              ) : null}
              {messagesReady && messagesError ? (
                <div
                  data-testid="chat-history-error"
                  className="flex flex-col items-start gap-2 px-1 py-2"
                >
                  <FormError>{messagesError}</FormError>
                  <button
                    type="button"
                    data-testid="chat-history-retry"
                    className="min-h-tap rounded-ui-lg border border-border px-3 text-ui-body font-ui-strong"
                    onClick={() => {
                      setMessagesReady(false);
                      setMessagesError(null);
                      void refreshMessages();
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              {messagesReady && !messagesError && messages.length === 0 ? (
                <p
                  data-testid="chat-history-empty"
                  className="px-1 py-2 text-ui-body text-muted-foreground"
                >
                  Send a message to start.
                </p>
              ) : null}
              {messagesReady && !messagesError && hasOlderMessages ? (
                <button
                  type="button"
                  data-testid="chat-history-load-older"
                  className="min-h-tap rounded-ui-lg border border-border px-3 text-ui-body font-ui-strong"
                  disabled={loadingOlderMessages}
                  onClick={() => {
                    const oldestSeq = messages.reduce(
                      (min, row) =>
                        typeof row.seq === "number" && row.seq > 0
                          ? Math.min(min, row.seq)
                          : min,
                      Number.POSITIVE_INFINITY,
                    );
                    if (!Number.isFinite(oldestSeq) || oldestSeq <= 0) return;
                    setLoadingOlderMessages(true);
                    void refreshMessages({ beforeSeq: oldestSeq, background: true }).finally(
                      () => setLoadingOlderMessages(false),
                    );
                  }}
                >
                  {loadingOlderMessages ? "Loading earlier messages…" : "Load earlier messages"}
                </button>
              ) : null}
              {messages.map((message) => {
                if (isReplyProgressMessage(message)) return null;
                if (queuedCardIds.has(message.id)) return null;
                const openTurn = isUserMessage(message)
                  ? openTurnByUserId.get(message.id)
                  : undefined;
                return (
                  <Fragment key={message.id}>
                    <ChatRow
                      message={message}
                      messages={messages}
                      tasks={tasks}
                      tasksReady={tasksReady}
                      pendingDecisions={pendingDecisions}
                      decidedMessages={decidedMessages}
                      retryingTaskId={retryingTaskId}
                      highlighted={highlightedCardId === message.id}
                      decisionError={decisionError}
                      onConfirm={confirm}
                      onConfirmConnector={confirmConnector}
                      onConfirmIrreversible={confirmIrreversible}
                      onConfirmProjectPlan={confirmProjectPlan}
                      onConfirmNeedsYou={confirmNeedsYou}
                      onReply={beginReply}
                      onAnswer={answerCardOption}
                      onRetryTask={retryTask}
                      onCancelTask={(taskId) => void cancelSelectedTask(taskId)}
                      onSkip={(message) =>
                        void skipActionCard({
                          messageId: message.id,
                          taskId: message.taskId ?? null,
                        })
                      }
                      hideRecovering={
                        isRecoveringStatusMessage(message) &&
                        message.id !== latestRecoveringMessageId
                      }
                    />
                    {openTurn ? (
                      <ReplyStatusRow
                        label={openTurn.label}
                        searching={openTurn.searching}
                        error={sendErrors[message.id] ?? null}
                      />
                    ) : sendErrors[message.id] ? (
                      <ReplyStatusRow
                        label=""
                        error={sendErrors[message.id]}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
              {recoveringTask && !hasRecoveringMessage ? (
                <StatusLine
                  text={recoveringTask.recovering?.description ?? "Recovering the stalled run."}
                  recovering
                />
              ) : null}
              <div ref={bottomRef} className="pointer-events-none absolute h-0 w-0" />
            </div>
          </ScrollArea>
          {awayFromEnd ? (
            <button
              type="button"
              data-testid="chat-jump-latest"
              className="chat-jump-latest"
              onClick={jumpToLatest}
            >
              Jump to latest
            </button>
          ) : null}
          </div>
        </div>

        {view === "tasks" ? (
          pathname === "/tasks" ? (
            <TasksPageList
              tasks={tasks}
              projects={projects}
              needsYou={taskNeedsYou}
              view={tasksView}
              userId={userId ?? (testAuth ? resolvedTestUserId : null)}
              loading={!tasksReady && !tasksError}
              error={tasksError}
              onRetry={() => {
                setTasksReady(false);
                setTasksError(null);
                void refreshTasks().finally(() => setTasksReady(true));
              }}
              onChanged={() => {
                void Promise.all([refreshTasks(), refreshMessages()]);
              }}
            />
          ) : (
            <TasksList
              tasks={tasks}
              projects={projects}
              needsYou={needsYouItems}
              stats={projectStats ?? undefined}
              loading={!tasksReady}
              error={tasksReady ? tasksError : null}
              showClosed={showClosed}
              onOpen={openDetail}
              onOpenProject={openProject}
              onOpenNeedsYou={(item) => {
                if (item.kind === "task" && item.taskId) {
                  openDetail(item.taskId);
                  return;
                }
                jumpToPendingDecision();
              }}
              onToggleClosed={() => setShowClosed((current) => !current)}
              onRetry={() => {
                setTasksReady(false);
                setTasksError(null);
                void refreshTasks().finally(() => setTasksReady(true));
              }}
            />
          )
        ) : null}

        {view === "usage" ? (
          <UsagePanel summary={usage} loading={usageLoading} headers={headers} />
        ) : null}

        {view === "memories" ? (
          <MemoriesView
            memories={retroMemories}
            retros={retros}
            loading={memoriesLoading}
            error={memoriesError}
          />
        ) : null}

        {view === "settings" ? (
          <SettingsView headers={headers} />
        ) : null}

        {view === "capabilities" ? (
          <CapabilitiesView headers={headers} />
        ) : null}

        {view === "password" ? <ChangePasswordView /> : null}

        {view === "key" ? <GatewayKeyView headers={headers} /> : null}

        {view === "memory" ? (
          <MemoryView
            memories={memories}
            projects={memoryProjects}
            retros={retros}
            tasks={tasks}
            loading={memoryLoading}
            error={memoryError}
            onDelete={(memoryId) => void deleteMemory(memoryId)}
            onRetry={() => void refreshMemories()}
          />
        ) : null}

        {view === "project" ? (
          <ProjectDetail
            detail={
              projectSettledFor === route.projectRouteId ? projectDetail : null
            }
            loading={
              projectLoading || projectSettledFor !== route.projectRouteId
            }
            error={
              projectSettledFor === route.projectRouteId ? projectError : null
            }
            onOpenTask={openDetail}
            onMessageAgent={() => {
              document
                .querySelector<HTMLTextAreaElement>(
                  'textarea[aria-label="Project message"]',
                )
                ?.focus();
            }}
            onRetry={() => void refreshProject()}
          />
        ) : null}

        {view === "check" && route.taskRouteId && route.checkRouteId ? (
          <CheckEvidence
            key={`${route.taskRouteId}:${route.checkRouteId}`}
            taskRouteId={route.taskRouteId}
            checkId={route.checkRouteId}
          />
        ) : null}

        {view === "session" && route.taskRouteId && route.stepRouteId ? (
          <StepSessionScreen
            key={`${route.taskRouteId}:${route.stepRouteId}`}
            taskRouteId={route.taskRouteId}
            stepId={route.stepRouteId}
          />
        ) : null}

        {view === "detail" && selectedTask ? (
          <TaskDetail
            task={selectedTask}
            parent={parentTask}
            childTasks={childTasks}
            copied={copiedRef === selectedTask.refNumber}
            onOpen={openDetail}
            onReference={() => void referenceTask(selectedTask)}
            onStatus={(status) => void patchTask(selectedTask.id, { status })}
            onPriority={(priority) => void patchTask(selectedTask.id, { priority })}
            onRetry={() => void retryTask(selectedTask.id)}
            onNeedsYouAction={() => void retryTask(selectedTask.id, true)}
            onApprove={() => void confirm(selectedTask.id, "approve")}
            onEdit={() => void confirm(selectedTask.id, "edit")}
            onCancel={() => void cancelSelectedTask(selectedTask.id)}
            onDelete={() => void deleteSelectedTask(selectedTask.id)}
            retrying={retryingTaskId === selectedTask.id}
          />
        ) : null}

        {view === "detail" && !selectedTask ? (
          <div
            data-testid="task-missing"
            className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
          >
            <PageHeader
              title="Task"
              backHref="/tasks"
              backLabel="Tasks"
              backTestId="task-tasks-back"
            />
            {detailError && detailSettledFor === route.taskRouteId ? (
              <div className="column flex flex-col items-start gap-2 py-3">
                <FormError data-testid="task-load-error">{detailError}</FormError>
                <button
                  type="button"
                  data-testid="task-load-retry"
                  className="min-h-tap text-ui-body text-foreground"
                  style={{ minHeight: 44 }}
                  onClick={() => {
                    setDetailError(null);
                    setDetailSettledFor(null);
                    setDetailNonce((current) => current + 1);
                  }}
                >
                  Retry
                </button>
              </div>
            ) : (
              <p className="column py-3 text-ui-body text-muted-foreground">
                {detailSettledFor === route.taskRouteId
                  ? "Task not found."
                  : "Loading task…"}
              </p>
            )}
          </div>
        ) : null}

        {view === "project" ? (
          <form
            className="column mt-auto flex w-full shrink-0 flex-col gap-2 pt-2 pb-3"
            onSubmit={(event) => {
              event.preventDefault();
              const text = projectDraft.trim();
              if (!text || projectSending) return;
              if (composerAttachments.length > 0) {
                setAttachmentError("Send attachments from BusyBoy chat.");
                return;
              }
              setProjectSending(true);
              void sendProjectMessage(text)
                .then(() => setProjectDraft(""))
                .finally(() => setProjectSending(false));
            }}
          >
            <ComposerAttachments
              items={composerAttachments}
              error={attachmentError}
              pasteTarget={() =>
                document.querySelector('textarea[aria-label="Project message"]')
              }
              onAdd={addComposerFiles}
              onRemove={removeComposerAttachment}
              onReject={setAttachmentError}
            >
              <Textarea
                aria-label="Project message"
                className="composer-field flex-1"
                rows={1}
                autoResize
                value={projectDraft}
                onValueChange={setProjectDraft}
                submitShortcut="enter"
                placeholder={composerPlaceholder}
              />
              <ComposerSendButton disabled={projectSending} />
            </ComposerAttachments>
          </form>
        ) : null}

        <SkipUndoToast
          visible={Boolean(skipUndoId)}
          onUndo={() => void undoSkipActionCard()}
        />

        {view === "chat" ? (
          <form
            className="page-footer"
            data-testid="card-queue-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft).then(() => {
                if (view !== "chat") router.push("/");
              });
            }}
          >
            <div className="column chat-footer">
            {queuedCards.length > 0 ? (
              <div className="card-queue" aria-label="Needs you" data-testid="card-queue">
                <ChatRow
                  message={queuedCards[0]!}
                  messages={messages}
                  tasks={tasks}
                  tasksReady={tasksReady}
                  pendingDecisions={pendingDecisions}
                  decidedMessages={decidedMessages}
                  retryingTaskId={retryingTaskId}
                  highlighted={highlightedCardId === queuedCards[0]!.id}
                  decisionError={decisionError}
                  onConfirm={confirm}
                  onConfirmConnector={confirmConnector}
                  onConfirmIrreversible={confirmIrreversible}
                  onConfirmProjectPlan={confirmProjectPlan}
                  onConfirmNeedsYou={confirmNeedsYou}
                  onReply={beginReply}
                  onAnswer={answerCardOption}
                  onRetryTask={retryTask}
                  onCancelTask={(taskId) => void cancelSelectedTask(taskId)}
                  onSkip={(message) =>
                    void skipActionCard({
                      messageId: message.id,
                      taskId: message.taskId ?? null,
                    })
                  }
                />
                {queuedCards.length > 1 ? (
                  <p className="t-meta muted queue-more">{queuedCards.length - 1} more waiting</p>
                ) : null}
              </div>
            ) : null}
            {replyTarget ? (
              <ReplyChip quote={replyTarget} onClear={() => setReplyTarget(null)} />
            ) : null}
            {decisionError ? <FormError>{decisionError}</FormError> : null}
            <ComposerAttachments
              items={composerAttachments}
              error={attachmentError}
              pasteTarget={() =>
                document.querySelector('textarea[aria-label="Message"]')
              }
              onAdd={addComposerFiles}
              onRemove={removeComposerAttachment}
              onReject={setAttachmentError}
            >
              <Textarea
                aria-label="Message"
                className="composer-field flex-1"
                rows={1}
                autoResize
                value={draft}
                onValueChange={setDraft}
                submitShortcut="enter"
                placeholder={composerPlaceholder}
              />
              <ComposerSendButton />
            </ComposerAttachments>
            </div>
          </form>
        ) : decisionError ? (
          <div className="column w-full">
            <FormError>{decisionError}</FormError>
          </div>
        ) : null}

    </AppShell>
  );
}

function ChatRow({
  message,
  messages,
  tasks,
  tasksReady,
  pendingDecisions,
  decidedMessages,
  retryingTaskId,
  highlighted,
  decisionError,
  onConfirm,
  onConfirmConnector,
  onConfirmIrreversible,
  onConfirmProjectPlan,
  onConfirmNeedsYou,
  onReply,
  onAnswer,
  onRetryTask,
  onCancelTask,
  onSkip,
  hideRecovering,
}: {
  message: ChatMessage;
  messages: ChatMessage[];
  tasks: TaskRow[];
  tasksReady: boolean;
  pendingDecisions: Record<string, ConfirmationDecision>;
  decidedMessages: Record<string, ConfirmationDecision>;
  retryingTaskId: string | null;
  highlighted: boolean;
  decisionError: string | null;
  onConfirm: (taskId: string, action: ConfirmationDecision) => Promise<void>;
  onConfirmConnector: (
    actionId: string,
    action: "approve" | "hold" | "edit",
  ) => Promise<void>;
  onConfirmIrreversible: (
    messageId: string,
    action: "approve" | "hold" | "edit",
  ) => Promise<void>;
  onConfirmProjectPlan: (
    planId: string,
    action: ConfirmationDecision,
  ) => Promise<void>;
  onConfirmNeedsYou: (messageId: string, taskId: string | null) => Promise<void>;
  onReply: (message: ChatMessage) => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
  onRetryTask: (taskId: string) => Promise<void>;
  onCancelTask: (taskId: string) => void;
  onSkip: (message: ChatMessage) => void;
  hideRecovering?: boolean;
}) {
  if (isReplyProgressMessage(message)) return null;
  if (hideRecovering) return null;
  const quote = replyQuoteFromPayload(message.payload);

  if (isUserMessage(message)) {
    return (
      <article className="flex w-full justify-end" data-message-id={message.id}>
        <ChatBubble
          align="end"
          testId="chat-bubble-user"
          pending={message.pending}
          quote={quote}
          onReply={() => onReply(message)}
        >
          {message.content ? (
            <p className="whitespace-pre-wrap break-words leading-ui-body [overflow-wrap:anywhere]">
              {message.content}
            </p>
          ) : null}
          <MessageAttachments attachments={messageAttachments(message)} tone="user" />
        </ChatBubble>
      </article>
    );
  }

  if (
    message.payload?.gatewayInsufficientFunds === true ||
    (message.kind === "error" &&
      (message.payload?.statusCode === 402 ||
        isGatewayInsufficientFundsText(message.content)))
  ) {
    return (
      <div data-message-id={message.id} data-task-id={message.taskId ?? undefined}>
        <GatewayCreditNotice
          message={
            message.payload?.gatewayInsufficientFunds === true
              ? message.content
              : undefined
          }
          href={
            typeof message.payload?.recoveryHref === "string"
              ? message.payload.recoveryHref
              : undefined
          }
          label={
            typeof message.payload?.recoveryLabel === "string"
              ? message.payload.recoveryLabel
              : undefined
          }
          creditSource={
            message.payload?.creditSource === "user" ||
            message.payload?.creditSource === "shared"
              ? message.payload.creditSource
              : undefined
          }
        />
      </div>
    );
  }

  if (message.kind === "error") {
    return (
      <div data-message-id={message.id} data-task-id={message.taskId ?? undefined}>
        <StatusLine text={message.content} error />
      </div>
    );
  }

  if (message.kind === "confirmation" && message.payload?.superseded === true) {
    return null;
  }

  if (message.payload?.sharedCreditCap === true && !message.taskId) {
    return (
      <div data-message-id={message.id}>
        <SharedCreditCapNotice message={message.content} />
      </div>
    );
  }

  const eventType =
    typeof message.payload?.eventType === "string" ? message.payload.eventType : "";
  const eventUrl = safeChatHref(
    typeof message.payload?.url === "string" ? message.payload.url : null,
  ) ?? null;
  const eventRef =
    typeof message.payload?.refNumber === "number" ? message.payload.refNumber : null;
  const resultPr = resultPullRequest(message, tasks);

  return (
    <article className="flex w-full flex-col items-stretch gap-1" data-message-id={message.id}>
      {isRecoveringStatusMessage(message) ? (
        <StatusLine text={message.content} recovering />
      ) : eventType ? (
        <StatusLine
          text={message.content}
          href={eventUrl}
          eventType={eventType}
          refNumber={eventRef}
          retrying={retryingTaskId === message.taskId}
          onRetry={
            eventType === "task_failed" && message.taskId
              ? () => void onRetryTask(message.taskId!)
              : undefined
          }
        />
      ) : isExhaustedRecoveryMessage(message) ? (
        <RecoveryDecisionCard
          message={message}
          tasks={tasks}
          pendingDecision={pendingDecisions[message.id] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          error={decisionError}
          onApprove={() => void onConfirmNeedsYou(message.id, message.taskId ?? null)}
          onEditReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onStop={() =>
            message.taskId ? onCancelTask(message.taskId) : undefined
          }
          onAnswer={onAnswer}
        />
      ) : message.kind === "confirmation" &&
        typeof message.payload?.irreversibleAction === "string" ? (
        <IrreversibleDecisionCard
          message={message}
          pendingDecision={pendingDecisions[message.id] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          onConfirm={onConfirmIrreversible}
          onEditReply={() => onReply(message)}
          onReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onAnswer={onAnswer}
        />
      ) : message.kind === "confirmation" &&
        typeof message.payload?.connectorActionId === "string" ? (
        <ConnectorDecisionCard
          message={message}
          pendingDecision={
            pendingDecisions[String(message.payload.connectorActionId)] ?? null
          }
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          onConfirm={onConfirmConnector}
          onEditReply={() => onReply(message)}
          onReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onAnswer={onAnswer}
        />
      ) : message.kind === "confirmation" &&
        typeof message.payload?.projectPlanId === "string" ? (
        <ProjectPlanDecisionCard
          message={message}
          pendingDecision={
            pendingDecisions[String(message.payload.projectPlanId)] ?? null
          }
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          onConfirm={onConfirmProjectPlan}
          onEditReply={() => onReply(message)}
          onReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onAnswer={onAnswer}
        />
      ) : message.kind === "confirmation" && message.taskId ? (
        <TaskDecisionCard
          message={message}
          messages={messages}
          tasks={tasks}
          tasksReady={tasksReady}
          pendingDecision={pendingDecisions[message.taskId ?? ""] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          onConfirm={onConfirm}
          onEditReply={() => onReply(message)}
          onReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onAnswer={onAnswer}
        />
      ) : message.kind === "confirmation" ? (
        <QuestionDecisionCard
          message={message}
          pendingDecision={pendingDecisions[message.id] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          highlighted={highlighted}
          onReply={() => onReply(message)}
          onSkip={() => onSkip(message)}
          onAnswer={onAnswer}
        />
      ) : message.kind === "result" ? (
        <section
          data-testid="result-card"
          data-task-id={message.taskId ?? undefined}
          className="flex w-full min-w-0 flex-col gap-2 rounded-ui-lg border border-border bg-background px-4 py-3"
        >
          <strong className="text-ui-body">Result</strong>
          <MarkdownMessage className="leading-ui-body">
            {resultPr
              ? message.content
                  .replace(
                    /\n?\[PR #\d+\]\(https:\/\/github\.com\/[^)]+\)\n?/g,
                    "\n",
                  )
                  .trim()
              : message.content}
          </MarkdownMessage>
          {resultPr || messageAttachments(message).length > 0 ? (
            <div className="flex items-start justify-between gap-3">
              {resultPr ? (
                <a
                  data-testid="pr-link"
                  href={resultPr.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-tap items-center gap-2 rounded-ui-lg border border-border bg-muted px-3 text-ui-body font-ui-strong"
                  style={{ minHeight: 44 }}
                >
                  PR #{resultPr.number}
                </a>
              ) : (
                <span />
              )}
              {messageAttachments(message).length > 0 ? (
                <div data-testid="result-screenshot" className="max-w-ui-page">
                  <MessageAttachments attachments={messageAttachments(message).slice(0, 1)} />
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : message.kind === "status" ? (
        <StatusLine text={message.content} href={eventUrl} />
      ) : (
        <ChatBubble
          align="start"
          testId="chat-bubble-agent"
          quote={quote}
          onReply={() => onReply(message)}
        >
          <MarkdownMessage className="text-ui-body leading-ui-body text-foreground">
            {message.content}
          </MarkdownMessage>
        </ChatBubble>
      )}
    </article>
  );
}

function resultPullRequest(
  message: ChatMessage,
  tasks: TaskRow[],
): { url: string; number: number } | null {
  const payloadUrl =
    typeof message.payload?.prUrl === "string" ? message.payload.prUrl : null;
  const taskUrl = message.taskId
    ? tasks.find((task) => task.id === message.taskId)?.prUrl
    : null;
  const fromText = message.content.match(
    /https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[0-9]+/,
  )?.[0];
  return (
    parseGithubPullUrl(payloadUrl) ??
    parseGithubPullUrl(taskUrl) ??
    parseGithubPullUrl(fromText)
  );
}

function cardDecision(
  message: ChatMessage,
  pendingDecision: ConfirmationDecision | null,
  localDecision: ConfirmationDecision | null,
): ConfirmationDecision | null {
  return (
    pendingDecision ??
    (isConfirmationDecision(message.payload?.decision)
      ? message.payload.decision
      : localDecision)
  );
}

function ConnectorDecisionCard({
  message,
  pendingDecision,
  localDecision,
  highlighted,
  onConfirm,
  onEditReply,
  onReply,
  onSkip,
  onAnswer,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  onConfirm: (actionId: string, action: "approve" | "hold" | "edit") => Promise<void>;
  onEditReply: () => void;
  onReply: () => void;
  onSkip: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const actionId = String(message.payload?.connectorActionId ?? "");
  const destination =
    typeof message.payload?.destination === "string" ? message.payload.destination : "";
  const body = typeof message.payload?.body === "string" ? message.payload.body : "";
  const summary =
    typeof message.payload?.summary === "string"
      ? message.payload.summary
      : message.content;
  const decision = cardDecision(message, pendingDecision, localDecision);
  const showActions = !decision;
  const title = destination
    ? destination.startsWith("Post to ")
      ? `${destination}?`
      : `Post to ${destination}?`
    : summary;
  return (
    <DecisionCard
      testId="connector-confirmation-card"
      extraTestIds={{
        "data-action-id": actionId,
        "data-message-id": message.id,
      }}
      decidedTestId="connector-confirm-decided"
      approveTestId="connector-confirm-approve"
      editTestId="connector-confirm-edit"
      showActions={showActions}
      decision={decision}
      highlighted={highlighted}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      onChoose={(option) => {
        const action = cardOptionAction(option);
        if (action === "edit") {
          void onConfirm(actionId, "edit").then(onEditReply);
          return;
        }
        if (action === "approve") {
          void onConfirm(actionId, "approve");
          return;
        }
        void onAnswer(message, option);
      }}
      onReply={onReply}
      onSkip={onSkip}
    >
      <strong className="text-ui-body">{title}</strong>
      {destination ? (
        <p className="sr-only" data-testid="connector-confirm-destination">
          Destination: {destination}
        </p>
      ) : null}
      {body ? (
        <p
          className="whitespace-pre-wrap break-words text-ui-body leading-ui-body text-muted-foreground"
          data-testid="connector-confirm-body"
        >
          {body}
        </p>
      ) : (
        <p className="text-ui-body leading-ui-body text-muted-foreground">{summary}</p>
      )}
    </DecisionCard>
  );
}

function IrreversibleDecisionCard({
  message,
  pendingDecision,
  localDecision,
  highlighted,
  onConfirm,
  onEditReply,
  onReply,
  onSkip,
  onAnswer,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  onConfirm: (messageId: string, action: "approve" | "hold" | "edit") => Promise<void>;
  onEditReply: () => void;
  onReply: () => void;
  onSkip: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const summary =
    typeof message.payload?.summary === "string"
      ? message.payload.summary
      : message.content;
  const decision = cardDecision(message, pendingDecision, localDecision);
  const showActions = !decision;
  const irreversibleAction =
    typeof message.payload?.irreversibleAction === "string"
      ? message.payload.irreversibleAction
      : "";
  const mergeArgs =
    message.payload?.irreversibleArgs &&
    typeof message.payload.irreversibleArgs === "object"
      ? (message.payload.irreversibleArgs as Record<string, unknown>)
      : null;
  const mergePr = parseGithubPullUrl(
    typeof mergeArgs?.prUrl === "string" ? mergeArgs.prUrl : null,
  );
  return (
    <DecisionCard
      testId="connector-confirmation-card"
      extraTestIds={{
        "data-action-id": message.id,
        "data-message-id": message.id,
      }}
      decidedTestId="connector-confirm-decided"
      approveTestId="connector-confirm-approve"
      editTestId="connector-confirm-edit"
      showActions={showActions}
      decision={decision}
      irreversible
      irreversibleNote={
        irreversibleAction === "merge_to_main"
          ? "Irreversible · Merges into main."
          : "Irreversible · This memory cannot be restored."
      }
      highlighted={highlighted}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      onChoose={(option) => {
        const action = cardOptionAction(option);
        if (action === "edit") {
          void onConfirm(message.id, "edit").then(onEditReply);
          return;
        }
        if (action === "approve") {
          void onConfirm(message.id, "approve");
          return;
        }
        void onAnswer(message, option);
      }}
      onReply={onReply}
      onSkip={onSkip}
    >
      {irreversibleAction === "merge_to_main" ? (
        <>
          <p className="text-ui-body font-ui-strong text-foreground">
            Merge{" "}
            {mergePr ? (
              <a
                href={mergePr.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="merge-pr-link"
                className="cursor-pointer font-ui-strong text-primary"
              >
                PR #{mergePr.number}
              </a>
            ) : (
              "PR"
            )}{" "}
            into main?
          </p>
          {summary ? (
            <p className="text-ui-body leading-ui-body text-muted-foreground">
              {summary}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <strong className="text-ui-body">Delete this memory?</strong>
          <p className="text-ui-body leading-ui-body text-muted-foreground">
            {summary || "Delete this memory"}
          </p>
        </>
      )}
    </DecisionCard>
  );
}

function ProjectPlanDecisionCard({
  message,
  pendingDecision,
  localDecision,
  highlighted,
  onConfirm,
  onEditReply,
  onReply,
  onSkip,
  onAnswer,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  onConfirm: (planId: string, action: ConfirmationDecision) => Promise<void>;
  onEditReply: () => void;
  onReply: () => void;
  onSkip: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const planId = String(message.payload?.projectPlanId ?? "");
  const name = typeof message.payload?.name === "string" ? message.payload.name : "Project";
  const goal = typeof message.payload?.goal === "string" ? message.payload.goal : "";
  const completionCriterion =
    typeof message.payload?.completionCriterion === "string"
      ? message.payload.completionCriterion
      : "";
  const repoFullName =
    typeof message.payload?.repoFullName === "string" ? message.payload.repoFullName : "";
  const milestones = Array.isArray(message.payload?.milestones)
    ? (message.payload?.milestones as Array<{
        title?: string;
        completionCriterion?: string;
        tasks?: Array<{
          intention?: string;
          endState?: string;
          steps?: string[];
        }>;
      }>)
    : [];
  const decision = cardDecision(message, pendingDecision, localDecision);
  const showActions = !decision;
  const taskCount = milestones.reduce(
    (count, milestone) => count + (milestone.tasks ?? []).length,
    0,
  );
  const summary = [
    `${milestones.length} milestone${milestones.length === 1 ? "" : "s"}`,
    `${taskCount} task${taskCount === 1 ? "" : "s"}`,
    repoFullName,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <DecisionCard
      testId="project-plan-card"
      extraTestIds={{ "data-plan-id": planId }}
      decidedTestId="project-plan-decided"
      approveTestId="project-plan-approve"
      editTestId="project-plan-edit"
      showActions={showActions}
      decision={decision}
      highlighted={highlighted}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      onChoose={(option) => {
        const action = cardOptionAction(option);
        if (action === "edit") {
          void onConfirm(planId, "edit").then(onEditReply);
          return;
        }
        if (action === "approve") {
          void onConfirm(planId, "approve");
          return;
        }
        void onAnswer(message, option);
      }}
      onReply={onReply}
      onSkip={onSkip}
    >
      <strong className="text-ui-body">Approve the project plan?</strong>
      <p className="text-ui-body font-ui-strong">{plainTextFromMarkdown(name)}</p>
      {goal ? (
        <p className="text-ui-body text-muted-foreground">
          {plainTextFromMarkdown(goal)}
        </p>
      ) : null}
      {completionCriterion ? (
        <p className="sr-only">{`Done when: ${plainTextFromMarkdown(completionCriterion)}`}</p>
      ) : null}
      <p className="text-ui-body text-muted-foreground">{summary}</p>
      <ul className="sr-only">
        {milestones.flatMap((milestone, index) =>
          (milestone.tasks ?? []).map((task, taskIndex) => (
            <li
              key={`${milestone.title}-${index}-${task.intention ?? taskIndex}`}
              data-testid="project-plan-task"
            >
              {plainTextFromMarkdown(task.intention ?? "")}
              {task.endState
                ? ` End state: ${plainTextFromMarkdown(task.endState)}`
                : ""}
            </li>
          )),
        )}
      </ul>
    </DecisionCard>
  );
}

function TaskDecisionCard({
  message,
  messages,
  tasks,
  tasksReady,
  pendingDecision,
  localDecision,
  highlighted,
  onConfirm,
  onEditReply,
  onReply,
  onSkip,
  onAnswer,
}: {
  message: ChatMessage;
  messages: ChatMessage[];
  tasks: TaskRow[];
  tasksReady: boolean;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  onConfirm: (taskId: string, action: ConfirmationDecision) => Promise<void>;
  onEditReply: () => void;
  onReply: () => void;
  onSkip: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const taskId = message.taskId ?? "";
  const task = tasks.find((row) => row.id === taskId);
  const payloadSteps = Array.isArray(message.payload?.steps)
    ? message.payload.steps.filter(
        (step): step is string => typeof step === "string" && step.trim().length > 0,
      )
    : [];
  const contract: TaskContractSource = task ?? {
    id: taskId,
    intention:
      typeof message.payload?.intention === "string" && message.payload.intention.trim()
        ? message.payload.intention
        : taskIntention(message, tasks),
    endState:
      typeof message.payload?.end_state === "string"
        ? message.payload.end_state
        : message.content,
    steps: payloadSteps,
    currentStep: 0,
    status: "needs_you",
  };
  const latestConfirmationId = [...messages]
    .reverse()
    .find((row) => row.kind === "confirmation" && row.taskId === taskId)?.id;
  const isLatest = latestConfirmationId === message.id;
  const decision =
    pendingDecision ??
    confirmationDecision({
      payloadDecision: message.payload?.decision,
      localDecision,
      task,
    });
  const showActions = shouldShowConfirmationActions({
    isLatest,
    tasksReady,
    pendingDecision,
    decision,
    task,
  });
  const showDecided = Boolean(decision) && !showActions;
  const href = task ? taskHref(task) : `/tasks/${encodeURIComponent(taskId)}`;

  const plan = isPlanCard(message);
  const title =
    typeof message.payload?.title === "string" && message.payload.title.trim()
      ? message.payload.title
      : planCardTitle(contract.intention);
  const taskTitle =
    task?.shortTitle?.trim() ||
    (typeof message.payload?.taskTitle === "string" && message.payload.taskTitle.trim()) ||
    contract.intention;

  return (
    <DecisionCard
      testId="confirmation-card"
      extraTestIds={{
        "data-task-id": taskId,
        "data-message-id": message.id,
      }}
      decidedTestId="confirm-decided"
      approveTestId="confirm-approve"
      editTestId="confirm-edit"
      showActions={showActions}
      decision={showDecided ? decision : showActions ? null : decision}
      highlighted={highlighted}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      variant={plan ? "card" : "action"}
      primaryFirst={plan}
      taskTitle={plan ? undefined : taskTitle}
      taskHref={plan ? undefined : href}
      prompt={message.content}
      onChoose={(option) => {
        const action = cardOptionAction(option);
        if (action === "edit") {
          void onConfirm(taskId, "edit").then(onEditReply);
          return;
        }
        if (action === "approve") {
          void onConfirm(taskId, "approve");
          return;
        }
        void onAnswer(message, option);
      }}
      onReply={onReply}
      onSkip={onSkip}
    >
      {plan ? <PlanCardBody title={title} contract={contract} href={href} /> : null}
    </DecisionCard>
  );
}

function PlanCardBody({
  title,
  contract,
  href,
}: {
  title: string;
  contract: TaskContractSource;
  href?: string;
}) {
  const checks = taskContractChecks(contract);
  const steps = taskContractSteps(contract);
  const heading = (
    <div className="card-head">
      <h2 className="t-section grow">{title}</h2>
    </div>
  );
  return (
    <>
      {href ? (
        <Link href={href} data-testid="plan-card-open" className="card-head">
          <h2 className="t-section grow">{title}</h2>
        </Link>
      ) : (
        heading
      )}
      <div data-testid="task-contract" className="contents">
        <div className="card-block">
          <h3 className="card-label">Intention</h3>
          <p data-testid="task-contract-intention" className="t-body">
            {contract.intention}
          </p>
        </div>
        <div className="card-block">
          <h3 className="card-label">End state</h3>
          <ul data-testid="task-contract-end-state" className="check-list">
            {checks.map((check) => (
              <li
                key={check.id}
                className="check-item"
                data-end-state={check.status === "pass" ? "complete" : "pending"}
                data-check-status={check.status}
              >
                <Icon name="circle" size={20} className="muted" />
                <span className="t-body">{check.criterion}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card-block">
          <h3 className="card-label">Steps</h3>
          <ul data-testid="task-steps" className="check-list">
            {steps.map((step) => (
              <li
                key={step.id}
                className="check-item"
                data-step-state={
                  step.status === "done"
                    ? "complete"
                    : step.status === "running"
                      ? "running"
                      : "pending"
                }
              >
                <Icon name="circle" size={20} className="muted" />
                <span className="t-body">{step.title}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

function taskIntention(message: ChatMessage, tasks: TaskRow[]): string {
  const task = message.taskId
    ? tasks.find((row) => row.id === message.taskId)
    : undefined;
  return task?.intention || message.content;
}

function QuestionDecisionCard({
  message,
  pendingDecision,
  localDecision,
  highlighted,
  onReply,
  onSkip,
  onAnswer,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  onReply: () => void;
  onSkip: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const decision = cardDecision(message, pendingDecision, localDecision);
  const showActions = !decision;
  return (
    <DecisionCard
      testId="question-decision-card"
      extraTestIds={{ "data-message-id": message.id }}
      decidedTestId="question-confirm-decided"
      approveTestId="question-confirm-approve"
      editTestId="question-confirm-edit"
      showActions={showActions}
      decision={decision}
      highlighted={highlighted}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      variant={isPlanCard(message) ? "card" : "action"}
      primaryFirst={isPlanCard(message)}
      prompt={message.content}
      onChoose={(option) => {
        void onAnswer(message, option);
      }}
      onReply={onReply}
      onSkip={onSkip}
    >
      {isPlanCard(message) ? (
        <PlanCardBody
          title={
            typeof message.payload?.title === "string" && message.payload.title.trim()
              ? message.payload.title
              : planCardTitle(
                  typeof message.payload?.intention === "string"
                    ? message.payload.intention
                    : message.content,
                )
          }
          contract={{
            id: message.id,
            intention:
              typeof message.payload?.intention === "string"
                ? message.payload.intention
                : message.content,
            endState:
              typeof message.payload?.end_state === "string"
                ? message.payload.end_state
                : "",
            steps: Array.isArray(message.payload?.steps)
              ? message.payload.steps.filter(
                  (step): step is string => typeof step === "string",
                )
              : [],
            currentStep: 0,
            status: "needs_you",
          }}
        />
      ) : null}
    </DecisionCard>
  );
}

function RecoveryDecisionCard({
  message,
  tasks,
  pendingDecision,
  localDecision,
  highlighted,
  error,
  onApprove,
  onEditReply,
  onSkip,
  onStop,
  onAnswer,
}: {
  message: ChatMessage;
  tasks: TaskRow[];
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  highlighted: boolean;
  error: string | null;
  onApprove: () => void;
  onEditReply: () => void;
  onSkip: () => void;
  onStop: () => void;
  onAnswer: (message: ChatMessage, option: CardOption) => Promise<void>;
}) {
  const payload = message.payload ?? {};
  const needsYouKind =
    payload.needsYouAction &&
    typeof payload.needsYouAction === "object" &&
    "kind" in payload.needsYouAction
      ? String((payload.needsYouAction as { kind?: unknown }).kind ?? "")
      : "";
  if (needsYouKind === "add_gateway_key" || payload.sharedCreditCap === true) {
    return (
      <div data-message-id={message.id} data-task-id={message.taskId ?? undefined}>
        <SharedCreditCapNotice
          message={
            typeof payload.needsYouAction === "object" &&
            payload.needsYouAction &&
            "reason" in payload.needsYouAction &&
            typeof (payload.needsYouAction as { reason?: unknown }).reason === "string"
              ? (payload.needsYouAction as { reason: string }).reason
              : message.content
          }
        />
      </div>
    );
  }
  const task = message.taskId
    ? tasks.find((row) => row.id === message.taskId)
    : undefined;
  const decision =
    cardDecision(message, pendingDecision, localDecision) ??
    confirmationDecision({
      payloadDecision: message.payload?.decision,
      localDecision,
      task,
    });
  const showActions =
    !decision &&
    message.payload?.superseded !== true &&
    message.payload?.skipped !== true &&
    (!task || (task.status === "needs_you" && !task.editRequested));
  const title = recoveryTitle(payload, message.content);
  const reason = recoveryReason(payload, message.content);
  const note =
    typeof payload.note === "string" && payload.note.trim()
      ? payload.note.trim()
      : null;
  const taskTitle =
    task?.shortTitle?.trim() ||
    (typeof payload.taskTitle === "string" && payload.taskTitle.trim()) ||
    task?.intention ||
    "Task";
  const href = task
    ? taskHref(task)
    : message.taskId
      ? `/tasks/${encodeURIComponent(message.taskId)}`
      : null;

  return (
    <DecisionCard
      testId="recovery-decision-card"
      extraTestIds={{
        "data-message-id": message.id,
        "data-task-id": message.taskId ?? undefined,
      }}
      decidedTestId="recovery-confirm-decided"
      approveTestId="recovery-confirm-approve"
      editTestId="recovery-confirm-edit"
      showActions={showActions}
      decision={decision}
      highlighted={highlighted}
      failed
      error={error}
      variant="action"
      taskTitle={taskTitle}
      taskHref={href ?? undefined}
      payload={message.payload}
      options={resolveCardOptions(message.payload)}
      prompt={title}
      onChoose={(option) => {
        const action = cardOptionAction(option);
        if (action === "edit") {
          onEditReply();
          return;
        }
        if (action === "approve") {
          onApprove();
          return;
        }
        if (action === "stop") {
          onStop();
          return;
        }
        void onAnswer(message, option);
      }}
      onReply={onEditReply}
      onSkip={onSkip}
    >
      {reason && reason !== title ? <p className="t-body">{reason}</p> : null}
      {note ? <p className="t-body">{note}</p> : null}
    </DecisionCard>
  );
}
