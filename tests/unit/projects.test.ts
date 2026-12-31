import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { wakeProjectAgent } from "@/lib/agent/project-agent";
import { ingestTaskRetro } from "@/lib/agent/project-agent";
import { assertMemoryWriter } from "@/lib/memory";
import { executeApprovedTask } from "@/lib/agent/worker";
import { groupProjectWork, projectCounts, projectRowSummary } from "@/lib/project-model";
import { GET as getProjects } from "@/app/api/projects/route";
import { GET as getProject } from "@/app/api/projects/[id]/route";
import { POST as confirmPlan } from "@/app/api/projects/plans/[id]/confirm/route";
import { GET as getMemories } from "@/app/api/memories/route";
import { DELETE as deleteMemory } from "@/app/api/memories/[id]/route";
import {
  GET as getProjectMessages,
  POST as postProjectMessage,
} from "@/app/api/projects/[id]/messages/route";
import { authedRequest } from "../helpers";

async function send(content: string, userId = "tester") {
  const db = createScopedDb(userId);
  const message = await db.insertMessage({
    role: "user",
    kind: "user",
    content,
  });
  await runMainRouter(userId, message.id);
  return db;
}

describe("projects, agents, and layered memory", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("creates a project from chat, approves one plan, and runs tasks under milestones", async () => {
    const db = await send("Start a project: Plugin Alpha");
    const projects = await db.listListedProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.name).toBe("Plugin Alpha");
    expect(projects[0]?.agentId).toBeTruthy();
    const plans = await db.listAwaitingProjectPlans();
    expect(plans).toHaveLength(1);
    expect(plans[0]?.milestones.length).toBeGreaterThan(1);

    const response = await confirmPlan(
      authedRequest(`http://localhost/api/projects/plans/${plans[0]!.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: plans[0]!.id }) },
    );
    expect(response.status).toBe(200);

    const detailResponse = await getProject(
      authedRequest(`http://localhost/api/projects/${projects[0]!.id}`),
      { params: Promise.resolve({ id: projects[0]!.id }) },
    );
    expect(detailResponse.status).toBe(200);
    const detail = (await detailResponse.json()) as {
      milestones: Array<{ title: string; tasks: Array<{ status: string }> }>;
      project: { summary: string; counts: { done: number; total: number } };
    };
    const taskCount = detail.milestones.reduce((sum, row) => sum + row.tasks.length, 0);
    expect(taskCount).toBe(3);
    expect(detail.project.counts.done).toBe(3);
    expect(detail.project.counts.total).toBe(3);
    expect(detail.project.summary).toContain("3/3 done");
    expect(detail.milestones.every((row) => row.tasks.length > 0)).toBe(true);
  });

  it("runs two projects at the same time", async () => {
    await send("Start a project: North Dock");
    await send("Start a project: South Dock");
    const db = createScopedDb("tester");
    const listed = await db.listListedProjects();
    expect(listed.map((project) => project.name).sort()).toEqual(["North Dock", "South Dock"]);
    const plans = await db.listAwaitingProjectPlans();
    expect(plans).toHaveLength(2);
    for (const plan of plans) {
      const response = await confirmPlan(
        authedRequest(`http://localhost/api/projects/plans/${plan.id}/confirm`, {
          method: "POST",
          body: JSON.stringify({ action: "approve" }),
        }),
        { params: Promise.resolve({ id: plan.id }) },
      );
      expect(response.status).toBe(200);
    }
    const overview = await getProjects(authedRequest("http://localhost/api/projects"));
    const body = (await overview.json()) as {
      projects: Array<{ name: string; counts: { total: number } }>;
    };
    expect(body.projects).toHaveLength(2);
    expect(body.projects.every((project) => project.counts.total === 3)).toBe(true);
  });

  it("hands context from one project agent to another and shows memory layers", async () => {
    await send("Start a project: Source Yard");
    await send("Start a project: Target Yard");
    await send("Hand off context from Source Yard to Target Yard");
    const db = createScopedDb("tester");
    const handoffs = await db.listHandoffs();
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]?.content).toContain("Source Yard");

    const memories = await getMemories(authedRequest("http://localhost/api/memories"));
    const payload = (await memories.json()) as {
      memories: Array<{ layer: string; kind?: string; content: string }>;
    };
    expect(payload.memories.some((row) => row.layer === "global")).toBe(true);
    expect(payload.memories.some((row) => row.layer === "agent")).toBe(true);
    expect(payload.memories.some((row) => row.kind === "handoff")).toBe(true);

    const target = payload.memories.find((row) => row.kind === "handoff");
    const deleted = await deleteMemory(
      authedRequest("http://localhost/api/memories/missing", { method: "DELETE" }),
      { params: Promise.resolve({ id: "missing" }) },
    );
    expect(deleted.status).toBe(404);
    if (target) {
      const listed = await db.listMemories();
      const row = listed.find((memory) => memory.kind === "handoff");
      expect(row).toBeTruthy();
      const removed = await deleteMemory(
        authedRequest(`http://localhost/api/memories/${row!.id}`, { method: "DELETE" }),
        { params: Promise.resolve({ id: row!.id }) },
      );
      expect(removed.status).toBe(200);
      expect(await db.getMemory(row!.id)).toBeNull();
    }
  });

  it("does not start project tasks before the plan is approved", async () => {
    const db = await send("Start a project: Waiting Dock");
    const project = (await db.listListedProjects())[0]!;
    const tasks = await db.listTasks();
    expect(tasks.filter((task) => task.projectId === project.id)).toHaveLength(0);
    await expect(executeApprovedTask("tester", "missing")).rejects.toThrow();
    const detail = await getProject(
      authedRequest(`http://localhost/api/projects/${project.id}`),
      { params: Promise.resolve({ id: project.id }) },
    );
    const body = (await detail.json()) as { milestones: unknown[] };
    expect(body.milestones).toHaveLength(0);
  });

  it("promotes a task retro into project memory and drops ephemeral notes", async () => {
    const db = createScopedDb("tester");
    const project = await db.insertProject({
      name: "Retro Dock",
      kind: "project",
      status: "active",
    });
    const agent = await db.insertAgent({ kind: "project", projectId: project.id });
    await db.updateProject(project.id, { agentId: agent.id });
    const task = await db.insertTask({
      projectId: project.id,
      intention: "Ship the slice",
      endState: "The slice is ready.",
      steps: ["one"],
      status: "in_progress",
    });
    await db.insertMemory({
      scope: "temp",
      projectId: project.id,
      taskId: task.id,
      writer: "worker",
      kind: "finding",
      content: "ephemeral scratch",
    });
    await db.updateTask(task.id, { status: "done", result: "The slice shipped." });
    await ingestTaskRetro("tester", task.id, {
      summary: "The slice shipped.",
      learnings: ["Check the completion criterion before calling it done."],
    });
    const memories = await db.listMemories("project", project.id);
    expect(memories.some((row) => row.kind === "retro")).toBe(true);
    expect(await db.listMemories("temp", project.id)).toHaveLength(0);
  });

  it("keeps memory writers on their own layer", () => {
    expect(() => assertMemoryWriter("global", "worker")).toThrow(/main/);
    expect(() => assertMemoryWriter("project", "main")).toThrow(/project/);
    expect(() => assertMemoryWriter("temp", "project")).toThrow(/worker/);
    const counts = projectCounts([
      { id: "a", status: "done" },
      { id: "b", status: "in_progress" },
      { id: "c", status: "needs_you" },
      { id: "d", status: "todo" },
    ]);
    expect(projectRowSummary(counts)).toBe("1/4 done · 1 in progress · 1 needs you");
    const grouped = groupProjectWork([
      { id: "a", status: "done" },
      { id: "b", status: "in_progress" },
      { id: "c", status: "todo", parentTaskId: "b" },
      { id: "d", status: "todo" },
    ]);
    expect(grouped.now.map((task) => task.id)).toEqual(["b"]);
    expect(grouped.next.map((task) => task.id)).toEqual(["d"]);
    expect(grouped.remaining.map((task) => task.id)).toEqual(["c"]);
    expect(grouped.done.map((task) => task.id)).toEqual(["a"]);
  });

  it("isolates projects and memories across users", async () => {
    await send("Start a project: Alice Only", "alice");
    const bob = createScopedDb("bob");
    expect(await bob.listListedProjects()).toHaveLength(0);
    const alice = createScopedDb("alice");
    const project = (await alice.listListedProjects())[0]!;
    expect(await bob.getProject(project.id)).toBeNull();
    const response = await getProjects(
      authedRequest("http://localhost/api/projects", { userId: "bob" }),
    );
    const body = (await response.json()) as { projects: unknown[] };
    expect(body.projects).toHaveLength(0);
  });

  it("returns 401 for unauthenticated project and memory APIs", async () => {
    expect((await getProjects(new Request("http://localhost/api/projects"))).status).toBe(401);
    expect((await getMemories(new Request("http://localhost/api/memories"))).status).toBe(401);
    expect(
      (
        await getProject(new Request("http://localhost/api/projects/demo"), {
          params: Promise.resolve({ id: "demo" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await confirmPlan(
          new Request("http://localhost/api/projects/plans/demo/confirm", {
            method: "POST",
            body: JSON.stringify({ action: "approve" }),
          }),
          { params: Promise.resolve({ id: "demo" }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await getProjectMessages(new Request("http://localhost/api/projects/demo/messages"), {
          params: Promise.resolve({ id: "demo" }),
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await postProjectMessage(
          new Request("http://localhost/api/projects/demo/messages", {
            method: "POST",
            body: JSON.stringify({ content: "hello" }),
          }),
          { params: Promise.resolve({ id: "demo" }) },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await deleteMemory(new Request("http://localhost/api/memories/demo", { method: "DELETE" }), {
          params: Promise.resolve({ id: "demo" }),
        })
      ).status,
    ).toBe(401);
  });
});

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const GITHUB_ENV_KEYS = [
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_APP_SLUG",
  "GITHUB_APP_CLIENT_ID",
  "GITHUB_APP_CLIENT_SECRET",
] as const;
const originalGithubEnv = Object.fromEntries(
  GITHUB_ENV_KEYS.map((key) => [key, process.env[key]]),
);
const originalFetch = globalThis.fetch;
const READ_TOKEN = "ghs_project_read_token_value";

function restoreGithubEnv() {
  for (const key of GITHUB_ENV_KEYS) {
    const value = originalGithubEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = originalFetch;
}

describe("project agents reading the repository", () => {
  beforeEach(async () => {
    restoreGithubEnv();
    process.env.GITHUB_APP_ID = "123456";
    process.env.GITHUB_APP_PRIVATE_KEY = privateKey;
    process.env.GITHUB_APP_SLUG = "busyboy-alpha";
    process.env.GITHUB_APP_CLIENT_ID = "Iv1.busyboyclient";
    process.env.GITHUB_APP_CLIENT_SECRET = "busyboy-client-secret";
    await resetDbForTests();
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
      allowedRepos: ["acme/sensitive-app"],
      writableRepos: [],
      githubUserId: 4242,
      githubUserLogin: "octocat",
    });
    globalThis.fetch = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          permissions?: Record<string, string>;
        };
        expect(body.permissions).toEqual({ metadata: "read", contents: "read" });
        return new Response(JSON.stringify({ token: READ_TOKEN }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return new Response(
          JSON.stringify({
            permission: "read",
            user: { id: 4242, login: "octocat" },
          }),
          { status: 200 },
        );
      }
      if (href.includes("/git/trees/HEAD")) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: "README.md", type: "blob", size: 24 },
              { path: "src/index.ts", type: "blob", size: 40 },
            ],
          }),
          { status: 200 },
        );
      }
      if (href.includes("/contents/")) {
        return new Response(
          JSON.stringify({
            type: "file",
            encoding: "base64",
            size: 24,
            content: Buffer.from("Sensitive app readme.\n", "utf8").toString("base64"),
          }),
          { status: 200 },
        );
      }
      if (href.includes("/search/code")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                path: "README.md",
                repository: { full_name: "acme/sensitive-app" },
                text_matches: [{ fragment: "Sensitive app" }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return originalFetch(url, init);
    }) as typeof fetch;
  });

  afterEach(() => {
    restoreGithubEnv();
  });

  it("grounds the roadmap in repository files and stores the project repo", async () => {
    const db = await send("Start a project: Code Dock for acme/sensitive-app repo");
    const project = (await db.listListedProjects())[0]!;
    expect(project.repoFullName).toBe("acme/sensitive-app");
    const plans = await db.listAwaitingProjectPlans();
    expect(plans[0]?.goal).toContain("acme/sensitive-app");
    expect(plans[0]?.goal).toContain("README.md");
    expect(plans[0]?.milestones[0]?.title).toContain("README.md");
  });

  it("lets Main and the project agent read repository files in chat", async () => {
    await send("Start a project: Code Dock for acme/sensitive-app repo");
    const db = await send("Read the README file in the repository");
    const mainMessages = await db.listMainMessages();
    expect(mainMessages.some((row) => row.content.includes("I read README.md in acme/sensitive-app"))).toBe(
      true,
    );

    const project = (await db.listListedProjects())[0]!;
    await wakeProjectAgent("tester", project.id, {
      type: "user_message",
      message: "What does the README say?",
      thread: "project",
    });
    const thread = await db.listProjectMessages(project.id);
    expect(thread.some((row) => row.content.includes("I read README.md in acme/sensitive-app"))).toBe(
      true,
    );
  });
});
