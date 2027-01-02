import "server-only";

import {
  getUserAiGatewayKeyStatus,
  type AiGatewayKeyStatus,
} from "./ai-gateway-key";
import { createScopedDb } from "./db/scoped";
import { gatewayModel, sharedCreditModel } from "./env";
import { DEFAULT_TIME_ZONE, resolveTimeZone } from "./clock";
import {
  parseDifficultyModels,
  type DifficultyModels,
} from "./difficulty-models-shared";

export type UserModelSettings = {
  mainModel: string | null;
  workerModel: string | null;
  effectiveMainModel: string;
  effectiveWorkerModel: string;
  difficultyModels: DifficultyModels;
};

export type UserSettingsPayload = UserModelSettings &
  AiGatewayKeyStatus & {
    sharedCredit: {
      applies: boolean;
      spentUsd: number;
      capUsd: number;
    };
  };

export function resolveEffectiveModels(input: {
  mainModel?: string | null;
  workerModel?: string | null;
  fallback?: string | null;
  difficultyModels?: unknown;
}): UserModelSettings {
  const mainModel = input.mainModel?.trim() || null;
  const workerModel = input.workerModel?.trim() || null;
  const fallback = input.fallback?.trim() || gatewayModel();
  const effectiveMainModel = mainModel ?? fallback;
  const effectiveWorkerModel = workerModel ?? mainModel ?? fallback;
  return {
    mainModel,
    workerModel,
    effectiveMainModel,
    effectiveWorkerModel,
    difficultyModels: parseDifficultyModels(input.difficultyModels),
  };
}

async function fallbackModelForUser(userId: string): Promise<string> {
  const status = await getUserAiGatewayKeyStatus(userId);
  return status.aiGatewayKeyConfigured ? gatewayModel() : sharedCreditModel();
}

export async function getUserModelSettings(
  userId: string,
): Promise<UserModelSettings> {
  const row = await createScopedDb(userId).getUserSettings();
  return resolveEffectiveModels({
    mainModel: row?.mainModel ?? null,
    workerModel: row?.workerModel ?? null,
    fallback: await fallbackModelForUser(userId),
    difficultyModels: row?.difficultyModels,
  });
}

export async function saveUserModelSettings(
  userId: string,
  patch: { mainModel?: string | null; workerModel?: string | null },
): Promise<UserModelSettings> {
  const row = await createScopedDb(userId).upsertUserSettings(patch);
  return resolveEffectiveModels({
    mainModel: row.mainModel,
    workerModel: row.workerModel,
    fallback: await fallbackModelForUser(userId),
    difficultyModels: row.difficultyModels,
  });
}

export async function getUserSettingsPayload(
  userId: string,
): Promise<UserSettingsPayload> {
  const [models, keyStatus, credit] = await Promise.all([
    getUserModelSettings(userId),
    getUserAiGatewayKeyStatus(userId),
    import("./shared-credit").then((mod) => mod.getSharedCreditStatus(userId)),
  ]);
  return {
    ...models,
    ...keyStatus,
    sharedCredit: {
      applies: credit.applies,
      spentUsd: credit.spentUsd,
      capUsd: credit.capUsd,
    },
  };
}

export async function getUserTimeZone(userId: string): Promise<string> {
  try {
    const row = await createScopedDb(userId).getUserSettings();
    return resolveTimeZone(row?.timezone ?? DEFAULT_TIME_ZONE);
  } catch (error) {
    console.error("[busyboy] Failed to load user timezone", error);
    return DEFAULT_TIME_ZONE;
  }
}
