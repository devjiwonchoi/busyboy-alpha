import "server-only";

import {
  getUserAiGatewayKeyStatus,
  type AiGatewayKeyStatus,
} from "./ai-gateway-key";
import { createScopedDb } from "./db/scoped";
import { gatewayModel } from "./env";
import { DEFAULT_TIME_ZONE, resolveTimeZone } from "./clock";

export type UserModelSettings = {
  mainModel: string | null;
  workerModel: string | null;
  effectiveMainModel: string;
  effectiveWorkerModel: string;
};

export type UserSettingsPayload = UserModelSettings & AiGatewayKeyStatus;

export function resolveEffectiveModels(input: {
  mainModel?: string | null;
  workerModel?: string | null;
}): UserModelSettings {
  const mainModel = input.mainModel?.trim() || null;
  const workerModel = input.workerModel?.trim() || null;
  const fallback = gatewayModel();
  const effectiveMainModel = mainModel ?? fallback;
  const effectiveWorkerModel = workerModel ?? mainModel ?? fallback;
  return {
    mainModel,
    workerModel,
    effectiveMainModel,
    effectiveWorkerModel,
  };
}

export async function getUserModelSettings(
  userId: string,
): Promise<UserModelSettings> {
  const row = await createScopedDb(userId).getUserSettings();
  return resolveEffectiveModels({
    mainModel: row?.mainModel ?? null,
    workerModel: row?.workerModel ?? null,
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
  });
}

export async function getUserSettingsPayload(
  userId: string,
): Promise<UserSettingsPayload> {
  const [models, keyStatus] = await Promise.all([
    getUserModelSettings(userId),
    getUserAiGatewayKeyStatus(userId),
  ]);
  return { ...models, ...keyStatus };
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
