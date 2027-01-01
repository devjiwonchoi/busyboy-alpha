import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { runWithUserGatewayKey } from "../ai-gateway-key";
import { gatewayModel } from "../env";
import { getUserModelSettings, resolveEffectiveModels } from "../model-settings";

export type ModelRole = "main" | "worker";

type ModelStore = {
  mainModel: string;
  workerModel: string;
  role: ModelRole;
};

const modelStore = new AsyncLocalStorage<ModelStore>();

export function getActiveGatewayModelId(): string {
  const store = modelStore.getStore();
  if (!store) return gatewayModel();
  return store.role === "worker" ? store.workerModel : store.mainModel;
}

export async function runWithDefaultMainModel<T>(work: () => Promise<T>): Promise<T> {
  const fallback = gatewayModel();
  return modelStore.run(
    {
      mainModel: fallback,
      workerModel: fallback,
      role: "main",
    },
    work,
  );
}

export async function runWithUserModels<T>(
  userId: string,
  role: ModelRole,
  work: () => Promise<T>,
): Promise<T> {
  let settings;
  try {
    settings = await getUserModelSettings(userId);
  } catch (error) {
    console.error("[busyboy] Failed to load user model settings", error);
    settings = resolveEffectiveModels({});
  }
  return runWithUserGatewayKey(userId, () =>
    modelStore.run(
      {
        mainModel: settings.effectiveMainModel,
        workerModel: settings.effectiveWorkerModel,
        role,
      },
      work,
    ),
  );
}

export async function runWithWorkerModel<T>(
  userId: string,
  workerModel: string,
  work: () => Promise<T>,
): Promise<T> {
  const settings = await getUserModelSettings(userId).catch(() =>
    resolveEffectiveModels({}),
  );
  const { isAvailableModelId } = await import("../models");
  const allowed = await isAvailableModelId(workerModel).catch(() => false);
  return runWithUserGatewayKey(userId, () =>
    modelStore.run(
      {
        mainModel: settings.effectiveMainModel,
        workerModel: allowed ? workerModel : settings.effectiveWorkerModel,
        role: "worker",
      },
      work,
    ),
  );
}
