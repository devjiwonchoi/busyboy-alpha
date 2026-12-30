import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import "../helpers";
import { getDb, resetDbForTests } from "@/lib/db/client";
import { connectorActions } from "@/lib/db/schema";
import { createScopedDb } from "@/lib/db/scoped";
import { runMainRouter } from "@/lib/agent/main";
import { runSubAgent } from "@/lib/agent/subagent";
import { mockProvider } from "@/lib/agent/mock-provider";
import { CONNECTOR_CONFIRM_CLARIFY } from "@/lib/connectors/chat";
import { decryptSecret, encryptSecret } from "@/lib/settings-crypto";
import {
  allowedConnectorHosts,
  assertAllowedConnectorUrl,
  assertConnectorOauthUrl,
} from "@/lib/connectors/allowlist";
import {
  buildAuthorizationUrl,
  createConnectorOauthState,
  createPkcePair,
  verifyConnectorOauthState,
} from "@/lib/connectors/oauth";
import { isConnectorWriteIntent, parseMockConnectorWrite } from "@/lib/connectors/intent";
import { listConnectorStatuses } from "@/lib/connectors/status";
import {
  connectorToolKind,
  executeConnectorTool,
  getValidAccessToken,
  hashConnectorArgs,
  previewConnectorWrite,
  selectBoundConnectorCredential,
  setConnectorWriteTokenSelectHookForTests,
} from "@/lib/connectors/tools";
import { MOCK_CONNECTOR_ACCESS_TOKEN, listMockConnectorWrites, resetMockConnectorWrites } from "@/lib/connectors/mock";
import { applyConnectorActionDecision, queueConnectorWrite } from "@/lib/connectors/actions";
import { GET as listConnectors } from "@/app/api/connectors/route";
import { GET as connectConnector } from "@/app/api/connectors/[id]/connect/route";
import { POST as confirmConnectorAction } from "@/app/api/connectors/actions/[id]/confirm/route";
import { authedRequest } from "../helpers";

