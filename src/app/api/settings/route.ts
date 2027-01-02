import {
  saveUserAiGatewayApiKey,
  validateAiGatewayApiKey,
  normalizeAiGatewayApiKey,
} from "@/lib/ai-gateway-key";
import {
  parseDifficultyModels,
  saveUserDifficultyModels,
} from "@/lib/difficulty-models";
import {
  getUserSettingsPayload,
  saveUserModelSettings,
} from "@/lib/model-settings";
import { isAvailableModelId } from "@/lib/models";
import { patchSettingsSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const settings = await getUserSettingsPayload(user.id);
    return Response.json(settings);
  });
}

export async function PATCH(request: Request) {
  return withAuth(request, async (user) => {
    const json = await request.json().catch(() => null);
    const parsed = patchSettingsSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid model settings" }, { status: 400 });
    }
    const difficultyModels = parsed.data.difficultyModels
      ? parseDifficultyModels(parsed.data.difficultyModels)
      : null;
    for (const modelId of [
      parsed.data.mainModel,
      parsed.data.workerModel,
      difficultyModels?.light,
      difficultyModels?.standard,
      difficultyModels?.advanced,
      difficultyModels?.frontier,
    ]) {
      if (typeof modelId === "string" && !(await isAvailableModelId(modelId))) {
        return Response.json({ error: "Unknown model" }, { status: 400 });
      }
    }

    if (parsed.data.mainModel !== undefined || parsed.data.workerModel !== undefined) {
      await saveUserModelSettings(user.id, {
        mainModel: parsed.data.mainModel,
        workerModel: parsed.data.workerModel,
      });
    }

    if (difficultyModels) {
      await saveUserDifficultyModels(user.id, difficultyModels);
    }

    if (parsed.data.aiGatewayApiKey !== undefined) {
      const normalized = normalizeAiGatewayApiKey(parsed.data.aiGatewayApiKey);
      if (normalized) {
        const invalid = validateAiGatewayApiKey(normalized);
        if (invalid) {
          return Response.json({ error: invalid }, { status: 400 });
        }
      }
      try {
        await saveUserAiGatewayApiKey(user.id, parsed.data.aiGatewayApiKey);
      } catch (error) {
        const message =
          error instanceof Error && error.message.trim()
            ? error.message
            : "Could not save AI Gateway API key";
        return Response.json({ error: message }, { status: 400 });
      }
    }

    const settings = await getUserSettingsPayload(user.id);
    return Response.json(settings);
  });
}
