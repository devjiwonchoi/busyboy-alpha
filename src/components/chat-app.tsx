"use client";

import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import {
  ComposerAttachments,
  ComposerSendButton,
} from "@/components/composer-attachments";
import {
  DECISION_CARD_CLASS,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from "@/components/action-styles";
import { FormError } from "@/components/form-error";
import { MarkdownMessage } from "@/components/markdown-message";
import { MessageAttachments } from "@/components/message-attachments";
import { MemoryView, type MemoryRow } from "@/components/memory-view";
import { ProjectDetail, type ProjectDetailModel } from "@/components/project-detail";
import { CapabilitiesView } from "@/components/capabilities-view";
import { SettingsView } from "@/components/settings-view";
import { TaskDetail, type TaskDetailModel } from "@/components/task-detail";
import { AppDrawer, DrawerBody } from "@/components/app-drawer";
import { AppHeader } from "@/components/app-header";
import { PageBackLink } from "@/components/page-back-link";
import { PendingDecisionBanner } from "@/components/pending-decision-banner";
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
import { parseTasksView } from "@/lib/tasks-view";
import { parseGithubPullUrl } from "@/lib/task-result";
import {
  CLIENT_GET_TIMEOUT_MS,
  CLIENT_LIST_TIMEOUT_MS,
  clientFetch,
  friendlyClientError,
  isRetryableClientError,
} from "@/lib/client-api";
import { plainTextFromMarkdown } from "@/lib/plain-text";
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
import { maxMessageSeq, mergeLoadedMessages } from "@/lib/chat-messages";
import {
  isReplyProgressMessage,
  openReplyTurns,
  statusFromTaskActivity,
} from "@/lib/reply-progress";
import { attachmentsFromPayload } from "@/lib/attachments/public";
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
};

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
}: {
  testAuth: boolean;
  testUserId?: string;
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
  const [memoryLayer, setMemoryLayer] = useState<"all" | "global" | "agent" | "ephemeral">(
    "agent",
  );
  const [memoryProjectId, setMemoryProjectId] = useState("");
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopNav, setDesktopNav] = useState(false);
  const lastSeq = useRef(0);
  const tasksEpoch = useRef(0);
  const tasksRefreshInFlight = useRef<Promise<boolean> | null>(null);
  const tasksRefreshQueued = useRef(false);
  const refreshTasksRef = useRef<() => Promise<boolean>>(async () => false);
  const streamRef = useRef<HTMLElement>(null);
  const streamContentRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  const copiedTimer = useRef<number | undefined>(undefined);
  const focusedCard = useRef(false);

  const scrollStreamToBottom = (behavior: ScrollBehavior) => {
    const stream = streamRef.current;
    if (!stream) return;
    stream.scrollTo({ top: stream.scrollHeight, behavior });
  };

  const syncPinnedState = () => {
    const stream = streamRef.current;
    if (!stream) return;
    pinnedToBottom.current =
      stream.scrollHeight - stream.scrollTop - stream.clientHeight < 96;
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
  const workingTasks = tasks.filter((task) => task.status === "in_progress");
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

  const refreshMessages = useCallback(async () => {
    try {
      const messageRes = await clientFetch("/api/messages", {
        headers,
        timeoutMs: CLIENT_GET_TIMEOUT_MS,
      });
      if (!messageRes.ok) {
        setMessagesError("Could not load chat. Try again.");
        setMessagesReady(true);
        return;
      }
      const data = (await messageRes.json()) as { messages: ChatMessage[] };
      setMessages((current) => mergeLoadedMessages(data.messages, current));
      setDecidedMessages((current) => ({
        ...current,
        ...decidedFromMessages(data.messages),
      }));
      lastSeq.current = maxMessageSeq(data.messages, lastSeq.current);
      setMessagesError(null);
      setMessagesReady(true);
    } catch (error) {
      setMessagesError(friendlyClientError(error, "Could not load chat."));
      setMessagesReady(true);
    }
  }, [headers, setDecidedMessages, setMessages]);

  useEffect(() => {
    if (testAuth) {
      document.cookie = `busyboy_test_user=${encodeURIComponent(resolvedTestUserId)}; path=/`;
    }
  }, [resolvedTestUserId, testAuth]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const sync = () => setDesktopNav(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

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
        const data = (await messageRes.json()) as { messages: ChatMessage[] };
        if (cancelled) return;
        setMessages((current) => mergeLoadedMessages(data.messages, current));
        setDecidedMessages((current) => ({
          ...current,
          ...decidedFromMessages(data.messages),
        }));
        lastSeq.current = maxMessageSeq(data.messages, lastSeq.current);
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
    void refreshTasks();
    return () => {
      cancelled = true;
    };
  }, [headers, refreshTasks]);

  useEffect(() => {
    let source: EventSource | null = null;
    let stopped = false;
    let retry: number | undefined;

    const connect = () => {
      if (stopped) return;
      const url = `/api/events?lastEventId=${lastSeq.current}`;
      source = new EventSource(url);
      source.addEventListener("message", (event) => {
        const data = JSON.parse((event as MessageEvent).data) as ChatMessage;
        lastSeq.current = Math.max(lastSeq.current, Number(event.lastEventId || data.seq || 0));
        setMessages((current) => {
          if (current.some((row) => row.id === data.id)) return current;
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
        const liveTask = taskFromConfirmation(data);
        const decided = isConfirmationDecision(data.payload?.decision);
        if (liveTask && !decided) {
          setTasks((current) =>
            current.some((task) => task.id === liveTask.id)
              ? current
              : mergeTask(current, liveTask as TaskRow),
          );
        }
        if (data.kind === "confirmation" || data.taskId || data.payload?.projectPlanId) {
          void refreshTasks();
        }
      });
      source.addEventListener("task_event", (event) => {
        lastSeq.current = Math.max(lastSeq.current, Number(event.lastEventId || 0));
        try {
          const payload = JSON.parse((event as MessageEvent).data) as {
            taskId?: string;
            type?: string;
            payload?: Record<string, unknown> | null;
          };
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
          }
        } catch {
          // Keep the subsequent refresh as the source of truth.
        }
        void refreshTasks();
      });
      source.onopen = () => {
        void refreshTasks();
        void refreshMessages();
      };
      source.onerror = () => {
        source?.close();
        retry = window.setTimeout(connect, 800);
      };
    };

    connect();
    return () => {
      stopped = true;
      source?.close();
      if (retry) window.clearTimeout(retry);
    };
  }, [headers, refreshMessages, refreshTasks]);

  useLayoutEffect(() => {
    if (view !== "chat") return;
    if (pinnedToBottom.current) scrollStreamToBottom("auto");
  }, [messages, sendErrors, taskActivity, tasks, view]);

  const focusCardId = searchParams.get("card");
  const focusReplyReady = searchParams.get("reply") === "1";

  useEffect(() => {
    focusedCard.current = false;
  }, [focusCardId, focusReplyReady]);

  useEffect(() => {
    if (!tasks.some((task) => task.status === "in_progress")) return;
    const timer = window.setInterval(() => {
      void refreshTasks();
      void refreshMessages();
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [refreshMessages, refreshTasks, tasks]);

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
      if (pinnedToBottom.current) scrollStreamToBottom("smooth");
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
    const optimistic: ChatMessage = {
      id: `optimistic-${crypto.randomUUID()}`,
      role: "user",
      kind: "user",
      content: text,
      attachments,
      payload: attachments.length > 0 ? { attachments } : null,
      pending: true,
    };
    pinnedToBottom.current = true;
    setMessages((current) => [...current, optimistic]);
    setDraft("");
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
      }
    } catch (error) {
      setSendErrors((current) => ({
        ...current,
        [optimistic.id]:
          error instanceof Error ? error.message : "Could not send that message.",
      }));
    }
  }

  async function confirmConnector(actionId: string, action: "approve" | "hold") {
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

  async function confirmIrreversible(messageId: string, action: "approve" | "hold") {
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
    } catch {
      setDecidedMessages((decided) => {
        const next = { ...decided };
        delete next[messageId];
        return next;
      });
    }
  }

  async function confirm(taskId: string, action: ConfirmationDecision) {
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
      const params = new URLSearchParams();
      if (memoryLayer !== "all") params.set("layer", memoryLayer);
      if (memoryProjectId) params.set("projectId", memoryProjectId);
      const query = params.toString();
      const response = await clientFetch(`/api/memories${query ? `?${query}` : ""}`, {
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
      };
      if (requestId !== memoryRequest.current) return;
      setMemories(data.memories);
      setMemoryProjects(data.projects);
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
    memoryLayer,
    memoryProjectId,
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
        setProjectError(body?.error ?? "Could not confirm the project plan.");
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
    if (view !== "detail" || !route.taskRouteId) return;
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

  const pendingCards = messages.filter((row) => {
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
  });
  const decisionsReady = tasksReady && messagesReady;
  const pendingCount = decisionsReady ? pendingCards.length : 0;
  const isTasksPage = pathname === "/tasks";
  const pushed = view !== "chat";
  const topLevelPage = view === "chat" || isTasksPage;
  const showHeaderBack = pushed && !topLevelPage && view !== "detail";
  const headerTitle = view === "chat" ? "BusyBoy" : "";
  const headerBackHref =
    view === "project" || view === "detail"
      ? "/tasks"
      : view === "capabilities" ||
          view === "memory" ||
          view === "memories" ||
          view === "usage"
        ? "/settings"
        : "/";
  const headerBackLabel =
    view === "project" || view === "detail"
      ? "Tasks"
      : view === "capabilities" ||
          view === "memory" ||
          view === "memories" ||
          view === "usage"
        ? "Settings"
        : "";
  const backTestId =
    view === "tasks"
      ? "tasks-back"
      : view === "project"
        ? "project-back"
        : view === "detail"
          ? "detail-back"
          : view === "settings"
            ? "settings-back"
            : view === "capabilities"
              ? "capabilities-back"
            : view === "usage"
              ? "usage-back"
              : view === "memories"
            ? "memories-back"
            : view === "memory"
              ? "memory-back"
              : "nav-back";
  const composerPlaceholder =
    view === "project"
      ? `Message ${projectDetail?.agent?.name ?? "the project agent"}…`
      : view === "memory"
        ? "Ask BusyBoy about memory…"
        : view === "detail" && selectedTask
          ? `Message BusyBoy about #${selectedTask.refNumber}…`
          : "Message BusyBoy…";

  const drawer = (
    <DrawerBody
      view={view}
      needsYou={pendingCount > 0}
      onNavigate={() => setDrawerOpen(false)}
    />
  );

  return (
    <div
      className="flex h-dvh w-full overflow-x-hidden bg-[var(--ui-background)] text-[var(--ui-foreground)]"
      style={{ height: "100dvh" }}
    >
      {desktopNav ? (
        <AppDrawer open desktop onOpenChange={setDrawerOpen}>
          {drawer}
        </AppDrawer>
      ) : (
        <AppDrawer open={drawerOpen} desktop={false} onOpenChange={setDrawerOpen}>
          {drawer}
        </AppDrawer>
      )}

      <div className="mx-auto flex min-h-0 w-full min-w-0 flex-1 flex-col">
        {desktopNav ? null : (
          <AppHeader
            title={headerTitle}
            pushed={showHeaderBack}
            pendingCount={pendingCount}
            backHref={headerBackHref}
            backLabel={headerBackLabel}
            backTestId={backTestId}
            onMenu={() => setDrawerOpen(true)}
          />
        )}
        {copiedRef ? (
          <span
            data-testid="ref-copied"
            className="px-3 pt-1 text-sm text-[var(--ui-muted-foreground)]"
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
          <main
            ref={streamRef}
            data-testid="chat-stream"
            className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-5 py-4 md:px-10"
          >
            <div
              ref={streamContentRef}
              className="mx-auto mt-auto flex w-full max-w-[720px] flex-col gap-4"
            >
              {!messagesReady ? (
                <div
                  data-testid="chat-history-skeleton"
                  className="flex flex-col gap-3 px-1 py-2"
                  aria-busy="true"
                  aria-label="Loading chat"
                >
                  <div className="h-10 w-2/3 animate-pulse rounded-2xl bg-[var(--ui-muted)]" />
                  <div className="ml-auto h-10 w-1/2 animate-pulse rounded-2xl bg-[var(--ui-muted)]" />
                  <div className="h-16 w-5/6 animate-pulse rounded-2xl bg-[var(--ui-muted)]" />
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
                    className="min-h-11 rounded-full border border-[var(--ui-border)] px-3 text-sm font-medium"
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
                  className="px-1 py-2 text-sm text-[var(--ui-muted-foreground)]"
                >
                  Send a message to start.
                </p>
              ) : null}
              {messages.map((message) => {
                if (isReplyProgressMessage(message)) return null;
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
                      onConfirm={confirm}
                      onConfirmConnector={confirmConnector}
                      onConfirmIrreversible={confirmIrreversible}
                      onConfirmProjectPlan={confirmProjectPlan}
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
              {workingTasks.map((task) => (
                <ReplyStatusRow
                  key={`task-progress-${task.id}`}
                  label={statusFromTaskActivity({
                    eventType: taskActivity[task.id]?.type,
                    loopPhase: taskActivity[task.id]?.loopPhase ?? task.loopPhase ?? null,
                  })}
                />
              ))}
              <div ref={bottomRef} className="h-px w-full shrink-0" />
            </div>
          </main>
        </div>

        {view === "tasks" ? (
          pathname === "/tasks" ? (
            <TasksPageList
              tasks={tasks}
              projects={projects}
              needsYou={taskNeedsYou}
              view={tasksView}
              loading={!tasksReady && !tasksError}
              error={tasksError}
              onRetry={() => {
                setTasksReady(false);
                setTasksError(null);
                void refreshTasks().finally(() => setTasksReady(true));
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
          <UsagePanel summary={usage} loading={usageLoading} />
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
          <SettingsView headers={headers} onBack={() => router.push("/")} />
        ) : null}

        {view === "capabilities" ? (
          <CapabilitiesView headers={headers} />
        ) : null}

        {view === "memory" ? (
          <MemoryView
            memories={memories}
            projects={memoryProjects}
            loading={memoryLoading}
            error={memoryError}
            layer={memoryLayer}
            projectId={memoryProjectId}
            onLayer={setMemoryLayer}
            onProject={setMemoryProjectId}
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

        {view !== "chat" ? (
          <PendingDecisionBanner count={pendingCount} onView={jumpToPendingDecision} />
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
            retrying={retryingTaskId === selectedTask.id}
          />
        ) : null}

        {view === "detail" && !selectedTask ? (
          <div
            data-testid="task-missing"
            className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
          >
            <PageBackLink href="/tasks" label="Tasks" testId="task-tasks-back" />
            {detailError && detailSettledFor === route.taskRouteId ? (
              <div className="flex flex-col items-start gap-2 px-4 py-3">
                <FormError data-testid="task-load-error">{detailError}</FormError>
                <button
                  type="button"
                  data-testid="task-load-retry"
                  className="min-h-11 text-sm text-[var(--ui-foreground)]"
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
              <p className="px-4 py-3 text-sm text-[var(--ui-muted-foreground)]">
                {detailSettledFor === route.taskRouteId
                  ? "Task not found."
                  : "Loading task…"}
              </p>
            )}
          </div>
        ) : null}

        {view === "project" ? (
          <form
            className="mx-auto mt-auto flex w-full max-w-[760px] shrink-0 flex-col gap-2 px-4 pt-2 pb-3 md:px-10"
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

        {view === "chat" ? (
          <form
            className="mx-auto mt-auto flex w-full max-w-[760px] shrink-0 flex-col gap-2 px-4 pt-2 pb-3 md:px-10"
            onSubmit={(event) => {
              event.preventDefault();
              void send(draft).then(() => {
                if (view !== "chat") router.push("/");
              });
            }}
          >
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
          </form>
        ) : null}

      </div>
    </div>
  );
}

function ChatRow({
  message,
  messages,
  tasks,
  tasksReady,
  pendingDecisions,
  decidedMessages,
  onConfirm,
  onConfirmConnector,
  onConfirmIrreversible,
  onConfirmProjectPlan,
}: {
  message: ChatMessage;
  messages: ChatMessage[];
  tasks: TaskRow[];
  tasksReady: boolean;
  pendingDecisions: Record<string, ConfirmationDecision>;
  decidedMessages: Record<string, ConfirmationDecision>;
  onConfirm: (taskId: string, action: ConfirmationDecision) => Promise<void>;
  onConfirmConnector: (actionId: string, action: "approve" | "hold") => Promise<void>;
  onConfirmIrreversible: (messageId: string, action: "approve" | "hold") => Promise<void>;
  onConfirmProjectPlan: (planId: string, action: ConfirmationDecision) => Promise<void>;
}) {
  if (isReplyProgressMessage(message)) return null;

  if (isUserMessage(message)) {
    return (
      <article className="flex w-full justify-end" data-message-id={message.id}>
        <div
          data-testid="chat-bubble-user"
          className={`max-w-[78%] rounded-[22px] bg-[var(--ui-muted)] px-4 py-2.5 text-[16px] leading-[1.45] text-[var(--ui-foreground)] ${
            message.pending ? "opacity-80" : ""
          }`}
        >
          {message.content ? (
            <p className="whitespace-pre-wrap break-words leading-relaxed [overflow-wrap:anywhere]">
              {message.content}
            </p>
          ) : null}
          <MessageAttachments attachments={messageAttachments(message)} tone="user" />
        </div>
      </article>
    );
  }

  if (message.kind === "error") {
    return (
      <div data-message-id={message.id} data-task-id={message.taskId ?? undefined}>
        <ReplyStatusRow label="" error={message.content} />
      </div>
    );
  }

  const eventType =
    typeof message.payload?.eventType === "string" ? message.payload.eventType : "";

  const resultPr = resultPullRequest(message, tasks);

  return (
    <article className="flex w-full flex-col items-start gap-1" data-message-id={message.id}>
      {eventType ? (
        <section
          data-testid="event-card"
          data-event-type={eventType}
          className="w-full max-w-[90%] min-w-0 rounded-2xl rounded-bl-sm border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-2.5"
        >
          <strong className="text-sm">
            {eventType === "reminder"
              ? "Still waiting on you"
              : eventType === "pr_ready"
                ? "PR ready for review"
                : eventType === "pr_merged"
                  ? "PR merged"
                  : eventType === "pr_closed"
                    ? "PR closed"
                    : eventType === "plan_change"
                      ? "Plan changed"
                      : eventType === "task_failed"
                        ? "Task failed"
                        : "Needs You"}
          </strong>
          <p className="mt-1 text-sm leading-relaxed">{message.content}</p>
        </section>
      ) : message.kind === "confirmation" &&
      typeof message.payload?.irreversibleAction === "string" ? (
        <ConnectorConfirmationCard
          message={{
            ...message,
            payload: {
              ...(message.payload ?? {}),
              connectorActionId: message.id,
              summary:
                typeof message.payload?.summary === "string"
                  ? message.payload.summary
                  : message.content,
            },
          }}
          pendingDecision={pendingDecisions[message.id] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          onConfirm={onConfirmIrreversible}
        />
      ) : message.kind === "confirmation" &&
      typeof message.payload?.connectorActionId === "string" ? (
        <ConnectorConfirmationCard
          message={message}
          pendingDecision={
            pendingDecisions[String(message.payload.connectorActionId)] ?? null
          }
          localDecision={decidedMessages[message.id] ?? null}
          onConfirm={onConfirmConnector}
        />
      ) : message.kind === "confirmation" &&
      typeof message.payload?.projectPlanId === "string" ? (
        <ProjectPlanCard
          message={message}
          pendingDecision={
            pendingDecisions[String(message.payload.projectPlanId)] ?? null
          }
          localDecision={decidedMessages[message.id] ?? null}
          onConfirm={onConfirmProjectPlan}
        />
      ) : message.kind === "confirmation" && message.taskId ? (
        <ConfirmationCard
          message={message}
          messages={messages}
          tasks={tasks}
          tasksReady={tasksReady}
          pendingDecision={pendingDecisions[message.taskId ?? ""] ?? null}
          localDecision={decidedMessages[message.id] ?? null}
          onConfirm={onConfirm}
        />
      ) : message.kind === "result" ? (
        <section
          data-testid="result-card"
          data-task-id={message.taskId ?? undefined}
          className="flex w-full min-w-0 flex-col gap-2 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-background)] px-3.5 py-3"
        >
          <strong className="text-[15px]">Result</strong>
          <MarkdownMessage className="leading-relaxed">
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
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3 text-sm font-medium"
                  style={{ minHeight: 44 }}
                >
                  PR #{resultPr.number}
                </a>
              ) : (
                <span />
              )}
              {messageAttachments(message).length > 0 ? (
                <div data-testid="result-screenshot" className="max-w-28">
                  <MessageAttachments attachments={messageAttachments(message).slice(0, 1)} />
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <div
          data-testid="chat-bubble-agent"
          className="w-full min-w-0 px-1"
        >
          <MarkdownMessage className="text-[16px] leading-[1.5] text-[var(--ui-foreground)]">
            {message.content}
          </MarkdownMessage>
        </div>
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

function ConnectorConfirmationCard({
  message,
  pendingDecision,
  localDecision,
  onConfirm,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  onConfirm: (actionId: string, action: "approve" | "hold") => Promise<void>;
}) {
  const actionId = String(message.payload?.connectorActionId ?? "");
  const summary =
    typeof message.payload?.summary === "string"
      ? message.payload.summary
      : message.content;
  const destination =
    typeof message.payload?.destination === "string" ? message.payload.destination : "";
  const body = typeof message.payload?.body === "string" ? message.payload.body : "";
  const decision =
    pendingDecision ??
    (isConfirmationDecision(message.payload?.decision)
      ? message.payload.decision
      : localDecision);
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
  if (irreversibleAction === "merge_to_main") {
    return (
      <section
        className="flex w-full max-w-[420px] items-center gap-3 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-background)] px-4 py-3"
        data-testid="connector-confirmation-card"
        data-action-id={actionId}
        data-message-id={message.id}
      >
        <p className="min-w-0 flex-1 text-[16px] font-medium text-[var(--ui-foreground)]">
          Merge{" "}
          {mergePr ? (
            <a
              href={mergePr.url}
              target="_blank"
              rel="noreferrer"
              className="cursor-pointer text-[var(--ui-foreground)] no-underline hover:underline"
            >
              PR #{mergePr.number}
            </a>
          ) : (
            "PR"
          )}
        </p>
        {showActions ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="connector-confirm-hold"
              className="min-h-11 cursor-pointer px-2 text-[16px] text-[var(--ui-foreground)] hover:opacity-70"
              style={{ minHeight: 44 }}
              onClick={() => onConfirm(actionId, "hold")}
            >
              Hold
            </button>
            <button
              type="button"
              data-testid="connector-confirm-approve"
              className="min-h-11 cursor-pointer rounded-xl bg-[var(--ui-primary)] px-4 text-[15px] font-semibold text-[var(--ui-primary-foreground)] hover:opacity-90"
              style={{ minHeight: 44 }}
              onClick={() => onConfirm(actionId, "approve")}
            >
              Approve
            </button>
          </div>
        ) : (
          <p
            data-testid="connector-confirm-decided"
            className="text-sm font-medium text-[var(--ui-muted-foreground)]"
          >
            {decision === "approve" ? "Approved" : "Held"}
          </p>
        )}
      </section>
    );
  }
  return (
    <section
      className={DECISION_CARD_CLASS}
      data-testid="connector-confirmation-card"
      data-action-id={actionId}
      data-message-id={message.id}
    >
      <strong>Needs You</strong>
      <p className="leading-relaxed">{summary}</p>
      {destination ? (
        <p className="text-sm" data-testid="connector-confirm-destination">
          Destination: {destination}
        </p>
      ) : null}
      <pre
        className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-sm"
        data-testid="connector-confirm-body"
      >
        {body}
      </pre>
      {showActions ? (
        <div className="flex flex-wrap gap-2">
          <Button
            className={`${PRIMARY_ACTION_CLASS} flex-1`}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="connector-confirm-approve"
            onClick={() => onConfirm(actionId, "approve")}
          >
            Approve
          </Button>
          <Button
            className={SECONDARY_ACTION_CLASS}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="connector-confirm-hold"
            onClick={() => onConfirm(actionId, "hold")}
          >
            Hold
          </Button>
        </div>
      ) : (
        <p
          data-testid="connector-confirm-decided"
          className="text-sm font-medium text-[var(--ui-muted-foreground)]"
        >
          {decision === "approve" ? "Approved" : "Held"}
        </p>
      )}
    </section>
  );
}

function ProjectPlanCard({
  message,
  pendingDecision,
  localDecision,
  onConfirm,
}: {
  message: ChatMessage;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  onConfirm: (planId: string, action: ConfirmationDecision) => Promise<void>;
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
  const decision =
    pendingDecision ??
    (isConfirmationDecision(message.payload?.decision)
      ? message.payload.decision
      : localDecision);
  const showActions = !decision;
  return (
    <section
      className={DECISION_CARD_CLASS}
      data-testid="project-plan-card"
      data-plan-id={planId}
    >
      <MarkdownMessage className="text-[15px] font-semibold">{name}</MarkdownMessage>
      {goal ? <MarkdownMessage className="text-sm">{goal}</MarkdownMessage> : null}
      {completionCriterion ? (
        <MarkdownMessage className="text-sm text-[var(--ui-muted-foreground)]">
          {`Done when: ${completionCriterion}`}
        </MarkdownMessage>
      ) : null}
      {repoFullName ? (
        <p className="text-sm text-[var(--ui-muted-foreground)]">Repository: {repoFullName}</p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {milestones.map((milestone, index) => (
          <li key={`${milestone.title}-${index}`} className="text-sm">
            <details open={milestones.length === 1}>
              <summary className="flex cursor-pointer items-baseline justify-between gap-3">
                <span>
                  {index + 1}{" "}
                  {plainTextFromMarkdown(milestone.title ?? "")}
                </span>
                <span className="shrink-0 text-[var(--ui-muted-foreground)]">
                  {(milestone.tasks ?? []).length} task
                  {(milestone.tasks ?? []).length === 1 ? "" : "s"}
                </span>
              </summary>
              {milestone.completionCriterion ? (
                <p className="mt-2 text-[var(--ui-muted-foreground)]">{milestone.completionCriterion}</p>
              ) : null}
              <ul className="mt-2 flex flex-col gap-2">
                {(milestone.tasks ?? []).map((task, taskIndex) => (
                  <li
                    key={`${task.intention ?? "task"}-${taskIndex}`}
                    className="rounded-lg bg-[var(--ui-muted)] px-3 py-2"
                    data-testid="project-plan-task"
                  >
                    <MarkdownMessage className="font-medium">
                      {task.intention ?? ""}
                    </MarkdownMessage>
                    {task.endState ? (
                      <MarkdownMessage className="mt-1 text-[var(--ui-muted-foreground)]">
                        {`End state: ${task.endState}`}
                      </MarkdownMessage>
                    ) : null}
                    {(task.steps ?? []).length > 0 ? (
                      <ol className="mt-1 list-decimal pl-4 text-[var(--ui-muted-foreground)]">
                        {(task.steps ?? []).map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    ) : null}
                    {repoFullName ? (
                      <p className="mt-1 text-[var(--ui-muted-foreground)]">
                        Pull request target: {repoFullName}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ol>
      {showActions ? (
        <div className="flex flex-wrap gap-2">
          <Button
            className={`${PRIMARY_ACTION_CLASS} flex-1`}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="project-plan-approve"
            onClick={() => onConfirm(planId, "approve")}
          >
            Approve
          </Button>
          <Button
            className={SECONDARY_ACTION_CLASS}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="project-plan-edit"
            onClick={() => onConfirm(planId, "edit")}
          >
            Edit
          </Button>
        </div>
      ) : (
        <p
          data-testid="project-plan-decided"
          className="text-sm font-medium text-[var(--ui-muted-foreground)]"
        >
          {decision === "approve" ? "Approved" : decision === "edit" ? "Edit requested" : "Held"}
        </p>
      )}
    </section>
  );
}

function decidedLabel(decision: ConfirmationDecision): string {
  if (decision === "approve") return "Approved";
  if (decision === "edit") return "Edit requested";
  return "Held";
}

function ConfirmationCard({
  message,
  messages,
  tasks,
  tasksReady,
  pendingDecision,
  localDecision,
  onConfirm,
}: {
  message: ChatMessage;
  messages: ChatMessage[];
  tasks: TaskRow[];
  tasksReady: boolean;
  pendingDecision: ConfirmationDecision | null;
  localDecision: ConfirmationDecision | null;
  onConfirm: (taskId: string, action: ConfirmationDecision) => Promise<void>;
}) {
  const steps = Array.isArray(message.payload?.steps)
    ? (message.payload?.steps as string[])
    : [];
  const endState =
    typeof message.payload?.end_state === "string"
      ? message.payload.end_state
      : message.content;
  const taskId = message.taskId ?? "";
  const task = tasks.find((row) => row.id === taskId);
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

  return (
    <section
      className={DECISION_CARD_CLASS}
      data-testid="confirmation-card"
      data-task-id={taskId}
      data-message-id={message.id}
    >
      <strong>Confirm end state</strong>
      <MarkdownMessage className="leading-relaxed">{endState}</MarkdownMessage>
      <ol className="list-decimal pl-5">
        {steps.map((step) => (
          <li key={step}>
            <MarkdownMessage>{step}</MarkdownMessage>
          </li>
        ))}
      </ol>
      {showActions ? (
        <div className="flex flex-wrap gap-2">
          <Button
            className={`${PRIMARY_ACTION_CLASS} flex-1`}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="confirm-approve"
            onClick={() => onConfirm(taskId, "approve")}
          >
            Approve
          </Button>
          <Button
            className={SECONDARY_ACTION_CLASS}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="confirm-edit"
            onClick={() => onConfirm(taskId, "edit")}
          >
            Request Edit
          </Button>
          <Button
            className={SECONDARY_ACTION_CLASS}
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="confirm-hold"
            onClick={() => onConfirm(taskId, "hold")}
          >
            Hold
          </Button>
        </div>
      ) : showDecided && decision ? (
        <p
          data-testid="confirm-decided"
          className="text-sm font-medium text-[var(--ui-muted-foreground)]"
        >
          {decidedLabel(decision)}
        </p>
      ) : null}
    </section>
  );
}

