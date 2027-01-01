export const maxDuration = 300;

import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { applyConfirmation } from "@/lib/agent/main";
import { executeApprovedTask } from "@/lib/agent/worker";
import { createScopedDb } from "@/lib/db/scoped";
import { confirmSchema } from "@/lib/validation";
import { formatErrorForUser } from "@/lib/format-error";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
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
    const task = await db.getTask(id);
    if (!task) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    try {
      const updated = await runWithGatewayAuth(request, () =>
        applyConfirmation(user.id, id, parsed.data.action, {
          endState: parsed.data.endState,
          steps: parsed.data.steps,
          intention: parsed.data.intention,
        }),
      );
      return Response.json({ task: updated });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    try {
      await runWithGatewayAuth(request, () => executeApprovedTask(user.id, id));
      return Response.json({ ok: true });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}
