import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { persistStepSession } from "@/lib/runner/step-session";
import {
  collectRunnerSecrets,
  redactArtifactBytes,
  redactSessionThread,
} from "@/lib/runner/redact-session";
import { GET as listSessions } from "@/app/api/tasks/[id]/sessions/route";
import { GET as getArtifact } from "@/app/api/tasks/[id]/sessions/[sessionId]/artifacts/[artifactId]/route";
import { authedRequest } from "../helpers";

const png = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("step session records", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(async () => {
    await resetDbForTests();
  });

  it("stores a cloud session thread and private artifacts for the owner only", async () => {
    const db = createScopedDb("tester");
    const task = await db.insertTask({
      intention: "Capture the cloud step session",
      endState: "Session and screenshot are stored",
      steps: ["run"],
      status: "in_progress",
    });
    const session = await persistStepSession({
      userId: "tester",
      taskId: task.id,
      attempt: 1,
      runnerId: "cloud:tester",
      runnerKind: "cloud",
      cli: null,
      cliSessionId: "cloud-session-1",
      thread: {
        messages: [{ role: "assistant", content: "Captured the homepage." }],
        toolCalls: [{ name: "screenshot_page", input: { route: "/" }, output: { ok: true } }],
        commands: [{ command: "pnpm test", output: "ok", exitCode: 0 }],
        fileEdits: [{ path: "README.md", action: "write" }],
        commitSha: "dddddddddddddddddddddddddddddddddddddddd",
      },
      commitSha: "dddddddddddddddddddddddddddddddddddddddd",
      artifacts: [
        {
          name: "screenshot-1-mobile-home.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "tool", index: 0 },
          bytes: png,
        },
      ],
    });

    const listed = await listSessions(
      authedRequest(`http://localhost/api/tasks/${task.id}/sessions`),
      { params: Promise.resolve({ id: task.id }) },
    );
    expect(listed.status).toBe(200);
    const payload = (await listed.json()) as {
      sessions: Array<{
        id: string;
        runnerKind: string;
        cliSessionId: string | null;
        thread: { commands: Array<{ command: string; output: string }> };
        artifacts: Array<{ id: string; type: string; name: string; size: number; threadRef: { kind: string; index: number }; href: string }>;
      }>;
    };
    expect(payload.sessions[0]).toEqual(
      expect.objectContaining({
        id: session.id,
        runnerKind: "cloud",
        cliSessionId: "cloud-session-1",
      }),
    );
    expect(payload.sessions[0]?.thread.commands[0]).toEqual({
      command: "pnpm test",
      output: "ok",
      exitCode: 0,
    });
    const artifact = payload.sessions[0]?.artifacts[0];
    expect(artifact).toEqual(
      expect.objectContaining({
        type: "screenshot",
        name: "screenshot-1-mobile-home.png",
        size: png.byteLength,
        threadRef: { kind: "tool", index: 0 },
      }),
    );

    const downloaded = await getArtifact(
      authedRequest(`http://localhost${artifact!.href}`),
      {
        params: Promise.resolve({
          id: task.id,
          sessionId: session.id,
          artifactId: artifact!.id,
        }),
      },
    );
    expect(downloaded.status).toBe(200);
    expect(Buffer.from(await downloaded.arrayBuffer()).equals(png)).toBe(true);

    const previous = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = "ghp_storedSessionSecret99";
    try {
      const secretTask = await db.insertTask({
        intention: "Keep secrets out of the stored session",
        endState: "Secrets are redacted",
        steps: ["run"],
        status: "in_progress",
      });
      await persistStepSession({
        userId: "tester",
        taskId: secretTask.id,
        attempt: 1,
        runnerId: "cloud:tester",
        runnerKind: "cloud",
        thread: {
          messages: [
            {
              role: "assistant",
              content: "token ghp_storedSessionSecret99 and sk-liveSecretValue123",
            },
          ],
          toolCalls: [],
          commands: [
            {
              command: "printenv GITHUB_TOKEN",
              output: "ghp_storedSessionSecret99",
              exitCode: 0,
            },
          ],
          fileEdits: [],
          commitSha: null,
        },
        artifacts: [
          {
            name: "notes.txt",
            contentType: "text/plain",
            kind: "file",
            threadRef: { kind: "file", index: 0 },
            bytes: Buffer.from("ghp_storedSessionSecret99", "utf8"),
          },
        ],
      });
      const secretListed = await listSessions(
        authedRequest(`http://localhost/api/tasks/${secretTask.id}/sessions`),
        { params: Promise.resolve({ id: secretTask.id }) },
      );
      const secretPayload = JSON.stringify(await secretListed.json());
      expect(secretPayload).not.toContain("ghp_storedSessionSecret99");
      expect(secretPayload).not.toContain("sk-liveSecretValue123");
      expect(secretPayload).toContain("[redacted]");

      const runnerEnv = {
        PATH: "/usr/bin",
        CUSTOM_WORKER_TOKEN: "worker-env-secret-value",
        AI_GATEWAY_API_KEY: "vck_runnerGatewayKey99",
      };
      const runnerSecrets = collectRunnerSecrets(runnerEnv, [
        "sk-dotenvSecretValue",
      ]);
      const runnerTask = await db.insertTask({
        intention: "Keep runner env secrets out of the stored session",
        endState: "Runner secrets are redacted before upload",
        steps: ["run"],
        status: "in_progress",
      });
      const runnerThread = redactSessionThread(
        {
          messages: [
            {
              role: "assistant",
              content:
                "used worker-env-secret-value vck_runnerGatewayKey99 sk-dotenvSecretValue",
            },
          ],
          toolCalls: [],
          commands: [
            {
              command: "printenv CUSTOM_WORKER_TOKEN",
              output: "worker-env-secret-value",
              exitCode: 0,
            },
          ],
          fileEdits: [],
          commitSha: null,
        },
        runnerSecrets,
      );
      await persistStepSession({
        userId: "tester",
        taskId: runnerTask.id,
        attempt: 1,
        runnerId: "local:macbook",
        runnerKind: "local",
        cli: "claude",
        cliSessionId: "11111111-1111-4111-8111-111111111111",
        thread: runnerThread,
        artifacts: [
          {
            name: "runner-notes.txt",
            contentType: "text/plain",
            kind: "file",
            threadRef: { kind: "file", index: 0 },
            bytes: redactArtifactBytes(
              Buffer.from("worker-env-secret-value\n", "utf8"),
              "text/plain",
              runnerSecrets,
            ),
          },
        ],
      });
      const runnerListed = await listSessions(
        authedRequest(`http://localhost/api/tasks/${runnerTask.id}/sessions`),
        { params: Promise.resolve({ id: runnerTask.id }) },
      );
      const runnerBody = (await runnerListed.json()) as {
        sessions: Array<{
          id: string;
          artifacts: Array<{ href: string; id: string }>;
        }>;
      };
      const runnerPayload = JSON.stringify(runnerBody);
      expect(runnerPayload).not.toContain("worker-env-secret-value");
      expect(runnerPayload).not.toContain("vck_runnerGatewayKey99");
      expect(runnerPayload).not.toContain("sk-dotenvSecretValue");
      expect(runnerPayload).toContain("[redacted]");
      const runnerArtifact = runnerBody.sessions[0]?.artifacts[0];
      expect(runnerArtifact?.href).toBeTruthy();
      const runnerDownload = await getArtifact(
        authedRequest(`http://localhost${runnerArtifact!.href}`),
        {
          params: Promise.resolve({
            id: runnerTask.id,
            sessionId: runnerBody.sessions[0]!.id,
            artifactId: runnerArtifact!.id,
          }),
        },
      );
      const runnerBytes = Buffer.from(await runnerDownload.arrayBuffer()).toString("utf8");
      expect(runnerBytes).not.toContain("worker-env-secret-value");
      expect(runnerBytes).toContain("[redacted]");
    } finally {
      if (previous === undefined) delete process.env.GITHUB_TOKEN;
      else process.env.GITHUB_TOKEN = previous;
    }

    const stolen = await getArtifact(
      authedRequest(`http://localhost${artifact!.href}`, { userId: "other" }),
      {
        params: Promise.resolve({
          id: task.id,
          sessionId: session.id,
          artifactId: artifact!.id,
        }),
      },
    );
    expect(stolen.status).toBe(404);
  });
});
