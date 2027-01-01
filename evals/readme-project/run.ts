import fs from "node:fs";
import path from "node:path";

const REQUEST =
  "Start a project on devjiwonchoi/busyboy-alpha: add a short Local development section to README.md that explains pnpm install, pnpm dev, and the required env var names (no secret values). Break it into milestones.";

function loadLocalEnvFile() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function fail(message: string, error?: unknown): never {
  const detail =
    error instanceof Error ? `${error.name}: ${error.message}` : error != null ? String(error) : "";
  console.error([message, detail].filter(Boolean).join("\n"));
  process.exit(1);
}

async function main() {
  loadLocalEnvFile();
  if (!process.env.AI_GATEWAY_API_KEY?.trim()) {
    fail("README project eval did not run. AI_GATEWAY_API_KEY is missing.");
  }

  process.env.BUSYBOY_AGENT_PROVIDER = "gateway";
  process.env.BUSYBOY_PGLITE_MEMORY = "1";
  process.env.DATABASE_URL = "";
  delete process.env.BUSYBOY_TEST_AUTH;
  delete process.env.VITEST;

  const { createScopedDb } = await import("../../src/lib/db/scoped");
  const { runMainRouter } = await import("../../src/lib/agent/main");
  const { applyProjectPlanConfirmation } = await import("../../src/lib/projects");
  const { executeApprovedTask } = await import("../../src/lib/agent/worker");

  const userId = "eval-readme-project";
  const db = createScopedDb(userId);
  const inserted = await db.insertMessage({
    role: "user",
    kind: "user",
    content: REQUEST,
  });
  await runMainRouter(userId, inserted.id);

  const project = (await db.listListedProjects())[0];
  if (!project) fail("The model did not start a project.");
  const plan = (await db.listProjectPlans(project.id))[0];
  if (!plan) fail("The project has no roadmap.");
  const titles = plan.milestones.map((milestone) => milestone.title).join(" | ");
  if (/read readme|ship the first slice|map remaining/i.test(titles)) {
    fail(`Roadmap used research milestones instead of outcomes: ${titles}`);
  }
  const outcomeText = plan.milestones
    .flatMap((milestone) => [
      milestone.title,
      milestone.completionCriterion,
      ...milestone.tasks.map((task) => `${task.intention} ${task.endState}`),
    ])
    .join("\n");
  if (!/readme\.md/i.test(outcomeText)) {
    fail(`Roadmap did not make README.md the outcome:\n${outcomeText}`);
  }

  if (plan.status === "needs_you") {
    await applyProjectPlanConfirmation(userId, plan.id, "approve");
  }

  const tasks = (await db.listTasks()).filter((task) => task.projectId === project.id);
  if (tasks.length === 0) fail("Approving the roadmap started no tasks.");
  for (const task of tasks) {
    if (task.status === "in_progress") {
      await executeApprovedTask(userId, task.id);
    }
  }

  const finished = (await db.listTasks()).filter((task) => task.projectId === project.id);
  const prTasks = finished.filter((task) => task.prUrl);
  if (prTasks.length !== 1) {
    fail(
      `Expected one pull request that edits README.md, found ${prTasks.length}. Tasks: ${finished
        .map((task) => `${task.intention} [${task.status}] ${task.prUrl ?? "no PR"}`)
        .join("; ")}`,
    );
  }
  const prTask = prTasks[0]!;
  const detail = prTask.result ?? "";
  if (!/README\.md/.test(detail) && !(prTask.intention ?? "").match(/readme/i)) {
    fail(`The pull request task did not record a README.md edit:\n${detail}`);
  }
  const prUrl = prTask.prUrl ?? "";
  const parsed = prUrl.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)$/,
  );
  if (!parsed) fail(`The pull request URL was not a GitHub pull request: ${prUrl}`);
  const token =
    process.env.GITHUB_TOKEN?.trim() ||
    process.env.GH_TOKEN?.trim() ||
    "";
  if (token) {
    const filesResponse = await fetch(
      `https://api.github.com/repos/${parsed[1]}/${parsed[2]}/pulls/${parsed[3]}/files`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
      },
    );
    if (!filesResponse.ok) {
      fail(`Could not read pull request files (${filesResponse.status}).`);
    }
    const files = (await filesResponse.json()) as Array<{ filename?: string }>;
    if (!files.some((file) => file.filename === "README.md")) {
      fail(
        `The pull request did not edit README.md. Files: ${files
          .map((file) => file.filename)
          .join(", ")}`,
      );
    }
  } else if (!/README\.md/.test(detail)) {
    fail(`The pull request task result did not mention a README.md edit:\n${detail}`);
  }
  console.log(`README project eval passed with ${prUrl}`);
}

main().catch((error) => {
  fail("README project eval failed", error);
});
