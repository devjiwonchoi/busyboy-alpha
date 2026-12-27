import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import type { UsageRole } from "./db/schema";

export type UsageContext = {
  userId: string;
  taskId?: string | null;
  role: UsageRole;
};

const usageStore = new AsyncLocalStorage<UsageContext>();

export function getUsageContext(): UsageContext | undefined {
  return usageStore.getStore();
}

export function runWithUsageContext<T>(
  context: UsageContext,
  work: () => Promise<T>,
): Promise<T> {
  const parent = usageStore.getStore();
  return usageStore.run(
    {
      userId: context.userId,
      role: context.role,
      taskId: context.taskId === undefined ? (parent?.taskId ?? null) : context.taskId,
    },
    work,
  );
}
