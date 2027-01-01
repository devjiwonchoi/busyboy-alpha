import { canRetryTask, isOpenConfirmationDecision } from "@/lib/confirmation-card";
import { taskHref } from "@/lib/app-routes";
import { fallbackShortTitle, listTitle, normalizeShortTitle } from "@/lib/short-title";
import { isClosedStatus, normalizeStatus } from "@/lib/task-model";
import type { PrState } from "@/lib/task-result";

export const STALE_AFTER_MS = 10 * 60 * 1000;

export type NeedsYouKind = "review" | "approve" | "answer";
export type ListSection = "needs_you" | "stalled" | "running" | "queued" | "done";

export type ListTaskInput = {
  id: string;
  refNumber?: number | null;
  intention?: string | null;
  endState?: string | null;
  shortTitle?: string | null;
  repoFullName?: string | null;
  status: string;
  editRequested?: boolean;
  result?: string | null;
  currentStep?: number;
  loopError?: string | null;
  prUrl?: string | null;
  prState?: string | null;
  projectId?: string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
};

export type ListMessageInput = {
  id: string;
  kind: string;
  role?: string;
  content?: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt?: Date | string | null;
};

export type ListPlanInput = {
  id: string;
  projectId: string;
  status: string;
};

export type NeedsYouRow = {
  id: string;
  kind: "task" | "plan" | "decision";
  taskId: string | null;
  projectId: string | null;
  shortTitle: string;
  needsYouKind: NeedsYouKind;
  actionHref: string;
  createdAt?: Date | string | null;
};

export type EnrichedListTask = ListTaskInput & {
  shortTitle: string;
  listSection: ListSection;
  needsYouKind: NeedsYouKind | null;
  actionHref: string;
  stalled: boolean;
  prState: PrState | null;
};

function timeMs(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function lastActivityMs(task: ListTaskInput): number {
  return Math.max(timeMs(task.updatedAt), timeMs(task.createdAt));
}

export function isClosedPrState(state: string | null | undefined): boolean {
  return state === "closed" || state === "merged";
}

export function isTaskStalled(
  task: ListTaskInput,
  now = Date.now(),
): boolean {
  const status = normalizeStatus(task.status);
  if (canRetryTask(task)) return true;
  if (status !== "in_progress") return false;
  const last = lastActivityMs(task);
  return last > 0 && now - last >= STALE_AFTER_MS;
}

function latestMessage(
  messages: ListMessageInput[],
  predicate: (message: ListMessageInput) => boolean,
): ListMessageInput | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message && predicate(message)) return message;
  }
  return null;
}

export function confirmationHref(messageId: string | null | undefined): string {
  if (!messageId) return "/";
  return `/?card=${encodeURIComponent(messageId)}`;
}

export function questionHref(messageId: string | null | undefined): string {
  if (!messageId) return "/?reply=1";
  return `/?card=${encodeURIComponent(messageId)}&reply=1`;
}

export function deriveNeedsYouKind(
  task: ListTaskInput,
): NeedsYouKind | null {
  const status = normalizeStatus(task.status);
  if (isClosedPrState(task.prState)) return null;
  if (status === "ready_for_review") return "review";
  if (status !== "needs_you") return null;
  if (canRetryTask(task)) return null;
  if (task.editRequested) return "answer";
  return "approve";
}

export function classifyListTask(
  task: ListTaskInput,
  messages: ListMessageInput[] = [],
  now = Date.now(),
): EnrichedListTask {
  const shortTitle = listTitle(task);
  const prState = (task.prState as PrState | null | undefined) ?? null;
  const stalled = isTaskStalled({ ...task, prState }, now);
  const needsYouKind = stalled ? null : deriveNeedsYouKind({ ...task, prState });
  const status = normalizeStatus(task.status);
  let listSection: ListSection = "queued";
  if (isClosedStatus(status) || isClosedPrState(prState)) {
    listSection = "done";
  } else if (needsYouKind) {
    listSection = "needs_you";
  } else if (stalled) {
    listSection = "stalled";
  } else if (status === "in_progress") {
    listSection = "running";
  } else if (status === "todo") {
    listSection = "queued";
  } else if (status === "needs_you" || status === "ready_for_review") {
    listSection = stalled || canRetryTask(task) ? "stalled" : "needs_you";
  }

  let actionHref = taskHref(task);
  if (needsYouKind === "approve") {
    const card = latestMessage(
      messages,
      (message) =>
        message.taskId === task.id &&
        isOpenConfirmationDecision({
          kind: message.kind,
          payload: message.payload,
          taskId: message.taskId,
          task,
        }),
    );
    actionHref = confirmationHref(card?.id);
  } else if (needsYouKind === "answer") {
    const question = latestMessage(
      messages,
      (message) =>
        message.taskId === task.id &&
        (message.kind === "assistant" || message.kind === "confirmation"),
    );
    actionHref = questionHref(question?.id);
  } else if (needsYouKind === "review") {
    actionHref = taskHref(task);
  }

  return {
    ...task,
    shortTitle,
    listSection,
    needsYouKind,
    actionHref,
    stalled,
    prState,
  };
}

