import "server-only";

import { gatewayModel, isTestAuthEnabled, sharedCreditModel } from "./env";

export const GATEWAY_MODELS_URL = "https://ai-gateway.vercel.sh/v1/models";
export const MODEL_CATALOG_TTL_MS = 5 * 60 * 1000;

export type CatalogModel = {
  id: string;
  name: string;
  ownedBy: string;
};

type GatewayModelRecord = {
  id?: unknown;
  name?: unknown;
  owned_by?: unknown;
  ownedBy?: unknown;
  type?: unknown;
  modelType?: unknown;
};

type CatalogCache = {
  models: CatalogModel[];
  expiresAt: number;
};

const EXCLUDED_TYPES = new Set([
  "image",
  "video",
  "tts",
  "stt",
  "speech",
  "transcription",
  "embedding",
  "reranking",
  "realtime",
]);

const cacheState = globalThis as unknown as {
  busyboyModelCatalog?: CatalogCache;
};

export const FALLBACK_CHAT_MODELS: CatalogModel[] = [
  { id: "vercel/auto", name: "Auto", ownedBy: "vercel" },
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", ownedBy: "openai" },
  { id: "openai/gpt-5", name: "GPT-5", ownedBy: "openai" },
  { id: "openai/gpt-5.4", name: "GPT-5.4", ownedBy: "openai" },
  { id: "openai/gpt-4.1-mini", name: "GPT-4.1 Mini", ownedBy: "openai" },
  {
    id: "anthropic/claude-sonnet-5.6",
    name: "Claude Sonnet 5.6",
    ownedBy: "anthropic",
  },
  {
    id: "anthropic/claude-opus-5.6",
    name: "Claude Opus 5.6",
    ownedBy: "anthropic",
  },
  { id: "spacexai/grok-4.7", name: "Grok 4.7", ownedBy: "spacexai" },
];

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function modelType(record: GatewayModelRecord): string {
  return (asString(record.type) || asString(record.modelType)).toLowerCase();
}

function looksLikeNonChatId(id: string): boolean {
  const value = id.toLowerCase();
  return (
    value.includes("embed") ||
    value.includes("tts") ||
    value.includes("stt") ||
    value.includes("whisper") ||
    value.includes("transcri") ||
    value.includes("/dall-e") ||
    value.includes("imagen") ||
    value.includes("flux") ||
    value.endsWith("-batch")
  );
}

export function isChatLanguageModel(record: GatewayModelRecord): boolean {
  const id = asString(record.id);
  if (!id || !id.includes("/")) return false;
  if (looksLikeNonChatId(id)) return false;
  const type = modelType(record);
  if (!type) return true;
  if (EXCLUDED_TYPES.has(type)) return false;
  return type === "language" || type === "chat";
}

export function filterChatModels(records: unknown): CatalogModel[] {
  if (!Array.isArray(records)) return [];
  const seen = new Set<string>();
  const models: CatalogModel[] = [];
  for (const entry of records) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as GatewayModelRecord;
    if (!isChatLanguageModel(record)) continue;
    const id = asString(record.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const ownedBy =
      asString(record.owned_by) ||
      asString(record.ownedBy) ||
      id.split("/")[0] ||
      "unknown";
    models.push({
      id,
      name: asString(record.name) || id,
      ownedBy,
    });
  }
  return models;
}

export function fallbackChatModels(): CatalogModel[] {
  const models = [...FALLBACK_CHAT_MODELS];
  const defaultModel = gatewayModel();
  if (!models.some((model) => model.id === defaultModel)) {
    models.unshift({
      id: defaultModel,
      name: defaultModel,
      ownedBy: defaultModel.split("/")[0] || "unknown",
    });
  }
  const sharedModel = sharedCreditModel();
  if (!models.some((model) => model.id === sharedModel)) {
    models.unshift({
      id: sharedModel,
      name: sharedModel,
      ownedBy: sharedModel.split("/")[0] || "unknown",
    });
  }
  return models;
}

export function resetModelCatalogCache(): void {
  cacheState.busyboyModelCatalog = undefined;
}

function readCache(): CatalogModel[] | null {
  const cached = cacheState.busyboyModelCatalog;
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    cacheState.busyboyModelCatalog = undefined;
    return null;
  }
  return cached.models;
}

function writeCache(models: CatalogModel[]): void {
  cacheState.busyboyModelCatalog = {
    models,
    expiresAt: Date.now() + MODEL_CATALOG_TTL_MS,
  };
}

export async function getAvailableModels(options?: {
  fetchFn?: typeof fetch;
  skipCache?: boolean;
  forceLive?: boolean;
}): Promise<CatalogModel[]> {
  const catalog = await listChatModels(options);
  return catalog.models;
}

export async function isAvailableModelId(modelId: string): Promise<boolean> {
  const id = modelId.trim();
  if (!id) return false;
  if (id === gatewayModel() || id === sharedCreditModel()) return true;
  const models = await getAvailableModels();
  return models.some((model) => model.id === id);
}

export async function listChatModels(options?: {
  fetchFn?: typeof fetch;
  skipCache?: boolean;
  forceLive?: boolean;
}): Promise<{ models: CatalogModel[]; defaultModel: string; source: "live" | "fallback" }> {
  const defaultModel = gatewayModel();
  if (
    !options?.forceLive &&
    (isTestAuthEnabled() || process.env.VITEST === "true")
  ) {
    return { models: fallbackChatModels(), defaultModel, source: "fallback" };
  }

  if (!options?.skipCache) {
    const cached = readCache();
    if (cached) {
      return { models: cached, defaultModel, source: "live" };
    }
  }

  try {
    const fetchFn = options?.fetchFn ?? fetch;
    const response = await fetchFn(GATEWAY_MODELS_URL, {
      next: { revalidate: 300 },
    } as RequestInit);
    if (!response.ok) {
      return { models: fallbackChatModels(), defaultModel, source: "fallback" };
    }
    const payload = (await response.json()) as { data?: unknown };
    const models = filterChatModels(payload.data);
    if (models.length === 0) {
      return { models: fallbackChatModels(), defaultModel, source: "fallback" };
    }
    writeCache(models);
    return { models, defaultModel, source: "live" };
  } catch {
    return { models: fallbackChatModels(), defaultModel, source: "fallback" };
  }
}
