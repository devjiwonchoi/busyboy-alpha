import { deflateSync } from "node:zlib";
import { attachmentStorageKey, putAttachmentBytes } from "@/lib/attachments/storage";
import { createScopedDb } from "@/lib/db/scoped";
import type { StepSessionEvent } from "@/lib/db/schema";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { newId } from "@/lib/ids";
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

async function storeTaskFile(
  db: ReturnType<typeof createScopedDb>,
  userId: string,
  taskId: string,
  input: {
    filename: string;
    contentType: string;
    bytes: Buffer;
    purpose?: "screenshot" | "upload";
  },
) {
  const id = newId();
  const storageKey = attachmentStorageKey(userId, id);
  await putAttachmentBytes(storageKey, input.bytes, input.contentType);
  await db.insertAttachment({
    id,
    taskId,
    filename: input.filename,
    contentType: input.contentType,
    sizeBytes: input.bytes.byteLength,
    kind: input.contentType.startsWith("image/") ? "image" : "text",
    purpose: input.purpose ?? (input.contentType.startsWith("image/") ? "screenshot" : "upload"),
    storageKey,
  });
  return id;
}

async function writeStepActivity(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
  index: number,
  events: StepSessionEvent[],
  summary?: string,
) {
  await db.insertTaskEvent({
    taskId,
    type: "step_boundary",
    payload: { index },
  });
  for (const event of events) {
    await db.insertTaskEvent({
      taskId,
      type: "step_activity",
      payload: { index, event },
    });
  }
  if (summary) {
    await db.insertTaskEvent({
      taskId,
      type: "step_completed",
      payload: { index, summary },
    });
  }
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
    // Chat loads GET /api/tasks/:id, which stalls silent in_progress runs.
    // Hold lastProgressAt ahead of the e2e stall window so this fixture stays live.
    await db.updateTask(task.id, {
      currentStep: 2,
      lastProgressAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    await db.insertTaskEvent({ taskId: task.id, type: "started", payload: {} });

    const passedImage = await storeTaskFile(db, user.id, task.id, {
      filename: "local-app.png",
      contentType: "image/png",
      bytes: HOME_PNG,
      purpose: "screenshot",
    });
    const report = await storeTaskFile(db, user.id, task.id, {
      filename: "setup-report.md",
      contentType: "text/markdown",
      bytes: Buffer.from("# Local setup verification\n\nRan in the cloud sandbox.\n"),
    });
    await writeStepActivity(
      db,
      task.id,
      0,
      [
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
        { type: "artifact", artifactIds: [passedImage] },
        { type: "file", artifactId: report },
        {
          type: "message",
          role: "assistant",
          content: "The app runs locally. Creating a task worked, too.",
        },
        {
          type: "commit",
          sha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          message: "Clarify local setup instructions",
        },
      ],
      "The app runs locally. Creating a task worked, too.",
    );

    const failedImage = await storeTaskFile(db, user.id, task.id, {
      filename: "local-app-error.png",
      contentType: "image/png",
      bytes: ERROR_PNG,
      purpose: "screenshot",
    });
    const failedPreview = await storeTaskFile(db, user.id, task.id, {
      filename: "install-preview.png",
      contentType: "image/png",
      bytes: DOCS_PNG,
      purpose: "screenshot",
    });
    const installLog = await storeTaskFile(db, user.id, task.id, {
      filename: "install-log.txt",
      contentType: "text/plain",
      bytes: Buffer.from("412 packages installed\nexit 0\n"),
    });
    await writeStepActivity(
      db,
      task.id,
      1,
      [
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
        { type: "artifact", artifactIds: [failedImage, failedPreview] },
        { type: "file", artifactId: installLog },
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
      "Installation docs are ready.",
    );

    const runningShot = await storeTaskFile(db, user.id, task.id, {
      filename: "docs-preview.png",
      contentType: "image/png",
      bytes: DOCS_PNG,
      purpose: "screenshot",
    });
    const runningFile = await storeTaskFile(db, user.id, task.id, {
      filename: "docs-preview.md",
      contentType: "text/markdown",
      bytes: Buffer.from("# Running the app\n"),
    });
    await writeStepActivity(db, task.id, 2, [
      { type: "message", role: "assistant", content: "Checking the development server." },
      {
        type: "command",
        command: "npm run dev",
        output: "Ready on http://localhost:3000",
        exitCode: 0,
      },
      { type: "edit", path: "README.md", additions: 14, deletions: 3 },
      { type: "edit", path: "docs/development.md", additions: 9, deletions: 1 },
      { type: "artifact", artifactIds: [runningShot] },
      { type: "file", artifactId: runningFile },
      {
        type: "commit",
        sha: "b42d807aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        message: "Document running the app",
      },
      { type: "message", role: "assistant", content: "Now checking the updated guide." },
    ]);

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
          artifactId: passedImage,
          sessionId: "0",
          caption: "The app running on localhost:3000",
        },
        {
          kind: "output",
          text: "✓ starts dev server\n✓ serves localhost:3000\n✓ shows home page\n✓ creates a task\n✓ saves a task\n\nTests: 12 passed",
        },
      ],
      sessionId: "0",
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
          artifactId: failedImage,
          sessionId: "1",
          caption: "localhost:3000 refused the connection",
        },
        {
          kind: "output",
          text: "$ pnpm dev\nStarting development server…\nError: port 3000 is in use\nProcess exited with code 1\nGET http://localhost:3000\nERR_CONNECTION_REFUSED",
        },
      ],
      sessionId: "1",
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
          artifactId: passedImage,
          sessionId: "0",
          caption: "Preview of the updated setup guide",
        },
      ],
      sessionId: "0",
      stepId: "0",
    });

    return Response.json({
      task: { id: task.id, refNumber: task.refNumber },
      checks: {
        passed: passed?.id,
        failed: failed?.id,
        human: human?.id,
      },
      sessions: { passed: "0", failed: "1", running: "2" },
      steps: { passed: "0", failed: "1", running: "2", local: "0", cloud: "1" },
    });
  });
}
