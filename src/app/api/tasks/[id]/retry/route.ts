export const maxDuration = 300;

import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { retryApprovedTask } from "@/lib/agent/main";
import { formatErrorForUser } from "@/lib/format-error";
import { withAuth } from "@/lib/with-auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    try {
      const task = await runWithGatewayAuth(request, () =>
        retryApprovedTask(user.id, id),
      );
      return Response.json({ task });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Retry failed";
      const status = message === "Task not found" ? 404 : 409;
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status },
      );
    }
  });
}
