import { listChatModels } from "@/lib/models";
import { withAuth } from "@/lib/with-auth";

export const revalidate = 300;

export async function GET(request: Request) {
  return withAuth(request, async () => {
    const catalog = await listChatModels();
    return Response.json({
      models: catalog.models,
      defaultModel: catalog.defaultModel,
    });
  });
}
