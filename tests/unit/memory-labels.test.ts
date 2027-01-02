import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getMemories } from "@/app/api/memories/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { findingMeta } from "@/lib/memory-label";
import { authedRequest } from "../helpers";

describe("memory finding labels", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("shows the real project name for listed and workspace findings", async () => {
    const db = createScopedDb("tester");
    const alpha = await db.insertProject({
      name: "busyboy-alpha",
      kind: "project",
      status: "active",
      repoFullName: "devjiwonchoi/busyboy-alpha",
    });
    const workspace = await db.getOrCreateProject("default");
    await db.insertMemory({
      scope: "project",
      projectId: alpha.id,
      content: "Use pnpm. The lockfile is pnpm-lock.yaml.",
    });
    await db.insertMemory({
      scope: "project",
      projectId: workspace.id,
      content: "Standalone tasks keep their notes on the default workspace.",
    });
    await db.insertMemory({
      scope: "global",
      content: "Write pull request descriptions in English.",
    });
    await db.insertMemory({
      scope: "project",
      content: "A finding with no project should not invent a name.",
    });

    const response = await getMemories(
      authedRequest("http://localhost/api/memories"),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      memories: Array<{
        layer: string;
        projectId: string | null;
        owner: string;
        content: string;
      }>;
      projects: Array<{ id: string; name: string }>;
    };

    const byContent = Object.fromEntries(
      payload.memories.map((memory) => [memory.content, memory]),
    );
    const listed = byContent["Use pnpm. The lockfile is pnpm-lock.yaml."];
    const standalone =
      byContent["Standalone tasks keep their notes on the default workspace."];
    const global = byContent["Write pull request descriptions in English."];
    const unnamed = byContent["A finding with no project should not invent a name."];

    expect(listed?.owner).toBe("busyboy-alpha");
    expect(standalone?.owner).toBe("default");
    expect(global?.owner).toBe("BusyBoy");
    expect(unnamed?.owner).toBe("Project");

    expect(findingMeta(listed!, payload.projects)).toBe("Project · busyboy-alpha");
    expect(findingMeta(standalone!, payload.projects)).toBe("Project · default");
    expect(findingMeta(global!, payload.projects)).toBe("Everyone");
    expect(findingMeta(unnamed!, payload.projects)).toBe("Project");
    expect(
      [listed, standalone, global, unnamed].map((memory) =>
        findingMeta(memory!, payload.projects),
      ),
    ).not.toContain("Project · Project");
  });

  it("keeps equal timestamps in a stable id order", async () => {
    const db = createScopedDb("tester");
    const createdAt = new Date("2027-01-02T09:20:30.146Z");
    const first = await db.insertMemory({
      scope: "project",
      content: "Use pnpm. The lockfile is pnpm-lock.yaml.",
      createdAt,
    });
    const second = await db.insertMemory({
      scope: "global",
      content: "Write pull request descriptions in English.",
      createdAt,
    });
    const listed = await db.listMemories();
    const expected = [first.id, second.id].sort();
    expect(listed.map((row) => row.id)).toEqual(expected);
  });
});
