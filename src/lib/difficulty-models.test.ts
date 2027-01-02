import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../tests/helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import {
  resolveDifficultyRoutedModel,
  saveUserDifficultyModels,
  setDifficultyRaterForTests,
} from "@/lib/difficulty-models";
import {
  allDifficultyTiersAuto,
  emptyDifficultyModels,
  parseDifficultyModels,
  selectModelForDifficulty,
} from "@/lib/difficulty-models-shared";
import { runWithUsageContext } from "@/lib/usage-context";

describe("difficulty model selection", () => {
  it("treats missing and auto values as Auto", () => {
    expect(parseDifficultyModels(null)).toEqual(emptyDifficultyModels());
    expect(
      parseDifficultyModels({
        light: "auto",
        standard: "vercel/auto",
        advanced: " anthropic/claude-sonnet-5.6 ",
      }),
    ).toEqual({
      light: null,
      standard: null,
      advanced: "anthropic/claude-sonnet-5.6",
      frontier: null,
    });
  });

  it("calls vercel/auto when every tier is Auto", () => {
    const models = emptyDifficultyModels();
    expect(allDifficultyTiersAuto(models)).toBe(true);
    expect(selectModelForDifficulty(models, "frontier")).toBe("vercel/auto");
  });

  it("uses the override for a rated tier and auto otherwise", () => {
    const models = parseDifficultyModels({
      advanced: "anthropic/claude-opus-5.6",
    });
    expect(allDifficultyTiersAuto(models)).toBe(false);
    expect(selectModelForDifficulty(models, "advanced")).toBe(
      "anthropic/claude-opus-5.6",
    );
    expect(selectModelForDifficulty(models, "light")).toBe("vercel/auto");
  });
});

describe("resolveDifficultyRoutedModel", () => {
  beforeEach(async () => {
    await resetDbForTests();
  });

  afterEach(() => {
    setDifficultyRaterForTests(undefined);
  });

  it("skips rating when every tier is Auto", async () => {
    let rated = 0;
    setDifficultyRaterForTests(async () => {
      rated += 1;
      return "light";
    });
    await createScopedDb("tester").upsertUserSettings({
      difficultyModels: emptyDifficultyModels(),
    });
    const routed = await runWithUsageContext(
      { userId: "tester", role: "main" },
      () =>
        resolveDifficultyRoutedModel({
          requestedModel: "vercel/auto",
          prompt: "Rename this symbol.",
        }),
    );
    expect(routed).toEqual({ model: "vercel/auto", tier: null });
    expect(rated).toBe(0);
  });

  it("rates first, then uses the override or vercel/auto", async () => {
    await saveUserDifficultyModels("tester", {
      ...emptyDifficultyModels(),
      advanced: "anthropic/claude-opus-5.6",
    });
    setDifficultyRaterForTests(async (prompt) =>
      prompt.includes("architecture") ? "advanced" : "light",
    );

    const advanced = await runWithUsageContext(
      { userId: "tester", role: "main" },
      () =>
        resolveDifficultyRoutedModel({
          requestedModel: "vercel/auto",
          prompt: "Review this architecture.",
        }),
    );
    expect(advanced).toEqual({
      model: "anthropic/claude-opus-5.6",
      tier: "advanced",
    });

    const light = await runWithUsageContext(
      { userId: "tester", role: "main" },
      () =>
        resolveDifficultyRoutedModel({
          requestedModel: "vercel/auto",
          prompt: "Fix this typo.",
        }),
    );
    expect(light).toEqual({ model: "vercel/auto", tier: "light" });
  });

  it("leaves an explicit requested model unchanged", async () => {
    await saveUserDifficultyModels("tester", {
      ...emptyDifficultyModels(),
      frontier: "openai/gpt-5.4",
    });
    const routed = await runWithUsageContext(
      { userId: "tester", role: "main" },
      () =>
        resolveDifficultyRoutedModel({
          requestedModel: "openai/gpt-5.4",
          prompt: "Anything",
        }),
    );
    expect(routed).toEqual({ model: "openai/gpt-5.4", tier: null });
  });
});
