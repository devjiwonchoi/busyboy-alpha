import "server-only";

import { scheduleBackground } from "@/lib/schedule";

const RECONCILE_THROTTLE_MS = 30_000;
const lastReconcileAt = new Map<string, number>();
const inFlight = new Map<string, Promise<void>>();

export async function reconcileUserChatState(userId: string) {
  const { reconcileUserTasks } = await import("@/lib/task-watchdog");
  const { reconcileActionCards } = await import("@/lib/task-lifecycle");
  const { resolveStalePendingReplies } = await import("@/lib/stale-replies");
  await reconcileUserTasks(userId);
  await reconcileActionCards(userId);
  await resolveStalePendingReplies(userId);
}

export function scheduleUserChatReconcile(userId: string) {
  const now = Date.now();
  const previous = lastReconcileAt.get(userId) ?? 0;
  if (now - previous < RECONCILE_THROTTLE_MS) return;
  if (inFlight.has(userId)) return;
  lastReconcileAt.set(userId, now);
  const work = reconcileUserChatState(userId)
    .catch((error) => {
      console.error("[busyboy] Background chat reconcile failed", error);
    })
    .finally(() => {
      inFlight.delete(userId);
    });
  inFlight.set(userId, work);
  scheduleBackground(() => work);
}

export function resetChatReconcileForTests() {
  lastReconcileAt.clear();
  inFlight.clear();
}
