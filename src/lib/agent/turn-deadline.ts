import { AsyncLocalStorage } from "node:async_hooks";

export const MAIN_TURN_BUDGET_MS = 240_000;
export const MAIN_TURN_CONTINUE_BUDGET_MS = 240_000;

export type TurnDeadline = {
  signal: AbortSignal;
  startedAt: number;
  budgetMs: number;
  remainingMs: () => number;
  expired: () => boolean;
  throwIfExpired: () => void;
  dispose: () => void;
};

const storage = new AsyncLocalStorage<TurnDeadline>();

export function mainTurnBudgetMs(continued = false): number {
  const raw = process.env.BUSYBOY_MAIN_TURN_DEADLINE_MS?.trim();
  const parsed = raw ? Number(raw) : Number.NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return continued ? MAIN_TURN_CONTINUE_BUDGET_MS : MAIN_TURN_BUDGET_MS;
}

export function createTurnDeadline(budgetMs = mainTurnBudgetMs()): TurnDeadline {
  const controller = new AbortController();
  const startedAt = Date.now();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  timer.unref?.();
  const remainingMs = () => Math.max(0, budgetMs - (Date.now() - startedAt));
  return {
    signal: controller.signal,
    startedAt,
    budgetMs,
    remainingMs,
    expired: () => controller.signal.aborted || remainingMs() <= 0,
    throwIfExpired: () => {
      if (controller.signal.aborted || remainingMs() <= 0) {
        const error = new Error("This reply ran out of time.");
        error.name = "TurnDeadlineError";
        throw error;
      }
    },
    dispose: () => clearTimeout(timer),
  };
}

export function runWithTurnDeadline<T>(deadline: TurnDeadline, work: () => Promise<T>) {
  return storage.run(deadline, work);
}

export function getTurnDeadline(): TurnDeadline | undefined {
  return storage.getStore();
}

export function getTurnAbortSignal(): AbortSignal | undefined {
  return storage.getStore()?.signal;
}

export function isTurnDeadlineError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
  const message =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return (
    name === "TurnDeadlineError" ||
    name === "AbortError" ||
    name === "TimeoutError" ||
    /aborted|ran out of time|deadline/i.test(message)
  );
}

export function turnGenerateOptions(): {
  abortSignal?: AbortSignal;
  timeout?: number;
  reasoning: "low";
} {
  const deadline = getTurnDeadline();
  if (!deadline) return { reasoning: "low" };
  return {
    abortSignal: deadline.signal,
    timeout: Math.max(1, deadline.remainingMs()),
    reasoning: "low",
  };
}

export async function raceWithTurnDeadline<T>(work: Promise<T>): Promise<T> {
  const deadline = getTurnDeadline();
  if (!deadline) return work;
  deadline.throwIfExpired();
  return await Promise.race([
    work,
    new Promise<T>((_, reject) => {
      const fail = () => {
        const error = new Error("This reply ran out of time.");
        error.name = "TurnDeadlineError";
        reject(error);
      };
      if (deadline.signal.aborted) {
        fail();
        return;
      }
      deadline.signal.addEventListener("abort", fail, { once: true });
    }),
  ]);
}
