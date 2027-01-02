import "server-only";

import {
  FORCE_GATEWAY_402_MESSAGE,
  FORCE_ROUTER_ERROR_MESSAGE,
  LONG_CHAT_MESSAGE,
  LONG_CHAT_REPLY,
  MARKDOWN_CHAT_MESSAGE,
  MARKDOWN_CHAT_REPLY,
  gatewayInsufficientFundsError,
} from "./mock-provider";
import { recordMockUsage } from "../usage";
import { getActiveGatewayModelId } from "./model-context";
import type { MainToolContext } from "./main-tools";
import { containsHangul } from "./language";

type ExecutableTool = {
  execute?: (...args: never[]) => unknown;
};

function bestTaskMatch<T extends { intention: string; status: string }>(
  tasks: T[],
  message: string,
  preferredStatuses?: string[],
): T | undefined {
  const lowered = message.toLowerCase();
  const preferred = preferredStatuses
    ? tasks.filter((task) => preferredStatuses.includes(task.status))
    : [];
  const active = tasks.filter((task) =>
    ["needs_you", "in_progress", "todo", "ready_for_review", "failed"].includes(task.status),
  );
  const pool = preferred.length > 0 ? preferred : active.length > 0 ? active : tasks;
  let best: T | undefined;
  let bestScore = 0;
  for (const task of pool) {
    const score = task.intention
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token.length >= 4 && lowered.includes(token)).length;
    if (score > bestScore) {
      best = task;
      bestScore = score;
    }
  }
  return best ?? pool.at(-1);
}

function chatReply(message: string, attachments: MainToolContext["attachments"]) {
  if (message.includes(MARKDOWN_CHAT_MESSAGE)) return MARKDOWN_CHAT_REPLY;
  if (message.includes(LONG_CHAT_MESSAGE)) return LONG_CHAT_REPLY;
  if (attachments.length > 0) {
    return `I can see ${attachments.map((item) => item.filename).join(", ")}.`;
  }
  if (containsHangul(message)) {
    return "안녕하세요. 궁금한 점이 있으면 물어봐 주세요. 할 일이 있으면 목표를 알려 주세요.";
  }
  return "Hey, I'm here. Ask me anything, or send a goal and I'll turn it into work.";
}

async function callTool(
  tools: Record<string, ExecutableTool>,
  name: string,
  args: Record<string, unknown>,
) {
  const selected = tools[name];
  if (!selected?.execute) {
    throw new Error(`Mock model chose missing tool ${name}`);
  }
  return selected.execute(args as never, { toolCallId: "mock", messages: [] } as never);
}

