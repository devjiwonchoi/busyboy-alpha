import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import type { UsageRole } from "./db/schema";
import { newId } from "./ids";

export type UsageTurnState = {
  turnId: string;
  createdTaskIds: string[];
  pendingUsageIds: string[];
  pendingRunIds: string[];
};

export type UsageContext = {
  userId: string;
  taskId?: string | null;
  role: UsageRole;
  turn?: UsageTurnState;
};

const usageStore = new AsyncLocalStorage<UsageContext>();

export function getUsageContext(): UsageContext | undefined {
  return usageStore.getStore();
}

function createTurnState(): UsageTurnState {
  return {
    turnId: newId(),
    createdTaskIds: [],
    pendingUsageIds: [],
    pendingRunIds: [],
  };
}

export function runWithUsageContext<T>(
  context: UsageContext,
  work: () => Promise<T>,
): Promise<T> {
  const parent = usageStore.getStore();
  const turn =
    context.turn !== undefined
      ? context.turn
      : (parent?.turn ?? (context.role === "main" ? createTurnState() : undefined));
  return usageStore.run(
    {
      userId: context.userId,
      role: context.role,
      taskId: context.taskId === undefined ? (parent?.taskId ?? null) : context.taskId,
      turn,
    },
    work,
  );
}

export function noteUnattributedUsage(id: string): void {
  const turn = usageStore.getStore()?.turn;
  if (!turn || !id) return;
  if (!turn.pendingUsageIds.includes(id)) turn.pendingUsageIds.push(id);
}

export function noteUnattributedRun(id: string): void {
  const turn = usageStore.getStore()?.turn;
  if (!turn || !id) return;
  if (!turn.pendingRunIds.includes(id)) turn.pendingRunIds.push(id);
}
