import "server-only";

import { experimental_decide } from "ai";
import { createScopedDb } from "./db/scoped";
import {
  allDifficultyTiersAuto,
  parseDifficultyModels,
  selectModelForDifficulty,
  type DifficultyModels,
  type DifficultyTier,
} from "./difficulty-models-shared";
import { DEFAULT_TEXT_MODEL } from "./env";
import { getUsageContext } from "./usage-context";
import { extractGatewayCallMeta, extractGatewayCostUsd, recordUsage } from "./usage";

export {
  DIFFICULTY_TIERS,
  DIFFICULTY_TIER_LABELS,
  allDifficultyTiersAuto,
  emptyDifficultyModels,
  parseDifficultyModels,
  selectModelForDifficulty,
  type DifficultyModels,
  type DifficultyTier,
} from "./difficulty-models-shared";

const TIER_CRITERIA = {
  light:
    "Mechanical, single-step tasks, such as renaming a symbol, fixing a typo, or answering a lookup question.",
  standard:
    "Routine engineering or writing, such as one well-specified function, a straightforward bug fix, or summarizing provided text.",
  advanced:
    "Reasoning with some ambiguity, such as multi-file changes, debugging with incomplete information, or weighing design tradeoffs.",
  frontier:
    "Hard, open-ended, or high-stakes work, such as subtle concurrency bugs, architecture decisions, research-level math, or multi-step analysis across several sources.",
} as const;

type DifficultyRater = (prompt: string) => Promise<DifficultyTier>;
type DifficultyDecision = {
  answers: { tier: { choice: DifficultyTier } };
  usage: { inputTokens?: number; outputTokens?: number };
};

type DifficultyDecisionInvoker = (
  prompt: string,
  maxOutputTokens?: number | null,
) => Promise<DifficultyDecision>;

const raterState = globalThis as unknown as {
  busyboyDifficultyRater?: DifficultyRater;
  busyboyDifficultyDecision?: DifficultyDecisionInvoker;
};

export function setDifficultyRaterForTests(rater: DifficultyRater | undefined): void {
  raterState.busyboyDifficultyRater = rater;
}

async function invokeDifficultyDecision(
  prompt: string,
  maxOutputTokens?: number | null,
): Promise<DifficultyDecision> {
  const { getGatewayProvider } = await import("./agent/gateway-provider");
  return experimental_decide({
    model: getGatewayProvider().decisionModel("vercel/decision"),
    state: prompt,
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
    questions: {
      tier: {
        type: "choice",
        instructions:
          "Rate how difficult this request is. Choose exactly one tier.",
        criteria: TIER_CRITERIA,
      },
    },
  }) as Promise<DifficultyDecision>;
}

export function setDifficultyDecisionInvokerForTests(
  invoker: DifficultyDecisionInvoker | undefined,
): void {
  raterState.busyboyDifficultyDecision = invoker;
}

export async function getUserDifficultyModels(
  userId: string,
): Promise<DifficultyModels> {
  const row = await createScopedDb(userId).getUserSettings();
  return parseDifficultyModels(row?.difficultyModels);
}

export async function saveUserDifficultyModels(
  userId: string,
  models: DifficultyModels,
): Promise<DifficultyModels> {
  const row = await createScopedDb(userId).upsertUserSettings({
    difficultyModels: models,
  });
  return parseDifficultyModels(row.difficultyModels);
}

export function promptTextFromModelCall(options: unknown): string {
  if (!options || typeof options !== "object") return "";
  const prompt = (options as { prompt?: unknown }).prompt;
  if (typeof prompt === "string") return prompt.trim();
  if (!Array.isArray(prompt)) return "";
  const parts: string[] = [];
  for (const message of prompt) {
    if (!message || typeof message !== "object") continue;
    const role = (message as { role?: unknown }).role;
    const content = (message as { content?: unknown }).content;
    if (role !== "user") continue;
    if (typeof content === "string") {
      parts.push(content);
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) parts.push(text);
    }
  }
  return parts.join("\n").trim();
}

async function rateRequestTier(prompt: string): Promise<DifficultyTier> {
  if (raterState.busyboyDifficultyRater) {
    return raterState.busyboyDifficultyRater(prompt);
  }
  const { assertSharedCreditForCurrentCall } = await import("./shared-credit");
  const { withOwnerGatewayReservation } = await import("./owner-gateway-budget");
  await assertSharedCreditForCurrentCall();
  return withOwnerGatewayReservation(async (maxOutputTokens) => {
    const result = await (
      raterState.busyboyDifficultyDecision ?? invokeDifficultyDecision
    )(prompt, maxOutputTokens);
    const choice = result.answers.tier.choice;
    const context = getUsageContext();
    const userId = context?.userId?.trim();
    if (userId) {
      try {
        const meta = extractGatewayCallMeta(result, "vercel/decision");
        const inputTokens = result.usage.inputTokens ?? 0;
        const outputTokens = result.usage.outputTokens ?? 0;
        const costUsd = await extractGatewayCostUsd(
          result,
          meta.servedModel,
          inputTokens,
          outputTokens,
        );
        await recordUsage({
          userId,
          taskId: context?.taskId ?? null,
          role: context?.role ?? "main",
          model: meta.servedModel,
          requestedModel: "vercel/decision",
          generationId: meta.generationId,
          autoTier: choice,
          routing: meta.routing,
          inputTokens,
          outputTokens,
          costUsd,
        });
      } catch (error) {
        console.error("[busyboy] Failed to record difficulty rating usage", error);
      }
    }
    return choice;
  }, [{ prompt }]);
}

export async function resolveDifficultyRoutedModel(input: {
  requestedModel: string;
  prompt: string;
}): Promise<{ model: string; tier: DifficultyTier | null }> {
  const requested = input.requestedModel.trim() || DEFAULT_TEXT_MODEL;
  if (requested !== DEFAULT_TEXT_MODEL) {
    return { model: requested, tier: null };
  }
  const userId = getUsageContext()?.userId?.trim();
  if (!userId) return { model: requested, tier: null };

  const models = await getUserDifficultyModels(userId);
  if (allDifficultyTiersAuto(models)) {
    return { model: DEFAULT_TEXT_MODEL, tier: null };
  }

  const prompt = input.prompt.trim();
  if (!prompt) {
    return { model: DEFAULT_TEXT_MODEL, tier: null };
  }

  const tier = await rateRequestTier(prompt);
  return {
    model: selectModelForDifficulty(models, tier, DEFAULT_TEXT_MODEL),
    tier,
  };
}
