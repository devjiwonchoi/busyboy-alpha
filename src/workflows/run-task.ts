import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { executeApprovedTask } from "@/lib/agent/worker";

export async function runApprovedTaskWorkflow(userId: string, taskId: string) {
  "use workflow";
  return executeTaskStep(userId, taskId);
}

async function executeTaskStep(userId: string, taskId: string) {
  "use step";
  return runWithGatewayAuth(undefined, () => executeApprovedTask(userId, taskId));
}
