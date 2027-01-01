import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import {
  acquireTaskLease,
  expireTaskLease,
  releaseTaskLease,
  renewTaskLease,
} from "@/lib/runner/lease";
import { chooseRunner, formatLimitWaitStatus } from "@/lib/runner/route";
import { runLeasedTaskStep } from "@/lib/runner/execute-step";
import {
  cloudRunnerId,
  type RunnerRecord,
  type TaskRunner,
  type TaskStepInput,
  type TaskStepResult,
} from "@/lib/runner/types";
import type { StructuredTaskResult } from "@/lib/task-result";

const structured: StructuredTaskResult = {
  outcome: "Step finished.",
  prUrl: null,
  prState: "none",
  ciState: "none",
  next: null,
  kind: "done",
};

function runnerRecord(
  patch: Partial<RunnerRecord> & Pick<RunnerRecord, "id" | "kind">,
): RunnerRecord {
  return {
    userId: "tester",
    name: patch.kind === "local" ? "MacBook" : "Vercel Sandbox",
    lastHeartbeatAt: new Date(),
    capabilities: {},
    ...patch,
  };
}

class MemoryTaskRunner implements TaskRunner {
  readonly kind = "cloud" as const;
  readonly steps: TaskStepInput[] = [];
  pushed: { branch: string; commit: string } | null = null;

  constructor(readonly id: string) {}

  async runStep(input: TaskStepInput): Promise<TaskStepResult> {
    this.steps.push(input);
    const branch = input.checkpoint.branch || `busyboy/task-${input.taskId.slice(0, 8)}`;
    const commit = this.pushed
      ? "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
      : "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    this.pushed = { branch, commit };
    return {
      output: "Memory runner finished.",
      detail: "Memory runner finished.",
      memoryNote: "memory runner",
      changedFiles: ["README.md"],
      commandsRun: ["write_file README.md"],
      diffStat: " README.md | 1 +",
      prUrl: null,
      prNote: null,
      branch,
      commit,
      structured,
      screenshots: [],
      screenshotAttachments: [],
    };
  }
}

describe("task runner routing", () => {
  const now = new Date("2027-01-01T12:00:00.000Z");

  it("prefers a live local runner with a fresh heartbeat", () => {
    const decision = chooseRunner(
      [
        runnerRecord({ id: "cloud:tester", kind: "cloud" }),
        runnerRecord({
          id: "local:mac",
          kind: "local",
          lastHeartbeatAt: new Date(now.getTime() - 5_000),
        }),
      ],
      now,
    );
    expect(decision).toEqual({
      action: "run",
      runner: expect.objectContaining({ id: "local:mac", kind: "local" }),
    });
  });

  it("waits when the live local runner reports a subscription limit", () => {
    const resetAt = "2027-01-01T15:00:00.000Z";
    const decision = chooseRunner(
      [
        runnerRecord({ id: "cloud:tester", kind: "cloud" }),
        runnerRecord({
          id: "local:mac",
          kind: "local",
          lastHeartbeatAt: now,
          capabilities: { clis: ["claude"], limitHit: true, limitResetAt: resetAt },
        }),
      ],
      now,
    );
    expect(decision.action).toBe("wait");
    if (decision.action !== "wait") throw new Error("expected wait");
    expect(decision.resetAt?.toISOString()).toBe(resetAt);
    expect(formatLimitWaitStatus(decision.resetAt)).toContain(resetAt);
  });

  it("routes to cloud when no local runner has a fresh heartbeat", () => {
    const decision = chooseRunner(
      [
        runnerRecord({ id: "cloud:tester", kind: "cloud" }),
        runnerRecord({
          id: "local:mac",
          kind: "local",
          lastHeartbeatAt: new Date(now.getTime() - 120_000),
        }),
      ],
      now,
    );
    expect(decision).toEqual({
      action: "run",
      runner: expect.objectContaining({ id: "cloud:tester", kind: "cloud" }),
    });
  });
});

