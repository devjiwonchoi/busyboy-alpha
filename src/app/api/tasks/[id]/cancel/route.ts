import {
  cancelTask,
  TaskLifecycleError,
} from "@/lib/task-lifecycle";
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
    try {
      const task = await cancelTask(user.id, id);
      return Response.json({ task });
    } catch (error) {
      if (error instanceof TaskLifecycleError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      const message = error instanceof Error ? error.message : "Cancel failed";
      return Response.json({ error: message }, { status: 409 });
    }
  });
}