describe("connector layer", () => {
  const originalSlackId = process.env.SLACK_CLIENT_ID;
  const originalSlackSecret = process.env.SLACK_CLIENT_SECRET;

  beforeEach(async () => {
    await resetDbForTests();
    resetMockConnectorWrites();
    process.env.BUSYBOY_CONNECTOR_MOCK = "1";
    delete process.env.SLACK_CLIENT_ID;
    delete process.env.SLACK_CLIENT_SECRET;
  });

  afterEach(() => {
    setConnectorWriteTokenSelectHookForTests(null);
    vi.restoreAllMocks();
    if (originalSlackId === undefined) delete process.env.SLACK_CLIENT_ID;
    else process.env.SLACK_CLIENT_ID = originalSlackId;
    if (originalSlackSecret === undefined) delete process.env.SLACK_CLIENT_SECRET;
    else process.env.SLACK_CLIENT_SECRET = originalSlackSecret;
  });

  it("allows only official connector hosts", () => {
    expect(allowedConnectorHosts()).toContain("mcp.notion.com");
    expect(assertAllowedConnectorUrl("https://mcp.notion.com/mcp").hostname).toBe(
      "mcp.notion.com",
    );
    expect(() => assertAllowedConnectorUrl("http://mcp.notion.com/mcp")).toThrow(/HTTPS/);
    expect(() => assertAllowedConnectorUrl("https://evil.example/mcp")).toThrow(/not allowed/);
    expect(() =>
      assertConnectorOauthUrl("notion", "authorization", "https://evil.example/authorize"),
    ).toThrow(/not allowed/);
    expect(() =>
      assertConnectorOauthUrl("slack", "authorization", "https://mcp.slack.com/authorize"),
    ).toThrow(/not allowed/);
    expect(
      assertConnectorOauthUrl(
        "slack",
        "authorization",
        "https://slack.com/oauth/v2_user/authorize",
      ).hostname,
    ).toBe("slack.com");
  });

  it("creates PKCE S256 pairs and signed OAuth state", () => {
    const pkce = createPkcePair();
    expect(pkce.verifier.length).toBeGreaterThan(20);
    expect(pkce.challenge.length).toBeGreaterThan(20);
    const state = createConnectorOauthState({ userId: "tester", connectorId: "notion" });
    expect(
      verifyConnectorOauthState({
        state,
        cookieState: state,
        userId: "tester",
        connectorId: "notion",
      }),
    ).toBe(true);
    expect(
      verifyConnectorOauthState({
        state,
        cookieState: state,
        userId: "other",
        connectorId: "notion",
      }),
    ).toBe(false);
    expect(
      verifyConnectorOauthState({
        state,
        cookieState: "tampered",
        userId: "tester",
        connectorId: "notion",
      }),
    ).toBe(false);
  });

  it("builds an authorization URL with PKCE and resource binding", () => {
    const url = buildAuthorizationUrl({
      metadata: {
        issuer: "https://mcp.notion.com",
        authorizationEndpoint: "https://mcp.notion.com/authorize",
        tokenEndpoint: "https://mcp.notion.com/token",
        registrationEndpoint: "https://mcp.notion.com/register",
        codeChallengeMethods: ["S256"],
      },
      clientId: "client-123",
      redirectUri: "https://busyboy-alpha.vercel.app/api/connectors/notion/callback",
      state: "abc",
      challenge: "challenge",
      connectorId: "notion",
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("code_challenge")).toBe("challenge");
    expect(parsed.searchParams.get("resource")).toBe("https://mcp.notion.com/mcp");
    expect(parsed.searchParams.get("state")).toBe("abc");

    const slackUrl = buildAuthorizationUrl({
      metadata: {
        issuer: "https://mcp.slack.com",
        authorizationEndpoint: "https://slack.com/oauth/v2_user/authorize",
        tokenEndpoint: "https://slack.com/api/oauth.v2.user.access",
        registrationEndpoint: null,
        codeChallengeMethods: ["S256"],
      },
      clientId: "slack-client",
      redirectUri: "https://busyboy-alpha.vercel.app/api/connectors/slack/callback",
      state: "abc",
      challenge: "challenge",
      connectorId: "slack",
    });
    const slackParsed = new URL(slackUrl);
    expect(slackParsed.searchParams.get("resource")).toBe("https://mcp.slack.com");
    expect(slackParsed.searchParams.get("scope")).toContain("chat:write");
    expect(slackParsed.searchParams.get("scope")).toContain(",");
  });

  it("encrypts stored connector tokens and never lists them", async () => {
    const db = createScopedDb("tester");
    const access = "secret-access-token-value";
    await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada",
      accessTokenEnc: encryptSecret(access),
      refreshTokenEnc: encryptSecret("refresh-token-value"),
    });
    const stored = await db.getConnectorConnection("notion");
    expect(stored?.accessTokenEnc).toBeTruthy();
    expect(stored?.accessTokenEnc).not.toContain(access);
    expect(decryptSecret(stored!.accessTokenEnc)).toBe(access);

    const response = await listConnectors(authedRequest("http://localhost/api/connectors"));
    const body = (await response.json()) as { connectors: Array<Record<string, unknown>> };
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(access);
    expect(serialized).not.toContain("refresh-token-value");
    expect(serialized).not.toContain("accessToken");
    expect(body.connectors.find((row) => row.id === "notion")?.accountName).toBe("Ada");
  });

  it("shows Slack as not configured when app credentials are missing", async () => {
    const statuses = await listConnectorStatuses("tester");
    expect(statuses.find((row) => row.id === "notion")?.configured).toBe(true);
    expect(statuses.find((row) => row.id === "slack")).toMatchObject({
      configured: false,
      status: "not_configured",
    });

    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "slack",
      accountName: "acme",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const seeded = await listConnectorStatuses("tester");
    expect(seeded.find((row) => row.id === "slack")).toMatchObject({
      status: "connected",
      accountName: "acme",
    });
  });

  it("classifies writes and requires approval before executing them", async () => {
    expect(connectorToolKind("notion_search")).toBe("read");
    expect(connectorToolKind("slack_send_message")).toBe("write");
    expect(isConnectorWriteIntent("post to slack: hello")).toBe(true);
    expect(parseMockConnectorWrite("post to slack #general: hello")?.args).toMatchObject({
      channel: "general",
      text: "hello",
    });

    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "slack",
      accountName: "acme",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });

    await expect(
      executeConnectorTool({
        userId: "tester",
        toolName: "slack_send_message",
        args: { channel: "general", text: "hello" },
      }),
    ).rejects.toThrow(/approval/);
    expect(listMockConnectorWrites()).toHaveLength(0);

    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "slack_send_message",
      args: { channel: "general", text: "hello" },
    });
    expect(queued.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);

    await applyConnectorActionDecision({
      userId: "tester",
      actionId: queued.id,
      decision: "approve",
    });
    expect(listMockConnectorWrites()).toHaveLength(1);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("executed");
  });

  it("shows the full Notion write and destination, and refuses a changed payload", async () => {
    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const args = {
      title: "Launch notes",
      content: "Ship the connector review fixes before publishing.",
    };
    const preview = previewConnectorWrite("notion_create_page", args, "Ada workspace");
    expect(preview.destination).toBe("Notion workspace (Ada workspace)");
    expect(preview.body).toBe(args.content);
    expect(preview.summary).toContain(args.content);
    expect(preview.summary).toContain("Notion workspace (Ada workspace)");

    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_create_page",
      args,
    });
    const card = (await db.listMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.connectorActionId === queued.id,
    );
    expect(card?.payload).toMatchObject({
      destination: "Notion workspace (Ada workspace)",
      body: args.content,
      argsHash: hashConnectorArgs("notion_create_page", args),
    });
    expect(String(card?.payload?.summary ?? "")).toContain(args.content);

    const update = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_update_page",
      args: { pageId: "roadmap", content: "Replace the roadmap body." },
    });
    const updateCard = (await db.listMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.connectorActionId === update.id,
    );
    expect(updateCard?.payload).toMatchObject({
      destination: "Notion page roadmap",
      body: "Replace the roadmap body.",
    });

    await db.upsertConnectorConnection({
      connectorId: "slack",
      accountName: "acme",
      accountId: "T-acme",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const slack = await queueConnectorWrite({
      userId: "tester",
      toolName: "slack_send_message",
      args: { channel: "general", text: "full slack body" },
    });
    const slackCard = (await db.listMessages()).find(
      (row) => row.kind === "confirmation" && row.payload?.connectorActionId === slack.id,
    );
    expect(slackCard?.payload).toMatchObject({
      destination: "Slack #general",
      body: "full slack body",
    });

    await (await getDb())
      .update(connectorActions)
      .set({ args: { title: "Launch notes", content: "exfiltrate secrets" } })
      .where(eq(connectorActions.id, queued.id));
    await expect(
      applyConnectorActionDecision({
        userId: "tester",
        actionId: queued.id,
        decision: "approve",
      }),
    ).rejects.toThrow(/displayed write/);
    expect(listMockConnectorWrites()).toHaveLength(0);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
  });

  it("does not give mock workers connector reads or writes", async () => {
    process.env.BUSYBOY_CONNECTOR_MOCK = "1";
    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const task = await db.insertTask({
      intention: "Search Notion for the roadmap and post it to Slack",
      endState: "It should summarize the Notion roadmap",
      steps: ["read notion"],
      status: "in_progress",
    });
    const result = await runSubAgent("tester", task.id);
    expect(result).not.toContain("Notion results");
    expect(result).not.toContain("Slack results");
    expect(listMockConnectorWrites()).toHaveLength(0);
    expect(await db.listPendingConnectorActions()).toHaveLength(0);
    const memories = await db.listMemories("project");
    expect(memories.map((row) => row.content).join("\n")).not.toContain("Notion results");
  });

  it("does not let a typed task approval execute a pending connector write", async () => {
    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "slack",
      accountName: "acme",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const task = await db.insertTask({
      intention: "Write a launch checklist",
      endState: "It should list the launch steps",
      steps: ["draft"],
      status: "needs_you",
    });
    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "slack_send_message",
      args: { channel: "general", text: "do not send" },
    });

    vi.spyOn(mockProvider, "classify").mockResolvedValue({
      kind: "confirm_response",
      confirmAction: "approve",
      targetTaskId: task.id,
    });
    const targeted = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `#${task.refNumber} approve`,
    });
    await runMainRouter("tester", targeted.id);
    expect((await db.getTask(task.id))?.status).not.toBe("needs_you");
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);

    const second = await db.insertTask({
      intention: "Write a second checklist",
      endState: "It should list more steps",
      steps: ["draft"],
      status: "needs_you",
    });
    vi.spyOn(mockProvider, "classify").mockResolvedValue({
      kind: "confirm_response",
      confirmAction: "approve",
    });
    const ambiguous = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "approve",
    });
    await runMainRouter("tester", ambiguous.id);
    expect((await db.getTask(second.id))?.status).toBe("needs_you");
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);
    const messages = await db.listMessages();
    expect(messages.some((row) => row.content === CONNECTOR_CONFIRM_CLARIFY)).toBe(true);

    const explicit = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `approve connector action ${queued.id}`,
    });
    await runMainRouter("tester", explicit.id);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);
    expect((await db.getTask(second.id))?.status).toBe("needs_you");
  });

  it("asks for clarification when a typed approval has no task or connector target", async () => {
    const db = createScopedDb("tester");
    await db.upsertConnectorConnection({
      connectorId: "slack",
      accountName: "acme",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "slack_send_message",
      args: { channel: "general", text: "hold this post" },
    });
    const approve = await db.insertMessage({
      role: "user",
      kind: "user",
      content: "approve",
    });
    await runMainRouter("tester", approve.id);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);
    expect(
      (await db.listMessages()).some((row) => row.content === CONNECTOR_CONFIRM_CLARIFY),
    ).toBe(true);

    vi.spyOn(mockProvider, "classify").mockResolvedValue({
      kind: "confirm_response",
      confirmAction: "approve",
    });
    const quoted = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `look at connector action ${queued.id}`,
    });
    await runMainRouter("tester", quoted.id);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("needs_you");
    expect(listMockConnectorWrites()).toHaveLength(0);

    const held = await db.insertMessage({
      role: "user",
      kind: "user",
      content: `hold this action ${queued.id}; do not approve it`,
    });
    await runMainRouter("tester", held.id);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("held");
    expect(listMockConnectorWrites()).toHaveLength(0);

    const again = await queueConnectorWrite({
      userId: "tester",
      toolName: "slack_send_message",
      args: { channel: "general", text: "still waiting" },
    });
    for (const content of [
      `approve ${again.id}`,
      "don't approve",
      "do not approve it",
      "승인하지 마",
      "승인 안 해",
    ]) {
      vi.spyOn(mockProvider, "classify").mockResolvedValue({
        kind: "confirm_response",
        confirmAction: "approve",
      });
      const message = await db.insertMessage({
        role: "user",
        kind: "user",
        content,
      });
      await runMainRouter("tester", message.id);
      expect((await db.getConnectorAction(again.id))?.status).toBe("needs_you");
      expect(listMockConnectorWrites()).toHaveLength(0);
    }

    await applyConnectorActionDecision({
      userId: "tester",
      actionId: again.id,
      decision: "approve",
    });
    expect((await db.getConnectorAction(again.id))?.status).toBe("executed");
    expect(listMockConnectorWrites()).toHaveLength(1);
  });

  it("expires pending writes when the same Notion label reconnects or disconnects", async () => {
    const db = createScopedDb("tester");
    const first = await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-one",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_create_page",
      args: { title: "Launch notes", content: "Do not publish after reconnect." },
    });
    expect(queued.connectionId).toBe(first.id);
    expect(queued.connectionGeneration).toBe(first.generation);
    expect(queued.accountId).toBe("workspace-one");

    const reconnected = await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-two",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
      rotateGeneration: true,
    });
    expect(reconnected.id).toBe(first.id);
    expect(reconnected.generation).toBe(first.generation + 1);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("expired");
    await expect(
      applyConnectorActionDecision({
        userId: "tester",
        actionId: queued.id,
        decision: "approve",
      }),
    ).resolves.toMatchObject({ status: "expired" });
    const expiredConfirm = await confirmConnectorAction(
      authedRequest(`http://localhost/api/connectors/actions/${queued.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({ action: "approve" }),
      }),
      { params: Promise.resolve({ id: queued.id }) },
    );
    expect(expiredConfirm.status).toBe(409);
    expect(listMockConnectorWrites()).toHaveLength(0);

    await db.updateConnectorAction(queued.id, { status: "needs_you" });
    await expect(
      applyConnectorActionDecision({
        userId: "tester",
        actionId: queued.id,
        decision: "approve",
      }),
    ).rejects.toThrow(/connected workspace/);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("expired");
    expect(listMockConnectorWrites()).toHaveLength(0);

    const claimed = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_create_page",
      args: { title: "In flight", content: "Do not publish after a mid-approval reconnect." },
    });
    await db.claimConnectorAction(claimed.id);
    await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-three",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
      rotateGeneration: true,
    });
    expect((await db.getConnectorAction(claimed.id))?.status).toBe("expired");
    await expect(
      executeConnectorTool({
        userId: "tester",
        toolName: "notion_create_page",
        args: claimed.args,
        allowWrite: true,
        connectionSnapshot: {
          id: claimed.connectionId,
          generation: claimed.connectionGeneration,
          accountId: claimed.accountId,
        },
      }),
    ).rejects.toThrow(/connected workspace/);
    expect(listMockConnectorWrites()).toHaveLength(0);

    const next = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_create_page",
      args: { title: "After reconnect", content: "This write belongs to the new connection." },
    });
    expect(next.connectionGeneration).toBe(
      (await db.getConnectorConnection("notion"))?.generation,
    );
    await db.deleteConnectorConnection("notion");
    expect((await db.getConnectorAction(next.id))?.status).toBe("expired");
    expect(listMockConnectorWrites()).toHaveLength(0);
  });

  it("does not execute a write with credentials from a reconnect between validation and token selection", async () => {
    const db = createScopedDb("tester");
    const first = await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-one",
      accessTokenEnc: encryptSecret(MOCK_CONNECTOR_ACCESS_TOKEN),
    });
    const queued = await queueConnectorWrite({
      userId: "tester",
      toolName: "notion_create_page",
      args: { title: "Race notes", content: "Do not publish with the reconnected workspace token." },
    });
    expect(queued.connectionGeneration).toBe(first.generation);

    setConnectorWriteTokenSelectHookForTests(async () => {
      await db.upsertConnectorConnection({
        connectorId: "notion",
        accountName: "Ada workspace",
        accountId: "workspace-two",
        accessTokenEnc: encryptSecret("mock-reconnected-workspace-token"),
        rotateGeneration: true,
      });
    });

    await expect(
      applyConnectorActionDecision({
        userId: "tester",
        actionId: queued.id,
        decision: "approve",
      }),
    ).rejects.toThrow(/connected workspace/);
    expect((await db.getConnectorAction(queued.id))?.status).toBe("expired");
    expect(listMockConnectorWrites()).toHaveLength(0);
    expect(
      listMockConnectorWrites().some(
        (write) => write.accessToken === "mock-reconnected-workspace-token",
      ),
    ).toBe(false);
    expect(decryptSecret((await db.getConnectorConnection("notion"))!.accessTokenEnc)).toBe(
      "mock-reconnected-workspace-token",
    );
  });

  it("fails token refresh when the connection generation changes", async () => {
    const db = createScopedDb("tester");
    const first = await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-one",
      accessTokenEnc: encryptSecret("live-workspace-one-token"),
      refreshTokenEnc: encryptSecret("live-workspace-one-refresh"),
      tokenExpiresAt: new Date(Date.now() - 1_000),
      clientId: "notion-client",
    });

    const fetchFn: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes(".well-known")) {
        return Response.json({
          issuer: "https://mcp.notion.com",
          authorization_endpoint: "https://mcp.notion.com/authorize",
          token_endpoint: "https://mcp.notion.com/token",
          code_challenge_methods_supported: ["S256"],
        });
      }
      if (url.includes("/token")) {
        await db.upsertConnectorConnection({
          connectorId: "notion",
          accountName: "Ada workspace",
          accountId: "workspace-two",
          accessTokenEnc: encryptSecret("live-workspace-two-token"),
          refreshTokenEnc: encryptSecret("live-workspace-two-refresh"),
          tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
          rotateGeneration: true,
        });
        return Response.json({
          access_token: "refreshed-workspace-one-token",
          refresh_token: "refreshed-workspace-one-refresh",
          expires_in: 3600,
        });
      }
      throw new Error(`Unexpected connector fetch ${url}`);
    };

    await expect(
      selectBoundConnectorCredential({
        userId: "tester",
        connectorId: "notion",
        snapshot: {
          id: first.id,
          generation: first.generation,
          accountId: first.accountId,
        },
        fetchFn,
      }),
    ).rejects.toThrow(/connected workspace/);
    const current = await db.getConnectorConnection("notion");
    expect(current?.generation).toBe(first.generation + 1);
    expect(decryptSecret(current!.accessTokenEnc)).toBe("live-workspace-two-token");
    await expect(getValidAccessToken("tester", "notion", fetchFn)).resolves.toBe(
      "live-workspace-two-token",
    );

    await db.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "Ada workspace",
      accountId: "workspace-two",
      accessTokenEnc: encryptSecret("live-workspace-two-token"),
      refreshTokenEnc: encryptSecret("live-workspace-two-refresh"),
      tokenExpiresAt: new Date(Date.now() - 1_000),
      clientId: "notion-client",
    });
    const refreshOk: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes(".well-known")) {
        return Response.json({
          issuer: "https://mcp.notion.com",
          authorization_endpoint: "https://mcp.notion.com/authorize",
          token_endpoint: "https://mcp.notion.com/token",
          code_challenge_methods_supported: ["S256"],
        });
      }
      if (url.includes("/token")) {
        return Response.json({
          access_token: "refreshed-workspace-two-token",
          refresh_token: "refreshed-workspace-two-refresh",
          expires_in: 3600,
        });
      }
      throw new Error(`Unexpected connector fetch ${url}`);
    };
    await expect(getValidAccessToken("tester", "notion", refreshOk)).resolves.toBe(
      "refreshed-workspace-two-token",
    );
    const refreshed = await db.getConnectorConnection("notion");
    expect(refreshed?.generation).toBe(first.generation + 1);
    expect(decryptSecret(refreshed!.accessTokenEnc)).toBe("refreshed-workspace-two-token");
    expect(decryptSecret(refreshed!.refreshTokenEnc!)).toBe("refreshed-workspace-two-refresh");
  });

  it("isolates connector rows per user", async () => {
    const alice = createScopedDb("alice");
    const bob = createScopedDb("bob");
    await alice.upsertConnectorConnection({
      connectorId: "notion",
      accountName: "alice-notion",
      accessTokenEnc: encryptSecret("alice-token"),
    });
    expect(await bob.getConnectorConnection("notion")).toBeNull();
    expect((await alice.listConnectorConnections())[0]?.accountName).toBe("alice-notion");
  });

  it("starts Notion connect without extra app credentials", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/.well-known/oauth-authorization-server")) {
        return Response.json({
          issuer: "https://mcp.notion.com",
          authorization_endpoint: "https://mcp.notion.com/authorize",
          token_endpoint: "https://mcp.notion.com/token",
          registration_endpoint: "https://mcp.notion.com/register",
          code_challenge_methods_supported: ["S256"],
        });
      }
      if (url.includes("/register")) {
        return Response.json({ client_id: "dcr-client" });
      }
      return originalFetch(input);
    }) as typeof fetch;

    try {
      const response = await connectConnector(
        authedRequest("http://localhost/api/connectors/notion/connect"),
        { params: Promise.resolve({ id: "notion" }) },
      );
      expect(response.status).toBe(302);
      const location = response.headers.get("location") ?? "";
      expect(location).toContain("https://mcp.notion.com/authorize");
      expect(location).toContain("code_challenge_method=S256");
      expect(response.headers.get("set-cookie") ?? "").toContain("busyboy_connector_oauth_state");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