const NEEDS_YOU_RANK: Record<NeedsYouKind, number> = {
  review: 0,
  approve: 1,
  answer: 2,
};

export function sortNeedsYouRows(rows: NeedsYouRow[]): NeedsYouRow[] {
  return [...rows].sort((a, b) => {
    const rank = NEEDS_YOU_RANK[a.needsYouKind] - NEEDS_YOU_RANK[b.needsYouKind];
    if (rank !== 0) return rank;
    return timeMs(a.createdAt) - timeMs(b.createdAt);
  });
}

export function extraNeedsYouRows(input: {
  plans: ListPlanInput[];
  projects: Array<{ id: string; name: string }>;
  messages: ListMessageInput[];
}): NeedsYouRow[] {
  const rows: NeedsYouRow[] = [];
  for (const plan of input.plans) {
    if (plan.status !== "needs_you") continue;
    const project = input.projects.find((row) => row.id === plan.projectId);
    const card = latestMessage(
      input.messages,
      (message) =>
        message.kind === "confirmation" &&
        message.payload?.projectPlanId === plan.id &&
        isOpenConfirmationDecision({
          kind: message.kind,
          payload: message.payload,
          planStatus: plan.status,
        }),
    );
    const editing = latestMessage(
      input.messages,
      (message) =>
        message.kind === "confirmation" &&
        message.payload?.projectPlanId === plan.id &&
        message.payload?.decision === "edit",
    );
    if (editing && !card) {
      const question = latestMessage(
        input.messages,
        (message) =>
          message.role === "assistant" &&
          (message.kind === "assistant" || message.kind === "status"),
      );
      rows.push({
        id: plan.id,
        kind: "plan",
        taskId: null,
        projectId: plan.projectId,
        shortTitle: normalizeShortTitle(project?.name, {
          intention: project?.name ?? "Answer plan question",
        }),
        needsYouKind: "answer",
        actionHref: questionHref(question?.id),
        createdAt: editing.createdAt,
      });
      continue;
    }
    rows.push({
      id: plan.id,
      kind: "plan",
      taskId: null,
      projectId: plan.projectId,
      shortTitle: fallbackShortTitle({
        intention: project?.name ?? "Approve project roadmap",
      }),
      needsYouKind: "approve",
      actionHref: confirmationHref(card?.id),
    });
  }

  for (const message of input.messages) {
    if (
      !isOpenConfirmationDecision({
        kind: message.kind,
        payload: message.payload,
        taskId: message.taskId,
      })
    ) {
      continue;
    }
    if (message.taskId) continue;
    if (typeof message.payload?.projectPlanId === "string") continue;
    const irreversible = typeof message.payload?.irreversibleAction === "string";
    const connector = typeof message.payload?.connectorActionId === "string";
    if (!irreversible && !connector) continue;
    rows.push({
      id: message.id,
      kind: "decision",
      taskId: null,
      projectId: null,
      shortTitle: irreversible ? "Approve pending action" : "Approve connector write",
      needsYouKind: "approve",
      actionHref: confirmationHref(message.id),
      createdAt: message.createdAt,
    });
  }
  return rows;
}

export function needsYouRowsFromTasks(
  tasks: EnrichedListTask[],
): NeedsYouRow[] {
  return tasks
    .filter((task) => task.listSection === "needs_you" && task.needsYouKind)
    .map((task) => ({
      id: task.id,
      kind: "task" as const,
      taskId: task.id,
      projectId: task.projectId ?? null,
      shortTitle: task.shortTitle,
      needsYouKind: task.needsYouKind as NeedsYouKind,
      actionHref: task.actionHref,
      createdAt: task.createdAt,
    }));
}
