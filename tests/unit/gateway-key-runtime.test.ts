import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { GET as compactCron } from "@/app/api/cron/compact-main/route";
import {
  runWithUserGatewayKey,
  saveUserAiGatewayApiKey,
  verifyGatewayApiKey,
} from "@/lib/ai-gateway-key";
import { runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { resolveGatewayAuth } from "@/lib/agent/gateway-provider";
import { runWithUserModels } from "@/lib/agent/model-context";
import { compactMain } from "@/lib/agent/main";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";

const ENV_KEYS = ["AI_GATEWAY_API_KEY"] as const;
const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

async function seedHistory(userId: string) {
  const db = createScopedDb(userId);
  for (let index = 0; index < 12; index += 1) {
    await db.insertMessage({
      role: index % 2 === 0 ? "user" : "assistant",
      kind: index % 2 === 0 ? "user" : "assistant",
      content: `${userId} message ${index}`,
    });
  }
}

describe("per-user AI Gateway key runtime", () => {
  beforeEach(async () => {
    await resetDbForTests();
    delete process.env.AI_GATEWAY_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of ENV_KEYS) {
      const value = originalEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("prefers the user's decrypted key over env and OIDC fallbacks", async () => {
    process.env.AI_GATEWAY_API_KEY = "vck_operator_env_key";
    process.env.VERCEL_OIDC_TOKEN = "oidc-token-value";
    await saveUserAiGatewayApiKey("tester", "vck_user_runtime_key_zzzz");

    const resolved = await runWithUserModels("tester", "main", async () =>
      resolveGatewayAuth("captured-oidc"),
    );
    expect(resolved).toEqual({
      source: "user",
      apiKey: "vck_user_runtime_key_zzzz",
    });
  });

  it("falls back to env, then OIDC, when the user has no key", async () => {
    process.env.AI_GATEWAY_API_KEY = "vck_operator_env_key";
    const withEnv = await runWithUserGatewayKey("tester", async () =>
      resolveGatewayAuth("captured-oidc"),
    );
    expect(withEnv.source).toBe("env");

    delete process.env.AI_GATEWAY_API_KEY;
    const withOidc = await runWithUserGatewayKey("tester", async () =>
      runWithCapturedGatewayAuth("oidc-token-value", async () =>
        resolveGatewayAuth(),
      ),
    );
    expect(withOidc).toEqual({ source: "oidc", apiKey: "oidc-token-value" });
  });

  it("keeps one user's key out of another user's gateway context", async () => {
    await saveUserAiGatewayApiKey("alice", "vck_alice_runtime_aaaa");
    await saveUserAiGatewayApiKey("bob", "vck_bob_runtime_bbbb");

    const alice = await runWithUserGatewayKey("alice", async () =>
      resolveGatewayAuth(),
    );
    const bob = await runWithUserGatewayKey("bob", async () => resolveGatewayAuth());
    expect(alice.apiKey).toBe("vck_alice_runtime_aaaa");
    expect(bob.apiKey).toBe("vck_bob_runtime_bbbb");
  });

  it("treats a 401 from the models endpoint as an invalid key", async () => {
    const fetchFn = vi.fn(async () => new Response("nope", { status: 401 }));
    await expect(
      verifyGatewayApiKey("vck_invalid_key", fetchFn as unknown as typeof fetch),
    ).rejects.toThrow(/Invalid AI Gateway API key/);
    expect(fetchFn).toHaveBeenCalledWith(
      "https://ai-gateway.vercel.sh/v1/models",
      expect.objectContaining({
        headers: { Authorization: "Bearer vck_invalid_key" },
      }),
    );
  });

  it("continues compacting later users when one user's stored key cannot be decrypted", async () => {
    await seedHistory("alice");
    await seedHistory("bob");
    await createScopedDb("alice").upsertUserSettings({
      aiGatewayApiKeyEnc: "not-a-valid-ciphertext",
    });
    await saveUserAiGatewayApiKey("bob", "vck_bob_runtime_bbbb");

    const response = await compactCron(
      new Request("http://localhost/api/cron/compact-main", {
        headers: { authorization: "Bearer test-cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { compacted: number; failed: number };
    expect(body.failed).toBe(1);
    expect(body.compacted).toBe(1);

    await expect(compactMain("alice")).rejects.toThrow(/could not be decrypted/i);
    await expect(compactMain("bob")).resolves.toContain("Compact summary:");
  });
});
