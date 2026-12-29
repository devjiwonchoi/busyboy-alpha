export const maxDuration = 300;

import {
  captureGatewayOidcToken,
  runWithCapturedGatewayAuth,
} from "@/lib/agent/gateway-auth";
import { claimApprovedTaskRetry } from "@/lib/agent/main";
import { startApprovedTask } from "@/lib/agent/start-task";
import { formatErrorForUser } from "@/lib/format-error";
import { scheduleBackground } from "@/lib/schedule";
import { withAuth } from "@/lib/with-auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    try {
      const oidcToken = await captureGatewayOidcToken(request);
      const task = await claimApprovedTaskRetry(user.id, id);
      scheduleBackground(async () => {
        try {
          await runWithCapturedGatewayAuth(oidcToken, () =>
            startApprovedTask(user.id, id),
          );
        } catch (error) {
          console.error("[busyboy] Retry worker failed", error);
        }
      });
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
