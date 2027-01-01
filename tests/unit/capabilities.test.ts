import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getCapabilities } from "@/app/api/capabilities/route";
import {
  capabilitiesRuntimeToolNames,
  capabilitiesToolNames,
  getCapabilitiesPayload,
  listRegisteredWorkerToolNames,
  listRuntimeMainToolNames,
} from "@/lib/capabilities";
import {
  MAIN_TOOL_NAMES,
  createMainTools,
  createRuntimeMainTools,
  createRuntimePrivateMainTools,
  mainToolAsksFirst,
} from "@/lib/agent/main-tools";
import { GITHUB_READ_TOOL_NAMES, createGithubReadTools } from "@/lib/agent/github-tools";
import {
  MAIN_TOOL_DISPLAY,
  WORKER_TOOL_DISPLAY,
  hasToolDisplayMeta,
} from "@/lib/agent/tool-display";
import { runTaskInSandbox } from "@/lib/agent/sandbox-runner";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { encryptSecret } from "@/lib/settings-crypto";
import { MOCK_CONNECTOR_ACCESS_TOKEN } from "@/lib/connectors/mock";
import { CONNECTOR_TOOL_NAMES } from "@/lib/connectors/tools";
import { createFakeSandboxSession } from "../fake-sandbox";
import { authedRequest } from "../helpers";
import { setMainLoopDriverForTests } from "@/lib/agent/main-loop";
import { runMainRouter } from "@/lib/agent/main";

function listingContext(userId = "tester") {
  return {
    userId,
    messageId: "capabilities-test",
    typedRequest: "",
    recentMessages: [],
    attachments: [],
    sources: [],
    toolErrors: [],
    untrustedContent: false,
  };
}

async function connectNotion(userId: string) {
  await createScopedDb(userId).upsertConnectorConnection({
    connectorId: "notion",
    accountName: "Ada",
    accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
  });
}

describe("capabilities registry", () => {
  beforeEach(async () => {
    await resetDbForTests();
    setMainLoopDriverForTests(null);
  });

  it("gives every registered tool display metadata", () => {
    const registered = [
      ...Object.keys(createMainTools(listingContext())),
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

  it("lists the same catalog tools createMainTools registers", () => {
    expect(Object.keys(createMainTools(listingContext())).sort()).toEqual(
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

  it("makes the Settings list equal the runtime tool set for a fixture user", async () => {
    const payload = await getCapabilitiesPayload("tester");
    const listed = capabilitiesRuntimeToolNames(payload).sort();
    const runtime = [
      ...(await listRuntimeMainToolNames("tester")),
    ].sort();
    expect(listed).toEqual(runtime);
    expect(listed).toEqual(
      Object.keys(await createRuntimeMainTools(listingContext("tester"))).sort(),
    );
    expect(payload.tools.some((tool) => tool.name === "web_search")).toBe(true);
    expect(
      payload.tools.find((tool) => tool.name === "merge_to_main")?.asksFirst,
    ).toBe(true);
    expect(
      payload.tools.find((tool) => tool.name === "start_task")?.asksFirst,
    ).toBe(true);
    for (const name of CONNECTOR_TOOL_NAMES) {
      expect(listed).not.toContain(name);
    }
    for (const tool of [
      ...payload.tools,
      ...payload.connections.flatMap((connection) => connection.tools),
      ...payload.execution.tools.filter((row) => row.loop === "main"),
    ]) {
      expect(tool.asksFirst).toBe(mainToolAsksFirst(tool.name));
    }
    const notion = payload.connections.find((row) => row.id === "notion");
    expect(notion?.status).toBe("disconnected");
    expect(notion?.tools.every((tool) => tool.available === false)).toBe(true);
    expect(notion?.tools[0]?.availabilityLabel).toBe(
      "Unavailable — not connected",
    );
    expect(payload.connections.map((row) => row.id)).toEqual(
      expect.arrayContaining(["github", "ai-gateway", "slack", "notion"]),
    );
    expect(payload.connections.some((row) => row.id === "linear")).toBe(false);
    expect(payload.memory.map((row) => row.id)).toEqual([
      "global",
      "agent",
      "ephemeral",
    ]);
    expect(payload.model.mainModelId).toBeTruthy();
    expect(capabilitiesToolNames(payload)).toEqual(
      expect.arrayContaining(listRegisteredWorkerToolNames()),
    );
  });

  it("includes connector tools only after that connector is connected", async () => {
    await connectNotion("tester");
    const runtime = await listRuntimeMainToolNames("tester");
    expect(runtime).toEqual(expect.arrayContaining(["notion_search", "notion_create_page"]));
    expect(runtime).not.toContain("slack_send_message");
    const payload = await getCapabilitiesPayload("tester");
    expect(capabilitiesRuntimeToolNames(payload).sort()).toEqual(runtime.sort());
    const notion = payload.connections.find((row) => row.id === "notion");
    expect(notion?.status).toBe("connected");
    expect(notion?.tools.every((tool) => tool.available)).toBe(true);
    expect(
      notion?.tools.find((tool) => tool.name === "notion_create_page")?.asksFirst,
    ).toBe(true);
  });

  it("does not hand unconnected connector tools to the main loop", async () => {
    let seen: string[] = [];
    setMainLoopDriverForTests(async ({ tools }) => {
      seen = Object.keys(tools);
      return "No connector tools.";
    });
    const db = createScopedDb("tester");
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "hello",
    });
    await runMainRouter("tester", message.id);
    expect(seen).toContain("web_search");
    expect(seen).toContain("connectors_status");
    for (const name of CONNECTOR_TOOL_NAMES) {
      expect(seen).not.toContain(name);
    }

    await connectNotion("tester");
    const privateTools = await createRuntimePrivateMainTools(
      listingContext("tester"),
    );
    expect(Object.keys(privateTools)).toContain("notion_search");
    expect(Object.keys(privateTools)).not.toContain("slack_search");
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
