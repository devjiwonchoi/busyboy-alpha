import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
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
} from "@/lib/connectors/tools";
import { MOCK_CONNECTOR_ACCESS_TOKEN, listMockConnectorWrites, resetMockConnectorWrites } from "@/lib/connectors/mock";
import { applyConnectorActionDecision, queueConnectorWrite } from "@/lib/connectors/actions";
import { GET as listConnectors } from "@/app/api/connectors/route";
import { GET as connectConnector } from "@/app/api/connectors/[id]/connect/route";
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