describe("task runner leases", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  async function insertWork() {
    const db = createScopedDb("tester");
    return db.insertTask({
      intention: "Lease a step",
      endState: "The step is leased",
      steps: ["run"],
      status: "in_progress",
    });
  }

  it("lets only one concurrent acquire win", async () => {
    const task = await insertWork();
    const [first, second] = await Promise.all([
      acquireTaskLease({
        userId: "tester",
        taskId: task.id,
        runnerId: "cloud:tester",
      }),
      acquireTaskLease({
        userId: "tester",
        taskId: task.id,
        runnerId: "other-runner",
      }),
    ]);
    const winners = [first, second].filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0]?.attempt).toBe(1);
    const stored = await createScopedDb("tester").getTask(task.id);
    expect(stored?.leasedBy).toBe(winners[0]?.leasedBy);
  });

  it("renews a live lease for the holder and rejects a stranger", async () => {
    const task = await insertWork();
    const leased = await acquireTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
      ttlMs: 30_000,
    });
    expect(leased?.attempt).toBe(1);
    const renewed = await renewTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
      attempt: 1,
      ttlMs: 30_000,
    });
    expect(renewed?.leaseExpiresAt?.getTime()).toBeGreaterThan(
      leased?.leaseExpiresAt?.getTime() ?? 0,
    );
    const stolen = await renewTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "other-runner",
      attempt: 1,
      ttlMs: 30_000,
    });
    expect(stolen).toBeNull();
  });

  it("expires a stale lease idempotently and allows a re-lease", async () => {
    const task = await insertWork();
    const past = new Date(Date.now() - 5_000);
    const leased = await acquireTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
      ttlMs: 1,
      now: past,
    });
    expect(leased?.leasedBy).toBe("cloud:tester");
    const expired = await expireTaskLease({
      userId: "tester",
      taskId: task.id,
    });
    expect(expired?.leasedBy).toBeNull();
    const expiredAgain = await expireTaskLease({
      userId: "tester",
      taskId: task.id,
    });
    expect(expiredAgain?.leasedBy ?? null).toBeNull();
    const released = await releaseTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
      attempt: 1,
    });
    expect(released).toBeNull();
    const reLeased = await acquireTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
    });
    expect(reLeased?.attempt).toBe(2);
    expect(reLeased?.leasedBy).toBe("cloud:tester");
  });

  it("does not expire a live lease", async () => {
    const task = await insertWork();
    await acquireTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: "cloud:tester",
      ttlMs: 30_000,
    });
    const expired = await expireTaskLease({
      userId: "tester",
      taskId: task.id,
    });
    expect(expired).toBeNull();
    const stored = await createScopedDb("tester").getTask(task.id);
    expect(stored?.leasedBy).toBe("cloud:tester");
  });
});

describe("checkpoint resume", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  it("re-leases after expiry and resumes from the last pushed commit", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Resume from checkpoint",
      endState: "The second step starts at the last commit",
      steps: ["edit"],
      status: "in_progress",
    });
    const memory = new MemoryTaskRunner(cloudRunnerId("tester"));
    const first = await runLeasedTaskStep({
      userId: "tester",
      taskId: task.id,
      createRunner: () => memory,
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: { projectMemory: [] },
      },
    });
    expect(first.commit).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    const afterFirst = await db.getTask(task.id);
    expect(afterFirst?.headCommit).toBe(first.commit);
    expect(afterFirst?.headBranch).toBe(first.branch);
    expect(afterFirst?.leasedBy).toBeNull();

    const held = await acquireTaskLease({
      userId: "tester",
      taskId: task.id,
      runnerId: cloudRunnerId("tester"),
      ttlMs: 1,
      now: new Date(Date.now() - 10_000),
    });
    expect(held?.attempt).toBe(2);
    await expireTaskLease({ userId: "tester", taskId: task.id });

    const second = await runLeasedTaskStep({
      userId: "tester",
      taskId: task.id,
      createRunner: () => memory,
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: { projectMemory: [] },
      },
    });
    expect(memory.steps).toHaveLength(2);
    expect(memory.steps[1]?.checkpoint).toEqual({
      branch: first.branch,
      commit: first.commit,
    });
    expect(second.commit).toBe("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    const afterSecond = await db.getTask(task.id);
    expect(afterSecond?.attempt).toBeGreaterThanOrEqual(3);
    expect(afterSecond?.headCommit).toBe(second.commit);
  });

  it("records the subscription reset time while a live local runner is limited", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Wait for the local limit",
      endState: "The step waits, then runs in the cloud",
      steps: ["edit"],
      status: "in_progress",
    });
    const resetAt = new Date(Date.now() + 60_000).toISOString();
    await db.upsertRunner({
      id: "local:mac",
      kind: "local",
      name: "MacBook",
      lastHeartbeatAt: new Date(),
      capabilities: {
        clis: ["claude", "codex"],
        limitHit: true,
        limitResetAt: resetAt,
      },
    });
    const memory = new MemoryTaskRunner(cloudRunnerId("tester"));
    const pending = runLeasedTaskStep({
      userId: "tester",
      taskId: task.id,
      createRunner: () => memory,
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: { projectMemory: [] },
      },
    });
    const started = Date.now();
    let waiting = await db.getTask(task.id);
    while (
      Date.now() - started < 2_000 &&
      !waiting?.loopError?.includes(resetAt)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      waiting = await db.getTask(task.id);
    }
    expect(waiting?.status).toBe("in_progress");
    expect(waiting?.loopError).toContain(resetAt);
    expect(memory.steps).toHaveLength(0);

    await db.heartbeatRunner("local:mac", {
      lastHeartbeatAt: new Date(Date.now() - 120_000),
    });
    const result = await pending;
    expect(result.commit).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(memory.steps).toHaveLength(1);
    const finished = await db.getTask(task.id);
    expect(finished?.loopError).toBeNull();
  });
});
