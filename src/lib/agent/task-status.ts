import "server-only";

import { resolveGithubReadToken } from "../github-app";
import { readPullRequestStatus } from "../github-pr-status";
import {
  STATUS_LABELS,
  isClosedStatus,
  matchTaskByRef,
  normalizeStatus,
  taskTitle,
} from "../task-model";
import { parseGithubPullUrl, type PrState } from "../task-result";
import { containsHangul } from "./language";

const STATUS_QUERY_MAX_CHARS = 500;
const STATUS_WORD = /\b(?:status|progress)\b/i;
const STATUS_KO = /(?:태스크|작업)\s*현황|진행\s*상황|머지됐|병합됐|머지\s*됐/;
const QUESTION_WORD = /\b(?:is|was|has|did)\b/i;
const PULL_REQUEST = /\b(?:pr|pull request)\b/i;
const PR_STATE = /\b(?:open|merge|merged|closed)\b/i;

const KO_STATUS = {
  needs_you: "확인 대기",
  in_progress: "진행 중",
  ready_for_review: "리뷰 준비됨",
  todo: "할 일",
  done: "작업 완료",
  canceled: "취소됨",
} as const;

const PR_COPY: Record<Exclude<PrState, "none">, [string, string]> = {
  open: ["PR is open.", "PR이 열려 있어요."],
  merged: ["PR was merged.", "PR이 머지됐어요."],
  closed: ["PR was closed without merging.", "PR이 머지되지 않고 닫혔어요."],
  unknown: [
    "Couldn’t verify the PR status on GitHub.",
    "GitHub에서 PR 상태를 확인하지 못했어요.",
  ],
};

type FetchFn = typeof fetch;

type StatusTask = {
  id: string;
  refNumber: number;
  intention: string;
  status: string;
};

type StatusHistoryRow = {
  role: string;
  kind: string;
  content?: string;
  taskId: string | null;
  payload?: Record<string, unknown> | null;
};

export function isTaskStatusQuery(message: string): boolean {
  const text = message.trim();
  if (!text || text.length > STATUS_QUERY_MAX_CHARS) return false;
  if (STATUS_WORD.test(text) || STATUS_KO.test(text)) return true;
  const questionAt = text.search(QUESTION_WORD);
  if (questionAt < 0) return false;
  const afterQuestion = text.slice(questionAt);
  const pullAt = afterQuestion.search(PULL_REQUEST);
  if (pullAt < 0) return false;
  return PR_STATE.test(afterQuestion.slice(pullAt));
}

function timedFetch(fetchFn: FetchFn): FetchFn {
  return (url, init) =>
    fetchFn(url, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(5000),
      cache: "no-store",
      redirect: "error",
    });
}

function prUrlFromHistory(history: StatusHistoryRow[], taskId: string): string | null {
  let latest: string | null = null;
  for (const row of history) {
    if (row.role !== "assistant" || row.taskId !== taskId) continue;
    const payloadUrl =
      typeof row.payload?.prUrl === "string"
        ? row.payload.prUrl
        : typeof (row.payload?.structured as { prUrl?: unknown } | undefined)?.prUrl ===
            "string"
          ? ((row.payload?.structured as { prUrl: string }).prUrl)
          : null;
    const parsedPayload = parseGithubPullUrl(payloadUrl);
    if (parsedPayload) {
      latest = parsedPayload.url;
      continue;
    }
    const fromContent = row.content?.match(
      /https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[1-9][0-9]*/,
    )?.[0];
    const parsedContent = parseGithubPullUrl(fromContent);
    if (parsedContent) latest = parsedContent.url;
  }
  return latest;
}

async function livePrState(input: {
  userId: string;
  prUrl: string;
  fetchFn: FetchFn;
}): Promise<Exclude<PrState, "none">> {
  const first = await readPullRequestStatus({
    prUrl: input.prUrl,
    fetchFn: input.fetchFn,
  });
  if (first.prState !== "unknown" && first.prState !== "none") {
    return first.prState;
  }
  const parsed = parseGithubPullUrl(input.prUrl);
  if (!parsed) return "unknown";
  const token = await resolveGithubReadToken({
    userId: input.userId,
    owner: parsed.owner,
    repo: parsed.repo,
    fetchFn: input.fetchFn,
  });
  if (!token) return "unknown";
  const second = await readPullRequestStatus({
    prUrl: input.prUrl,
    token,
    fetchFn: input.fetchFn,
  });
  if (second.prState === "none") return "unknown";
  return second.prState;
}

export function tasksForStatusReply(
  tasks: StatusTask[],
  targetTaskId?: string | null,
): StatusTask[] {
  if (targetTaskId) {
    const match = tasks.find((task) => task.id === targetTaskId);
    return match ? [match] : [];
  }
  const unfinished = tasks.filter(
    (task) => !isClosedStatus(normalizeStatus(task.status)),
  );
  if (unfinished.length > 0) return unfinished.slice(0, 8);
  return tasks.slice(0, 8);
}

export async function taskStatusReply(input: {
  userId: string;
  message: string;
  tasks: StatusTask[];
  history: StatusHistoryRow[];
  targetTaskId?: string | null;
  fetchFn?: FetchFn;
}): Promise<string> {
  const korean = containsHangul(input.message);
  const mentioned = matchTaskByRef(input.message, input.tasks);
  const targetTaskId = input.targetTaskId ?? mentioned?.id ?? null;
  const overview = !targetTaskId;
  const tasks = tasksForStatusReply(input.tasks, targetTaskId);
  if (!tasks.length) {
    if (overview) {
      return korean ? "아직 등록된 작업이 없어요." : "There are no tasks yet.";
    }
    return korean
      ? "요청하신 작업을 찾지 못했어요."
      : "I couldn’t find the requested task.";
  }

  const fetchFn = timedFetch(input.fetchFn ?? fetch);
  const labels = korean ? KO_STATUS : STATUS_LABELS;
  const lines = await Promise.all(
    tasks.map(async (task) => {
      const status = `#${task.refNumber} ${taskTitle(task)} — ${labels[normalizeStatus(task.status)]}`;
      const prUrl = prUrlFromHistory(input.history, task.id);
      if (!prUrl) return status;
      const state = await livePrState({
        userId: input.userId,
        prUrl,
        fetchFn,
      });
      return `${status} · ${PR_COPY[state][korean ? 1 : 0]}\n${prUrl}`;
    }),
  );
  return overview
    ? `${korean ? "최근 작업 현황이에요." : "Here are your recent tasks."}\n\n${lines.join("\n\n")}`
    : lines.join("\n\n");
}
