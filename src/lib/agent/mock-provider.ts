import "server-only";

import { matchTaskByRef } from "../task-model";
import { recordMockUsage } from "../usage";
import { containsHangul } from "./language";
import { isCasualChatOnly } from "./phatic";
import { mentionsConnector } from "../connectors/intent";
import { needsWebSearch } from "./web-tools";
import { userTypedConfirmAction } from "./confirm-intent";
import { isTaskStatusQuery } from "./task-status";
import type {
  AgentProvider,
  Classification,
  RecentMessage,
  TaskRevision,
  TaskSummary,
} from "./provider";

const ACTIONABLE =
  /\b(draft|write|create|make|build|plan|research|organize|prepare|generate|compile|summarize|schedule|implement|design|list|checklist|todo|to-do)\b|만들어|작성해|정리해|계획해|조사해|찾아줘|해줘|해주세요|해줄래|부탁|리스트|목록|체크리스트|준비해|짜줘|뽑아/i;

const GREETING_OR_CASUAL =
  /^(안녕|하이|ㅎㅇ|반가워|뭐해|누구|고마워|감사|ㅋㅋ|ㅎㅎ|잘\s*지내|hi|hello|hey|thanks|thank you|yo|sup|how are|what's up|whats up|good morning|good night)\b|[?？]$|뭐해|누구야|뭐야/i;

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "to",
  "for",
  "and",
  "or",
  "of",
  "on",
  "in",
  "it",
  "this",
  "that",
  "please",
  "just",
  "with",
  "from",
  "task",
  "goal",
]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

function overlapScore(message: string, task: TaskSummary): number {
  const haystack = `${task.intention} ${task.endState}`.toLowerCase();
  return tokens(message).filter((token) => haystack.includes(token)).length;
}

