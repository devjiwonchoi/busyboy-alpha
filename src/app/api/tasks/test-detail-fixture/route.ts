import { deflateSync } from "node:zlib";
import { attachmentStorageKey, putAttachmentBytes } from "@/lib/attachments/storage";
import { createScopedDb } from "@/lib/db/scoped";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { newId } from "@/lib/ids";
import { persistStepSession } from "@/lib/runner/step-session";
import { withAuth } from "@/lib/with-auth";

function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(tag: string, data: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length, 0);
  header.write(tag, 4, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(tag, "ascii"), data])), 0);
  return Buffer.concat([header, data, crc]);
}

function fixtureScreenshot(kind: "home" | "error" | "docs") {
  const width = 640;
  const height = 400;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  const paint = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = y * (width * 3 + 1) + 1 + x * 3;
    raw[offset] = r;
    raw[offset + 1] = g;
    raw[offset + 2] = b;
  };
  const fill = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: number,
    g: number,
    b: number,
  ) => {
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) paint(x, y, r, g, b);
    }
  };
  fill(0, 0, width, height, 246, 246, 244);
  fill(0, 0, width, 36, 232, 232, 228);
  fill(12, 12, 24, 24, 255, 95, 87);
  fill(30, 12, 42, 24, 254, 188, 46);
  fill(48, 12, 60, 24, 40, 200, 64);
  fill(90, 10, 420, 26, 255, 255, 255);
  if (kind === "error") {
    fill(0, 36, width, height, 255, 255, 255);
    fill(48, 120, 88, 160, 220, 50, 47);
    fill(48, 190, 420, 214, 30, 30, 30);
    fill(48, 230, 280, 246, 120, 120, 120);
  } else if (kind === "docs") {
    fill(0, 36, 160, height, 250, 250, 248);
    fill(188, 72, 520, 104, 20, 20, 20);
    fill(188, 120, 560, 210, 24, 24, 24);
    fill(188, 240, 230, 256, 40, 160, 80);
  } else {
    fill(0, 36, 160, height, 250, 250, 248);
    fill(188, 80, 560, 120, 20, 20, 20);
    fill(188, 150, 520, 186, 236, 236, 232);
    fill(188, 220, 230, 236, 40, 160, 80);
    fill(188, 252, 250, 268, 40, 160, 80);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const HOME_PNG = fixtureScreenshot("home");
const ERROR_PNG = fixtureScreenshot("error");
const DOCS_PNG = fixtureScreenshot("docs");

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

export async function POST(request: Request) {
  if (!fixtureRouteEnabled()) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return withAuth(request, async (user) => {
    if (!fixtureRouteEnabled()) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const db = createScopedDb(user.id);
    const task = await db.insertTask({
      intention: "Write local setup guide",
      endState: "It should run the app locally.",
      steps: [
        "Verify setup on a clean machine",
        "Document installation",
        "Document running the app",
      ],
      status: "in_progress",
      repoFullName: "example/busyboy",
    });
    await db.updateTask(task.id, { currentStep: 2 });

    const passedShot = await persistStepSession({
      userId: user.id,
      taskId: task.id,
      attempt: 1,
      runnerId: "local:macbook",
      runnerKind: "local",
      cli: "claude",
      cliSessionId: "8f3a2c91-6b4e",
      stepIndex: 0,
      stepTitle: "Verify setup on a clean machine",
      commitSha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      commitMessage: "Clarify local setup instructions",
      thread: {
        messages: [
          { role: "assistant", content: "Following the guide on a fresh clone." },
          { role: "assistant", content: "The app runs locally. Creating a task worked, too." },
        ],
        toolCalls: [],
        commands: [
          {
            command: "npm ci && npm run dev",
            output: "Ready on http://localhost:3000",
            exitCode: 0,
          },
          {
            command: "npm test",
            output: "✓ starts dev server\n✓ serves localhost:3000\n✓ shows home page\n✓ creates a task\n✓ saves a task\n\nTests: 12 passed",
            exitCode: 0,
          },
        ],
        fileEdits: [{ path: "README.md", action: "update", additions: 4, deletions: 2 }],
        commitSha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commitMessage: "Clarify local setup instructions",
        events: [
          { type: "message", role: "assistant", content: "Following the guide on a fresh clone." },
          {
            type: "command",
            command: "npm ci && npm run dev",
            output: "Ready on http://localhost:3000",
            exitCode: 0,
          },
          {
            type: "command",
            command: "npm test",
            output:
              "✓ starts dev server\n✓ serves localhost:3000\n✓ shows home page\n✓ creates a task\n✓ saves a task\n\nTests: 12 passed",
            exitCode: 0,
          },
          { type: "edit", path: "README.md", additions: 4, deletions: 2 },
          { type: "message", role: "assistant", content: "The app runs locally. Creating a task worked, too." },
          {
            type: "commit",
            sha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            message: "Clarify local setup instructions",
          },
        ],
      },
      artifacts: [
        {
          name: "local-app.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "command", index: 1 },
          bytes: HOME_PNG,
        },
        {
          name: "setup-report.md",
          contentType: "text/markdown",
          kind: "file",
          threadRef: { kind: "file", index: 0 },
          bytes: Buffer.from("# Local setup verification\n\nRan on MacBook.\n"),
        },
      ],
    });
    const passedArtifacts = await db.listTaskStepArtifacts(passedShot.id);
    const passedImage = passedArtifacts.find((artifact) => artifact.kind === "screenshot");
    const report = passedArtifacts.find((artifact) => artifact.name === "setup-report.md");
    if (passedImage) {
      await db.updateTaskStepSession(passedShot.id, {
        thread: {
          ...passedShot.thread,
          events: [
            { type: "message", role: "assistant", content: "Following the guide on a fresh clone." },
            {
              type: "command",
              command: "npm ci && npm run dev",
              output: "Ready on http://localhost:3000",
              exitCode: 0,
            },
            {
              type: "command",
              command: "npm test",
              output:
                "✓ starts dev server\n✓ serves localhost:3000\n✓ shows home page\n✓ creates a task\n✓ saves a task\n\nTests: 12 passed",
              exitCode: 0,
            },
            { type: "edit", path: "README.md", additions: 4, deletions: 2 },
            { type: "artifact", artifactIds: [passedImage.id] },
            ...(report ? [{ type: "file" as const, artifactId: report.id }] : []),
            { type: "message", role: "assistant", content: "The app runs locally. Creating a task worked, too." },
            {
              type: "commit",
              sha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              message: "Clarify local setup instructions",
            },
          ],
        },
      });
    }

    const failedSession = await persistStepSession({
      userId: user.id,
      taskId: task.id,
      attempt: 1,
      runnerId: "cloud:sandbox",
      runnerKind: "cloud",
      cli: "codex",
      cliSessionId: "6c2e91b0-aaaa",
      stepIndex: 1,
      stepTitle: "Document installation",
      status: "failed",
      thread: {
        messages: [{ role: "assistant", content: "Checking installation in a clean environment." }],
        toolCalls: [],
        commands: [
          {
            command: "pnpm dev",
            output: "Starting development server…\nError: port 3000 is in use\nProcess exited with code 1",
            exitCode: 1,
          },
        ],
        fileEdits: [
          { path: "README.md", action: "update", additions: 18, deletions: 4 },
          { path: "CONTRIBUTING.md", action: "update", additions: 12, deletions: 3 },
        ],
        commitSha: "6c2e91baaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commitMessage: "Document project installation",
      },
      artifacts: [
        {
          name: "local-app-error.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "command", index: 0 },
          bytes: ERROR_PNG,
        },
        {
          name: "install-preview.png",
          contentType: "image/png",
          kind: "screenshot",
          threadRef: { kind: "command", index: 0 },
          bytes: DOCS_PNG,
        },
        {
          name: "install-log.txt",
          contentType: "text/plain",
          kind: "file",
          threadRef: { kind: "file", index: 0 },
          bytes: Buffer.from("412 packages installed\nexit 0\n"),
        },
      ],
    });
    const failedArtifacts = await db.listTaskStepArtifacts(failedSession.id);
    const failedImage = failedArtifacts.find((artifact) => artifact.name === "local-app-error.png");
    const failedPreview = failedArtifacts.find((artifact) => artifact.name === "install-preview.png");
    const installLog = failedArtifacts.find((artifact) => artifact.name === "install-log.txt");
    await db.updateTaskStepSession(failedSession.id, {
      thread: {
        ...failedSession.thread,
        commands: [
          {
            command: "npm ci",
            output: "412 packages installed",
            exitCode: 0,
          },
          {
            command: "npm run docs:check",
            output: "All documentation links are valid",
            exitCode: 0,
          },
        ],
        events: [
          {
            type: "message",
            role: "assistant",
            content: "Checking installation in a clean environment.",
          },
          {
            type: "command",
            command: "npm ci",
            output: "412 packages installed",
            exitCode: 0,
          },
          { type: "edit", path: "README.md", additions: 18, deletions: 4 },
          { type: "edit", path: "CONTRIBUTING.md", additions: 12, deletions: 3 },
          {
            type: "artifact",
            artifactIds: [failedImage?.id, failedPreview?.id].filter(
              (id): id is string => Boolean(id),
            ),
          },
          ...(installLog ? [{ type: "file" as const, artifactId: installLog.id }] : []),
          {
            type: "command",
            command: "npm run docs:check",
            output: "All documentation links are valid",
            exitCode: 0,
          },
          { type: "message", role: "assistant", content: "Installation docs are ready." },
          {
            type: "commit",
            sha: "6c2e91baaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            message: "Document project installation",
          },
        ],
      },
    });

    const running = await db.insertTaskStepSession({
      id: crypto.randomUUID(),
      taskId: task.id,
      attempt: 1,
      runnerId: "local:macbook",
      runnerKind: "local",
      cli: "claude",
      cliSessionId: "3c7d9e20-a815",
      resumeCommand: "claude --resume 3c7d9e20-a815",
      thread: {
        messages: [
          { role: "assistant", content: "Checking the development server." },
          { role: "assistant", content: "Now checking the updated guide." },
        ],
        toolCalls: [],
        commands: [
          {
            command: "npm run dev",
            output: "Ready on http://localhost:3000",
            exitCode: 0,
          },
        ],
        fileEdits: [
          { path: "README.md", action: "update", additions: 14, deletions: 3 },
          { path: "docs/development.md", action: "update", additions: 9, deletions: 1 },
        ],
        commitSha: "b42d807aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commitMessage: "Document running the app",
        events: [
          { type: "message", role: "assistant", content: "Checking the development server." },
          {
            type: "command",
            command: "npm run dev",
            output: "Ready on http://localhost:3000",
            exitCode: 0,
          },
          { type: "edit", path: "README.md", additions: 14, deletions: 3 },
          { type: "edit", path: "docs/development.md", additions: 9, deletions: 1 },
          {
            type: "commit",
            sha: "b42d807aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            message: "Document running the app",
          },
          { type: "message", role: "assistant", content: "Now checking the updated guide." },
        ],
      },
      commitSha: "b42d807aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      jobId: null,
      stepIndex: 2,
      stepTitle: "Document running the app",
      status: "running",
      startedAt: new Date(Date.now() - 3 * 60_000),
      finishedAt: null,
      commitMessage: "Document running the app",
    });
    if (running) {
      const runningShotId = newId();
      const runningShotKey = attachmentStorageKey(user.id, runningShotId);
      await putAttachmentBytes(runningShotKey, DOCS_PNG, "image/png");
      await db.insertTaskStepArtifact({
        id: runningShotId,
        sessionId: running.id,
        taskId: task.id,
        jobId: null,
        name: "docs-preview.png",
        contentType: "image/png",
        sizeBytes: DOCS_PNG.byteLength,
        kind: "screenshot",
        threadRef: { kind: "command", index: 0 },
        storageKey: runningShotKey,
      });
      const runningFileId = newId();
      const runningFileKey = attachmentStorageKey(user.id, runningFileId);
      const runningFile = Buffer.from("# Running the app\n");
      await putAttachmentBytes(runningFileKey, runningFile, "text/markdown");
      await db.insertTaskStepArtifact({
        id: runningFileId,
        sessionId: running.id,
        taskId: task.id,
        jobId: null,
        name: "docs-preview.md",
        contentType: "text/markdown",
        sizeBytes: runningFile.byteLength,
        kind: "file",
        threadRef: { kind: "file", index: 0 },
        storageKey: runningFileKey,
      });
      await db.updateTaskStepSession(running.id, {
        thread: {
          ...running.thread,
          events: [
            { type: "message", role: "assistant", content: "Checking the development server." },
            {
              type: "command",
              command: "npm run dev",
              output: "Ready on http://localhost:3000",
              exitCode: 0,
            },
            { type: "edit", path: "README.md", additions: 14, deletions: 3 },
            { type: "edit", path: "docs/development.md", additions: 9, deletions: 1 },
            { type: "artifact", artifactIds: [runningShotId] },
            { type: "file", artifactId: runningFileId },
            {
              type: "commit",
              sha: "b42d807aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              message: "Document running the app",
            },
            { type: "message", role: "assistant", content: "Now checking the updated guide." },
          ],
        },
      });
    }

    const checkedAt = new Date();
    checkedAt.setHours(12, 41, 0, 0);
    const passed = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should run the app locally.",
      kind: "auto",
      status: "passed",
      checkedAt,
      howChecked: "Ran pnpm dev, opened localhost:3000, and saw the home page.",
      evidence: [
        {
          kind: "screenshot",
          artifactId: passedImage?.id,
          sessionId: passedShot.id,
          caption: "The app running on localhost:3000",
        },
        {
          kind: "output",
          text: "✓ starts dev server\n✓ serves localhost:3000\n✓ shows home page\n✓ creates a task\n✓ saves a task\n\nTests: 12 passed",
        },
      ],
      sessionId: passedShot.id,
      stepId: "0",
    });
    const failed = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should run the app locally.",
      kind: "auto",
      status: "failed",
      checkedAt,
      howChecked: "Ran pnpm dev, then opened localhost:3000.",
      failure: "The home page didn't load.",
      evidence: [
        {
          kind: "screenshot",
          artifactId: failedImage?.id,
          sessionId: failedSession.id,
          caption: "localhost:3000 refused the connection",
        },
        {
          kind: "output",
          text: "$ pnpm dev\nStarting development server…\nError: port 3000 is in use\nProcess exited with code 1\nGET http://localhost:3000\nERR_CONNECTION_REFUSED",
        },
      ],
      sessionId: failedSession.id,
      stepId: "1",
    });
    const human = await db.insertTaskCheck({
      taskId: task.id,
      text: "It should be easy to follow.",
      kind: "human",
      status: "pending",
      howChecked: "Read the updated setup guide.\nSee if a new contributor could follow it.",
      evidence: [
        {
          kind: "screenshot",
          artifactId: passedImage?.id,
          sessionId: passedShot.id,
          caption: "Preview of the updated setup guide",
        },
      ],
      sessionId: passedShot.id,
      stepId: "0",
    });

    return Response.json({
      task: { id: task.id, refNumber: task.refNumber },
      checks: {
        passed: passed?.id,
        failed: failed?.id,
        human: human?.id,
      },
      sessions: {
        local: passedShot.id,
        cloud: failedSession.id,
        running: running?.id,
      },
      steps: { local: "0", cloud: "1", running: "2" },
    });
  });
}
