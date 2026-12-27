import { getUserModelSettings, saveUserModelSettings } from "@/lib/model-settings";
import { isAvailableModelId } from "@/lib/models";
import { patchSettingsSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const settings = await getUserModelSettings(user.id);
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
    for (const modelId of [parsed.data.mainModel, parsed.data.workerModel]) {
      if (typeof modelId === "string" && !(await isAvailableModelId(modelId))) {
        return Response.json({ error: "Unknown model" }, { status: 400 });
      }
    }
    const settings = await saveUserModelSettings(user.id, parsed.data);
    return Response.json(settings);
  });
}
