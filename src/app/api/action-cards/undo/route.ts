import { TaskLifecycleError, undoSkipActionCard } from "@/lib/task-lifecycle";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  undoId: z.string().trim().min(1).max(80),
});

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const json = await request.json().catch(() => null);
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid undo" }, { status: 400 });
    }
    try {
      const result = await undoSkipActionCard(user.id, parsed.data.undoId);
      return Response.json(result);
    } catch (error) {
      if (error instanceof TaskLifecycleError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      const message = error instanceof Error ? error.message : "Undo failed";
      return Response.json({ error: message }, { status: 409 });
    }
  });
}
