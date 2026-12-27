import "server-only";

import { createScopedDb } from "./db/scoped";
import { gatewayModel } from "./env";

export type UserModelSettings = {
  mainModel: string | null;
  workerModel: string | null;
  effectiveMainModel: string;
  effectiveWorkerModel: string;
};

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
