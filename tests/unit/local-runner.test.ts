import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { POST as completePair } from "@/app/api/runners/pair/complete/route";
import { POST as heartbeat } from "@/app/api/runners/heartbeat/route";
import { GET as listJobs } from "@/app/api/runners/jobs/route";
import { POST as updateJob } from "@/app/api/runners/jobs/[id]/route";
import { POST as uploadJobArtifact } from "@/app/api/runners/jobs/[id]/artifacts/route";
import { GET as listTaskSessions } from "@/app/api/tasks/[id]/sessions/route";
import { GET as getTaskSessionArtifact } from "@/app/api/tasks/[id]/sessions/[sessionId]/artifacts/[artifactId]/route";
import { GET as listRunners } from "@/app/api/runners/route";
import { startRunnerPairing } from "@/lib/runner/pairing";
import { parseCliLimitSignal } from "@/lib/runner/limit";
import { chooseLocalCli } from "@/lib/runner/choose-cli";
import { LocalDaemonRunner } from "@/lib/runner/local-daemon-runner";
import { runLeasedTaskStep } from "@/lib/runner/execute-step";
import { authedRequest } from "../helpers";

describe("local runner pairing and jobs", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  it("pairs a daemon, heartbeats, and isolates runners across users", async () => {
    const pairing = await startRunnerPairing("tester");
    const paired = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({
          code: pairing.code,
          name: "MacBook",
          capabilities: { clis: ["claude", "codex"] },
        }),
      }),
    );
    expect(paired.status).toBe(200);
    const body = (await paired.json()) as { runnerId: string; token: string };
    expect(body.token.startsWith("bbr_")).toBe(true);

    const beat = await heartbeat(
      new Request("http://localhost/api/runners/heartbeat", {
        method: "POST",
        headers: { Authorization: `Bearer ${body.token}` },
        body: JSON.stringify({ capabilities: { clis: ["claude"] } }),
      }),
    );
    expect(beat.status).toBe(200);

    const listed = await listRunners(authedRequest("http://localhost/api/runners"));
    const payload = (await listed.json()) as {
      runners: Array<{ name: string; live: boolean; clis: string[] }>;
    };
    expect(payload.runners).toEqual([
      expect.objectContaining({ name: "MacBook", live: true, clis: ["claude"] }),
    ]);

    const other = await listRunners(
      authedRequest("http://localhost/api/runners", { userId: "other" }),
    );
    const otherPayload = (await other.json()) as { runners: unknown[] };
    expect(otherPayload.runners).toEqual([]);
  });

  it("lets the paired daemon claim and complete a leased job", async () => {
    const pairing = await startRunnerPairing("tester");
    const paired = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({
          code: pairing.code,
          name: "MacBook",
          capabilities: { clis: ["claude"] },
        }),
      }),
    );
    const { runnerId, token } = (await paired.json()) as {
      runnerId: string;
      token: string;
    };
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Run on the MacBook",
      endState: "The local runner finished",
      steps: ["edit"],
      status: "in_progress",
    });

    const pending = runLeasedTaskStep({
      userId: "tester",
      taskId: task.id,
      createRunner: (record) => new LocalDaemonRunner(record.id, "tester"),
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: { projectMemory: [] },
      },
    });

    const started = Date.now();
    let jobId = "";
    while (Date.now() - started < 3_000 && !jobId) {
      const claimed = await listJobs(
        new Request("http://localhost/api/runners/jobs", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      );
      const payload = (await claimed.json()) as { job: { id: string } | null };
      jobId = payload.job?.id ?? "";
      if (!jobId) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(jobId).toBeTruthy();

    const png = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
      "hex",
    );
    const uploaded = await uploadJobArtifact(
      new Request(`http://localhost/api/runners/jobs/${jobId}/artifacts`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: "screenshot-local.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "file", index: 0 },
          bytesBase64: png.toString("base64"),
        }),
      }),
      { params: Promise.resolve({ id: jobId }) },
    );
    expect(uploaded.status).toBe(200);

    const completed = await updateJob(
      new Request(`http://localhost/api/runners/jobs/${jobId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: "complete",
          result: {
            output: "Local runner finished.",
            detail: "Local runner finished.",
            memoryNote: "",
            changedFiles: ["README.md"],
            commandsRun: ["claude"],
            diffStat: " README.md | 1 +",
            branch: "busyboy/task-local",
            commit: "cccccccccccccccccccccccccccccccccccccccc",
            session: {
              cli: "claude",
              cliSessionId: "11111111-1111-4111-8111-111111111111",
              thread: {
                messages: [{ role: "assistant", content: "Local runner finished." }],
                toolCalls: [],
                commands: [{ command: "claude", output: "Local runner finished.", exitCode: 0 }],
                fileEdits: [{ path: "README.md", action: "update" }],
                commitSha: "cccccccccccccccccccccccccccccccccccccccc",
              },
            },
          },
        }),
      }),
      { params: Promise.resolve({ id: jobId }) },
    );
    expect(completed.status).toBe(200);
    const result = await pending;
    expect(result.commit).toBe("cccccccccccccccccccccccccccccccccccccccc");
    expect(result.branch).toBe("busyboy/task-local");
    const stored = await db.getTask(task.id);
    expect(stored?.headCommit).toBe(result.commit);
    expect(stored?.leasedBy).toBeNull();
    expect(runnerId).toBeTruthy();

    const listed = await listTaskSessions(
      authedRequest(`http://localhost/api/tasks/${task.id}/sessions`),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(listed.status).toBe(200);
    const sessions = (await listed.json()) as {
      sessions: Array<{
        cliSessionId: string | null;
        resumeCommand: string | null;
        commitSha: string | null;
        artifacts: Array<{ id: string; type: string; name: string; size: number; href: string }>;
      }>;
    };
    expect(sessions.sessions).toHaveLength(1);
    expect(sessions.sessions[0]?.cliSessionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(sessions.sessions[0]?.resumeCommand).toBe(
      "claude --resume 11111111-1111-4111-8111-111111111111",
    );
    expect(sessions.sessions[0]?.commitSha).toBe("cccccccccccccccccccccccccccccccccccccccc");
    expect(sessions.sessions[0]?.artifacts[0]).toEqual(
      expect.objectContaining({
        type: "screenshot",
        name: "screenshot-local.png",
        size: png.byteLength,
      }),
    );

    const foreign = await listTaskSessions(
      authedRequest(`http://localhost/api/tasks/${task.id}/sessions`, { userId: "other" }),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(foreign.status).toBe(404);
  });

  it("redacts secrets from a completed local session before it is stored", async () => {
    const pairing = await startRunnerPairing("tester");
    const paired = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({
          code: pairing.code,
          name: "MacBook",
          capabilities: { clis: ["claude"] },
        }),
      }),
    );
    const { runnerId, token } = (await paired.json()) as {
      runnerId: string;
      token: string;
    };
    await heartbeat(
      new Request("http://localhost/api/runners/heartbeat", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ capabilities: { clis: ["claude"] } }),
      }),
    );
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Redact local runner secrets",
      endState: "Stored session has no secrets",
      steps: ["run"],
      status: "in_progress",
    });
    const pending = runLeasedTaskStep({
      userId: "tester",
      taskId: task.id,
      createRunner: (record) => new LocalDaemonRunner(record.id, "tester"),
      step: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        context: { projectMemory: [] },
      },
    });
    expect(runnerId).toBeTruthy();
    const started = Date.now();
    let jobId = "";
    while (Date.now() - started < 3_000 && !jobId) {
      const claimed = await listJobs(
        new Request("http://localhost/api/runners/jobs", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      );
      const payload = (await claimed.json()) as { job: { id: string } | null };
      jobId = payload.job?.id ?? "";
      if (!jobId) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(jobId).toBeTruthy();

    const previous = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = "ghp_localUploadSecret99";
    try {
      const uploaded = await uploadJobArtifact(
        new Request(`http://localhost/api/runners/jobs/${jobId}/artifacts`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            name: "notes.txt",
            contentType: "text/plain",
            kind: "file",
            threadRef: { kind: "file", index: 0 },
            bytesBase64: Buffer.from(
              "token ghp_localUploadSecret99 sk-liveSecretValue123",
              "utf8",
            ).toString("base64"),
          }),
        }),
        { params: Promise.resolve({ id: jobId }) },
      );
      expect(uploaded.status).toBe(200);

      const completed = await updateJob(
        new Request(`http://localhost/api/runners/jobs/${jobId}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            action: "complete",
            result: {
              output: "used ghp_localUploadSecret99",
              detail: "used ghp_localUploadSecret99",
              memoryNote: "",
              changedFiles: ["notes.txt"],
              commandsRun: ["printenv GITHUB_TOKEN"],
              diffStat: "",
              branch: "busyboy/task-local",
              commit: "dddddddddddddddddddddddddddddddddddddddd",
              session: {
                cli: "claude",
                cliSessionId: "11111111-1111-4111-8111-111111111111",
                thread: {
                  messages: [
                    {
                      role: "assistant",
                      content: "Authorization: Bearer ghp_localUploadSecret99",
                    },
                  ],
                  toolCalls: [],
                  commands: [
                    {
                      command: "printenv GITHUB_TOKEN",
                      output: "ghp_localUploadSecret99",
                      exitCode: 0,
                    },
                  ],
                  fileEdits: [{ path: "notes.txt", action: "create" }],
                  commitSha: "dddddddddddddddddddddddddddddddddddddddd",
                },
              },
            },
          }),
        }),
        { params: Promise.resolve({ id: jobId }) },
      );
      expect(completed.status).toBe(200);
      await pending;
      const listed = await listTaskSessions(
        authedRequest(`http://localhost/api/tasks/${task.id}/sessions`),
        { params: Promise.resolve({ id: task.id }) },
      );
      const body = (await listed.json()) as {
        sessions: Array<{
          id: string;
          artifacts: Array<{ id: string; href: string }>;
        }>;
      };
      const payload = JSON.stringify(body);
      expect(payload).not.toContain("ghp_localUploadSecret99");
      expect(payload).not.toContain("sk-liveSecretValue123");
      expect(payload).toContain("[redacted]");
      const artifact = body.sessions[0]?.artifacts[0];
      expect(artifact?.href).toBeTruthy();
      const downloaded = await getTaskSessionArtifact(
        authedRequest(`http://localhost${artifact!.href}`),
        {
          params: Promise.resolve({
            id: task.id,
            sessionId: body.sessions[0]!.id,
            artifactId: artifact!.id,
          }),
        },
      );
      const storedBytes = Buffer.from(await downloaded.arrayBuffer()).toString("utf8");
      expect(storedBytes).not.toContain("ghp_localUploadSecret99");
      expect(storedBytes).not.toContain("sk-liveSecretValue123");
      expect(storedBytes).toContain("[redacted]");
    } finally {
      if (previous === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = previous;
    }
  });

  it("rejects a reused pairing code and a foreign runner token on jobs", async () => {
    const pairing = await startRunnerPairing("tester");
    const first = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({
          code: pairing.code,
          name: "MacBook",
          capabilities: { clis: ["claude"] },
        }),
      }),
    );
    expect(first.status).toBe(200);
    const reused = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({ code: pairing.code, name: "MacBook" }),
      }),
    );
    expect(reused.status).toBe(400);

    const otherPairing = await startRunnerPairing("other");
    const otherPaired = await completePair(
      new Request("http://localhost/api/runners/pair/complete", {
        method: "POST",
        body: JSON.stringify({
          code: otherPairing.code,
          name: "OtherMac",
          capabilities: { clis: ["codex"] },
        }),
      }),
    );
    const otherToken = ((await otherPaired.json()) as { token: string }).token;
    const { token } = (await first.json()) as { token: string };
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Keep the job on this user",
      endState: "Foreign tokens cannot claim it",
      steps: ["edit"],
      status: "in_progress",
    });
    const runner = (await db.listRunners()).find((row) => row.kind === "local");
    expect(runner).toBeTruthy();
    await db.insertRunnerJob({
      id: "job-isolation",
      taskId: task.id,
      runnerId: runner!.id,
      attempt: 0,
      payload: {
        intention: task.intention,
        endState: task.endState,
        steps: task.steps,
        cli: "claude",
        checkpoint: { branch: null, commit: null },
        projectMemory: [],
      },
    });
    const stolen = await listJobs(
      new Request("http://localhost/api/runners/jobs", {
        headers: { Authorization: `Bearer ${otherToken}` },
      }),
    );
    expect(stolen.status).toBe(200);
    expect(((await stolen.json()) as { job: unknown }).job).toBeNull();
    const own = await listJobs(
      new Request("http://localhost/api/runners/jobs", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(((await own.json()) as { job: { id: string } | null }).job?.id).toBe(
      "job-isolation",
    );
  });

  it("lets the model choose Codex when the request names it", async () => {
    await expect(
      chooseLocalCli({
        userId: "tester",
        clis: ["claude", "codex"],
        intention: "Use codex for this refactor",
      }),
    ).resolves.toBe("codex");
    await expect(
      chooseLocalCli({
        userId: "tester",
        clis: ["claude", "codex"],
        intention: "Write a short note",
      }),
    ).resolves.toBe("claude");
  });

  it("parses a subscription limit and reset time from CLI output", () => {
    const resetAt = "2027-01-01T18:00:00.000Z";
    expect(
      parseCliLimitSignal(`Claude usage limit reached. Reset at ${resetAt}`),
    ).toEqual({ limitHit: true, limitResetAt: resetAt });
    expect(parseCliLimitSignal("all good")).toEqual({
      limitHit: false,
      limitResetAt: null,
    });
  });
});
