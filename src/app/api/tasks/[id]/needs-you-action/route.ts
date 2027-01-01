export const maxDuration = 300;

import {
  captureGatewayOidcToken,
  runWithCapturedGatewayAuth,
} from "@/lib/agent/gateway-auth";
import { startApprovedTask } from "@/lib/agent/start-task";
import { formatErrorForUser } from "@/lib/format-error";
import { scheduleBackground } from "@/lib/schedule";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { claimNeedsYouAction } from "@/lib/task-recovery";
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
      const oidcToken = await captureGatewayOidcToken(request);
      const task = await claimNeedsYouAction(user.id, id);
      if (!task) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }
      scheduleBackground(async () => {
        try {
          await runWithCapturedGatewayAuth(oidcToken, () =>
            startApprovedTask(user.id, task.id),
          );
        } catch (error) {
          console.error("[busyboy] Needs-you action worker failed", error);
        }
      });
      return Response.json({ task });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Action failed";
      const status = message === "Task not found" ? 404 : 409;
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status },
      );
    }
  });
}
