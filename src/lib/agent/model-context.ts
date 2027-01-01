import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { runWithUserGatewayKey } from "../ai-gateway-key";
import { getUserModelSettings, resolveEffectiveModels } from "../model-settings";
import { defaultModelForCurrentAuth } from "./default-model";
import { sharedCreditModel } from "../env";
import { noteResolvedProviderModel } from "./shared-model-fallback";

export type ModelRole = "main" | "worker";

type ModelStore = {
  mainModel: string;
  workerModel: string;
  role: ModelRole;
};

const modelStore = new AsyncLocalStorage<ModelStore>();

export function getActiveGatewayModelId(): string {
  const store = modelStore.getStore();
  const modelId = !store
    ? defaultModelForCurrentAuth()
    : store.role === "worker"
      ? store.workerModel
      : store.mainModel;
  noteResolvedProviderModel(modelId);
  return modelId;
}

export async function runWithDefaultMainModel<T>(work: () => Promise<T>): Promise<T> {
  const fallback = defaultModelForCurrentAuth();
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
  return runWithUserGatewayKey(userId, async () => {
    let settings;
    try {
      settings = await getUserModelSettings(userId);
    } catch (error) {
      console.error("[busyboy] Failed to load user model settings", error);
      settings = resolveEffectiveModels({ fallback: sharedCreditModel() });
    }
    return modelStore.run(
      {
        mainModel: settings.effectiveMainModel,
        workerModel: settings.effectiveWorkerModel,
        role,
      },
      work,
    );
  });
}

export async function runWithWorkerModel<T>(
  userId: string,
  workerModel: string,
  work: () => Promise<T>,
): Promise<T> {
  return runWithUserGatewayKey(userId, async () => {
    const settings = await getUserModelSettings(userId).catch(() =>
      resolveEffectiveModels({ fallback: defaultModelForCurrentAuth() }),
    );
    const { isAvailableModelId } = await import("../models");
    const allowed = await isAvailableModelId(workerModel).catch(() => false);
    return modelStore.run(
      {
        mainModel: settings.effectiveMainModel,
        workerModel: allowed ? workerModel : settings.effectiveWorkerModel,
        role: "worker",
      },
      work,
    );
  });
}
