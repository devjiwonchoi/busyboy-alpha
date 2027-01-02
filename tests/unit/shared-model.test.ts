import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { runWithUserGatewayKey, saveUserAiGatewayApiKey } from "@/lib/ai-gateway-key";
import { defaultModelForAuthSource, defaultModelForCurrentAuth } from "@/lib/agent/default-model";
import { runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { resolveGatewayAuth, resolveGatewayModelId } from "@/lib/agent/gateway-provider";
import { getActiveGatewayModelId, runWithUserModels } from "@/lib/agent/model-context";
import {
  consumeSharedModelFallbackNotice,
  restrictedModelFallbackNotice,
  sharedModelFallbackNoticeText,
  shouldFallbackRestrictedSharedModel,
} from "@/lib/agent/shared-model-fallback";
import { resetDbForTests } from "@/lib/db/client";
import { gatewayModel, sharedCreditModel } from "@/lib/env";
import { getUserModelSettings } from "@/lib/model-settings";

const ENV_KEYS = [
  "AI_GATEWAY_API_KEY",
  "VERCEL_OIDC_TOKEN",
  "BUSYBOY_MODEL",
  "BUSYBOY_SHARED_MODEL",
] as const;
const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

describe("shared-credit model resolution", () => {
  beforeEach(async () => {
    await resetDbForTests();
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.BUSYBOY_MODEL;
    delete process.env.BUSYBOY_SHARED_MODEL;
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const value = originalEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("maps each auth source to the correct default model", () => {
    expect(defaultModelForAuthSource("user")).toBe(gatewayModel());
    expect(defaultModelForAuthSource("owner")).toBe(sharedCreditModel());
    expect(defaultModelForAuthSource("env")).toBe(sharedCreditModel());
    expect(defaultModelForAuthSource("oidc")).toBe(sharedCreditModel());
    expect(defaultModelForAuthSource("default")).toBe(sharedCreditModel());
  });

  it("uses the shared default for env, oidc, and default sources", async () => {
    expect(resolveGatewayAuth().source).toBe("default");
    expect(defaultModelForCurrentAuth()).toBe("vercel/auto");
    expect(resolveGatewayModelId()).toBe("vercel/auto");

    process.env.AI_GATEWAY_API_KEY = "env-gateway-key";
    expect(resolveGatewayAuth().source).toBe("env");
    expect(resolveGatewayModelId()).toBe("vercel/auto");

    delete process.env.AI_GATEWAY_API_KEY;
    await runWithCapturedGatewayAuth("oidc-token", async () => {
      expect(resolveGatewayAuth().source).toBe("oidc");
      expect(resolveGatewayModelId()).toBe("vercel/auto");
    });
  });

  it("keeps the operator default when the user has their own key", async () => {
    await saveUserAiGatewayApiKey("tester", "user-gateway-key");
    const resolved = await runWithUserGatewayKey("tester", async () => {
      expect(resolveGatewayAuth().source).toBe("user");
      return resolveGatewayModelId();
    });
    expect(resolved).toBe(gatewayModel());
    expect(resolved).toBe("vercel/auto");
  });

  it("uses a shared-credit user's explicit Settings pick until it is restricted", async () => {
    const { createScopedDb } = await import("@/lib/db/scoped");
    await createScopedDb("tester").upsertUserSettings({
      mainModel: "openai/gpt-6.2-sol",
    });
    const settings = await getUserModelSettings("tester");
    expect(settings.effectiveMainModel).toBe("openai/gpt-6.2-sol");
    const active = await runWithUserModels("tester", "main", async () =>
      getActiveGatewayModelId(),
    );
    expect(active).toBe("openai/gpt-6.2-sol");
  });

  it("falls back only for shared-credit RestrictedModelsError on a non-default model", () => {
    const error = new Error("Free tier users do not have access to this model");
    error.name = "RestrictedModelsError";
    (error as Error & { statusCode: number }).statusCode = 403;

    expect(
      shouldFallbackRestrictedSharedModel(error, "openai/gpt-6.2-sol", true),
    ).toBe(true);
    expect(shouldFallbackRestrictedSharedModel(error, "vercel/auto", true)).toBe(
      false,
    );
    expect(
      shouldFallbackRestrictedSharedModel(error, "openai/gpt-6.2-sol", false),
    ).toBe(false);

    const notice = restrictedModelFallbackNotice(error, "openai/gpt-6.2-sol");
    const text = sharedModelFallbackNoticeText(notice);
    expect(text).toContain("included credit");
    expect(text).toContain("vercel/auto");
    expect(text).toContain("RestrictedModelsError");
    expect(text).toContain("Free tier users do not have access to this model");
    expect(text).not.toMatch(/^\s*\{/);
    consumeSharedModelFallbackNotice("tester");
  });
});
