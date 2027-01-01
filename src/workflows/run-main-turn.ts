import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { runMainRouter } from "@/lib/agent/main";

export async function runMainTurnWorkflow(userId: string, messageId: string) {
  "use workflow";
  return executeMainTurnStep(userId, messageId);
}

async function executeMainTurnStep(userId: string, messageId: string) {
  "use step";
  return runWithGatewayAuth(undefined, () =>
    runMainRouter(userId, messageId, { continued: true }),
  );
}
