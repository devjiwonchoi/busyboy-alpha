import { deflateSync } from "node:zlib";
import { attachmentStorageKey, putAttachmentBytes } from "@/lib/attachments/storage";
import { getDb } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { usageLogs, type StepSessionEvent } from "@/lib/db/schema";
import { isProductionRuntime, isTestAuthEnabled } from "@/lib/env";
import { newId } from "@/lib/ids";
import { syncTaskProgress } from "@/lib/task-progress";
import { withAuth } from "@/lib/with-auth";

const FIXTURE_RETRO_COST = "Cost: $0.0000";

function fixtureRememberNext(succeeded: boolean, failure: string): string {
  return [
    succeeded
      ? "Reuse the research brief and CI notes on the next similar task."
      : failure,
    "Do similar work cheaper by cutting retries and unused model calls.",
    FIXTURE_RETRO_COST,
  ].join(" ");
}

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

function fixtureScreenshot() {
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
  fill(0, 0, width, height, 244, 244, 245);
  fill(0, 0, width, 36, 228, 228, 231);
  fill(14, 12, 26, 24, 161, 161, 170);
  fill(34, 12, 46, 24, 161, 161, 170);
  fill(54, 12, 66, 24, 161, 161, 170);
  fill(48, 72, 328, 94, 63, 63, 70);
  fill(48, 118, 568, 130, 161, 161, 170);
  fill(48, 142, 528, 154, 161, 161, 170);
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

const SHOT_PNG = fixtureScreenshot();
const HOLD_PROGRESS = () => new Date(Date.now() + 24 * 60 * 60 * 1000);
const CHECKED_AT = new Date("2027-01-02T01:31:00.000Z");

function fixtureRouteEnabled() {
  return !isProductionRuntime() && isTestAuthEnabled();
}

async function storeTaskFile(
  db: ReturnType<typeof createScopedDb>,
  userId: string,
  taskId: string,
  filename: string,
  bytes: Buffer,
  contentType: string,
) {
  const id = newId();
  const storageKey = attachmentStorageKey(userId, id);
  await putAttachmentBytes(storageKey, bytes, contentType);
  await db.insertAttachment({
    id,
    taskId,
    filename,
    contentType,
    sizeBytes: bytes.byteLength,
    kind: contentType.startsWith("image/") ? "image" : "text",
    purpose: contentType.startsWith("image/") ? "screenshot" : "upload",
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

async function paintChecks(
  db: ReturnType<typeof createScopedDb>,
  taskId: string,
  rows: Array<{
    status: "pending" | "passed" | "failed";
    howChecked?: string | null;
    failure?: string | null;
    evidence?: Array<{
      kind: "screenshot" | "output" | "log" | "file";
      artifactId?: string;
      text?: string;
      caption?: string;
      sessionId?: string;
    }>;
    sessionId?: string | null;
    stepId?: string | null;
  }>,
) {
  await syncTaskProgress(db.userId, taskId);
  const checks = await db.listTaskProgressChecks(taskId);
  for (const [index, patch] of rows.entries()) {
    const check = checks[index];
    if (!check) continue;
    await db.updateTaskCheck(check.id, {
      status: patch.status,
      howChecked: patch.howChecked ?? null,
      failure: patch.failure ?? null,
      evidence: patch.evidence ?? [],
      sessionId: patch.sessionId ?? null,
      stepId: patch.stepId ?? null,
      checkedAt: patch.status === "pending" ? null : CHECKED_AT,
    });
  }
  return db.listTaskProgressChecks(taskId);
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
    const alpha = await db.insertProject({
      name: "busyboy-alpha",
      kind: "project",
      status: "active",
      repoFullName: "example/busyboy-alpha",
    });
    const site = await db.insertProject({
      name: "marketing-site",
      kind: "project",
      status: "active",
      repoFullName: "example/marketing-site",
    });

    const setup = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Review local setup guide",
      intention: "Help new contributors run the project locally.",
      endState:
        "It should run the app locally.\nThe setup guide should include a troubleshooting section.\nIt should be easy to follow.",
      steps: [
        "Check existing instructions",
        "Document installation",
        "Document running the app",
        "Verify setup on a clean machine",
        "Open a pull request",
      ],
      status: "needs_you",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(setup.id, {
      currentStep: 1,
      loopPhase: "review",
      lastProgressAt: HOLD_PROGRESS(),
      researchBrief: {
        summary:
          "New contributors need exact prerequisites and one command per step. Add a short troubleshooting section for common installation and environment errors.",
        sources: [
          {
            title: "Next.js installation guide",
            url: "https://nextjs.org/docs/app/getting-started/installation",
          },
          { title: "Contributor onboarding", url: "https://www.notion.so" },
          { title: "New contributor setup issues", url: "https://slack.com" },
        ],
        findings: [],
        practices: [],
      },
      needsYouAction: {
        label: "Connect GitHub",
        kind: "reconnect_github",
        payload: { href: "/settings" },
        reason: "GitHub isn’t connected yet.",
        attempts: [],
      },
      codingSessions: [
        {
          id: "code1",
          text: "Install setup checks",
          prUrl: "https://github.com/example/busyboy-alpha/pull/160",
          prState: "open",
        },
      ],
    });

    const shotId = await storeTaskFile(
      db,
      user.id,
      setup.id,
      "setup-guide.png",
      SHOT_PNG,
      "image/png",
    );
    const installShotId = await storeTaskFile(
      db,
      user.id,
      setup.id,
      "install-log.png",
      SHOT_PNG,
      "image/png",
    );
    const reportId = await storeTaskFile(
      db,
      user.id,
      setup.id,
      "setup-report.md",
      Buffer.from("# Setup report\n\nTroubleshooting section is missing.\n"),
      "text/markdown",
    );
    await writeStepActivity(
      db,
      setup.id,
      0,
      [
        { type: "command", command: "git clone example/busyboy-alpha", output: "Cloned", exitCode: 0 },
        { type: "message", role: "assistant", content: "Checked the existing instructions." },
      ],
      "Checked the existing instructions.",
    );
    await writeStepActivity(db, setup.id, 1, [
      { type: "command", command: "git clone example/busyboy-alpha", output: "Cloned", exitCode: 0 },
      { type: "command", command: "pnpm install", output: "Done", exitCode: 0 },
      { type: "edit", path: "README.md", additions: 12, deletions: 2 },
      {
        type: "commit",
        sha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        message: "Clarify local setup",
      },
      { type: "artifact", artifactIds: [installShotId] },
      { type: "file", artifactId: reportId },
      {
        type: "message",
        role: "assistant",
        content: "Writing the installation steps from a clean clone.",
      },
    ]);

    const setupChecks = await paintChecks(db, setup.id, [
      {
        status: "passed",
        howChecked: "Read the setup guide pull request",
        evidence: [
          {
            kind: "screenshot",
            artifactId: shotId,
            sessionId: "1",
            caption: "Screenshot of the setup guide",
          },
        ],
        sessionId: "1",
        stepId: "1",
      },
      {
        status: "failed",
        howChecked:
          "Read the setup guide pull request\nFollowed the install steps on a clean clone",
        failure: "The setup guide has no troubleshooting section.",
        evidence: [
          {
            kind: "screenshot",
            artifactId: shotId,
            sessionId: "1",
            caption: "Screenshot of the setup guide",
          },
          {
            kind: "output",
            text: "$ pnpm build\n✓ Compiled successfully\n$ node scripts/check-guide.mjs\n✗ Missing section: Troubleshooting",
          },
        ],
        sessionId: "1",
        stepId: "1",
      },
      {
        status: "pending",
        howChecked: "Read the updated setup guide.",
        sessionId: "1",
        stepId: "1",
      },
    ]);

    const slack = await db.insertTask({
      shortTitle: "Connect Slack notifications",
      intention: "Get notified in Slack when a task needs me.",
      endState: "It should post to the chosen Slack channel.",
      steps: ["Connect the Slack workspace", "Send a test message"],
      status: "needs_you",
    });
    await db.updateTask(slack.id, {
      loopPhase: "align",
      lastProgressAt: HOLD_PROGRESS(),
      needsYouAction: {
        label: "Choose a notification",
        kind: "custom",
        payload: {},
        reason: "BusyBoy needs to know where to reach you.",
        attempts: [],
      },
    });

    const pricing = await db.insertTask({
      projectId: site.id,
      shortTitle: "Check the pricing page copy",
      intention: "Make sure the pricing page says the same thing as the plan sheet.",
      endState: "It should list the same three plans.\nIt should read clearly to a new customer.",
      steps: ["Compare the page with the plan sheet", "Take screenshots of the pricing page"],
      status: "needs_you",
      repoFullName: "example/marketing-site",
    });
    await db.updateTask(pricing.id, {
      currentStep: 2,
      loopPhase: "retro",
      lastProgressAt: HOLD_PROGRESS(),
      needsYouAction: {
        label: "Verify",
        kind: "custom",
        payload: {},
        reason: "One check needs you to verify it.",
        attempts: [],
      },
    });
    const pricingChecks = await paintChecks(db, pricing.id, [
      { status: "passed", howChecked: "Compared the live page with the plan sheet." },
      { status: "pending", howChecked: "Read the pricing page as a new customer." },
    ]);
    if (pricingChecks[1]) {
      await db.updateTaskCheck(pricingChecks[1].id, { kind: "human" });
    }

    const screenshot = await db.insertTask({
      shortTitle: "Capture example.com screenshot",
      intention: "Save a screenshot of example.com for the weekly report.",
      endState: "It should save a full-page screenshot.",
      steps: ["Open example.com", "Save the screenshot"],
      status: "failed",
    });
    await db.updateTask(screenshot.id, {
      currentStep: 0,
      loopPhase: "execute",
      lastProgressAt: HOLD_PROGRESS(),
      result: "The page didn’t load after three tries.",
      loopError: "The page didn’t load after three tries.",
      recoveryActive: true,
    });
    await writeStepActivity(db, screenshot.id, 0, [
      {
        type: "command",
        command: "open https://example.com",
        output: "Timed out",
        exitCode: 1,
      },
    ]);
    await paintChecks(db, screenshot.id, [
      {
        status: "failed",
        howChecked: "Opened example.com three times.",
        failure: "The page didn’t load after three tries.",
      },
    ]);

    const devGuide = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Write local development guide",
      intention: "Explain how to develop on the project day to day.",
      endState: "It should cover running tests.\nIt should cover the dev server.",
      steps: ["Read the current scripts", "Write the guide", "Open a pull request"],
      status: "in_progress",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(devGuide.id, {
      currentStep: 1,
      loopPhase: "execute",
      lastProgressAt: HOLD_PROGRESS(),
      codingSessions: [
        {
          id: "code1",
          text: "Add installation scripts",
          prUrl: "https://github.com/example/busyboy-alpha/pull/165",
          prState: "merged",
        },
        {
          id: "code2",
          text: "Document test commands",
          prUrl: "https://github.com/example/busyboy-alpha/pull/166",
          prState: "open",
        },
        {
          id: "code3",
          text: "Automate guide generation",
          prUrl: "https://github.com/example/busyboy-alpha/pull/167",
          prState: "canceled",
        },
      ],
    });

    const readme = await db.insertTask({
      shortTitle: "Add MVP status to README",
      intention: "Tell visitors the project is an early MVP.",
      endState: "It should show an MVP note at the top of the README.",
      steps: ["Add the MVP note", "Open a pull request"],
      status: "in_progress",
    });
    await db.updateTask(readme.id, {
      currentStep: 2,
      loopPhase: "ready_for_review",
      lastProgressAt: HOLD_PROGRESS(),
      prUrl: "https://github.com/example/busyboy-alpha/pull/208",
      prNumber: 208,
      ciState: "pending",
      prState: "open",
      result: "Checks running",
      codingSessions: [
        {
          id: "code1",
          text: "Add MVP status to README",
          prUrl: "https://github.com/example/busyboy-alpha/pull/208",
          prState: "open",
        },
      ],
    });
    await paintChecks(db, readme.id, [
      { status: "passed", howChecked: "Read the README heading." },
    ]);

    const ghApp = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Document GitHub App setup",
      intention: "Explain how to install the GitHub App.",
      endState: "It should list every permission the app needs.",
      steps: ["List the app permissions"],
      status: "todo",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(ghApp.id, { loopPhase: "align", lastProgressAt: HOLD_PROGRESS() });

    const daily = await db.insertTask({
      shortTitle: "Send daily task summary",
      intention: "Send a short summary of today’s tasks every evening.",
      endState: "It should arrive once a day.",
      steps: ["Draft the summary format"],
      status: "todo",
    });
    await db.updateTask(daily.id, { loopPhase: "align", lastProgressAt: HOLD_PROGRESS() });

    const release = await db.insertTask({
      shortTitle: "Draft release notes",
      intention: "Summarize what changed in this release.",
      endState: "It should list every merged change.",
      steps: ["Collect merged changes", "Write the notes"],
      status: "done",
    });
    await db.updateTask(release.id, {
      currentStep: 2,
      loopPhase: "retro",
      prUrl: "https://github.com/example/busyboy-alpha/pull/201",
      prNumber: 201,
      ciState: "success",
      prState: "merged",
      result: "Merged",
      codingSessions: [
        {
          id: "code1",
          text: "Publish release notes",
          prUrl: "https://github.com/example/busyboy-alpha/pull/201",
          prState: "merged",
        },
      ],
    });
    await db.insertRetro({
      taskId: release.id,
      prUrl: "https://github.com/example/busyboy-alpha/pull/201",
      prNumber: 201,
      outcome: "merged",
      wentWell: "Merged",
      rememberNext: fixtureRememberNext(true, "Merged"),
    });

    const signin = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Fix sign-in redirect",
      intention: "Send people back to the page they came from after sign-in.",
      endState: "It should return to the original page.",
      steps: ["Find the redirect bug", "Fix and open a pull request"],
      status: "done",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(signin.id, {
      currentStep: 2,
      loopPhase: "retro",
      prUrl: "https://github.com/example/busyboy-alpha/pull/197",
      prNumber: 197,
      ciState: "success",
      prState: "merged",
      result: "Merged",
      codingSessions: [
        {
          id: "code1",
          text: "Fix the sign-in redirect",
          prUrl: "https://github.com/example/busyboy-alpha/pull/197",
          prState: "merged",
        },
        {
          id: "code2",
          text: "Try a new redirect handler",
          prUrl: "https://github.com/example/busyboy-alpha/pull/196",
          prState: "closed",
        },
        {
          id: "code3",
          text: "Add regression tests",
          prUrl: "https://github.com/example/busyboy-alpha/pull/198",
          prState: "merged",
        },
      ],
    });
    await db.insertRetro({
      taskId: signin.id,
      projectId: alpha.id,
      prUrl: "https://github.com/example/busyboy-alpha/pull/197",
      prNumber: 197,
      repoFullName: "example/busyboy-alpha",
      outcome: "merged",
      wentWell: "The fix was small and the test caught the old bug.",
      rememberNext: "Next time, check the redirect on mobile too.",
    });

    const banner = await db.insertTask({
      projectId: site.id,
      shortTitle: "Remove old beta banner",
      intention: "Remove the beta banner from the home page.",
      endState: "It should no longer show the beta banner.",
      steps: ["Find the banner", "Remove it"],
      status: "canceled",
      repoFullName: "example/marketing-site",
    });
    await db.updateTask(banner.id, {
      currentStep: 1,
      loopPhase: "execute",
      prUrl: "https://github.com/example/marketing-site/pull/41",
      prNumber: 41,
      prState: "canceled",
      result: "You canceled this task.",
      codingSessions: [
        {
          id: "code1",
          text: "Remove beta banner",
          prUrl: "https://github.com/example/marketing-site/pull/41",
          prState: "canceled",
        },
      ],
    });
    await db.insertRetro({
      taskId: banner.id,
      projectId: site.id,
      prUrl: "https://github.com/example/marketing-site/pull/41",
      prNumber: 41,
      repoFullName: "example/marketing-site",
      outcome: "canceled",
      wentWell: "You canceled this task.",
      rememberNext: fixtureRememberNext(false, "You canceled this task."),
    });

    const matchPrototype = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Match app to the prototype",
      intention: "Make the app match the prototype.",
      endState: "It should match the prototype.",
      steps: ["Open a pull request"],
      status: "ready_for_review",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(matchPrototype.id, {
      currentStep: 1,
      loopPhase: "ready_for_review",
      lastProgressAt: HOLD_PROGRESS(),
      prUrl: "https://github.com/example/busyboy-alpha/pull/164",
      prNumber: 164,
      ciState: "success",
      prState: "open",
      result: "Checks passed",
      codingSessions: [
        {
          id: "code1",
          text: "Match app to the prototype",
          prUrl: "https://github.com/example/busyboy-alpha/pull/164",
          prState: "open",
        },
      ],
    });

    const researchSummary = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Summarize contributor feedback",
      intention: "Collect feedback from new contributors.",
      endState: "It should collect feedback from new contributors.",
      steps: ["Write the summary"],
      status: "done",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(researchSummary.id, {
      currentStep: 1,
      loopPhase: "retro",
      result: "Summarized contributor feedback.",
    });
    await db.insertRetro({
      taskId: researchSummary.id,
      projectId: alpha.id,
      repoFullName: "example/busyboy-alpha",
      outcome: "completed",
      wentWell: "Summarized contributor feedback.",
      rememberNext: fixtureRememberNext(true, "Summarized contributor feedback."),
    });

    const oldOnboarding = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Replace onboarding flow",
      intention: "Try a shorter onboarding flow.",
      endState: "It should try a shorter onboarding flow.",
      steps: ["Open a pull request"],
      status: "canceled",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(oldOnboarding.id, {
      currentStep: 1,
      loopPhase: "retro",
      prUrl: "https://github.com/example/busyboy-alpha/pull/158",
      prNumber: 158,
      prState: "closed",
      result: "The pull request closed without merging.",
      codingSessions: [
        {
          id: "code1",
          text: "Replace onboarding flow",
          prUrl: "https://github.com/example/busyboy-alpha/pull/158",
          prState: "closed",
        },
      ],
    });
    await db.insertRetro({
      taskId: oldOnboarding.id,
      projectId: alpha.id,
      prUrl: "https://github.com/example/busyboy-alpha/pull/158",
      prNumber: 158,
      repoFullName: "example/busyboy-alpha",
      outcome: "closed",
      wentWell: "The pull request closed without merging.",
      rememberNext: fixtureRememberNext(
        false,
        "The pull request closed without merging.",
      ),
    });

    const legacyExport = await db.insertTask({
      projectId: alpha.id,
      shortTitle: "Add legacy data export",
      intention: "Export data in the old format.",
      endState: "It should export data in the old format.",
      steps: ["Write the summary"],
      status: "canceled",
      repoFullName: "example/busyboy-alpha",
    });
    await db.updateTask(legacyExport.id, {
      currentStep: 0,
      loopPhase: "align",
      prUrl: "https://github.com/example/busyboy-alpha/pull/155",
      prNumber: 155,
      prState: "canceled",
      result: "You canceled this task.",
      codingSessions: [
        {
          id: "code1",
          text: "Add legacy data export",
          prUrl: "https://github.com/example/busyboy-alpha/pull/155",
          prState: "canceled",
        },
      ],
    });
    await db.insertRetro({
      taskId: legacyExport.id,
      projectId: alpha.id,
      prUrl: "https://github.com/example/busyboy-alpha/pull/155",
      prNumber: 155,
      repoFullName: "example/busyboy-alpha",
      outcome: "canceled",
      wentWell: "You canceled this task.",
      rememberNext: fixtureRememberNext(false, "You canceled this task."),
    });

    await db.insertMessage({
      role: "user",
      kind: "user",
      content: "Write a local setup guide for new contributors.",
    });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: "Sure. I drafted a plan for the setup guide. Review it and approve to start.",
    });
    // Plan approval is not bound to the review task: main keeps one open card per task,
    // and the prototype shows this plan in the stream plus a separate setup-guide card.
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "Should I start with this plan?",
      payload: {
        title: "Start: Write local setup guide",
        intention: "Help new contributors run the project locally.",
        end_state: "It should run the app locally.\nIt should be easy to follow.",
        steps: [
          "Check existing instructions",
          "Document installation",
          "Document running the app",
          "Verify setup on a clean machine",
          "Open a pull request",
        ],
        status: "needs_you",
        options: [
          { label: "Approve plan", value: "approve", recommended: true },
          { label: "Edit plan", value: "edit" },
          { label: "Show research", value: "research" },
        ],
      },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "How should BusyBoy let you know when a task needs you?",
      taskId: slack.id,
      payload: {
        taskId: slack.id,
        taskTitle: "Connect Slack notifications",
        status: "needs_you",
        options: [
          { label: "Send a push notification", value: "push" },
          { label: "Send an email", value: "email" },
          { label: "Don’t notify me", value: "none" },
        ],
      },
    });
    await db.insertMessage({
      role: "assistant",
      kind: "confirmation",
      content: "The setup guide has no troubleshooting section. What should BusyBoy do?",
      taskId: setup.id,
      payload: {
        taskId: setup.id,
        taskTitle: "Review local setup guide",
        status: "needs_you",
        options: [
          { label: "Add a troubleshooting section", value: "add" },
          { label: "Leave it as it is", value: "leave" },
          { label: "Show me the guide", value: "show" },
        ],
      },
    });

    const memorySeededAt = Date.now();
    await db.insertMemory({
      scope: "project",
      projectId: alpha.id,
      content: "Use pnpm. The lockfile is pnpm-lock.yaml.",
      createdAt: new Date(memorySeededAt - 2_000),
    });
    await db.insertMemory({
      scope: "global",
      content: "Write pull request descriptions in English.",
      createdAt: new Date(memorySeededAt - 1_000),
    });

    const sql = await getDb();
    const now = Date.now();
    const usageRows = [
      { model: "anthropic/claude-sonnet-4.5", calls: 84, tokens: 412_000, costUsd: 0.71 },
      { model: "openai/gpt-5.2", calls: 37, tokens: 188_000, costUsd: 0.34 },
      { model: "google/gemini-3-pro", calls: 12, tokens: 64_000, costUsd: 0.13 },
      { model: "xai/grok-4.7", calls: 5, tokens: 21_000, costUsd: 0.05 },
    ];
    const tierPlan = [
      ...Array.from({ length: 61 }, () => "light"),
      ...Array.from({ length: 48 }, () => "standard"),
      ...Array.from({ length: 23 }, () => "advanced"),
      ...Array.from({ length: 6 }, () => "frontier"),
    ];
    let tierIndex = 0;
    let callIndex = 0;
    for (const row of usageRows) {
      const baseTokens = Math.floor(row.tokens / row.calls);
      let tokensLeft = row.tokens;
      const bucketCost =
        row.model === "anthropic/claude-sonnet-4.5"
          ? { today: 0.18, week: 0.46, month: 0.07 }
          : { today: 0, week: 0, month: row.costUsd };
      const bucketCalls = { today: 0, week: 0, month: 0 };
      for (let index = 0; index < row.calls; index += 1) {
        const bucket = callIndex + index < 8 ? "today" : callIndex + index < 40 ? "week" : "month";
        bucketCalls[bucket] += 1;
      }
      const bucketLeft = { ...bucketCalls };
      const costLeft = { ...bucketCost };
      for (let index = 0; index < row.calls; index += 1) {
        const last = index === row.calls - 1;
        const totalTokens = last ? tokensLeft : baseTokens;
        tokensLeft -= totalTokens;
        const bucket = callIndex < 8 ? "today" : callIndex < 40 ? "week" : "month";
        const left = bucketLeft[bucket];
        const costUsd =
          left <= 1
            ? costLeft[bucket]
            : Number((bucketCost[bucket] / bucketCalls[bucket]).toFixed(6));
        costLeft[bucket] = Number((costLeft[bucket] - costUsd).toFixed(6));
        bucketLeft[bucket] -= 1;
        const ageMs =
          bucket === "today"
            ? 60 * 1000
            : bucket === "week"
              ? 2 * 24 * 60 * 60 * 1000
              : 10 * 24 * 60 * 60 * 1000;
        await sql.insert(usageLogs).values({
          id: newId(),
          userId: user.id,
          taskId: null,
          role: "main",
          model: row.model,
          inputTokens: Math.round(totalTokens * 0.6),
          outputTokens: totalTokens - Math.round(totalTokens * 0.6),
          totalTokens,
          costUsd,
          creditSource: "shared",
          autoTier: tierPlan[tierIndex] ?? "standard",
          createdAt: new Date(now - ageMs),
        });
        tierIndex += 1;
        callIndex += 1;
      }
    }

    const tasks = {
      setupGuide: { id: setup.id, refNumber: setup.refNumber },
      slack: { id: slack.id, refNumber: slack.refNumber },
      pricing: { id: pricing.id, refNumber: pricing.refNumber },
      screenshot: { id: screenshot.id, refNumber: screenshot.refNumber },
      devGuide: { id: devGuide.id, refNumber: devGuide.refNumber },
      readme: { id: readme.id, refNumber: readme.refNumber },
      ghApp: { id: ghApp.id, refNumber: ghApp.refNumber },
      daily: { id: daily.id, refNumber: daily.refNumber },
      release: { id: release.id, refNumber: release.refNumber },
      signin: { id: signin.id, refNumber: signin.refNumber },
      banner: { id: banner.id, refNumber: banner.refNumber },
    };

    return Response.json({
      projects: { alpha: alpha.id, site: site.id },
      tasks,
      checks: {
        setupTroubleshooting: setupChecks[1]?.id ?? null,
        pricingHuman: pricingChecks[1]?.id ?? null,
      },
      steps: { setupInstall: "1" },
    });
  });
}
