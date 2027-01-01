import { parseGithubPullUrl } from "@/lib/task-result";
import {
  isExhaustedRecoveryMessage,
  recoveryStripLabel,
} from "@/lib/recovery-chat";

export type PendingDecisionTone = "failed" | "needs";

export type PendingDecisionItem = {
  messageId: string;
  label: string;
  taskTitle: string;
  tone: PendingDecisionTone;
};

type PendingMessage = {
  id: string;
  kind: string;
  content: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
};

type PendingTask = {
  id: string;
  intention: string;
  shortTitle?: string | null;
};

export function pendingDecisionItem(
  message: PendingMessage,
  tasks: PendingTask[],
): PendingDecisionItem {
  const payload = message.payload ?? {};
  const task = message.taskId
    ? tasks.find((row) => row.id === message.taskId)
    : undefined;
  const taskTitle =
    (typeof payload.taskTitle === "string" && payload.taskTitle.trim()) ||
    task?.shortTitle?.trim() ||
    task?.intention ||
    (typeof payload.intention === "string" && payload.intention.trim()) ||
    (typeof payload.name === "string" && payload.name.trim()) ||
    "Task";

  if (isExhaustedRecoveryMessage(message)) {
    return {
      messageId: message.id,
      label: recoveryStripLabel(payload, message.content || "Needs you"),
      taskTitle,
      tone: "failed",
    };
  }

  if (typeof payload.irreversibleAction === "string") {
    const mergeArgs =
      payload.irreversibleArgs && typeof payload.irreversibleArgs === "object"
        ? (payload.irreversibleArgs as Record<string, unknown>)
        : null;
    const mergePr = parseGithubPullUrl(
      typeof mergeArgs?.prUrl === "string" ? mergeArgs.prUrl : null,
    );
    if (payload.irreversibleAction === "merge_to_main") {
      return {
        messageId: message.id,
        label: mergePr ? `Merge PR #${mergePr.number}` : "Merge into main",
        taskTitle: typeof payload.summary === "string" ? payload.summary : taskTitle,
        tone: "needs",
      };
    }
    return {
      messageId: message.id,
      label: "Delete this memory",
      taskTitle: typeof payload.summary === "string" ? payload.summary : "Memory",
      tone: "needs",
    };
  }

  if (typeof payload.connectorActionId === "string") {
    const destination =
      typeof payload.destination === "string" ? payload.destination.trim() : "";
    return {
      messageId: message.id,
      label: destination ? `Post to ${destination}` : "Approve connector write",
      taskTitle:
        (typeof payload.summary === "string" && payload.summary.trim()) ||
        destination ||
        "Connector",
      tone: "needs",
    };
  }

  if (typeof payload.projectPlanId === "string") {
    return {
      messageId: message.id,
      label: "Approve plan",
      taskTitle:
        (typeof payload.name === "string" && payload.name.trim()) || "Project",
      tone: "needs",
    };
  }

  return {
    messageId: message.id,
    label: "Approve plan",
    taskTitle,
    tone: "needs",
  };
}
