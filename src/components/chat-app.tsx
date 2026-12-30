"use client";

import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { SettingsView } from "@/components/settings-view";
import { TaskDetail, type TaskDetailModel } from "@/components/task-detail";
import { TasksList } from "@/components/tasks-list";
import { UsagePanel, type UsageSummaryView } from "@/components/usage-panel";
import { matchTaskRouteId, parseAppPath, taskHref } from "@/lib/app-routes";
import { workingTaskCount, type TaskPriority, type TaskStatus } from "@/lib/task-model";
import {
  confirmationDecision,
  isConfirmationDecision,
  shouldShowConfirmationActions,
  type ConfirmationDecision,
} from "@/lib/confirmation-card";
import { MarkdownMessage } from "@/components/markdown-message";
import { ComposerAttachments } from "@/components/composer-attachments";
import { MessageAttachments } from "@/components/message-attachments";
import { maxMessageSeq, mergeLoadedMessages } from "@/lib/chat-messages";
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
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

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

export function ChatApp({ testAuth }: { testAuth: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const route = parseAppPath(pathname);
  const view = route.view;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [tasksReady, setTasksReady] = useState(false);
  const [draft, setDraft] = useState("");
  const [composerAttachments, setComposerAttachments] = useState<ComposerAttachment[]>(
    [],
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [copiedRef, setCopiedRef] = useState<number | null>(null);
  const [usage, setUsage] = useState<UsageSummaryView | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [pendingDecisions, setPendingDecisions] = useState<
    Record<string, ConfirmationDecision>
  >({});
  const [decidedMessages, setDecidedMessages] = useState<
    Record<string, ConfirmationDecision>
  >({});
  const [retryingTaskId, setRetryingTaskId] = useState<string | null>(null);
  const lastSeq = useRef(0);
  const streamRef = useRef<HTMLElement>(null);
  const streamContentRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);
  const copiedTimer = useRef<number | undefined>(undefined);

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
    if (testAuth) next["x-test-user-id"] = "tester";
    return next;
  }, [testAuth]);

  const working = workingTaskCount(tasks);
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

  const refreshTasks = useCallback(async () => {
    const taskRes = await fetch("/api/tasks", { headers }).catch(() => null);
    if (!taskRes?.ok) return;
    const data = (await taskRes.json()) as { tasks: TaskRow[] };
    setTasks(data.tasks);
  }, [headers, setTasks]);

  const refreshMessages = useCallback(async () => {
    const messageRes = await fetch("/api/messages", { headers }).catch(() => null);
    if (!messageRes?.ok) return;
    const data = (await messageRes.json()) as { messages: ChatMessage[] };
    setMessages((current) => mergeLoadedMessages(data.messages, current));
    setDecidedMessages((current) => ({
      ...current,
      ...decidedFromMessages(data.messages),
    }));
    lastSeq.current = maxMessageSeq(data.messages, lastSeq.current);
  }, [headers, setMessages]);

  useEffect(() => {
    if (testAuth) {
      document.cookie = "busyboy_test_user=tester; path=/";
    }
  }, [testAuth]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [messageRes, taskRes] = await Promise.all([
        fetch("/api/messages", { headers }),
        fetch("/api/tasks", { headers }),
      ]).catch(() => [null, null] as const);
      if (cancelled) return;
      if (!messageRes || !taskRes) {
        setTasksReady(true);
        return;
      }
      if (messageRes.ok) {
        const data = (await messageRes.json()) as { messages: ChatMessage[] };
        setMessages((current) => mergeLoadedMessages(data.messages, current));
        setDecidedMessages((current) => ({
          ...current,
          ...decidedFromMessages(data.messages),
        }));
        lastSeq.current = maxMessageSeq(data.messages, lastSeq.current);
      }
      if (taskRes.ok) {
        const data = (await taskRes.json()) as { tasks: TaskRow[] };
        setTasks(data.tasks);
      }
      setTasksReady(true);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [headers]);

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
      });
      source.addEventListener("task_event", (event) => {
        lastSeq.current = Math.max(lastSeq.current, Number(event.lastEventId || 0));
        void refreshTasks();
      });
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
  }, [headers, refreshTasks]);

  useLayoutEffect(() => {
    if (view !== "chat") return;
    if (pinnedToBottom.current) scrollStreamToBottom("auto");
  }, [messages, view]);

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
    if (testAuth) next["x-test-user-id"] = "tester";
    return next;
  }, [testAuth]);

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
    await fetch("/api/messages", {
      method: "POST",
      headers,
      body: JSON.stringify({
        content: text,
        attachmentIds: attachments.map((item) => item.id),
      }),
    });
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

  async function confirm(taskId: string, action: ConfirmationDecision) {
    setPendingDecisions((current) => ({ ...current, [taskId]: action }));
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
      const response = await fetch(`/api/tasks/${taskId}/confirm`, {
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

  async function retryTask(taskId: string) {
    setRetryingTaskId(taskId);
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? { ...task, status: "in_progress", editRequested: false }
          : task,
      ),
    );
    try {
      const response = await fetch(`/api/tasks/${taskId}/retry`, {
        method: "POST",
        headers,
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
      setRetryingTaskId(null);
    }
  }

  async function patchTask(
    taskId: string,
    patch: { status?: TaskStatus; priority?: TaskPriority },
  ) {
    setTasks((current) =>
      current.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
    );
    await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(patch),
    });
    await refreshTasks();
  }

  function openTasks() {
    router.push("/tasks");
  }

  function openDetail(taskId: string) {
    const task = tasks.find((row) => row.id === taskId);
    setCopiedRef(null);
    router.push(task ? taskHref(task) : `/tasks/${taskId}`);
    void refreshTasks();
  }

  function openUsage() {
    router.push("/usage");
  }

  useEffect(() => {
    if (view !== "usage") return;
    let cancelled = false;
    async function loadUsage() {
      setUsageLoading(true);
      const response = await fetch("/api/usage", { headers }).catch(() => null);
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

  return (
    <div
      className="mx-auto flex h-dvh w-full max-w-lg flex-col overflow-x-hidden bg-[var(--ui-background)] text-[var(--ui-foreground)]"
      style={{ height: "100dvh" }}
    >
      <div
        className={
          view === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"
        }
        hidden={view !== "chat"}
      >
        <header className="flex shrink-0 items-center justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
          <span className="font-medium">BusyBoy</span>
          <div className="flex items-center gap-1">
            {copiedRef ? (
              <span
                data-testid="ref-copied"
                className="text-xs text-[var(--ui-muted-foreground)]"
              >
                #{copiedRef} 참조됨 ✓
              </span>
            ) : null}
            <button
              type="button"
              data-testid="usage-link"
              className="min-h-11 px-2 text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={openUsage}
            >
              Usage
            </button>
            <button
              type="button"
              data-testid="settings-link"
              className="min-h-11 px-2 text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={() => router.push("/settings")}
            >
              설정
            </button>
            <button
              type="button"
              data-testid="working-link"
              className="min-h-11 px-2 text-sm text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44 }}
              onClick={openTasks}
            >
              {working} working ›
            </button>
          </div>
        </header>

        <main
          ref={streamRef}
          data-testid="chat-stream"
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-x-hidden overflow-y-auto px-3 py-3"
        >
          <div ref={streamContentRef} className="flex flex-col gap-2.5">
            {messages.map((message) => (
              <ChatRow
                key={message.id}
                message={message}
                messages={messages}
                tasks={tasks}
                tasksReady={tasksReady}
                pendingDecisions={pendingDecisions}
                decidedMessages={decidedMessages}
                onConfirm={confirm}
                onConfirmConnector={confirmConnector}
              />
            ))}
            <div ref={bottomRef} className="h-px w-full shrink-0" />
          </div>
        </main>

        <form
          className="mt-auto flex shrink-0 flex-col gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft);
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
              className="min-h-11 flex-1"
              style={{ minHeight: 44 }}
              value={draft}
              onValueChange={setDraft}
              submitShortcut="enter"
              placeholder="Send a goal or a note"
            />
            <Button type="submit" className="min-h-11 min-w-11" style={{ minHeight: 44, minWidth: 44 }}>
              Send
            </Button>
          </ComposerAttachments>
        </form>
      </div>

      {view === "tasks" ? (
        <TasksList
          tasks={tasks}
          showClosed={showClosed}
          onBack={() => router.push("/")}
          onOpen={openDetail}
          onToggleClosed={() => setShowClosed((current) => !current)}
        />
      ) : null}

      {view === "usage" ? (
        <UsagePanel
          summary={usage}
          loading={usageLoading}
          onBack={() => router.push("/")}
        />
      ) : null}

      {view === "settings" ? (
        <SettingsView headers={headers} onBack={() => router.push("/")} />
      ) : null}

      {view === "detail" && selectedTask ? (
        <TaskDetail
          task={selectedTask}
          parent={parentTask}
          childTasks={childTasks}
          copied={copiedRef === selectedTask.refNumber}
          onBack={() => router.push("/tasks")}
          onOpen={openDetail}
          onReference={() => void referenceTask(selectedTask)}
          onStatus={(status) => void patchTask(selectedTask.id, { status })}
          onPriority={(priority) => void patchTask(selectedTask.id, { priority })}
          onRetry={() => void retryTask(selectedTask.id)}
          retrying={retryingTaskId === selectedTask.id}
        />
      ) : null}

      {view === "detail" && !selectedTask ? (
        <div
          data-testid="task-missing"
          className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
        >
          <header className="flex shrink-0 items-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
            <button
              type="button"
              data-testid="detail-back"
              className="min-h-11 px-2 text-left"
              style={{ minHeight: 44 }}
              onClick={() => router.push("/tasks")}
            >
              ‹ Tasks
            </button>
          </header>
          <p className="px-4 py-3 text-sm text-[var(--ui-muted-foreground)]">
            {tasksReady ? "Task not found." : "Loading task…"}
          </p>
        </div>
      ) : null}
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
}: {
  message: ChatMessage;
  messages: ChatMessage[];
  tasks: TaskRow[];
  tasksReady: boolean;
  pendingDecisions: Record<string, ConfirmationDecision>;
  decidedMessages: Record<string, ConfirmationDecision>;
  onConfirm: (taskId: string, action: ConfirmationDecision) => Promise<void>;
  onConfirmConnector: (actionId: string, action: "approve" | "hold") => Promise<void>;
}) {
  if (isUserMessage(message)) {
    return (
      <article className="flex w-full justify-end">
        <div
          data-testid="chat-bubble-user"
          className={`max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--ui-primary)] px-3.5 py-2.5 text-[var(--ui-primary-foreground)] ${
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

  return (
    <article className="flex w-full flex-col items-start gap-1">
      <span className="px-1 text-xs text-[var(--ui-muted-foreground)]">BusyBoy</span>
      {message.kind === "confirmation" &&
      typeof message.payload?.connectorActionId === "string" ? (
        <ConnectorConfirmationCard
          message={message}
          pendingDecision={
            pendingDecisions[String(message.payload.connectorActionId)] ?? null
          }
          localDecision={decidedMessages[message.id] ?? null}
          onConfirm={onConfirmConnector}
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
      ) : message.kind === "error" ? (
        <section
          data-testid="chat-bubble-error"
          role="alert"
          className="w-full max-w-[90%] min-w-0 rounded-2xl rounded-bl-sm border border-red-600 bg-red-50 px-3.5 py-2.5 text-red-950"
        >
          <strong className="inline-flex items-center rounded-md bg-red-600 px-2 py-0.5 text-xs font-semibold tracking-wide text-white uppercase">
            Error · 에러
          </strong>
          <MarkdownMessage className="mt-2 text-sm leading-relaxed">
            {message.content}
          </MarkdownMessage>
        </section>
      ) : message.kind === "result" ? (
        <section
          data-testid="result-card"
          className="w-full max-w-[90%] min-w-0 rounded-2xl rounded-bl-sm border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-2.5"
        >
          <strong className="text-sm">Result</strong>
          <MarkdownMessage className="mt-1 leading-relaxed">
            {message.content}
          </MarkdownMessage>
        </section>
      ) : (
        <div
          data-testid="chat-bubble-agent"
          className="w-full max-w-[90%] min-w-0 rounded-2xl rounded-bl-sm border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-2.5"
        >
          <MarkdownMessage className="leading-relaxed">
            {message.content}
          </MarkdownMessage>
        </div>
      )}
    </article>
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
  return (
    <section
      className="flex w-full max-w-[90%] min-w-0 flex-col gap-2 rounded-2xl rounded-bl-sm border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
      data-testid="connector-confirmation-card"
      data-action-id={actionId}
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
            className="min-h-11 min-w-11 px-3"
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="connector-confirm-approve"
            onClick={() => onConfirm(actionId, "approve")}
          >
            Approve
          </Button>
          <Button
            className="min-h-11 min-w-11 px-3"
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
          {decision === "approve" ? "승인됨" : "보류됨"}
        </p>
      )}
    </section>
  );
}

function decidedLabel(decision: ConfirmationDecision): string {
  if (decision === "approve") return "승인됨";
  if (decision === "edit") return "수정 요청됨";
  return "보류됨";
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
      className="flex w-full max-w-[90%] min-w-0 flex-col gap-2 rounded-2xl rounded-bl-sm border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
      data-testid="confirmation-card"
      data-task-id={taskId}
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
            className="min-h-11 min-w-11 px-3"
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="confirm-approve"
            onClick={() => onConfirm(taskId, "approve")}
          >
            Approve
          </Button>
          <Button
            className="min-h-11 min-w-11 px-3"
            style={{ minHeight: 44, minWidth: 44 }}
            data-testid="confirm-edit"
            onClick={() => onConfirm(taskId, "edit")}
          >
            Request Edit
          </Button>
          <Button
            className="min-h-11 min-w-11 px-3"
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

