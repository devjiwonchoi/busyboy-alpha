import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getCapabilities } from "@/app/api/capabilities/route";
import {
  capabilitiesToolNames,
  getCapabilitiesPayload,
  listRegisteredMainToolNames,
  listRegisteredWorkerToolNames,
} from "@/lib/capabilities";
import { MAIN_TOOL_NAMES, createMainTools } from "@/lib/agent/main-tools";
import { GITHUB_READ_TOOL_NAMES, createGithubReadTools } from "@/lib/agent/github-tools";
import {
  MAIN_TOOL_DISPLAY,
  WORKER_TOOL_DISPLAY,
  hasToolDisplayMeta,
} from "@/lib/agent/tool-display";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { createFakeSandboxSession } from "../fake-sandbox";
import { authedRequest } from "../helpers";

function listingContext() {
  return {
    userId: "tester",
    messageId: "capabilities-test",
    typedRequest: "",
    recentMessages: [],
    attachments: [],
    sources: [],
    toolErrors: [],
    untrustedContent: false,
  };
}

describe("capabilities registry", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("gives every registered tool display metadata", () => {
    const registered = [
      ...listRegisteredMainToolNames(),
      ...listRegisteredWorkerToolNames(),
    ];
    expect(registered.length).toBeGreaterThan(0);
    for (const name of registered) {
      expect(hasToolDisplayMeta(name), `${name} is missing display metadata`).toBe(
        true,
      );
    }
    expect(Object.keys(MAIN_TOOL_DISPLAY).sort()).toEqual(
      [...MAIN_TOOL_NAMES].sort(),
    );
    expect(Object.keys(WORKER_TOOL_DISPLAY).sort()).toEqual(
      [...listRegisteredWorkerToolNames()].sort(),
    );
  });

  it("lists the same main tools the model loop registers", () => {
    expect(listRegisteredMainToolNames().sort()).toEqual(
      Object.keys(createMainTools(listingContext())).sort(),
    );
    expect(listRegisteredMainToolNames().sort()).toEqual(
      [...MAIN_TOOL_NAMES].sort(),
    );
  });

  it("lists the same GitHub read tools the worker registers", () => {
    expect(Object.keys(createGithubReadTools(null)).sort()).toEqual(
      [...GITHUB_READ_TOOL_NAMES].sort(),
    );
  });

  it("lists the same worker tools the sandbox loop passes to the model", async () => {
    const session = createFakeSandboxSession({
      files: { "README.md": "hello" },
    });
    await createScopedDb("tester").insertTask({
      id: "abcdef12-3456",
      intention: "list worker tools",
      endState: "tools listed",
      steps: ["inspect"],
      status: "in_progress",
    });
    let toolNames: string[] = [];
    await runTaskInSandbox({
      taskId: "abcdef12-3456",
      userId: "tester",
      intention: "list worker tools",
      endState: "tools listed",
      steps: ["inspect"],
      projectMemory: [],
      session,
      generateTextFn: (async ({ tools }: { tools: Record<string, unknown> }) => {
        toolNames = Object.keys(tools);
        return { text: "Listed tools." };
      }) as never,
    });
    expect(toolNames.sort()).toEqual([...listRegisteredWorkerToolNames()].sort());
  });

  it("makes the Settings list equal the registered tools", async () => {
    const payload = await getCapabilitiesPayload("tester");
    const listed = capabilitiesToolNames(payload).sort();
    const registered = [
      ...listRegisteredMainToolNames(),
      ...listRegisteredWorkerToolNames(),
    ].sort();
    expect(listed).toEqual(registered);
    expect(payload.tools.some((tool) => tool.name === "web_search")).toBe(true);
    expect(
      payload.tools.find((tool) => tool.name === "merge_to_main")?.asksFirst,
    ).toBe(true);
    expect(
      payload.tools.find((tool) => tool.name === "start_task")?.asksFirst,
    ).toBe(true);
    expect(payload.connections.map((row) => row.id)).toEqual(
      expect.arrayContaining(["github", "ai-gateway", "slack", "notion", "linear"]),
    );
    expect(
      payload.connections.find((row) => row.id === "linear")?.statusLabel,
    ).toBe("Not connected");
    expect(payload.memory.map((row) => row.id)).toEqual([
      "global",
      "agent",
      "ephemeral",
    ]);
    expect(payload.model.mainModelId).toBeTruthy();
  });

  it("returns capabilities for the signed-in user and isolates accounts", async () => {
    const tester = await getCapabilities(
      authedRequest("http://localhost/api/capabilities"),
    );
    expect(tester.status).toBe(200);
    const body = (await tester.json()) as {
      tools: Array<{ name: string }>;
      connections: Array<{ id: string; statusLabel: string }>;
    };
    expect(body.tools.some((tool) => tool.name === "web_search")).toBe(true);

    await createScopedDb("alice").upsertUserSettings({
      mainModel: "anthropic/claude-sonnet-5.6",
    });
    const alice = await getCapabilities(
      authedRequest("http://localhost/api/capabilities", { userId: "alice" }),
    );
    const bob = await getCapabilities(
      authedRequest("http://localhost/api/capabilities", { userId: "bob" }),
    );
    expect(alice.status).toBe(200);
    expect(bob.status).toBe(200);
    const aliceBody = (await alice.json()) as { model: { mainModelId: string } };
    const bobBody = (await bob.json()) as { model: { mainModelId: string } };
    expect(aliceBody.model.mainModelId).toBe("anthropic/claude-sonnet-5.6");
    expect(bobBody.model.mainModelId).not.toBe("anthropic/claude-sonnet-5.6");
  });
});