function clockDateFromSystem(system?: string): string | null {
  const match = system?.match(/Current date and time:\s*(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

function citeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hash === "#1" || /^#\d+$/.test(parsed.hash)) parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

function citedSearchReply(url: string | undefined, message: string): string {
  if (!url) return "Web search returned no results";
  const href = citeUrl(url);
  if (containsHangul(message)) {
    return `최신 Next.js 문서는 [Next.js 문서](${href})에 있습니다.`;
  }
  return `The latest Next.js documentation is on the [Next.js docs](${href}).`;
}

function mockNeedsPublicWeb(message: string): boolean {
  if (/\bmerge\b/i.test(message) && /github\.com\/.+\/pull\/\d+/i.test(message)) {
    return false;
  }
  return /\b(search|latest|look up|today|news)\b|검색|최신|오늘|뉴스/i.test(message);
}

export async function runMockMainModel(input: {
  message: string;
  tools: Record<string, ExecutableTool>;
  ctx: MainToolContext;
  phase?: "web" | "private";
  system?: string;
}): Promise<string> {
  const message = input.message.trim();
  const clockDate = clockDateFromSystem(input.system);
  const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
  await assertSharedCreditForCurrentCall();
  getActiveGatewayModelId();
  if (input.phase !== "web") {
    await recordMockUsage({
      role: "main",
      inputTokens: 80,
      outputTokens: 32,
      costUsd: 0.0000832,
    });
  }
  if (input.phase === "web") {
    if (mockNeedsPublicWeb(message)) {
      await callTool(input.tools, "web_search", {
        query: message.slice(0, 128),
        ...(clockDate && /\b(today|news|latest)\b|오늘|뉴스|최신/i.test(message)
          ? { after: clockDate }
          : {}),
      });
    }
    return "";
  }
  if (/\b(what(?:'s| is) today'?s date|today'?s date)\b|오늘 날짜|지금 날짜/i.test(message)) {
    return clockDate
      ? `Today is ${clockDate}.`
      : "I don't know today's date.";
  }
  if (message === FORCE_ROUTER_ERROR_MESSAGE) {
    const error = new Error(
      "Forced router failure: gateway auth missing Bearer test-secret-token sk-testsecretvalue",
    );
    error.name = "GatewayAuthenticationError";
    (error as Error & { statusCode: number }).statusCode = 401;
    throw error;
  }
  if (message.includes(FORCE_GATEWAY_402_MESSAGE)) {
    throw gatewayInsufficientFundsError();
  }

  if (message.includes(MARKDOWN_CHAT_MESSAGE) || input.ctx.attachments.length > 0) {
    if (
      input.ctx.attachments.length > 0 &&
      /\b(draft|write|create|make|build|plan)\b|만들어|작성해/i.test(message)
    ) {
      const started = (await callTool(input.tools, "start_task", { goal: message })) as {
        error?: string;
        refNumber?: number;
        pendingApproval?: boolean;
      };
      if (started?.error) return started.error;
      if (started?.pendingApproval) {
        return `Approve the confirmation card to start task #${started.refNumber ?? ""}.`.trim();
      }
      return `Started task #${started.refNumber ?? ""}.`.trim();
    }
    return chatReply(message, input.ctx.attachments);
  }

  const projectStart = message.match(
    /(?:start a project:\s*|프로젝트[:\s]+)(.+)/i,
  );
  if (projectStart?.[1] || /^start a project\b/i.test(message)) {
    const name = (projectStart?.[1] ?? message).replace(/[.?!]+$/g, "").trim();
    const { mockProjectRoadmap } = await import("./project-roadmap");
    const roadmap = mockProjectRoadmap(name.slice(0, 80), null, message);
    const started = (await callTool(input.tools, "start_project", {
      name: name.slice(0, 80),
      goal: roadmap.goal,
      completionCriterion: roadmap.completionCriterion,
      milestones: roadmap.milestones.map((milestone) => ({
        ...milestone,
        tasks: milestone.tasks.map((task) => ({
          ...task,
          dependsOn: task.dependsOn ?? null,
        })),
      })),
    })) as { error?: string; name?: string; pendingApproval?: boolean };
    if (started?.error) return started.error;
    if (started?.pendingApproval) {
      return `Approve the ${started.name ?? name} roadmap to start the project.`;
    }
    return `Started the ${started.name ?? name} project.`;
  }

  if (/\bhand(?:\s|-)?off\b/i.test(message)) {
    const parsed = message.match(/\bfrom\s+(.+?)\s+to\s+(.+?)(?:[.?!]|$)/i);
    const handed = (await callTool(input.tools, "handoff_to_project", {
      fromProject: parsed?.[1]?.trim() || "unknown",
      toProject: parsed?.[2]?.trim() || "unknown",
    })) as { error?: string };
    if (handed?.error) return handed.error;
    return "Handed context to the other project agent.";
  }

  if (/\bmerge\b/i.test(message) && /github\.com\/.+\/pull\/\d+/i.test(message)) {
    const prUrl = message.match(/https?:\/\/github\.com\/[^\s]+\/pull\/\d+/i)?.[0];
    const queued = (await callTool(input.tools, "merge_to_main", {
      prUrl: prUrl ?? "https://github.com/devjiwonchoi/busyboy-alpha/pull/1",
    })) as { error?: string };
    if (queued?.error) return queued.error;
    return "Approve the merge card to continue.";
  }

  const pendingConnectors = await (
    await import("../db/scoped")
  )
    .createScopedDb(input.ctx.userId)
    .listPendingConnectorActions();
  if (pendingConnectors.length > 0 && /\b(approve|hold|승인|보류)\b/i.test(message)) {
    const { CONNECTOR_CONFIRM_CLARIFY } = await import("../connectors/chat");
    const holdId = message.match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
    )?.[0];
    if (/\bhold\b|보류/i.test(message) && holdId) {
      const { applyConnectorActionDecision } = await import("../connectors/actions");
      await applyConnectorActionDecision({
        userId: input.ctx.userId,
        actionId: holdId,
        decision: "hold",
        inReplyTo: input.ctx.messageId,
      });
      return "Held the connector write.";
    }
    return CONNECTOR_CONFIRM_CLARIFY;
  }

  if (/\b(notion|slack)\b|노션|슬랙/i.test(message)) {
    await callTool(input.tools, "connectors_status", {});
    if (/\b(post|send|write|create|edit|update)\b|올려|보내|작성/i.test(message)) {
      if (/\bslack\b|슬랙/i.test(message)) {
        if (!input.tools.slack_send_message) {
          return "Slack is not connected.";
        }
        const slack = message.match(
          /(?:post|send|write).{0,40}slack(?:\s+(?:to|in|#)?\s*([#\w-]+))?\s*[:\-]?\s*(.+)$/i,
        );
        const queued = (await callTool(input.tools, "slack_send_message", {
          channel: slack?.[1]?.replace(/^#/, "") || "general",
          text: slack?.[2]?.trim() || message,
        })) as { error?: string; summary?: string };
        if (queued?.error) return queued.error;
        return "Approve the Slack card to continue.";
      }
      if (!input.tools.notion_create_page) {
        return "Notion is not connected.";
      }
      const queued = (await callTool(input.tools, "notion_create_page", {
        title: message.slice(0, 80),
        content: message,
      })) as { error?: string; summary?: string };
      if (queued?.error) return queued.error;
      return "Approve the Notion card to continue.";
    }
    if (/\bslack\b|슬랙/i.test(message)) {
      if (!input.tools.slack_search) {
        return "Slack is not connected.";
      }
      const read = await callTool(input.tools, "slack_search", { query: message });
      return typeof read === "string" ? read : JSON.stringify(read);
    }
    if (!input.tools.notion_search) {
      return "Notion is not connected.";
    }
    const read = await callTool(input.tools, "notion_search", { query: message });
    return typeof read === "string" ? read : JSON.stringify(read);
  }

  if (/\breadme\b|repository|repo\b/i.test(message)) {
    const file = (await callTool(input.tools, "read_repo_file", {
      path: "README.md",
    })) as { error?: string; path?: string; content?: string };
    if (file?.error) return file.error;
    return `I read ${file.path ?? "README.md"}. ${file.content ?? ""}`.trim();
  }

  if (/\b(status|progress)\b|태스크 현황|진행 상황/i.test(message)) {
    const ref = message.match(/#(\d+)/)?.[1];
    const status = (await callTool(input.tools, "task_status", {
      refNumber: ref ? Number(ref) : undefined,
    })) as { error?: string; reply?: string };
    if (status?.error) return status.error;
    return status.reply ?? "No tasks yet.";
  }

  if (mockNeedsPublicWeb(message)) {
    if (input.tools.web_search) {
      const search = (await callTool(input.tools, "web_search", {
        query: message.slice(0, 128),
      })) as { error?: string; results?: Array<{ title: string; url: string }> };
      if (search?.error) return search.error;
      const source = search.results?.[0];
      return citedSearchReply(source?.url, message);
    }
    const source = input.ctx.sources[0];
    return citedSearchReply(source?.url, message);
  }

  if (/^(make|change|revise|edit)\b/i.test(message)) {
    const tasks = await (await import("../db/scoped")).createScopedDb(input.ctx.userId).listTasks();
    const matched = bestTaskMatch(tasks, message);
    if (matched) {
      const revised = (await callTool(input.tools, "revise_task", {
        taskId: matched.id,
        change: message,
      })) as { error?: string; endState?: string };
      if (revised?.error) return revised.error;
      return revised.endState
        ? `Updated the work. ${revised.endState}`
        : "Updated the work.";
    }
  }

  if (/^(also|add |plus |그리고 |추가로 )/i.test(message) || /\balso add\b/i.test(message)) {
    const tasks = await (await import("../db/scoped")).createScopedDb(input.ctx.userId).listTasks();
    const matched = bestTaskMatch(tasks, message);
    const supplemented = (await callTool(input.tools, "supplement_task", {
      taskId: matched?.id,
      detail: message,
    })) as { error?: string; intention?: string };
    if (supplemented?.error) return supplemented.error;
    return `Added that detail to “${supplemented.intention ?? "the task"}”.`;
  }

  if (/^(hold|보류)\b/i.test(message) || /\bhold the\b/i.test(message)) {
    const tasks = await (await import("../db/scoped")).createScopedDb(input.ctx.userId).listTasks();
    const matched = bestTaskMatch(tasks, message, ["in_progress", "needs_you", "failed"]);
    const held = (await callTool(input.tools, "hold_task", {
      taskId: matched?.id,
    })) as { error?: string };
    if (held?.error) return held.error;
    return "Held. The task will wait until you resume it.";
  }

  if (
    /\b(draft|write|create|make|build|plan|research|organize|prepare|generate|implement|design)\b|만들어|작성해|정리해|계획해|조사해|해줘|해주세요/i.test(
      message,
    )
  ) {
    const started = (await callTool(input.tools, "start_task", { goal: message })) as {
      error?: string;
      refNumber?: number;
      endState?: string;
      pendingApproval?: boolean;
    };
    if (started?.error) return started.error;
    if (started?.pendingApproval) {
      return `Approve the confirmation card to start task #${started.refNumber ?? ""}.`.trim();
    }
    return started.endState
      ? `Started the work. ${started.endState}`
      : "Started the work.";
  }

  if (/should have asked|왜 이렇게|물어봤어야/i.test(message)) {
    await callTool(input.tools, "write_memory", {
      content: message,
      scope: "global",
    });
    return containsHangul(message)
      ? "다음부터 그렇게 하지 않도록 기억해 둘게요."
      : "I saved that lesson so I do not repeat it.";
  }

  return chatReply(message, input.ctx.attachments);
}
