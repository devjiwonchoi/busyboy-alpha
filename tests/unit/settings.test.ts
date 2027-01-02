import { beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { GET as getSettings, PATCH as patchSettings } from "@/app/api/settings/route";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { gatewayModel, sharedCreditModel } from "@/lib/env";
import { resolveEffectiveModels } from "@/lib/model-settings";
import { getActiveGatewayModelId, runWithUserModels } from "@/lib/agent/model-context";
import { authedRequest } from "../helpers";

describe("user model settings", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  it("returns 401 without auth", async () => {
    expect((await getSettings(new Request("http://localhost/api/settings"))).status).toBe(
      401,
    );
    expect(
      (
        await patchSettings(
          new Request("http://localhost/api/settings", {
            method: "PATCH",
            body: JSON.stringify({ mainModel: "openai/gpt-5.4" }),
          }),
        )
      ).status,
    ).toBe(401);
  });

  it("falls back to gatewayModel when unset", async () => {
    const response = await getSettings(authedRequest("http://localhost/api/settings"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      mainModel: string | null;
      workerModel: string | null;
      effectiveMainModel: string;
      effectiveWorkerModel: string;
    };
    expect(body.mainModel).toBeNull();
    expect(body.workerModel).toBeNull();
    expect(body.effectiveMainModel).toBe(sharedCreditModel());
    expect(body.effectiveWorkerModel).toBe(sharedCreditModel());
    expect(
      (body as { aiGatewayKeyConfigured?: boolean }).aiGatewayKeyConfigured,
    ).toBe(false);
    expect(
      (body as { aiGatewayKeySuffix?: string | null }).aiGatewayKeySuffix,
    ).toBeNull();
  });

  it("rejects unknown catalog model ids", async () => {
    const unknown = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ mainModel: "openai/does-not-exist-999" }),
      }),
    );
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { error: string }).error).toMatch(/unknown model/i);

    const unknownWorker = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ workerModel: "openai/does-not-exist-999" }),
      }),
    );
    expect(unknownWorker.status).toBe(400);
  });

  it("rejects unsafe model ids and upserts valid settings", async () => {
    const invalid = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ mainModel: "GPT 5" }),
      }),
    );
    expect(invalid.status).toBe(400);

    const tooLong = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          mainModel: `openai/${"a".repeat(120)}`,
        }),
      }),
    );
    expect(tooLong.status).toBe(400);

    const saved = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          mainModel: "anthropic/claude-sonnet-5.6",
          workerModel: "spacexai/grok-4.7",
        }),
      }),
    );
    expect(saved.status).toBe(200);
    const body = (await saved.json()) as {
      mainModel: string | null;
      workerModel: string | null;
      effectiveMainModel: string;
      effectiveWorkerModel: string;
    };
    expect(body).toMatchObject({
      mainModel: "anthropic/claude-sonnet-5.6",
      workerModel: "spacexai/grok-4.7",
      effectiveMainModel: "anthropic/claude-sonnet-5.6",
      effectiveWorkerModel: "spacexai/grok-4.7",
    });

    const resetWorker = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ workerModel: null }),
      }),
    );
    const resetBody = (await resetWorker.json()) as {
      workerModel: string | null;
      effectiveWorkerModel: string;
    };
    expect(resetBody.workerModel).toBeNull();
    expect(resetBody.effectiveWorkerModel).toBe("anthropic/claude-sonnet-5.6");
  });

  it("resolves workerModel ?? mainModel ?? gatewayModel", () => {
    expect(resolveEffectiveModels({})).toEqual({
      mainModel: null,
      workerModel: null,
      effectiveMainModel: gatewayModel(),
      effectiveWorkerModel: gatewayModel(),
      difficultyModels: {
        light: null,
        standard: null,
        advanced: null,
        frontier: null,
      },
    });
    expect(
      resolveEffectiveModels({ mainModel: "openai/gpt-5.4" }),
    ).toMatchObject({
      effectiveMainModel: "openai/gpt-5.4",
      effectiveWorkerModel: "openai/gpt-5.4",
    });
    expect(
      resolveEffectiveModels({
        mainModel: "openai/gpt-5.4",
        workerModel: "spacexai/grok-4.7",
      }),
    ).toMatchObject({
      effectiveMainModel: "openai/gpt-5.4",
      effectiveWorkerModel: "spacexai/grok-4.7",
    });
  });

  it("uses the shared-credit default when the user has no Gateway key", async () => {
    const mainModel = await runWithUserModels("tester", "main", async () =>
      getActiveGatewayModelId(),
    );
    expect(mainModel).toBe(sharedCreditModel());
  });

  it("loads the configured model into main and worker contexts", async () => {
    await createScopedDb("tester").upsertUserSettings({
      mainModel: "openai/gpt-5.4",
      workerModel: "anthropic/claude-opus-5.6",
    });

    const mainModel = await runWithUserModels("tester", "main", async () =>
      getActiveGatewayModelId(),
    );
    const workerModel = await runWithUserModels("tester", "worker", async () =>
      getActiveGatewayModelId(),
    );
    expect(mainModel).toBe("openai/gpt-5.4");
    expect(workerModel).toBe("anthropic/claude-opus-5.6");
  });

  it("stores per-difficulty models for the signed-in user", async () => {
    const saved = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          difficultyModels: {
            light: "auto",
            advanced: "anthropic/claude-sonnet-5.6",
          },
        }),
      }),
    );
    expect(saved.status).toBe(200);
    const body = (await saved.json()) as {
      difficultyModels: {
        light: string | null;
        advanced: string | null;
      };
    };
    expect(body.difficultyModels.light).toBeNull();
    expect(body.difficultyModels.advanced).toBe("anthropic/claude-sonnet-5.6");

    const loaded = await getSettings(authedRequest("http://localhost/api/settings"));
    expect(
      ((await loaded.json()) as { difficultyModels: { advanced: string | null } })
        .difficultyModels.advanced,
    ).toBe("anthropic/claude-sonnet-5.6");
  });

  it("isolates settings between users", async () => {
    await patchSettings(
      authedRequest("http://localhost/api/settings", {
        userId: "alice",
        method: "PATCH",
        body: JSON.stringify({ mainModel: "openai/gpt-5.4" }),
      }),
    );
    await patchSettings(
      authedRequest("http://localhost/api/settings", {
        userId: "bob",
        method: "PATCH",
        body: JSON.stringify({ mainModel: "spacexai/grok-4.7" }),
      }),
    );

    const alice = await getSettings(
      authedRequest("http://localhost/api/settings", { userId: "alice" }),
    );
    const bob = await getSettings(
      authedRequest("http://localhost/api/settings", { userId: "bob" }),
    );
    expect(((await alice.json()) as { mainModel: string }).mainModel).toBe(
      "openai/gpt-5.4",
    );
    expect(((await bob.json()) as { mainModel: string }).mainModel).toBe(
      "spacexai/grok-4.7",
    );
  });

  it("stores an encrypted AI Gateway key and never returns the plaintext", async () => {
    const plaintext = "vck_test_user_key_abcd";
    const saved = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ aiGatewayApiKey: `  ${plaintext}  ` }),
      }),
    );
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as Record<string, unknown>;
    expect(savedBody.aiGatewayKeyConfigured).toBe(true);
    expect(savedBody.aiGatewayKeySuffix).toBe("abcd");
    expect(JSON.stringify(savedBody)).not.toContain(plaintext);
    expect(savedBody).not.toHaveProperty("aiGatewayApiKey");
    expect(savedBody).not.toHaveProperty("aiGatewayApiKeyEnc");

    const row = await createScopedDb("tester").getUserSettings();
    expect(row?.aiGatewayApiKeyEnc).toBeTruthy();
    expect(row?.aiGatewayApiKeyEnc).not.toContain(plaintext);

    const loaded = await getSettings(authedRequest("http://localhost/api/settings"));
    const loadedBody = (await loaded.json()) as Record<string, unknown>;
    expect(loadedBody.aiGatewayKeyConfigured).toBe(true);
    expect(loadedBody.aiGatewayKeySuffix).toBe("abcd");
    expect(JSON.stringify(loadedBody)).not.toContain(plaintext);

    const cleared = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ aiGatewayApiKey: null }),
      }),
    );
    expect(cleared.status).toBe(200);
    const clearedBody = (await cleared.json()) as {
      aiGatewayKeyConfigured: boolean;
      aiGatewayKeySuffix: string | null;
    };
    expect(clearedBody.aiGatewayKeyConfigured).toBe(false);
    expect(clearedBody.aiGatewayKeySuffix).toBeNull();
    expect((await createScopedDb("tester").getUserSettings())?.aiGatewayApiKeyEnc).toBeNull();
  });

  it("rejects empty or oversized AI Gateway keys and isolates keys between users", async () => {
    const tooLong = await patchSettings(
      authedRequest("http://localhost/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ aiGatewayApiKey: `vck_${"a".repeat(300)}` }),
      }),
    );
    expect(tooLong.status).toBe(400);

    await patchSettings(
      authedRequest("http://localhost/api/settings", {
        userId: "alice",
        method: "PATCH",
        body: JSON.stringify({ aiGatewayApiKey: "vck_alice_key_aaaa" }),
      }),
    );
    await patchSettings(
      authedRequest("http://localhost/api/settings", {
        userId: "bob",
        method: "PATCH",
        body: JSON.stringify({ aiGatewayApiKey: "vck_bob_key_bbbb" }),
      }),
    );

    const alice = (await (
      await getSettings(authedRequest("http://localhost/api/settings", { userId: "alice" }))
    ).json()) as { aiGatewayKeySuffix: string | null };
    const bob = (await (
      await getSettings(authedRequest("http://localhost/api/settings", { userId: "bob" }))
    ).json()) as { aiGatewayKeySuffix: string | null };
    expect(alice.aiGatewayKeySuffix).toBe("aaaa");
    expect(bob.aiGatewayKeySuffix).toBe("bbbb");
  });
});
