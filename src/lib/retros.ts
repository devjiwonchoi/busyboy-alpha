import "server-only";

import { createScopedDb } from "./db/scoped";

export type TaskRetro = {
  id: string;
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
  createdAt: Date;
};

export type RetroExport = {
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
  createdAt: string;
};

export function exportRetro(row: TaskRetro): RetroExport {
  return {
    taskId: row.taskId,
    projectId: row.projectId,
    prUrl: row.prUrl,
    outcome: row.outcome,
    wentWell: row.wentWell,
    rememberNext: row.rememberNext,
    createdAt: row.createdAt.toISOString(),
  };
}

export function draftRetroCopy(input: {
  outcome: "merged" | "closed";
  intention: string;
  ciFixes: number;
  reusedBranch: boolean;
}): { wentWell: string; rememberNext: string } {
  if (input.outcome === "merged") {
    return {
      wentWell:
        input.ciFixes > 0
          ? `The pull request merged after ${input.ciFixes} CI fix ${input.ciFixes === 1 ? "pass" : "passes"}.`
          : "The pull request merged after self-review and green CI.",
      rememberNext: input.reusedBranch
        ? "Keep pushing follow-up fixes to the existing pull request branch."
        : "Wait for CI to go green before treating a pull request as ready.",
    };
  }
  return {
    wentWell: "The pull request closed without merging, and the task was canceled.",
    rememberNext: "If the work is still needed, open a new task instead of reviving a closed pull request.",
  };
}

export async function recordTaskRetro(input: {
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: "merged" | "closed";
  wentWell: string;
  rememberNext: string;
}): Promise<TaskRetro> {
  const db = createScopedDb(input.userId);
  const existing = await db.getRetroByTaskId(input.taskId);
  if (existing) return asTaskRetro(existing);
  return asTaskRetro(await db.insertRetro(input));
}

function asTaskRetro(row: {
  id: string;
  userId: string;
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  prNumber: number | null;
  repoFullName: string | null;
  outcome: string;
  wentWell: string;
  rememberNext: string;
  createdAt: Date;
}): TaskRetro {
  return {
    ...row,
    outcome: row.outcome === "closed" ? "closed" : "merged",
  };
}

export async function listExportedRetros(userId: string): Promise<RetroExport[]> {
  const db = createScopedDb(userId);
  const rows = await db.listRetros();
  return rows.map((row) => exportRetro(asTaskRetro(row)));
}

export async function listProjectRetros(
  userId: string,
  projectId: string,
): Promise<RetroExport[]> {
  const db = createScopedDb(userId);
  const rows = await db.listRetros(projectId);
  return rows.map((row) => exportRetro(asTaskRetro(row)));
}