function bestTaskMatch(message: string, tasks: TaskSummary[]): TaskSummary | null {
  let best: TaskSummary | null = null;
  let bestScore = 0;
  for (const task of tasks) {
    const score = overlapScore(message, task);
    if (score > bestScore) {
      best = task;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

function confirmActionOf(
  message: string,
): "approve" | "edit" | "hold" | null {
  return userTypedConfirmAction(message);
}

function isBareEditRequest(message: string): boolean {
  const trimmed = message.trim();
  if (/^(수정|수정해|바꿔줘)$/.test(trimmed)) return true;
  return (
    /^(edit|change|revise|수정|바꿔|고쳐)\b/.test(trimmed.toLowerCase()) &&
    trimmed.split(/\s+/).length <= 3
  );
}

function isRevisionRequest(message: string): boolean {
  return /바꿔|수정|고쳐|말고|빼고|revise|instead|change|update|make it|이메일만|email[- ]only|carry-on/i.test(
    message,
  );
}

function isSupplement(message: string): boolean {
  return /^(also|add |plus |note |and |more |그리고 |추가로 |참고로 )/i.test(
    message.trim(),
  );
}

function classifyHeuristic(input: {
  message: string;
  activeTasks: TaskSummary[];
  awaiting: TaskSummary[];
  editingTasks: TaskSummary[];
  otherTasks: TaskSummary[];
}): Classification {
  const { message, activeTasks, awaiting, editingTasks, otherTasks } = input;
  const trimmed = message.trim();
  const text = trimmed.toLowerCase();
  const confirmPool = [...awaiting, ...editingTasks];
  const knownTasks = [...activeTasks, ...confirmPool, ...otherTasks];

  if (isCasualChatOnly(trimmed) && confirmPool.length === 0) {
    return { kind: "chat" };
  }
  if (mentionsConnector(trimmed) && confirmPool.length === 0) {
    return { kind: "chat" };
  }
  if (isTaskStatusQuery(trimmed)) {
    return {
      kind: "task_status",
      targetTaskId:
        matchTaskByRef(trimmed, knownTasks)?.id ?? bestTaskMatch(trimmed, knownTasks)?.id,
    };
  }
  if (needsWebSearch(trimmed) && confirmPool.length === 0) {
    return { kind: "chat" };
  }
  const referenced = matchTaskByRef(trimmed, [
    ...activeTasks,
    ...awaiting,
    ...editingTasks,
  ]);
  const matchedConfirm = referenced ?? bestTaskMatch(trimmed, confirmPool);
  const confirmAction = confirmActionOf(trimmed);

  if (confirmAction && (confirmPool.length > 0 || matchedConfirm)) {
    if (confirmAction === "edit" && !isBareEditRequest(trimmed) && isRevisionRequest(trimmed)) {
      return {
        kind: "revise_task",
        targetTaskId: matchedConfirm?.id ?? editingTasks[0]?.id ?? awaiting[0]?.id,
      };
    }
    return {
      kind: "confirm_response",
      confirmAction,
      targetTaskId: matchedConfirm?.id,
    };
  }

  if (editingTasks.length > 0 && !GREETING_OR_CASUAL.test(trimmed) && !GREETING_OR_CASUAL.test(text)) {
    const matchedEdit = referenced ?? bestTaskMatch(trimmed, editingTasks) ?? editingTasks[0];
    return { kind: "revise_task", targetTaskId: matchedEdit?.id };
  }

  if (isRevisionRequest(trimmed) && (awaiting.length > 0 || editingTasks.length > 0)) {
    const matched = referenced ?? bestTaskMatch(trimmed, [...editingTasks, ...awaiting]);
    return {
      kind: "revise_task",
      targetTaskId: matched?.id ?? editingTasks[0]?.id ?? awaiting[0]?.id,
    };
  }

  if ((activeTasks.length > 0 || awaiting.length > 0 || editingTasks.length > 0) && isSupplement(trimmed)) {
    const matched =
      referenced ?? bestTaskMatch(trimmed, [...activeTasks, ...awaiting, ...editingTasks]);
    return { kind: "supplement_active_task", targetTaskId: matched?.id };
  }

  if (referenced && (activeTasks.length > 0 || awaiting.length > 0 || editingTasks.length > 0)) {
    if (confirmAction) {
      return {
        kind: "confirm_response",
        confirmAction,
        targetTaskId: referenced.id,
      };
    }
    return { kind: "supplement_active_task", targetTaskId: referenced.id };
  }

  if (ACTIONABLE.test(trimmed)) {
    return { kind: "new_task" };
  }

  return { kind: "chat" };
}

function chatReply(message: string): string {
  if (message.includes(MARKDOWN_CHAT_MESSAGE)) {
    return MARKDOWN_CHAT_REPLY;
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
export const FORCE_WORKER_ERROR_INTENTION = "__BUSYBOY_FORCE_WORKER_ERROR__";
export const FORCE_SLOW_TASK_INTENTION = "__BUSYBOY_SLOW_TASK__";
export const FORCE_SLOW_PLAN_INTENTION = "__BUSYBOY_SLOW_PLAN__";
export const FORCE_PR_RESULT_INTENTION = "__BUSYBOY_PR_RESULT__";
export const FORCE_SCREENSHOT_RESULT_INTENTION = "__BUSYBOY_SCREENSHOT_RESULT__";
export const MARKDOWN_CHAT_MESSAGE = "__BUSYBOY_MARKDOWN_CHAT__";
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
  async classify({ message, activeTasks, awaiting, editingTasks, otherTasks = [], attachments }) {
    void attachments;
    const visible = message;
    if (visible.trim() === FORCE_ROUTER_ERROR_MESSAGE) {
      const error = new Error(
        "Forced router failure: gateway auth missing Bearer test-secret-token sk-testsecretvalue",
      );
      error.name = "GatewayAuthenticationError";
      (error as Error & { statusCode: number }).statusCode = 401;
      throw error;
    }
    await recordMockUsage({
      role: "main",
      inputTokens: 96,
      outputTokens: 24,
      costUsd: 0.0000864,
    });
    return classifyHeuristic({
      message: visible,
      activeTasks,
      awaiting,
      editingTasks,
      otherTasks,
    });
  },

  async decompose({ message, revision, attachments }) {
    void attachments;
    const visible = message;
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
    await recordMockUsage({
      role: "main",
      inputTokens: 80,
      outputTokens: 32,
      costUsd: 0.0000832,
    });
    if (attachments?.length) {
      return `I can see ${attachments.map((item) => item.filename).join(", ")}.`;
    }
    if (needsWebSearch(message)) {
      return "The latest Next.js documentation is on the Next.js site. Source: [Next.js Docs](https://nextjs.org/docs)";
    }
    return chatReply(message);
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories }) {
    if (intention.includes(FORCE_SLOW_TASK_INTENTION) && stepIndex === 0) {
      await new Promise((resolve) => setTimeout(resolve, 8_000));
    }
    if (intention.includes(FORCE_WORKER_ERROR_INTENTION)) {
      const error = new Error("Forced worker failure: postgres://user:s3cret@localhost:5432/busyboy");
      error.name = "GatewayInternalServerError";
      (error as Error & { statusCode: number }).statusCode = 503;
      throw error;
    }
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
    await recordMockUsage({
      role: "main",
      inputTokens: 64,
      outputTokens: 20,
      costUsd: 0.0000576,
    });
    return `Compact summary: ${transcript.slice(0, 400)}`;
  },
};
