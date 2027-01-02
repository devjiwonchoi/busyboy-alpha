import { normalizeStatus, taskTitle } from "@/lib/task-model";
import { parseGithubPullUrl } from "@/lib/task-result";

export const CODING_PR_STATES = ["open", "merged", "closed", "canceled"] as const;

export type CodingPrState = (typeof CODING_PR_STATES)[number];

export type TaskCodingSession = {
  id: string;
  text: string;
  prUrl: string;
  prState: CodingPrState;
};

export type CodingSessionTask = {
  id: string;
  status: string;
  shortTitle?: string | null;
  intention?: string | null;
  endState?: string | null;
  prUrl?: string | null;
  prState?: string | null;
  codingSessions?: TaskCodingSession[] | null;
};

export const CODING_PR_STATE_LABELS: Record<CodingPrState, string> = {
  open: "Open",
  merged: "Merged",
  closed: "Closed",
  canceled: "Canceled",
};

function asCodingPrState(value: string | null | undefined): CodingPrState {
  const state = value?.trim();
  if (state === "merged" || state === "closed" || state === "canceled") return state;
  return "open";
}

export function codingSessionPrState(
  task: { status: string; prState?: string | null },
  parentCanceled = false,
): CodingPrState {
  const state = asCodingPrState(task.prState);
  const canceled = parentCanceled || normalizeStatus(task.status) === "canceled";
  if (canceled && state === "open") return "canceled";
  return state;
}

function sessionTitle(task: CodingSessionTask): string {
  return task.shortTitle?.trim() || taskTitle(task);
}

function storedSessions(task: CodingSessionTask, parentCanceled: boolean): TaskCodingSession[] {
  return (task.codingSessions ?? []).flatMap((session) => {
    const link = parseGithubPullUrl(session.prUrl);
    if (!link || !session.text.trim()) return [];
    return [
      {
        id: session.id,
        text: session.text.trim(),
        prUrl: link.url,
        prState: codingSessionPrState(
          { status: task.status, prState: session.prState },
          parentCanceled,
        ),
      },
    ];
  });
}

function fallbackSession(task: CodingSessionTask, parentCanceled: boolean): TaskCodingSession | null {
  const link = parseGithubPullUrl(task.prUrl);
  if (!link) return null;
  return {
    id: task.id,
    text: sessionTitle(task),
    prUrl: link.url,
    prState: codingSessionPrState(task, parentCanceled),
  };
}

export function codingSessionsForTask(
  task: CodingSessionTask,
  children: CodingSessionTask[] = [],
): TaskCodingSession[] {
  const parentCanceled = normalizeStatus(task.status) === "canceled";
  const own = storedSessions(task, parentCanceled);
  const sessions = own.length > 0 ? own : [fallbackSession(task, parentCanceled)].filter(
    (session): session is TaskCodingSession => session !== null,
  );
  const seen = new Set(sessions.map((session) => session.prUrl));
  for (const child of children) {
    const childSessions = storedSessions(child, parentCanceled);
    const next = childSessions.length > 0 ? childSessions : [fallbackSession(child, parentCanceled)];
    for (const session of next) {
      if (!session || seen.has(session.prUrl)) continue;
      seen.add(session.prUrl);
      sessions.push(session);
    }
  }
  return sessions;
}

export function codingSessionsFinished(task: {
  status: string;
  prUrl?: string | null;
  prState?: string | null;
  codingSessions?: TaskCodingSession[] | null;
}): boolean {
  if (normalizeStatus(task.status) === "canceled") return true;
  const sessions = codingSessionsForTask({
    id: "task",
    status: task.status,
    prUrl: task.prUrl,
    prState: task.prState,
    codingSessions: task.codingSessions,
  });
  return sessions.every((session) => session.prState !== "open");
}
