import "server-only";

import { createScopedDb } from "@/lib/db/scoped";
import { resolveGithubReadToken } from "@/lib/github-app";
import { readPullRequestStatus } from "@/lib/github-pr-status";
import {
  fallbackShortTitle,
  normalizeShortTitle,
  shouldRefreshShortTitle,
} from "@/lib/short-title";
import { completeTaskAndFanOut } from "@/lib/task-updates";
import { parseGithubPullUrl, type PrState } from "@/lib/task-result";
import {
  classifyListTask,
  extraNeedsYouRows,
  isClosedPrState,
  needsYouRowsFromTasks,
  sortNeedsYouRows,
  type EnrichedListTask,
  type NeedsYouRow,
} from "@/lib/tasks-list-data";
import { isClosedStatus, normalizeStatus } from "@/lib/task-model";

type SyncTask = {
  id: string;
  refNumber?: number | null;
  intention: string;
  endState: string;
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

async function livePrState(userId: string, prUrl: string): Promise<PrState> {
  const first = await readPullRequestStatus({ prUrl });
  if (first.prState !== "unknown" && first.prState !== "none") {
    return first.prState;
  }
  const parsed = parseGithubPullUrl(prUrl);
  if (!parsed) return "unknown";
  const token = await resolveGithubReadToken({
    userId,
    owner: parsed.owner,
    repo: parsed.repo,
  });
  if (!token) return first.prState;
  const second = await readPullRequestStatus({ prUrl, token });
  return second.prState;
}

export async function syncTasksForList(userId: string): Promise<{
  tasks: EnrichedListTask[];
  needsYou: NeedsYouRow[];
}> {
  const db = createScopedDb(userId);
  const { reconcileActionCards } = await import("@/lib/task-lifecycle");
  await reconcileActionCards(userId);
  const [listed, messages, plans, projects] = await Promise.all([
    db.listTasks(),
    db.listMainMessages(),
    db.listAwaitingProjectPlans(),
    db.listListedProjects(),
  ]);

  const synced: SyncTask[] = [];
  for (const task of listed) {
    let next: SyncTask = { ...task };
    const storedTitle = task.shortTitle?.trim() ?? "";
    if (!storedTitle || shouldRefreshShortTitle(storedTitle, task)) {
      const shortTitle = fallbackShortTitle(task);
      await db.updateTask(task.id, { shortTitle });
      next = { ...next, shortTitle };
    } else {
      next = {
        ...next,
        shortTitle: normalizeShortTitle(storedTitle, task),
      };
    }

    const status = normalizeStatus(task.status);
    if (task.prUrl && !isClosedStatus(status)) {
      const shouldCheck =
        status === "ready_for_review" ||
        status === "needs_you" ||
        !task.prState ||
        task.prState === "unknown" ||
        task.prState === "open";
      if (shouldCheck) {
        try {
          const prState = await livePrState(userId, task.prUrl);
          if (prState !== "unknown" && prState !== task.prState) {
            await db.updateTask(task.id, { prState });
            next = { ...next, prState };
          } else if (prState !== "unknown") {
            next = { ...next, prState };
          }
          if (prState === "merged" && !isClosedStatus(normalizeStatus(next.status))) {
            await completeTaskAndFanOut(userId, task.id, task.result ?? "The pull request merged.", {
              allowUnmergedPr: true,
            });
            next = { ...next, status: "done", prState };
          } else if (
            prState === "closed" &&
            !isClosedStatus(normalizeStatus(next.status))
          ) {
            await db.updateTask(task.id, {
              status: "canceled",
              prState,
            });
            const { scheduleTaskRetro } = await import("@/lib/retros");
            scheduleTaskRetro({ userId, taskId: task.id, outcome: "closed" });
            next = { ...next, status: "canceled", prState };
          }
        } catch (error) {
          console.error("[busyboy] Could not refresh pull request state", error);
        }
      }
    }
    synced.push(next);
  }

  const { recoverMissingTaskRetros } = await import("@/lib/retros");
  await recoverMissingTaskRetros(userId);
  const { syncTaskProgress } = await import("@/lib/task-progress");
  for (const task of synced) {
    await syncTaskProgress(userId, task.id);
  }
  const classified = synced.map((task) =>
    classifyListTask(task, messages),
  );
  const { isOpenConfirmationDecision } = await import("@/lib/confirmation-card");
  const taskById = new Map(classified.map((task) => [task.id, task]));
  const openTaskIds = new Set<string>();
  const taskedCardIds = new Set<string>();
  for (const message of messages) {
    if (message.kind !== "confirmation" || !message.taskId) continue;
    taskedCardIds.add(message.taskId);
    const task = taskById.get(message.taskId);
    if (
      isOpenConfirmationDecision({
        kind: message.kind,
        payload: message.payload,
        taskId: message.taskId,
        task: task
          ? { status: task.status, editRequested: task.editRequested }
          : { status: "canceled" },
      })
    ) {
      openTaskIds.add(message.taskId);
    }
  }
  const needsYou = sortNeedsYouRows([
    ...needsYouRowsFromTasks(classified).filter((row) => {
      if (!row.taskId) return true;
      if (!taskedCardIds.has(row.taskId)) return true;
      return openTaskIds.has(row.taskId);
    }),
    ...extraNeedsYouRows({
      plans,
      projects: projects.map((project) => ({ id: project.id, name: project.name })),
      messages,
    }),
  ]);
  return { tasks: classified, needsYou };
}

export { isClosedPrState };
