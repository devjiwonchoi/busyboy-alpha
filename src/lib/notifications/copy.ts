import type { UserEventType } from "./types";

const MAX_LINE = 120;

function clip(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (collapsed.length <= MAX_LINE) return collapsed;
  return `${collapsed.slice(0, MAX_LINE - 1).trimEnd()}…`;
}

function taskLabel(refNumber?: number | null, detail?: string | null): string {
  const ref =
    typeof refNumber === "number" && Number.isFinite(refNumber) && refNumber > 0
      ? `#${refNumber}`
      : "a task";
  const extra = detail?.trim();
  return extra ? `${ref}: ${extra}` : ref;
}

export function notificationTitle(type: UserEventType | "reminder"): string {
  switch (type) {
    case "needs_you":
      return "Needs you";
    case "plan_change":
      return "Plan changed";
    case "task_failed":
      return "Task failed";
    case "pr_ready":
      return "PR ready for review";
    case "pr_merged":
      return "PR merged";
    case "pr_closed":
      return "PR closed";
    case "gateway_credit":
      return "Shared Gateway credit empty";
    case "reminder":
      return "Still waiting on you";
  }
}

export function notificationBody(input: {
  type: UserEventType | "reminder";
  refNumber?: number | null;
  detail?: string | null;
}): string {
  const label = taskLabel(input.refNumber, input.detail);
  switch (input.type) {
    case "needs_you":
      return clip(input.detail?.trim() || `Approve or edit ${label}.`);
    case "plan_change":
      return clip(`Review the updated plan for ${label}.`);
    case "task_failed":
      return clip(`${label} needs a retry or a new end state.`);
    case "pr_ready":
      return clip(input.detail?.trim() || `Review the pull request for ${label}.`);
    case "pr_merged":
      return clip(`The pull request for ${label} was merged.`);
    case "pr_closed":
      return clip(`The pull request for ${label} was closed.`);
    case "gateway_credit":
      return clip(input.detail?.trim() || "BusyBoy's shared Gateway balance is empty.");
    case "reminder":
      return clip(`${label} is still waiting for your answer.`);
  }
}

export function notificationUrl(input: {
  type: UserEventType | "reminder" | "test";
  refNumber?: number | null;
  taskId?: string | null;
  messageId?: string | null;
}): string {
  if (input.type === "test") return "/settings";
  if (input.type === "gateway_credit") return "https://vercel.com/dashboard";
  if (typeof input.refNumber === "number" && input.refNumber > 0) {
    return `/tasks/${input.refNumber}`;
  }
  if (input.taskId) return `/tasks/${encodeURIComponent(input.taskId)}`;
  if (input.messageId && (input.type === "needs_you" || input.type === "plan_change" || input.type === "reminder")) {
    return `/?card=${encodeURIComponent(input.messageId)}`;
  }
  if (input.messageId) return `/?card=${encodeURIComponent(input.messageId)}`;
  return "/";
}

export function chatCardText(input: {
  type: UserEventType | "reminder";
  refNumber?: number | null;
  detail?: string | null;
}): string {
  return notificationBody(input);
}

const EVENT_TYPES = new Set([
  "needs_you",
  "plan_change",
  "task_failed",
  "pr_ready",
  "pr_merged",
  "pr_closed",
  "gateway_credit",
  "reminder",
]);

export function statusLineText(content: string, eventType?: string | null): string {
  const trimmed = content.trim();
  if (!eventType || !EVENT_TYPES.has(eventType)) return trimmed;
  const title = notificationTitle(eventType as UserEventType | "reminder");
  const prefix = `${title}. `;
  if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
    return trimmed.slice(prefix.length);
  }
  if (trimmed.toLowerCase() === title.toLowerCase()) return trimmed;
  return trimmed;
}

export type StatusLineTone = "warning" | "info" | "success" | "muted" | "error";

export function statusLineTone(eventType?: string | null, error?: boolean): StatusLineTone {
  if (error) return "error";
  switch (eventType) {
    case "reminder":
    case "needs_you":
    case "plan_change":
      return "warning";
    case "pr_ready":
      return "info";
    case "pr_merged":
      return "success";
    case "pr_closed":
      return "muted";
    case "gateway_credit":
      return "warning";
    case "task_failed":
      return "error";
    default:
      return "muted";
  }
}

export function statusLineTitle(content: string, eventType?: string | null): string {
  if (eventType && EVENT_TYPES.has(eventType)) {
    const title = notificationTitle(eventType as UserEventType | "reminder");
    if (eventType === "task_failed") {
      const ref = content.match(/#(\d+)/);
      return ref ? `Task #${ref[1]} failed` : title;
    }
    return title;
  }
  return statusLineText(content, eventType);
}

export function statusLineLinkLabel(input: {
  href?: string | null;
  eventType?: string | null;
  refNumber?: number | null;
}): string | null {
  const href = input.href?.trim();
  if (!href) return null;
  const pr = href.match(/\/pull\/(\d+)/);
  if (pr) return `PR #${pr[1]}`;
  if (typeof input.refNumber === "number" && input.refNumber > 0) {
    return `Task #${input.refNumber}`;
  }
  const task = href.match(/\/tasks\/([^/?#]+)/);
  if (task?.[1] && /^\d+$/.test(task[1])) return `Task #${task[1]}`;
  if (input.eventType === "needs_you" || input.eventType === "plan_change" || input.eventType === "reminder") {
    return typeof input.refNumber === "number" && input.refNumber > 0
      ? `Task #${input.refNumber}`
      : "Task";
  }
  return "Open";
}
