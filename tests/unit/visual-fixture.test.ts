import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getMemories } from "@/app/api/memories/route";
import { GET as getMessages } from "@/app/api/messages/route";
import { GET as getTasks } from "@/app/api/tasks/route";
import { POST as seedVisualFixture } from "@/app/api/tasks/test-visual-fixture/route";
import { resetDbForTests } from "@/lib/db/client";
import { isOpenTaskActionCard } from "@/lib/open-task-card";
import { authedRequest } from "../helpers";

describe("visual fixture seed", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("seeds prototype example tasks and keeps the plan plus one card per task", async () => {
    const seeded = await seedVisualFixture(
      authedRequest("http://busyboy.test/api/tasks/test-visual-fixture", {
        method: "POST",
        userId: "visual-fixture-user",
      }),
    );
    expect(seeded.status).toBe(200);
    const fixture = (await seeded.json()) as {
      tasks: { setupGuide: { id: string }; slack: { id: string } };
      checks: { setupTroubleshooting: string | null };
    };
    expect(fixture.checks.setupTroubleshooting).toBeTruthy();

    const tasksResponse = await getTasks(
      authedRequest("http://busyboy.test/api/tasks", { userId: "visual-fixture-user" }),
    );
    const tasksBody = (await tasksResponse.json()) as {
      tasks: Array<{ shortTitle: string | null; status: string }>;
    };
    expect(
      tasksBody.tasks.find((task) => task.shortTitle === "Capture example.com screenshot")
        ?.status,
    ).toBe("failed");
    expect(tasksBody.tasks.map((task) => task.shortTitle).sort()).toEqual(
      [
        "Add MVP status to README",
        "Capture example.com screenshot",
        "Check the pricing page copy",
        "Connect Slack notifications",
        "Document GitHub App setup",
        "Draft release notes",
        "Fix sign-in redirect",
        "Match app to the prototype",
        "Remove old beta banner",
        "Replace onboarding flow",
        "Review local setup guide",
        "Send daily task summary",
        "Summarize contributor feedback",
        "Write local development guide",
        "Add legacy data export",
      ].sort(),
    );

    const messagesResponse = await getMessages(
      authedRequest("http://busyboy.test/api/messages", { userId: "visual-fixture-user" }),
    );
    const chat = (await messagesResponse.json()) as {
      messages: Array<{
        kind: string;
        taskId: string | null;
        content: string;
        payload?: Record<string, unknown> | null;
      }>;
    };
    expect(
      chat.messages.some(
        (row) => row.content === "Write a local setup guide for new contributors.",
      ),
    ).toBe(true);

    const openCards = chat.messages.filter((row) =>
      isOpenTaskActionCard({
        kind: row.kind,
        taskId: row.taskId,
        payload: row.payload,
      }),
    );
    expect(openCards.map((row) => row.taskId).sort()).toEqual(
      [fixture.tasks.setupGuide.id, fixture.tasks.slack.id].sort(),
    );

    const plan = chat.messages.find(
      (row) => row.kind === "confirmation" && row.taskId == null,
    );
    expect(plan?.payload?.title).toBe("Start: Write local setup guide");
    expect(plan?.payload?.superseded).not.toBe(true);
    expect(plan?.payload?.options).toEqual([
      { label: "Approve plan", value: "approve", recommended: true },
      { label: "Edit plan", value: "edit" },
      { label: "Show research", value: "research" },
    ]);

    const memoriesResponse = await getMemories(
      authedRequest("http://busyboy.test/api/memories", {
        userId: "visual-fixture-user",
      }),
    );
    const memoriesBody = (await memoriesResponse.json()) as {
      memories: Array<{ content: string; owner: string; layer: string }>;
    };
    expect(memoriesBody.memories.map((row) => row.content)).toEqual([
      "Use pnpm. The lockfile is pnpm-lock.yaml.",
      "Write pull request descriptions in English.",
    ]);
    expect(memoriesBody.memories[0]?.owner).toBe("busyboy-alpha");
    expect(memoriesBody.memories[1]?.layer).toBe("global");
  });
});

