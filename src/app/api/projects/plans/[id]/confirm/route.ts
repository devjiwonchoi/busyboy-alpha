export const maxDuration = 300;

import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { applyProjectPlanConfirmation } from "@/lib/projects";
import { createScopedDb } from "@/lib/db/scoped";
import { formatErrorForUser } from "@/lib/format-error";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { confirmSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const { id } = await context.params;
    const json = await request.json().catch(() => null);
    const parsed = confirmSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid confirmation" }, { status: 400 });
    }
    const db = createScopedDb(user.id);
    const plan = await db.getProjectPlan(id);
    if (!plan) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    try {
      const updated = await runWithGatewayAuth(request, () =>
        applyProjectPlanConfirmation(
          user.id,
          id,
          parsed.data.action,
          undefined,
          parsed.data.reviewHash,
        ),
      );
      return Response.json({ plan: updated });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}
