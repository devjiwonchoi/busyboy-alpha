import type { RunnerCapabilities } from "../db/schema";
import {
  LOCAL_RUNNER_HEARTBEAT_FRESH_MS,
  type RunnerRecord,
} from "./types";

export type RunnerRouteDecision =
  | { action: "run"; runner: RunnerRecord }
  | { action: "wait"; runner: RunnerRecord; resetAt: Date | null };

export function isHeartbeatFresh(
  runner: Pick<RunnerRecord, "lastHeartbeatAt">,
  now: Date,
  freshMs = LOCAL_RUNNER_HEARTBEAT_FRESH_MS,
): boolean {
  if (!runner.lastHeartbeatAt) return false;
  return now.getTime() - runner.lastHeartbeatAt.getTime() <= freshMs;
}

export function localLimitResetAt(
  capabilities: RunnerCapabilities | null | undefined,
  now: Date,
): Date | null | undefined {
  if (!capabilities) return undefined;
  const resetRaw = capabilities.limitResetAt?.trim() || "";
  const resetAt = resetRaw ? new Date(resetRaw) : null;
  const resetValid = resetAt && !Number.isNaN(resetAt.getTime()) ? resetAt : null;
  if (resetValid && resetValid.getTime() > now.getTime()) {
    return resetValid;
  }
  if (capabilities.limitHit && !resetValid) {
    return null;
  }
  return undefined;
}

function pickFreshestLocal(
  runners: RunnerRecord[],
  now: Date,
): RunnerRecord | null {
  const live = runners
    .filter(
      (runner) =>
        runner.kind === "local" && isHeartbeatFresh(runner, now),
    )
    .sort((left, right) => {
      const leftAt = left.lastHeartbeatAt?.getTime() ?? 0;
      const rightAt = right.lastHeartbeatAt?.getTime() ?? 0;
      return rightAt - leftAt;
    });
  return live[0] ?? null;
}

export function chooseRunner(
  runners: RunnerRecord[],
  now: Date = new Date(),
  preferredRunner?: string | null,
): RunnerRouteDecision {
  const local = pickFreshestLocal(runners, now);
  if (preferredRunner === "cloud") {
    const cloudOnly =
      runners.find((runner) => runner.kind === "cloud") ??
      ({
        id: "",
        userId: "",
        kind: "cloud",
        name: "Vercel Sandbox",
        lastHeartbeatAt: now,
        capabilities: {},
      } satisfies RunnerRecord);
    return { action: "run", runner: cloudOnly };
  }
  if (local && preferredRunner !== "cloud") {
    const resetAt = localLimitResetAt(local.capabilities, now);
    if (resetAt !== undefined) {
      return { action: "wait", runner: local, resetAt: resetAt ?? null };
    }
    return { action: "run", runner: local };
  }
  const cloud =
    runners.find((runner) => runner.kind === "cloud") ??
    ({
      id: "",
      userId: "",
      kind: "cloud",
      name: "Vercel Sandbox",
      lastHeartbeatAt: now,
      capabilities: {},
    } satisfies RunnerRecord);
  return { action: "run", runner: cloud };
}

export function formatLimitWaitStatus(resetAt: Date | null): string {
  if (!resetAt) {
    return "Waiting for the local runner subscription limit to reset.";
  }
  return `Waiting for the local runner subscription limit to reset at ${resetAt.toISOString()}.`;
}
