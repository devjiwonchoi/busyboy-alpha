import { afterEach, describe, expect, it } from "vitest";
import "../helpers";
import { agentProviderName, gatewayModel, sharedCreditModel } from "@/lib/env";

const ENV_KEYS = [
  "BUSYBOY_AGENT_PROVIDER",
  "BUSYBOY_TEST_AUTH",
  "AI_GATEWAY_API_KEY",
  "VERCEL_OIDC_TOKEN",
  "VERCEL",
  "VERCEL_ENV",
  "NODE_ENV",
] as const;

const originalEnv = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof ENV_KEYS)[number], string | undefined>;

function setEnv(key: (typeof ENV_KEYS)[number], value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
    return;
  }
  (process.env as Record<string, string | undefined>)[key] = value;
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    setEnv(key, originalEnv[key]);
  }
}

function clearProviderEnv() {
  delete process.env.BUSYBOY_AGENT_PROVIDER;
  delete process.env.BUSYBOY_TEST_AUTH;
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
}

describe("agentProviderName", () => {
  afterEach(() => {
    restoreEnv();
  });

  it('returns "gateway" on Vercel even without a static OIDC token or API key', () => {
    clearProviderEnv();
    process.env.VERCEL = "1";
    setEnv("NODE_ENV", "test");
    expect(agentProviderName()).toBe("gateway");
  });

  it('returns "gateway" in production even without gateway env vars', () => {
    clearProviderEnv();
    setEnv("NODE_ENV", "production");
    expect(agentProviderName()).toBe("gateway");
  });

  it('still honors an explicit mock override', () => {
    clearProviderEnv();
    process.env.BUSYBOY_AGENT_PROVIDER = "mock";
    process.env.VERCEL = "1";
    expect(agentProviderName()).toBe("mock");
  });

  it('honors an explicit gateway override even when test auth is on', () => {
    clearProviderEnv();
    process.env.BUSYBOY_TEST_AUTH = "1";
    process.env.BUSYBOY_AGENT_PROVIDER = "gateway";
    setEnv("NODE_ENV", "test");
    expect(agentProviderName()).toBe("gateway");
  });
});

describe("gatewayModel", () => {
  const originalModel = process.env.BUSYBOY_MODEL;

  afterEach(() => {
    if (originalModel === undefined) {
      delete process.env.BUSYBOY_MODEL;
      return;
    }
    process.env.BUSYBOY_MODEL = originalModel;
  });

  it("defaults to openai/gpt-6.2-sol", () => {
    delete process.env.BUSYBOY_MODEL;
    expect(gatewayModel()).toBe("openai/gpt-6.2-sol");
  });

  it("honors BUSYBOY_MODEL when set", () => {
    process.env.BUSYBOY_MODEL = "openai/gpt-4.1-mini";
    expect(gatewayModel()).toBe("openai/gpt-4.1-mini");
  });
});

describe("sharedCreditModel", () => {
  const originalModel = process.env.BUSYBOY_SHARED_MODEL;

  afterEach(() => {
    if (originalModel === undefined) {
      delete process.env.BUSYBOY_SHARED_MODEL;
      return;
    }
    process.env.BUSYBOY_SHARED_MODEL = originalModel;
  });

  it("defaults to openai/gpt-5", () => {
    delete process.env.BUSYBOY_SHARED_MODEL;
    expect(sharedCreditModel()).toBe("openai/gpt-5");
  });

  it("honors BUSYBOY_SHARED_MODEL when set", () => {
    process.env.BUSYBOY_SHARED_MODEL = "openai/gpt-4.1-mini";
    expect(sharedCreditModel()).toBe("openai/gpt-4.1-mini");
  });
});
