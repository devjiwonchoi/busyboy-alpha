import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../helpers";
import { GET as getModels } from "@/app/api/models/route";
import {
  FALLBACK_CHAT_MODELS,
  filterChatModels,
  listChatModels,
  resetModelCatalogCache,
} from "@/lib/models";
import { authedRequest } from "../helpers";

describe("AI Gateway model catalog", () => {
  beforeEach(() => {
    resetModelCatalogCache();
  });

  afterEach(() => {
    resetModelCatalogCache();
    vi.unstubAllGlobals();
  });

  it("keeps language models and drops image, video, tts, stt, and embedding models", () => {
    const models = filterChatModels([
      {
        id: "openai/gpt-5.4",
        name: "GPT-5.4",
        owned_by: "openai",
        type: "language",
      },
      {
        id: "openai/text-embedding-3-large",
        name: "Embedding",
        owned_by: "openai",
        type: "embedding",
      },
      {
        id: "google/imagen-4",
        name: "Imagen",
        owned_by: "google",
        type: "image",
      },
      {
        id: "google/veo-3",
        name: "Veo",
        owned_by: "google",
        type: "video",
      },
      {
        id: "openai/tts-1",
        name: "TTS",
        owned_by: "openai",
        type: "speech",
      },
      {
        id: "openai/whisper-1",
        name: "Whisper",
        owned_by: "openai",
        type: "transcription",
      },
      {
        id: "anthropic/claude-sonnet-5.6",
        name: "Claude Sonnet 5.6",
        owned_by: "anthropic",
        type: "language",
      },
    ]);

    expect(models.map((model) => model.id)).toEqual([
      "openai/gpt-5.4",
      "anthropic/claude-sonnet-5.6",
    ]);
  });

  it("returns the static fallback list in test mode", async () => {
    const catalog = await listChatModels();
    expect(catalog.source).toBe("fallback");
    expect(catalog.models.map((model) => model.id)).toEqual(
      expect.arrayContaining(FALLBACK_CHAT_MODELS.map((model) => model.id)),
    );
    expect(catalog.defaultModel).toBeTruthy();
  });

  it("falls back when the upstream fetch fails", async () => {
    const catalog = await listChatModels({
      forceLive: true,
      skipCache: true,
      fetchFn: async () => {
        throw new Error("network down");
      },
    });
    expect(catalog.source).toBe("fallback");
    expect(catalog.models.some((model) => model.id === "spacexai/grok-4.7")).toBe(
      true,
    );
  });

  it("serves authenticated GET /api/models with fallback models in test mode", async () => {
    const unauth = await getModels(new Request("http://localhost/api/models"));
    expect(unauth.status).toBe(401);

    const response = await getModels(authedRequest("http://localhost/api/models"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      models: Array<{ id: string; name: string; ownedBy: string }>;
      defaultModel: string;
    };
    expect(body.defaultModel).toBeTruthy();
    expect(body.models.some((model) => model.id === "openai/gpt-6.2-sol")).toBe(true);
    expect(body.models[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        name: expect.any(String),
        ownedBy: expect.any(String),
      }),
    );
  });
});
