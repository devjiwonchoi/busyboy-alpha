import "server-only";

import { recordMockUsage } from "../usage";
import { getActiveGatewayModelId } from "./model-context";
import { containsHangul } from "./language";
import type {
  AgentProvider,
  RecentMessage,
  TaskRevision,
} from "./provider";

function chatReply(message: string): string {
  if (message.includes(MARKDOWN_CHAT_MESSAGE)) {
    return MARKDOWN_CHAT_REPLY;
  }
  if (message.includes(LONG_CHAT_MESSAGE)) {
    return LONG_CHAT_REPLY;
  }
  if (containsHangul(message)) {
    return "안녕하세요. 궁금한 점이 있으면 물어봐 주세요. 할 일이 있으면 목표를 알려 주세요.";
  }
  const repo = message.match(/^Repository: (\S+)/m)?.[1];
  const file = message.match(/^BEGIN FILE (\S+)/m)?.[1];
  if (repo) {
    return file
      ? `I read ${file} in ${repo}.`
      : `I read the ${repo} repository.`;
  }
  return "Hey, I'm here. Ask me anything, or send a goal and I'll turn it into an end state for you to confirm.";
}

function shortTitleFrom(text: string): string {
  const words = text
    .replace(/`+/g, " ")
    .replace(/\b(?:https?:\/\/github\.com\/)?[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/g, " ")
    .replace(/__BUSYBOY_[A-Z0-9_]+__/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length >= 3) return words.slice(0, 6).join(" ");
  return [...words, "task", "now"].slice(0, 3).join(" ");
}

function decomposeGoal(message: string, revision?: TaskRevision | null) {
  const intention = revision
    ? `${revision.intention}\n${message.trim()}`
    : message.trim();
  if (containsHangul(intention) || containsHangul(message)) {
    const core = (revision ? `${revision.endState} (${message.trim()})` : intention).replace(
      /[.?!？]+$/g,
      "",
    );
    return {
      intention,
      short_title: shortTitleFrom(core),
      end_state: revision
        ? `${revision.endState} — ${message.trim()}가 반영되어 있어야 함`
        : `${core}가 완료되어 있어야 함`,
      steps: revision
        ? [...revision.steps, `수정 반영: ${message.trim()}`]
        : ["목표 상태 맞추기", "작업 진행하기", "결과를 목표와 대조하기"],
      priority: revision?.priority ?? "medium",
      projectName: "default",
    };
  }

  const source = revision ? message.trim() : intention;
  const end = source.replace(/^[.]+|[.]+$/g, "");
  return {
    intention,
    short_title: shortTitleFrom(source),
    end_state: revision
      ? `It should reflect this revision: ${end}`
      : end.toLowerCase().startsWith("it should")
        ? end
        : `It should ${end.charAt(0).toLowerCase()}${end.slice(1)}`,
    steps: revision
      ? [...revision.steps, `Apply revision: ${message.trim()}`]
      : [
          "Align the end state",
          "Carry out the work",
          "Verify the result against the end state",
        ],
    priority: revision?.priority ?? "medium",
    projectName: "default",
  };
}

export const FORCE_ROUTER_ERROR_MESSAGE = "__BUSYBOY_FORCE_ROUTER_ERROR__";
export const FORCE_GATEWAY_402_MESSAGE = "__BUSYBOY_FORCE_GATEWAY_402__";
export const FORCE_WORKER_GATEWAY_402_INTENTION = "__BUSYBOY_FORCE_WORKER_GATEWAY_402__";

export function gatewayInsufficientFundsError(): Error {
  const error = new Error(
    "AI Gateway requires a positive credit balance for all requests (including BYOK requests). Buy AI Gateway Credit at https://vercel.com/dashboard.",
  );
  error.name = "GatewayInternalServerError";
  (error as Error & { statusCode: number; type: string }).statusCode = 402;
  (error as Error & { statusCode: number; type: string }).type = "insufficient_funds";
  return error;
}
export const FORCE_WORKER_ERROR_INTENTION = "__BUSYBOY_FORCE_WORKER_ERROR__";
export const FORCE_SLOW_TASK_INTENTION = "__BUSYBOY_SLOW_TASK__";
export const FORCE_STALL_TASK_INTENTION = "__BUSYBOY_STALL_TASK__";
export const FORCE_STALL_EXHAUST_INTENTION = "__BUSYBOY_STALL_EXHAUST__";
export const FORCE_CLOSED_PR_INTENTION = "__BUSYBOY_CLOSED_PR__";
export const FORCE_STALE_BRANCH_INTENTION = "__BUSYBOY_STALE_BRANCH__";
export const FORCE_STALE_BRANCH_ERROR =
  "Could not check out existing branch busyboy/task-stale: pathspec 'busyboy/task-stale' did not match any file(s) known to git";
export const FORCE_CLOSED_PR_ERROR =
  "PR #59 was closed and cannot be checked. Left the workspace unchanged to avoid duplicating PR #59. GitHub read access is unavailable.";
export const FORCE_SLOW_PLAN_INTENTION = "__BUSYBOY_SLOW_PLAN__";
export const FORCE_PR_RESULT_INTENTION = "__BUSYBOY_PR_RESULT__";
export const FORCE_SCREENSHOT_RESULT_INTENTION = "__BUSYBOY_SCREENSHOT_RESULT__";
export const FORCE_BROWSER_RESULT_INTENTION = "__BUSYBOY_BROWSER_RESULT__";
export const MARKDOWN_CHAT_MESSAGE = "__BUSYBOY_MARKDOWN_CHAT__";
export const LONG_CHAT_MESSAGE = "__BUSYBOY_LONG_CHAT__";
export const LONG_CHAT_REPLY = Array.from(
  { length: 36 },
  (_, index) => `Long reply paragraph ${index + 1}. ${"Read this line carefully. ".repeat(8)}`,
).join("\n\n");
export const MARKDOWN_CHAT_REPLY = [
  "Here is **bold** text and inline `code`.",
  "",
  "- first item",
  "- second item",
  "",
  "```ts",
  "const answer: number = 42;",
  "const veryLongIdentifierNameThatShouldScrollInsideTheBubbleRatherThanOverflowTheViewport = 42;",
  "```",
  "",
  '<script>window.__busyboyXss = true</script>',
].join("\n");

export const mockProvider: AgentProvider = {
  async classify() {
    return { kind: "chat" };
  },

  async decompose({ message, revision, attachments }) {
    void attachments;
    const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
    await assertSharedCreditForCurrentCall();
    getActiveGatewayModelId();
    const visible = message;
    if (visible.includes(FORCE_GATEWAY_402_MESSAGE)) {
      throw gatewayInsufficientFundsError();
    }
    if (visible.includes(FORCE_SLOW_PLAN_INTENTION)) {
      await new Promise((resolve) => setTimeout(resolve, 4_000));
    }
    await recordMockUsage({
      role: "main",
      inputTokens: 140,
      outputTokens: 60,
      costUsd: 0.000152,
    });
    return decomposeGoal(visible, revision);
  },

  async chat({
    message,
    recentMessages,
    attachments,
  }: {
    message: string;
    recentMessages: RecentMessage[];
    attachments?: Array<{ filename: string }>;
  }) {
    void recentMessages;
    const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
    await assertSharedCreditForCurrentCall();
    getActiveGatewayModelId();
    await recordMockUsage({
      role: "main",
      inputTokens: 80,
      outputTokens: 32,
      costUsd: 0.0000832,
    });
    if (attachments?.length) {
      return `I can see ${attachments.map((item) => item.filename).join(", ")}.`;
    }
    return chatReply(message);
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories, taskId, userId }) {
    const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
    await assertSharedCreditForCurrentCall();
    if (intention.includes(FORCE_SLOW_TASK_INTENTION) && stepIndex === 0) {
      const started = Date.now();
      while (Date.now() - started < 8_000) {
        if (taskId && userId) {
          const { touchRunningTask } = await import("../task-watchdog");
          await touchRunningTask(userId, taskId);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    if (
      (intention.includes(FORCE_STALL_TASK_INTENTION) ||
        intention.includes(FORCE_STALL_EXHAUST_INTENTION)) &&
      taskId &&
      userId
    ) {
      const { createScopedDb } = await import("../db/scoped");
      const db = createScopedDb(userId);
      const events = await db.listTaskEvents(taskId);
      const recovered = events.some((event) => event.type === "recovery_attempt");
      const exhaust = intention.includes(FORCE_STALL_EXHAUST_INTENTION);
      if (exhaust || !recovered) {
        await db.updateTask(taskId, { loopPhase: "execute" });
        const started = Date.now();
        const initial = await db.getTask(taskId);
        const startAttempt = initial?.recoveryAttempt ?? 0;
        while (Date.now() - started < 50_000) {
          const current = await db.getTask(taskId);
          if (
            !current ||
            current.status !== "in_progress" ||
            (current.recoveryAttempt ?? 0) > startAttempt
          ) {
            return {
              summary: "Stopped after the run stalled.",
              finding: undefined,
              done: false,
              tokens: 0,
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
      }
    }
    if (intention.includes(FORCE_WORKER_ERROR_INTENTION)) {
      const error = new Error("Forced worker failure: postgres://user:s3cret@localhost:5432/busyboy");
      error.name = "GatewayInternalServerError";
      (error as Error & { statusCode: number }).statusCode = 503;
      throw error;
    }
    if (intention.includes(FORCE_WORKER_GATEWAY_402_INTENTION)) {
      throw gatewayInsufficientFundsError();
    }
    if (intention.includes(FORCE_CLOSED_PR_INTENTION)) {
      throw new Error(FORCE_CLOSED_PR_ERROR);
    }
    if (intention.includes(FORCE_STALE_BRANCH_INTENTION) && taskId && userId) {
      const { createScopedDb } = await import("../db/scoped");
      const db = createScopedDb(userId);
      const events = await db.listTaskEvents(taskId);
      const reset = events.some((event) => event.type === "stale_branch_reset");
      if (!reset) {
        await db.updateTask(taskId, {
          headBranch: "busyboy/task-stale",
          headCommit: "deadbeef",
        });
        throw new Error(FORCE_STALE_BRANCH_ERROR);
      }
    }
    getActiveGatewayModelId();
    const shared = memories.length > 0 ? ` Shared findings: ${memories.join(" | ")}` : "";
    await recordMockUsage({
      role: "worker",
      inputTokens: 28,
      outputTokens: 12,
      costUsd: 0.0000304,
    });
    return {
      summary: `Completed step ${stepIndex + 1}/${totalSteps}: ${step}.${shared}`,
      finding: `Finding from "${step}" toward ${endState}`,
      done: stepIndex + 1 >= totalSteps,
      tokens: 40,
    };
  },

  async compact({ transcript }) {
    const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
    await assertSharedCreditForCurrentCall();
    await recordMockUsage({
      role: "main",
      inputTokens: 64,
      outputTokens: 20,
      costUsd: 0.0000576,
    });
    return `Compact summary: ${transcript.slice(0, 400)}`;
  },
};
