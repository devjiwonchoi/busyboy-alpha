import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import { formatErrorForUser, isGatewayAccessRestrictionError } from "../format-error";
import { isTestAuthEnabled } from "../env";
import { getUsageContext } from "../usage-context";
import { sharedCreditModel } from "../env";

export type SharedModelFallbackNotice = {
  fromModel: string;
  toModel: string;
  detail: string;
};

type FallbackStore = {
  notice?: SharedModelFallbackNotice;
};

const fallbackStore = new AsyncLocalStorage<FallbackStore>();

const lastResolvedModelByUser = new Map<string, string>();
const fallbackNoticeByUser = new Map<string, SharedModelFallbackNotice>();

export function noteResolvedProviderModel(modelId: string, userId?: string | null) {
  const id = userId?.trim() || getUsageContext()?.userId?.trim() || "";
  if (!id) return;
  if (!isTestAuthEnabled() && process.env.VITEST !== "true") return;
  lastResolvedModelByUser.set(id, modelId);
}

export function lastResolvedProviderModel(userId: string): string | null {
  return lastResolvedModelByUser.get(userId) ?? null;
}

export function resetResolvedProviderModelsForTests() {
  lastResolvedModelByUser.clear();
}

export async function runWithSharedModelFallback<T>(work: () => Promise<T>): Promise<T> {
  const existing = fallbackStore.getStore();
  if (existing) return work();
  return fallbackStore.run({}, work);
}

export function markSharedModelFallback(notice: SharedModelFallbackNotice) {
  const store = fallbackStore.getStore();
  if (store) store.notice = notice;
  const userId = getUsageContext()?.userId?.trim();
  if (userId) fallbackNoticeByUser.set(userId, notice);
}

export function consumeSharedModelFallbackNotice(
  userId?: string | null,
): SharedModelFallbackNotice | null {
  const store = fallbackStore.getStore();
  const fromStore = store?.notice ?? null;
  if (store) store.notice = undefined;
  const id = userId?.trim() || getUsageContext()?.userId?.trim() || "";
  const fromUser = id ? (fallbackNoticeByUser.get(id) ?? null) : null;
  if (id) fallbackNoticeByUser.delete(id);
  return fromStore ?? fromUser;
}

export function sharedModelFallbackNoticeText(notice: SharedModelFallbackNotice): string {
  return [
    `The selected model is not available on included credit, so this reply used ${notice.toModel}.`,
    `Details: ${notice.detail}`,
  ].join("\n");
}

export function shouldFallbackRestrictedSharedModel(
  error: unknown,
  currentModel: string,
  oidcSharedCredit: boolean,
): boolean {
  if (!oidcSharedCredit) return false;
  if (currentModel.trim() === sharedCreditModel()) return false;
  return isGatewayAccessRestrictionError(error);
}

export function restrictedModelFallbackNotice(
  error: unknown,
  fromModel: string,
): SharedModelFallbackNotice {
  const formatted = formatErrorForUser(error);
  return {
    fromModel,
    toModel: sharedCreditModel(),
    detail: formatted.content,
  };
}
