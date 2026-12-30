import "server-only";

import { fetchGithubPullRequestState, parseGithubPullRequest } from "../github-app";
import { STATUS_LABELS, normalizeStatus, taskTitle } from "../task-model";

const koStatus = {
  needs_you: "확인 대기",
  in_progress: "진행 중",
  todo: "할 일",
  done: "작업 완료",
  canceled: "취소됨",
};

const prCopy = {
  open: ["PR is open.", "PR이 열려 있어요."],
  merged: ["PR was merged.", "PR이 머지됐어요."],
  closed: ["PR was closed without merging.", "PR이 머지되지 않고 닫혔어요."],
  unknown: ["Couldn’t verify the PR status on GitHub.", "GitHub에서 PR 상태를 확인하지 못했어요."],
};

export async function taskStatusReply(input: {
  userId: string;
  tasks: Array<{ id: string; refNumber: number; intention: string; status: string }>;
  history: Array<{
    role: string;
    kind: string;
    taskId: string | null;
    payload?: Record<string, unknown> | null;
  }>;
  korean: boolean;
  overview: boolean;
}) {
  const { tasks, history, userId, korean, overview } = input;
  if (!tasks.length) {
    if (overview) return korean ? "아직 등록된 작업이 없어요." : "There are no tasks yet.";
    return korean ? "요청하신 작업을 찾지 못했어요." : "I couldn’t find the requested task.";
  }
  const latestResults = new Map<string, unknown>();
  for (const row of history) {
    if (row.role === "assistant" && row.taskId &&
        (row.kind === "result" || (row.kind === "error" && row.payload && "prUrl" in row.payload))) {
      latestResults.set(row.taskId, row.payload?.prUrl);
    }
  }
  const labels = korean ? koStatus : STATUS_LABELS;
  const lines = await Promise.all(tasks.map(async (task) => {
    const status = `#${task.refNumber} ${taskTitle(task)} — ${labels[normalizeStatus(task.status)]}`;
    const pr = parseGithubPullRequest(latestResults.get(task.id));
    if (!pr) return status;
    const state = await fetchGithubPullRequestState(userId, pr);
    return `${status} · ${prCopy[state][korean ? 1 : 0]}\n${pr.url}`;
  }));
  return overview
    ? `${korean ? "최근 작업 현황이에요." : "Here are your recent tasks."}\n\n${lines.join("\n\n")}`
    : lines.join("\n\n");
}
